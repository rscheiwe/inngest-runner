import { FACT_CHECK_TIMEOUT } from "@/src/world/config";
import { logLine, redis } from "@/src/world/redis";
import { debunkedKey, updateCase } from "@/src/world/world";
import { inngest } from "../client";
import { debunkRequested, hoaxConfirmed, hoaxVerified, outbreakDeclared, cancelOnRestart, cancelOnStop } from "../events";
import { tracePatientZero } from "./trace-patient-zero";

/**
 * M9: the Bureau investigates.
 *
 * ── IDEMPOTENCY ────────────────────────────────────────────────────
 * `idempotency: "event.data.chainId"` → at most ONE run per chainId per 24h.
 * Every later outbreak.declared for the same chain (bot reports, your
 * reports) is accepted but starts no run.
 *
 * Compare with M8's event id:
 *   event id      → dedup at INGEST: identical declarations are dropped
 *                   before any function sees them. Needs every sender to
 *                   agree on the id.
 *   idempotency   → dedup at RUN: different events (an auto-declaration AND
 *                   3 reports, each with its own id) still give one run of
 *                   THIS function. Other functions on the event still run.
 *
 * ── WAIT FOR EVENT ─────────────────────────────────────────────────
 * step.waitForEvent pauses the run (durably, no request held open) until a
 * matching event arrives or the timeout passes. This is how a workflow
 * waits for a HUMAN, or for a webhook/callback from another system.
 *   match: "data.chainId" → only a hoax.verified for THIS chain wakes it.
 *   returns the event, or null on timeout.
 * Gotcha: it only sees events sent AFTER the wait starts. A Verify sent
 * before the run reaches this step is missed.
 */
export const investigateOutbreak = inngest.createFunction(
  {
    id: "investigate-outbreak",
    triggers: [outbreakDeclared],
    cancelOn: [cancelOnRestart, cancelOnStop],
    // Break-it switch: IDEMPOTENCY=off → every report opens a new investigation.
    idempotency: process.env.IDEMPOTENCY === "off" ? undefined : "event.data.chainId",
  },
  async ({ event, step }) => {
    const { chainId, reason } = event.data;

    const suspect = await step.run("open-case", async () => {
      // Start the trace from the deepest-generation person in the ledger (M8).
      const ledger = await redis.hgetall(`doom:ledger:${chainId}`);
      const [deepest] = Object.entries(ledger).sort((a, b) => JSON.parse(b[1]).gen - JSON.parse(a[1]).gen);
      await logLine(`🏛️ The Bureau opened case ${chainId} (${reason}). Investigating...`);
      await updateCase(chainId, { stage: "investigating", reason });
      return deepest?.[0] ?? "you";
    });

    // M4 again: call another function and wait for its answer.
    const { trail } = await step.invoke("trace-patient-zero", {
      function: tracePatientZero,
      data: { chainId, from: suspect },
    });

    await step.run("request-fact-check", async () => {
      await updateCase(chainId, { stage: "awaiting-fact-check", trail: JSON.stringify(trail) });
      await logLine(`☎️ The Bureau is waiting for a Fact-Checker. Press Verify (or: npm run send verify). Timeout ${FACT_CHECK_TIMEOUT}.`);
    });

    // The run pauses HERE until someone verifies, up to FACT_CHECK_TIMEOUT.
    const verdict = await step.waitForEvent("fact-check", {
      event: hoaxVerified,
      match: "data.chainId",
      timeout: FACT_CHECK_TIMEOUT,
    });

    const factChecker = verdict?.data.factChecker ?? "your nephew who works in IT";
    await step.run("record-hoax", async () => {
      if (!verdict) await logLine(`⏰ No Fact-Checker answered. Escalated: asked ${factChecker}. He says it's fake.`);
      await redis.set(debunkedKey(chainId), factChecker);
      await updateCase(chainId, { stage: "hoax-confirmed", factChecker });
      await logLine(`✅ HOAX CONFIRMED by ${factChecker}. All countdowns in this chain are cancelled.`);
    });

    // ONE event, matched by every apocalypse-countdown (and pondering bot) in
    // the chain through cancelOn "data.chainId" → they all cancel at once.
    await step.sendEvent("confirm-hoax", hoaxConfirmed.create({ chainId }));

    // Fan-out (M5): one debunk request per exposed person. M11's
    // prepare-debunk picks a tone for each (the experiment) and sends the
    // letter, kind "debunk", so M7's priority puts it ahead of queued curses.
    const affected = await step.run("list-affected", () => redis.hkeys(`doom:ledger:${chainId}`));
    if (affected.length) {
      await step.sendEvent(
        "request-debunks",
        affected.map((to) => debunkRequested.create({ chainId, to, factChecker })),
      );
    }

    return { trail, factChecker, timedOut: !verdict, debunksSent: affected.length };
  },
);
