import { CHAIN_LETTER_BODY } from "@/src/world/population";
import { logLine } from "@/src/world/redis";
import { enqueueLetters, isCurrentChain } from "@/src/world/world";
import { inngest } from "../client";
import { letterForwarded, letterSent } from "../events";

/**
 * M5: one forward becomes N letters.
 *
 * ── FAN-OUT ────────────────────────────────────────────────────────
 * step.sendEvent with an ARRAY sends N events in one step. Each event
 * starts its own, independent deliver-letter run:
 *
 *   letter.forwarded ─► spread-curse ─► letter.sent ×5 ─► deliver-letter ×5
 *
 * Why not loop over recipients and deliver inside THIS function?
 *  - If delivery #3 fails, a loop-in-one-job retries the job → #1 and #2
 *    are delivered AGAIN (we saw exactly that in M1's one-big-step).
 *  - With fan-out, each delivery has its own retries and its own trace. #3
 *    retries alone; the others are already done.
 *  - They run in parallel (subject to concurrency limits, M6).
 *
 * sendEvent is a step, so if this function is retried the 5 letters are not
 * sent twice. The deterministic letterIds help too: they double as the
 * curseId, which is what cancelOn matches on.
 *
 * Note: this function and apocalypse-countdown's cancelOn both listen for
 * letter.forwarded. One event can trigger a function AND cancel another.
 */
export const spreadCurse = inngest.createFunction(
  { id: "spread-curse", triggers: [letterForwarded] },
  async ({ event, step }) => {
    const { chainId, from, generation, recipients } = event.data;
    const next = generation + 1;

    // Stop/Restart: a forward that lands after the game ended spreads nothing.
    if (!(await step.run("still-playing", () => isCurrentChain(chainId)))) return { sent: 0, skipped: "chain no longer current" };

    await step.run("log-forward", async () => {
      await logLine(`📤 ${from} forwarded the letter to ${recipients.join(", ")} (gen ${next}).`);
      await enqueueLetters(recipients.map((to) => ({ letterId: `${chainId}-g${next}-${to}`, to, kind: "curse", generation: next })));
    });

    const { ids } = await step.sendEvent(
      "spread",
      recipients.map((to) =>
        letterSent.create({
          letterId: `${chainId}-g${next}-${to}`,
          chainId,
          from,
          to,
          generation: next,
          kind: "curse",
          body: `FWD: ${CHAIN_LETTER_BODY}`,
        }),
      ),
    );

    return { sent: ids.length, generation: next };
  },
);
