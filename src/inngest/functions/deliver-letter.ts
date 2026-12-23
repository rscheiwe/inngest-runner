import { NonRetriableError, RetryAfterError } from "inngest";
import { MAX_GENERATION } from "@/src/world/config";
import { deliver, fileReceipt, MailGodsError } from "@/src/world/mail-gods";
import { BOTS } from "@/src/world/population";
import { logLine, redis } from "@/src/world/redis";
import { claimHolder, dequeueLetter, enqueueLetters, markDelivering, markRetrying, isCurrentChain, isDebunked, issueVoidCertificate, setPerson } from "@/src/world/world";
import { inngest } from "../client";
import { curseStarted, debunkRead, letterSent, cancelOnRestart, cancelOnStop } from "../events";

/**
 * M1: deliver one letter through the flaky Mail Gods. (M2 additions below.)
 *
 * ── DURABLE STEPS ──────────────────────────────────────────────────
 * Each `step.run(id, fn)` is a checkpoint. When a step finishes, Inngest
 * stores its return value under that id. If a LATER step throws:
 *
 *   attempt 1: check-letter ✅ (saved)  → write-to-inbox 💥 throws
 *   attempt 2: check-letter ⏭ returns the SAVED result, fn is NOT called
 *              write-to-inbox ✅ (saved)
 *              start-curse ✅
 *
 * So retries resume from the failed step. Work that succeeded (and its side
 * effects) isn't repeated. In a homebaked queue, a retry re-runs the whole job.
 *
 * Rules that follow from this:
 *  1. Step ids must be stable and unique within the function. They're the
 *     lookup key for saved results.
 *  2. Code OUTSIDE step.run re-runs on every attempt (the handler is replayed
 *     from the top). Keep side effects inside steps.
 *  3. Step return values must be JSON-serializable (they're stored).
 *  4. Retries are per STEP, not per run. Each step gets `retries` attempts
 *     (default 4 retries = 5 attempts) with exponential backoff.
 */
/*
 * ── M2: FAIL FAST ──────────────────────────────────────────────────
 * Some errors will NEVER succeed on retry: bad input, "not found", a 4xx.
 * Retrying them 4 times with backoff just wastes minutes and executions.
 *
 *   throw new Error(...)            → Inngest retries the step (up to 4 more times)
 *   throw new NonRetriableError(...) → the step fails NOW, and so does the run
 *
 * When a run fails for good (either way), `onFailure` runs. It's a separate,
 * small function run with its own steps, triggered by Inngest's internal
 * "inngest/function.failed" event. That's why the ORIGINAL event is nested at
 * `event.data.event`. Think of it as a dead-letter handler you don't have to
 * wire up yourself.
 *
 * Break-it switch: start the app with FAIL_FAST=0 and the same rejections are
 * thrown as plain Errors, so you can watch the pointless retries.
 */
const reject = (reason: string) =>
  process.env.FAIL_FAST === "0" ? new Error(reason) : new NonRetriableError(reason);

/**
 * M12: RetryAfterError. A plain Error retries with Inngest's exponential
 * backoff (roughly 15s, 30s, 1m, 2m...). That's right when you don't know
 * when the other side will recover, but it feels dead in a demo. When the
 * failing service TELLS you when to come back (a 429's Retry-After header, a
 * 503 with a hint), throw RetryAfterError(message, delay) and Inngest
 * schedules the next attempt for exactly then. It still counts against
 * `retries`.
 *
 * Break-it switch: BACKOFF=default gives you the plain-Error behaviour back.
 */
const RETRY_MS = Number(process.env.MAIL_GODS_RETRY_MS ?? 3000);
async function retrySoon(err: unknown, letterId: string, attempt: number): Promise<never> {
  if (!(err instanceof MailGodsError) || process.env.BACKOFF === "default") throw err;
  // A 429 means "come back next window"; anything else, a few seconds.
  const ms = err.message.startsWith("429") ? 10_000 - (Date.now() % 10_000) + 250 : RETRY_MS;
  const at = new Date(Date.now() + ms);
  await markRetrying(letterId, attempt, at, err.message);
  throw new RetryAfterError(err.message, ms, { cause: err });
}

/*
 * ── M6: CONCURRENCY vs THROTTLE ────────────────────────────────────
 * Both QUEUE excess work (durably, inside Inngest). Neither drops it.
 *
 * concurrency: how many may be EXECUTING at the same moment (capacity).
 *   { limit: 3 }                     at most 3 deliveries in progress, overall
 *   { key: "event.data.to", limit: 1 }  at most 1 per INBOX. Each inbox gets
 *                                    its own lane, so one popular inbox can't
 *                                    hog the 3 slots... it just waits its turn.
 *   Counts steps actively running. A run sleeping or waiting for a retry
 *   doesn't hold a slot.
 *
 * throttle: how many runs may START per time window (someone else's rate limit).
 *   { limit: 5, period: "10s" }      the Mail Gods allow 10/10s, we start 5/10s,
 *                                    leaving room for retries.
 *
 * Break-it switches (env, read at startup):
 *   THROTTLE=off     → no throttle. Bursts hit the Mail Gods' 429.
 *   CONCURRENCY_KEY=off → no per-inbox lane.
 */
const throttle = process.env.THROTTLE === "off" ? undefined : { limit: 5, period: "10s" as const };

export const deliverLetter = inngest.createFunction(
  {
    id: "deliver-letter",
    triggers: [letterSent],
    cancelOn: [cancelOnRestart, cancelOnStop],
    concurrency:
      process.env.CONCURRENCY_KEY === "off"
        ? [{ limit: 3 }]
        : [{ limit: 3 }, { key: "event.data.to", limit: 1 }],
    throttle,
    // M7: debunks jump the queue. The expression returns SECONDS: "treat this
    // run as if it had been queued 300s earlier". It only reorders runs that
    // are WAITING (held back by concurrency/throttle). With no backlog it does
    // nothing. Negative = pretend it was queued later = a delay.
    priority: { run: process.env.PRIORITY ?? "event.data.kind == 'debunk' ? 300 : 0" },
    onFailure: async ({ event, error, step }) => {
      const letter = event.data.event.data;

      // M12: Grandma's FIRST letter is the whole game. If the Mail Gods ate it
      // (every retry was a 503/429, not a fail-fast rejection), the player would
      // be stuck forever. Grandma notices the bounce and hits Send again, up to
      // 3 times. Same letterId, so claimHolder still recognises it as ours.
      const bounced = letter.kind === "curse" && letter.generation === 0 && /\(503\)|^429/.test(error.message);
      if (bounced) {
        const resend = await step.run("grandma-resends", async () => {
          if (!(await isCurrentChain(letter.chainId))) return false;
          const tries = await redis.incr(`doom:resends:${letter.chainId}`);
          if (tries > 3) return false;
          await enqueueLetters([{ letterId: letter.letterId, to: letter.to, kind: "curse", generation: 0 }]);
          await logLine(`👵 Grandma's letter bounced off the Mail Gods. She squints at the screen and hits Send again (${tries}/3).`);
          return true;
        });
        if (resend) {
          await step.sendEvent("send-again", letterSent.create(letter));
          return;
        }
      }

      await step.run("issue-void-certificate", async () => {
        await dequeueLetter(letter.letterId);
        if (!(await isCurrentChain(letter.chainId))) return; // the game was stopped or restarted
        await issueVoidCertificate(letter.to, letter.letterId, error.message);
      });
    },
  },
  async ({ event, step, attempt }) => {
    const letter = event.data;

    // Step 1: validation. Its failures are permanent, so they fail fast.
    const checked = await step.run("check-letter", async () => {
      await redis.incr("doom:stats:check-letter-calls");
      // M7 meter: the order in which runs actually STARTED (this step runs once per run).
      await redis.rpush("doom:stats:start-order", `${letter.kind}:${letter.to}`);
      await logLine(`📮 Mail Gods received a letter for ${letter.to} (gen ${letter.generation}).`);

      // Stop/Restart: a letter sent a moment before was never cancelled (its
      // run didn't exist yet). Drop it here.
      if (!(await isCurrentChain(letter.chainId))) {
        throw reject(`Game over (chain ${letter.chainId} was stopped or restarted)`);
      }
      if (letter.generation > MAX_GENERATION) {
        throw reject(`Curse too diluted (generation ${letter.generation} > ${MAX_GENERATION})`);
      }
      if (letter.kind === "curse" && !(await claimHolder(letter.chainId, letter.to, letter.letterId))) {
        throw reject(`Already doomed (${letter.to} already holds chain ${letter.chainId})`);
      }
      if (letter.kind === "curse" && (await isDebunked(letter.chainId))) {
        throw reject(`Hoax already confirmed (chain ${letter.chainId} was debunked by the Bureau)`);
      }

      return { ok: true, checkedAt: new Date().toISOString() };
    });

    // Step 2: the flaky one. May throw. On retry, step 1 is NOT re-run.
    const delivered = await step.run("write-to-inbox", async () => {
      await markDelivering(letter.letterId, attempt); // M12: the UI shows retries as they happen
      try {
        return await deliver(letter);
      } catch (err) {
        return retrySoon(err, letter.letterId, attempt);
      }
    });

    // Step 3: also flaky, and it runs AFTER the letter is already in the
    // inbox. Because write-to-inbox is its own step, a failure here retries
    // ONLY this step, so the letter is never delivered twice.
    await step.run("file-receipt", async () => {
      try {
        await fileReceipt(letter.letterId);
      } catch (err) {
        await retrySoon(err, letter.letterId, attempt);
      }
    });

    // Step 4: update the world and announce the curse. sendEvent is a step
    // too, so a retry can't announce the same curse twice.
    await step.run("mark-cursed", async () => {
      await dequeueLetter(letter.letterId); // M12: delivered, so it leaves the queue
      if (letter.kind === "debunk") {
        await setPerson(letter.to, { state: "debunked" });
        await logLine(`🧯 ${letter.to} read the Bureau's debunk. They are no longer afraid.`);
        return;
      }
      // M9 race fix: check-letter ran BEFORE the delivery retries, and its
      // result is memoized, so a hoax confirmed during the backoff isn't seen
      // there. Check again right before cursing anyone.
      if (await isDebunked(letter.chainId)) {
        throw reject(`Hoax already confirmed (chain ${letter.chainId} was debunked while this letter was in transit)`);
      }
      // `from` lets M9's trace-patient-zero walk the chain back to Grandma.
      await setPerson(letter.to, { state: "cursed", generation: letter.generation, chainId: letter.chainId, from: letter.from });
      await logLine(`😱 ${letter.to} opened the letter. They are now CURSED.`);
    });

    // M11: tell the world this person read a debunk (bots may have second thoughts).
    if (letter.kind === "debunk") {
      const generation = Number((await step.run("read-generation", () => redis.hget(`doom:person:${letter.to}`, "generation"))) ?? 0);
      await step.sendEvent(
        "debunk-read",
        debunkRead.create({
          chainId: letter.chainId,
          holder: letter.to,
          variant: letter.variant ?? "unknown",
          generation,
          isBot: BOTS.includes(letter.to),
        }),
      );
    }

    if (letter.kind === "curse") {
      await step.sendEvent(
        "start-curse",
        curseStarted.create({
          curseId: letter.letterId,
          chainId: letter.chainId,
          holder: letter.to,
          generation: letter.generation,
          isBot: BOTS.includes(letter.to),
        }),
      );
    }

    // `attempt` is 0-based and counts retries of the CURRENT step. Handy for logging.
    return { deliveredAt: delivered.deliveredAt, checkedAt: checked.checkedAt, finalAttempt: attempt };
  },
);

/** Used by the "break it" exercise: same work, but all in ONE step. */
export const deliverLetterOneBigStep = inngest.createFunction(
  { id: "deliver-letter-one-big-step", triggers: [{ event: "doom/letter.sent.one-big-step" }] },
  async ({ event, step }) => {
    const letter = event.data as unknown as Parameters<typeof deliver>[0];
    return step.run("do-everything", async () => {
      await redis.incr("doom:stats:check-letter-calls");
      await logLine(`📮 (one-big-step) Mail Gods received a letter for ${letter.to}.`);
      const delivered = await deliver(letter); // 💥 may throw → the whole step re-runs
      await fileReceipt(letter.letterId); // 💥 may throw AFTER delivery → re-runs deliver() → DUPLICATE letter
      await setPerson(letter.to, { state: "cursed" });
      return { deliveredAt: delivered.deliveredAt };
    });
  },
);

