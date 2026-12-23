import { inngest } from "../client";
import { helloDoom } from "../events";

/**
 * M0: the smallest possible Inngest function.
 *
 * createFunction(config, handler)
 *   - config.id:        stable identifier. Renaming it creates a NEW function
 *                       in Inngest's eyes, with its history left behind.
 *   - config.triggers:  which events (or crons) start a run.
 *   - handler:          receives `event` (what triggered it) and `step` (the
 *                       toolkit for durable work: run, sleep, waitForEvent...).
 *
 * Every time a `doom/hello` event is sent, Inngest creates a RUN of this
 * function and calls our app's /api/inngest endpoint to execute it.
 */
export const helloDoomFn = inngest.createFunction(
  { id: "hello-doom", triggers: [helloDoom] },
  async ({ event, step }) => {
    // A step is a unit of work whose result Inngest records. More on why that
    // matters in M1. For now, note that it shows up as its own row in the trace.
    const prophecy = await step.run("consult-the-oracle", () => {
      return `${event.data.name}, the end is nigh 🔮`;
    });

    // The return value becomes the run's output, visible in the Dev Server.
    return { prophecy };
  },
);
