import { invoke, staticSchema } from "inngest";
import { APOCALYPSES } from "@/src/world/apocalypses";
import { logLine } from "@/src/world/redis";
import { inngest } from "../client";

/**
 * M4: pick a personalized apocalypse. Only ever called via step.invoke.
 *
 * ── INVOKE ─────────────────────────────────────────────────────────
 * `invoke(staticSchema<T>())` is a trigger that ISN'T an event name. It means
 * "this function is called directly by another function, with data of type T".
 * You can't start it with inngest.send().
 *
 * The caller does:   const result = await step.invoke("id", { function: chooseApocalypse, data })
 *
 * What that gives you over a plain step.run:
 *  - its OWN retry policy (retries: 10 here, the caller keeps the default 4)
 *  - its OWN trace / run in the dashboard, linked from the caller's
 *  - its own concurrency/throttle config later (M7–M8)
 *  - reusable: any function can invoke it
 *
 * What it gives you over step.sendEvent (fire-and-forget):
 *  - the caller WAITS and gets the return value back, typed.
 *    The wait is durable, like a sleep: no request is held open.
 *
 * Break-it switch: CHOOSE_FAILS=3 makes the first 3 attempts throw.
 */
export const chooseApocalypse = inngest.createFunction(
  {
    id: "choose-apocalypse",
    retries: 10,
    triggers: [invoke(staticSchema<{ holder: string; chainId: string }>())],
  },
  async ({ event, step, attempt }) => {
    const { holder } = event.data;

    return step.run("consult-the-catalogue", async () => {
      const failsWanted = Number(process.env.CHOOSE_FAILS ?? 0);
      if (attempt < failsWanted) {
        await logLine(`🎰 The Apocalypse Catalogue is jammed (attempt ${attempt + 1}). Retrying...`);
        throw new Error(`Catalogue jammed (attempt ${attempt + 1} of ${failsWanted} planned failures)`);
      }
      // Deterministic per person, so a retry of the CALLER can't pick a different one.
      const hash = [...holder].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
      return APOCALYPSES[hash % APOCALYPSES.length];
    });
  },
);
