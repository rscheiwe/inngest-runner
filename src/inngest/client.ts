import { Inngest } from "inngest";
import { scoreMiddleware } from "inngest/experimental";

/**
 * The Inngest client. One per app.
 *
 * - `id` names this app. The Dev Server and Inngest Cloud group all of our
 *   functions under it.
 * - You use this client to (a) define functions (`inngest.createFunction`)
 *   and (b) send events (`inngest.send`).
 * - Whether it talks to the local Dev Server or to Inngest Cloud is decided
 *   by env vars, not code: `INNGEST_DEV=1` means the Dev Server; otherwise
 *   the SDK uses `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for Cloud.
 */
/*
 * M11: `scoreMiddleware()` adds `step.score()` to every handler. It's
 * experimental, so it's opt-in through middleware instead of being built in.
 */
export const inngest = new Inngest({ id: "bureau-of-forwarded-doom", middleware: [scoreMiddleware()] });
