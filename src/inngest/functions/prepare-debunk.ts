import { experiment, group } from "inngest";
import { logLine, redis } from "@/src/world/redis";
import { enqueueLetters } from "@/src/world/world";
import { inngest } from "../client";
import { debunkRequested, letterSent } from "../events";
import { scoreDebunk } from "./score-debunk";

/**
 * M11: which debunk tone actually stops the spread? An A/B test, run
 * durably, one run per recipient so every outbreak produces many samples.
 *
 * ── group.experiment ───────────────────────────────────────────────
 * Picks ONE variant per run and memoizes the pick as a step, so a retry or
 * replay never switches tone halfway. `experiment.weighted` seeds with the
 * run id: 50/50 across runs, stable within a run. The selected variant's
 * callback runs its own steps (they show up in the trace).
 *
 * ── Two kinds of score ─────────────────────────────────────────────
 *   step.score   → what we know NOW. "Is the notice short enough to read?"
 *   defer(...)   → what we only learn LATER. "Did they forward it anyway?"
 *                  It starts score-debunk as a companion run once this run
 *                  ends. Passing `experiment` credits that later score to
 *                  the variant this run picked.
 *
 * Experiments and scores are beta. Inngest Cloud shows the per-variant
 * comparison. The local Dev Server runs everything but doesn't chart it, so
 * we also keep a small tally in Redis for the UI.
 */
export const prepareDebunk = inngest.createFunction(
  { id: "prepare-debunk", triggers: [debunkRequested] },
  async ({ event, step, defer }) => {
    const { chainId, to, factChecker } = event.data;

    const { result: body, variant, experimentRef } = await group.experiment("debunk-tone", {
      variants: {
        "gentle-grandma": () =>
          step.run("write-gentle-grandma", () =>
            `Hi sweetie, it's Grandma 👵 The Bureau says that email was a fib! Nothing bad happens if you don't send it. No left socks. Please don't forward it, OK? Love you 💛 (checked by ${factChecker})`,
          ),
        "snopes-citation": () =>
          step.run("write-snopes-citation", () =>
            `FACT CHECK: FALSE ❌ CLAIM: "Failure to forward this message within 60 seconds causes an apocalypse (left socks, eternal buffering, lukewarm age)." RATING: Pants on Fire. ORIGIN: chain letters of this form date to the 1888 "Prosperity Letter" and have a 0% documented apocalypse rate across 138 years. SOURCES: Bureau of Forwarded Doom case ${chainId}; Journal of Sock Studies vol. 12. Verified by ${factChecker}.`,
          ),
      },
      select: experiment.weighted({ "gentle-grandma": 50, "snopes-citation": 50 }),
    });

    // Immediate score: known right now, attached to this run.
    await step.score("score-readable", { name: "readable", value: body.length <= 280 });

    // Deferred score: learned in a minute or two. A companion run waits for the evidence.
    defer("score-spread", { function: scoreDebunk, data: { chainId, recipient: to }, experiment: experimentRef });

    await step.run("tally-sent", async () => {
      await redis.hincrby(`doom:eval:${variant}`, "sent", 1);
      await enqueueLetters([{ letterId: `${chainId}-debunk-${to}`, to, kind: "debunk", generation: 0 }]);
      await logLine(`🧪 Debunk for ${to} written in the "${variant}" tone (${body.length} chars).`);
    });

    // Same delivery path as any letter: debunks still go through the Mail
    // Gods, and M7's priority still puts them ahead of queued curses.
    await step.sendEvent(
      "send-debunk",
      letterSent.create({
        letterId: `${chainId}-debunk-${to}`,
        chainId,
        from: "the-bureau",
        to,
        generation: 0,
        kind: "debunk",
        body: `🧯 ${body}`,
        variant,
      }),
    );

    return { to, variant, chars: body.length };
  },
);
