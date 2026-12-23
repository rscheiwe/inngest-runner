/**
 * M12: what the player can do, called by the UI's buttons (POST /api/action).
 * They mirror the `npm run send` scenarios of the same names.
 *
 * Note what's NOT here: no queues, no timers, no retries. Every action is
 * "write a little state, send one event". Inngest does the rest.
 */
import { inngest } from "@/src/inngest/client";
import { chainStarted, chainStopped, hoaxVerified, letterForwarded, outbreakDeclared } from "@/src/inngest/events";
import { YOU } from "./population";
import { keys, logLine, redis } from "./redis";
import { resetWorld } from "./world";

export class ActionError extends Error {}

const START_COOLDOWN_SECONDS = 60;

/** The current chain, found via You (start-chain always sends to You first). */
export async function currentChain() {
  // The game being played is whatever Restart last started. (You have a stale
  // chainId if a letter from an older chain reached you.)
  const chainId = (await redis.get("doom:current-chain")) ?? (await redis.hget(keys.person(YOU), "chainId"));
  if (!chainId) throw new ActionError("No chain yet. Start an outbreak first.");
  return chainId;
}

export const YOUR_FRIENDS = ["aunt-linda", "uncle-bob", "cousin-greg", "pastor-dave", "your-old-boss"];

export const actions = {
  /** M1: Grandma starts an outbreak (start-chain resets the world first). */
  async start() {
    if (process.env.NODE_ENV === "production") {
      // resetWorld clears doom:* so the cooldown has its own key.
      const admitted = await redis.set("bureau:start-cooldown", "1", "EX", START_COOLDOWN_SECONDS, "NX");
      if (!admitted) throw new ActionError("An outbreak started recently. You can start another in up to a minute.");
    }
    const chainId = `chain-${Date.now().toString(36)}`;
    await inngest.send(chainStarted.create({ chainId }));
    return `Grandma is typing... (${chainId})`;
  },

  /**
   * Stop: end the game without starting a new one. Reset the world FIRST (so
   * runs that check isCurrentChain see "no game"), then one chain.stopped
   * event cancels every sleeping countdown, pending retry and waiting
   * investigation (cancelOn).
   */
  async stop() {
    const chainId = await redis.get("doom:current-chain");
    await resetWorld();
    await inngest.send(chainStopped.create({ chainId }));
    return "Everything stopped. The world is reset. Start a new outbreak whenever you like.";
  },

  /** M3 + M5: Forward cancels YOUR countdown (cancelOn) and fans out to 5 friends. */
  async forward() {
    const you = await redis.hgetall(keys.person(YOU));
    if (you.state !== "cursed" || !you.curseId) throw new ActionError("You aren't holding a live curse right now.");
    await redis.hset(keys.person(YOU), { state: "lifted" });
    await logLine("📤 You panicked and hit Forward.");
    await inngest.send(
      letterForwarded.create({
        curseId: you.curseId,
        chainId: you.chainId,
        from: YOU,
        generation: Number(you.generation ?? 0),
        recipients: YOUR_FRIENDS,
      }),
    );
    return "Forwarded to 5 friends. Your countdown is cancelled. Theirs just started.";
  },

  /** Ignore: nothing is sent. The countdown's sleep simply runs out. */
  async ignore() {
    const you = await redis.hgetall(keys.person(YOU));
    if (you.state !== "cursed") throw new ActionError("Nothing to ignore.");
    await logLine("😐 You ignored the letter. The countdown keeps ticking.");
    return "Ignored. Brave. The countdown keeps going.";
  },

  /** M9: report → investigate-outbreak. Pressing it 5 times still opens ONE case (idempotency). */
  async report() {
    const chainId = await currentChain();
    await logLine("🕵️ You reported the letter to the Bureau.");
    await inngest.send(
      outbreakDeclared.create({
        chainId,
        activeCurses: await redis.hlen(`doom:ledger:${chainId}`),
        reason: "reported by you",
      }),
    );
    return "Reported. The Bureau will open a case (only one, however many times you press it).";
  },

  /** M9: You are the Fact-Checker. Wakes the investigation's waitForEvent. */
  async verify() {
    const chainId = await currentChain();
    await inngest.send(hoaxVerified.create({ chainId, factChecker: "you (Fact-Checker)" }));
    return "Verdict sent: it's a hoax.";
  },

  /** M10: the payoff. Delete ONE email, but only once the Bureau declares all-clear. */
  async delete() {
    const chainId = await currentChain();
    const report = await redis.get(`doom:allclear:${chainId}`);
    if (!report) throw new ActionError("🔒 Delete is locked. The Bureau hasn't declared all-clear yet.");
    const inbox = keys.inbox(YOU);
    const letters = (await redis.lrange(inbox, 0, -1)).filter((j) => JSON.parse(j).from === "grandma");
    for (const l of letters) await redis.lrem(inbox, 1, l);
    await redis.hset(keys.person(YOU), { state: "safe", deleted: "1" });
    await logLine("🗑️ You deleted one email.");
    await logLine('💌 Grandma: "did u get my email? love you 💛"');
    return `Deleted ${letters.length} email(s). 💌 "did u get my email? love you 💛"`;
  },
};

export type ActionName = keyof typeof actions;
export const isAction = (a: unknown): a is ActionName => typeof a === "string" && Object.hasOwn(actions, a);
