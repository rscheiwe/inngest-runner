import { BRANCHING, STUBBORNNESS } from "@/src/world/config";
import { BOTS, GRANDMA } from "@/src/world/population";
import { logLine } from "@/src/world/redis";
import { inngest } from "../client";
import { debunkRead, letterForwarded, cancelOnRestart, cancelOnStop } from "../events";

/**
 * M11: a bot reads its debunk and reconsiders. How convinced it is depends
 * on the tone (STUBBORNNESS per variant). This is what makes the experiment
 * have a winner.
 *
 * Honesty note: with fake bots, these probabilities DECIDE the winner, so
 * this tests the plumbing, not real persuasion. Swap the step below for an
 * LLM judge ("you're a panicked aunt, would you still forward this?") to
 * make it a real agent eval.
 *
 * A stubborn forward is a normal letter.forwarded. The chain is already
 * debunked, so every resulting letter gets a Curse Void Certificate (M9),
 * and the scorer's waitForEvent sees the forward.
 */
export const secondThoughts = inngest.createFunction(
  { id: "second-thoughts", triggers: [{ event: debunkRead, if: "event.data.isBot == true" }], cancelOn: [cancelOnRestart, cancelOnStop] },
  async ({ event, step }) => {
    const { chainId, holder, variant, generation } = event.data;

    const plan = await step.run("reconsider", () => {
      const stubborn = Math.random() < (STUBBORNNESS[variant] ?? 0.3);
      const pool = BOTS.filter((p) => p !== holder && p !== GRANDMA);
      return {
        stubborn,
        recipients: pool.sort(() => Math.random() - 0.5).slice(0, BRANCHING),
        thinkSeconds: 3 + Math.floor(Math.random() * 10),
      };
    });

    // Gives the scorer (which starts when prepare-debunk ends) time to be listening.
    await step.sleep("mull-it-over", `${plan.thinkSeconds}s`);

    if (!plan.stubborn) {
      await step.run("convinced", () => logLine(`😌 ${holder} read the "${variant}" debunk and calmed down.`));
      return { holder, variant, forwarded: false };
    }

    await step.run("forward-anyway", () =>
      logLine(`🙄 ${holder} read the "${variant}" debunk and forwarded it ANYWAY. "Better safe than sorry!"`),
    );
    await step.sendEvent(
      "forward",
      letterForwarded.create({
        curseId: `${chainId}-stubborn-${holder}`,
        chainId,
        from: holder,
        generation,
        recipients: plan.recipients,
      }),
    );
    return { holder, variant, forwarded: true };
  },
);
