import { serve } from "inngest/next";
import { inngest } from "@/src/inngest/client";
import { functions } from "@/src/inngest";

/**
 * THE most important file for understanding Inngest.
 *
 * Inngest never runs your code itself. It CALLS this endpoint over HTTP:
 *
 *   GET  /api/inngest  → health and introspection (open it in a browser)
 *   PUT  /api/inngest  → "sync": the app tells Inngest which functions it has,
 *                        their triggers, and their config
 *   POST /api/inngest  → "execute": Inngest says "run function X for event Y;
 *                        here are the results of the steps already done".
 *                        The SDK replays the handler, skips completed steps
 *                        using those saved results, and runs what's next.
 *
 * Two execution models (SDK v4):
 *
 *   1. Classic: one HTTP request per step. Run a step, return its result to
 *      Inngest, and Inngest calls back for the next one. Every step is a full
 *      round trip.
 *   2. Checkpointing (DEFAULT in v4): within one request, the SDK keeps running
 *      steps back-to-back and sends "checkpoint" messages to Inngest as each
 *      finishes. It falls back to the classic model when it has to hand control
 *      back: a retry after failure, parallel steps, or (we'll see in M3) a
 *      sleep or wait.
 *
 * Either way, Inngest holds the state, not your process. That's why a workflow
 * can sleep for days on serverless: nothing has to stay alive between requests.
 * (Opt out with `checkpointing: false` on the client or on one function.)
 */
export const { GET, POST, PUT } = serve({ client: inngest, functions });
