import { invoke, staticSchema } from "inngest";
import { GRANDMA } from "@/src/world/population";
import { keys, logLine, redis } from "@/src/world/redis";
import { inngest } from "../client";

/**
 * M9: walk the chain backwards (who sent it to whom) until we reach Grandma.
 * Invoke-only, like choose-apocalypse (M4): the investigation needs the answer.
 */
export const tracePatientZero = inngest.createFunction(
  { id: "trace-patient-zero", triggers: [invoke(staticSchema<{ chainId: string; from: string }>())] },
  async ({ event, step }) =>
    step.run("follow-the-forwards", async () => {
      const trail = [event.data.from];
      while (trail.at(-1) !== GRANDMA && trail.length < 20) {
        const sender = await redis.hget(keys.person(trail.at(-1)!), "from");
        if (!sender) break;
        trail.push(sender);
      }
      await logLine(`🔍 Bureau traced the chain: ${trail.join(" ← ")}${trail.at(-1) === GRANDMA ? " 💛" : ""}`);
      return { trail, patientZero: trail.at(-1) };
    }),
);
