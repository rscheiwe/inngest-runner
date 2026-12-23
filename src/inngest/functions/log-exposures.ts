import { BATCH_SIZE, OUTBREAK_THRESHOLD } from "@/src/world/config";
import { logLine, redis } from "@/src/world/redis";
import { inngest } from "../client";
import { curseStarted, outbreakDeclared } from "../events";

/**
 * M8: the Bureau's exposure ledger.
 *
 * ── BATCHING ───────────────────────────────────────────────────────
 * Normally 1 event = 1 run. With batchEvents, Inngest COLLECTS events and
 * starts ONE run with all of them in `events[]`. The run starts when either:
 *   - maxSize events have arrived, or
 *   - `timeout` has passed since the first one
 * whichever comes first. So batches are often partial (1–5, not always 5).
 *
 * `key: "event.data.chainId"` → a separate batch per chain, so one run never
 * mixes two outbreaks.
 *
 * Why: 5 exposures → 1 run, 1 Redis round-trip. Fewer executions billed,
 * fewer writes. Same idea as bulk INSERT instead of 5 single INSERTs.
 *
 * Restrictions: a batched function can't also have cancelOn, priority,
 * debounce, idempotency or rate limits. Those decide things PER EVENT, and a
 * batch run belongs to many events. That's why this is its own function
 * instead of part of deliver-letter.
 *
 * Note: the handler gets `events` (array). `event` is just events[0].
 */
export const logExposures = inngest.createFunction(
  {
    id: "log-exposures",
    triggers: [curseStarted],
    batchEvents: { maxSize: BATCH_SIZE, timeout: "5s", key: "event.data.chainId" },
  },
  async ({ events, step }) => {
    const chainId = events[0].data.chainId;

    const { activeCurses } = await step.run("write-ledger", async () => {
      // ONE pipeline = one round-trip to Redis, no matter how many events.
      const pipe = redis.pipeline();
      for (const e of events) {
        pipe.hset(`doom:ledger:${chainId}`, e.data.holder, JSON.stringify({ gen: e.data.generation, at: e.ts }));
      }
      pipe.incr("doom:stats:ledger-writes"); // counts round-trips, not events
      pipe.incrby("doom:stats:exposures", events.length);
      pipe.hlen(`doom:ledger:${chainId}`);
      const res = await pipe.exec();
      const activeCurses = Number(res?.at(-1)?.[1] ?? 0);
      await logLine(`🗂️ Bureau ledger: ${events.length} exposure(s) filed in one write. ${activeCurses} known so far.`);
      return { activeCurses };
    });

    if (activeCurses >= OUTBREAK_THRESHOLD) {
      // Several batches will cross the threshold. The event id makes all but
      // the first a no-op: Inngest ignores a repeated id.
      await step.sendEvent(
        "declare-outbreak",
        outbreakDeclared.create(
          { chainId, activeCurses, reason: `${activeCurses} people exposed (threshold ${OUTBREAK_THRESHOLD})` },
          { id: `outbreak-${chainId}` },
        ),
      );
    }

    return { batchSize: events.length, activeCurses };
  },
);
