import { BOT_GULLIBILITY, BOT_REPORT_RATE, BRANCHING } from "@/src/world/config";
import { BOTS, GRANDMA, YOU } from "@/src/world/population";
import { logLine } from "@/src/world/redis";
import { setPerson } from "@/src/world/world";
import { inngest } from "../client";
import { curseStarted, hoaxConfirmed, letterForwarded, outbreakDeclared, cancelOnRestart, cancelOnStop } from "../events";
import { redis } from "@/src/world/redis";

/**
 * M5: a bot's brain. When a bot gets cursed, it ponders, then decides.
 *
 * ── CONDITIONAL TRIGGER (`if`) ─────────────────────────────────────
 * `if: "event.data.isBot == true"` is a CEL expression evaluated BY INNGEST
 * before a run is created. When You get cursed, no run of this function is
 * started at all: no execution billed, nothing in the dashboard.
 * Compare: checking `if (!isBot) return` inside the handler still starts
 * (and bills) a run that does nothing.
 *
 * ── RANDOMNESS IN DURABLE FUNCTIONS ────────────────────────────────
 * The handler is REPLAYED from the top on every resume (after the sleep,
 * after each step). `Math.random()` outside a step would give a different
 * answer each replay, so the bot could "decide" twice. So every random
 * choice goes inside step.run, where it is computed once and remembered.
 */
export const simulateRecipient = inngest.createFunction(
  {
    id: "simulate-recipient",
    triggers: [{ event: curseStarted, if: "event.data.isBot == true" }],
    // M9: once the hoax is confirmed, pondering bots stop pondering.
    cancelOn: [{ event: hoaxConfirmed, match: "data.chainId" }, cancelOnRestart, cancelOnStop],
  },
  async ({ event, step }) => {
    const { curseId, chainId, holder, generation } = event.data;

    const plan = await step.run("decide", () => {
      const r = Math.random();
      const choice = r < BOT_GULLIBILITY ? "forward" : r < BOT_GULLIBILITY + BOT_REPORT_RATE ? "report" : "ignore";
      const pool = [...BOTS, YOU].filter((p) => p !== holder && p !== GRANDMA);
      const recipients = pool.sort(() => Math.random() - 0.5).slice(0, BRANCHING);
      return { choice, recipients, thinkSeconds: 5 + Math.floor(Math.random() * 36) };
    });

    // A real person doesn't react instantly. Durable sleep, same as M3.
    await step.sleep("ponder", `${plan.thinkSeconds}s`);

    if (plan.choice === "forward") {
      await step.run("panic", async () => {
        await setPerson(holder, { state: "lifted" });
        await logLine(`😰 ${holder} panicked after ${plan.thinkSeconds}s and hit Forward.`);
      });
      // This one event cancels the bot's own countdown AND triggers spread-curse.
      await step.sendEvent(
        "forward",
        letterForwarded.create({ curseId, chainId, from: holder, generation, recipients: plan.recipients }),
      );
    } else if (plan.choice === "report") {
      // M9: a report asks the Bureau to investigate. No event id on purpose:
      // many bots can report the same chain, and investigate-outbreak's
      // idempotency (not event dedup) is what keeps it to ONE investigation.
      const exposed = await step.run("report", async () => {
        await logLine(`🕵️ ${holder} reported the letter to the Bureau.`);
        return redis.hlen(`doom:ledger:${chainId}`);
      });
      await step.sendEvent(
        "report-to-bureau",
        outbreakDeclared.create({ chainId, activeCurses: exposed, reason: `reported by ${holder}` }),
      );
    } else {
      await step.run("ignore", () => logLine(`🙄 ${holder} ignored the letter. Bold.`));
    }

    return plan;
  },
);
