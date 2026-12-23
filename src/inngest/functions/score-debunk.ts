import { staticSchema } from "inngest";
import { createScorer } from "inngest/experimental";
import { SCORE_WINDOW } from "@/src/world/config";
import { logLine, redis } from "@/src/world/redis";
import { inngest } from "../client";
import { letterForwarded } from "../events";

/**
 * M11: the deferred judge. Did the debunk stop this person from forwarding?
 *
 * ── createScorer ───────────────────────────────────────────────────
 * A scorer is a function with no trigger of its own: it starts only when
 * another run calls `defer("…", { function: scoreDebunk, data })`. Whatever
 * the handler returns ({ name, value }) is written as a score on the PARENT
 * run (prepare-debunk), and credited to the parent's experiment variant. The
 * parent finished long ago, and its score still arrives.
 *
 * ── waitForEvent with `if` ─────────────────────────────────────────
 * M9 used `match` (same field on both events). Here the field names differ
 * (`from` vs `recipient`), so we use an `if` expression instead. `async` is
 * the incoming event; we bake our own values into the string.
 *   forward arrives → value false (they forwarded anyway)
 *   timeout (null)  → value true  (the debunk worked)
 */
export const scoreDebunk = createScorer(
  inngest,
  { id: "score-debunk", schema: staticSchema<{ chainId: string; recipient: string }>() },
  async ({ event, step, parents }) => {
    const { chainId, recipient } = event.data;

    const forward = await step.waitForEvent("watch-for-forward", {
      event: letterForwarded,
      timeout: SCORE_WINDOW,
      if: `async.data.from == '${recipient}' && async.data.chainId == '${chainId}'`,
    });

    const stopped = forward === null;
    const variant = parents[0]?.experiment?.variant ?? "unknown";
    await step.run("tally-result", async () => {
      await redis.hincrby(`doom:eval:${variant}`, stopped ? "stopped" : "forwarded", 1);
      await logLine(
        stopped
          ? `📈 Score: the "${variant}" debunk stopped ${recipient}.`
          : `📉 Score: ${recipient} forwarded anyway, despite the "${variant}" debunk.`,
      );
    });

    return { name: "stopped-the-spread", value: stopped };
  },
);
