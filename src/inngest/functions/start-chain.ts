import { CHAIN_LETTER_BODY, GRANDMA, YOU } from "@/src/world/population";
import { logLine, redis } from "@/src/world/redis";
import { enqueueLetters, resetWorld, setPerson } from "@/src/world/world";
import { inngest } from "../client";
import { chainStarted, letterSent } from "../events";

/**
 * M1: start an outbreak. Grandma sends her letter to You.
 *
 * Notice this function does NOT deliver the letter itself. It emits a
 * `letter.sent` event and is done. Delivery is somebody else's job
 * (deliver-letter). That split matters later: deliveries get their own
 * retries, rate limits, and queue, independent of whoever sent them.
 */
export const startChain = inngest.createFunction(
  { id: "start-chain", triggers: [chainStarted] },
  async ({ event, step }) => {
    const { chainId } = event.data;

    await step.run("reset-the-world", async () => {
      await resetWorld();
      await setPerson(GRANDMA, { state: "patient-zero" });
      await logLine(`👵 Grandma has discovered the Forward button. Chain ${chainId} begins.`);
      await redis.set("doom:current-chain", chainId);
      await enqueueLetters([{ letterId: `${chainId}-g0-${YOU}`, to: YOU, kind: "curse", generation: 0 }]);
    });

    // step.sendEvent: sending an event AS A STEP. If this function retries
    // later, Inngest won't send the event a second time, because the step is
    // already recorded as done. A bare `inngest.send()` here would re-send on
    // every retry.
    await step.sendEvent(
      "grandma-hits-send",
      letterSent.create({
        letterId: `${chainId}-g0-${YOU}`,
        chainId,
        from: GRANDMA,
        to: YOU,
        generation: 0,
        kind: "curse",
        body: CHAIN_LETTER_BODY,
      }),
    );

    return { chainId, patientZero: GRANDMA };
  },
);
