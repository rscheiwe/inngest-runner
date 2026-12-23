import { COUNTDOWN } from "@/src/world/config";
import { keys, logLine, redis } from "@/src/world/redis";
import { isDebunked, setPerson } from "@/src/world/world";
import { inngest } from "../client";
import { curseStarted, hoaxConfirmed, letterForwarded, cancelOnRestart, cancelOnStop } from "../events";
import { chooseApocalypse } from "./choose-apocalypse";

/**
 * M3: the countdown. "Forward within 60s or doom."
 *
 * ── SLEEP ──────────────────────────────────────────────────────────
 * `step.sleep("id", "60s")` doesn't block a thread or hold a request open.
 * The SDK tells Inngest "wake me in 60s" and the HTTP request ENDS. Your app
 * could restart, redeploy or scale to zero. 60s later Inngest calls the
 * function again, replays the saved steps (instantly), and continues after
 * the sleep. Sleeps can be seconds or up to a year.
 *
 * In a homebaked queue this is usually a "scheduled_at" column + a cron that
 * polls the table + a check that the job is still valid when it fires.
 *
 * ── CANCEL ON ──────────────────────────────────────────────────────
 * `cancelOn` lists events that kill this run while it's waiting. Inngest
 * watches for them itself. No code of ours runs to check.
 *
 *   { event: letterForwarded, match: "data.curseId" }
 *     means: cancel me if a letter.forwarded arrives whose data.curseId
 *     equals MY triggering event's data.curseId. So one person forwarding
 *     cancels only THEIR countdown, not everyone's.
 *
 *   { event: hoaxConfirmed, match: "data.chainId" }
 *     one event, matched on chainId, cancels EVERY countdown in the chain (M9).
 *
 * A cancelled run just stops. Steps that already ran stay done (start-clock
 * is not undone). The "doom" step never runs.
 */
export const apocalypseCountdown = inngest.createFunction(
  {
    id: "apocalypse-countdown",
    triggers: [curseStarted],
    cancelOn: [
      { event: letterForwarded, match: "data.curseId" },
      { event: hoaxConfirmed, match: "data.chainId" },
      cancelOnRestart,
      cancelOnStop,
    ],
  },
  async ({ event, step }) => {
    const { curseId, chainId, holder } = event.data;

    await step.run("start-clock", async () => {
      const deadline = new Date(Date.now() + ms(COUNTDOWN)).toISOString();
      await setPerson(holder, { curseId, chainId, deadline });
      await logLine(`⏳ ${holder}'s countdown started (${COUNTDOWN}). Forward or face doom.`);
    });

    // The run pauses HERE. No request is open while it waits.
    await step.sleep("countdown", COUNTDOWN);

    // Only reached if nothing cancelled us during the sleep.

    // M9 race fix: cancelOn only cancels runs that EXIST when the cancel event
    // arrives. A countdown started after hoax.confirmed never sees it. So
    // check the world state when we wake up.
    const debunked = await step.run("check-hoax", () => isDebunked(chainId));
    if (debunked) {
      await step.run("spared", async () => {
        await setPerson(holder, { state: "debunked" });
        await logLine(`🧯 ${holder}'s countdown expired, but the chain was already debunked. Spared.`);
      });
      return { spared: holder };
    }

    // M4: call another FUNCTION and wait for its result. This run pauses
    // (durably, like the sleep) while choose-apocalypse runs as its own
    // linked run, with its own retries. If it fails for good, this line throws.
    const apocalypse = await step.invoke("choose-apocalypse", {
      function: chooseApocalypse,
      data: { holder, chainId },
    });

    await step.run("doom", async () => {
      await setPerson(holder, { state: "doomed", apocalypse: apocalypse.name });
      await redis.lpush(
        keys.inbox(holder),
        JSON.stringify({
          kind: "apocalypse",
          letterId: curseId,
          body: `💀 YOUR APOCALYPSE: ${apocalypse.name}\n${apocalypse.detail}`,
          issuedAt: new Date().toISOString(),
        }),
      );
      await logLine(`💀 ${holder} did not forward in time. Apocalypse: ${apocalypse.name}. ${apocalypse.detail}`);
    });

    return { doomed: holder, apocalypse: apocalypse.name };
  },
);

/** "60s" / "10m" / "1h" → milliseconds (only used for the deadline we display). */
function ms(d: string) {
  const m = /^(\d+)\s*(s|m|h)$/.exec(d);
  if (!m) return 60_000;
  return Number(m[1]) * { s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as "s" | "m" | "h"];
}
