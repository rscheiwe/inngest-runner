import { ALL_CLEAR_QUIET } from "@/src/world/config";
import { EVERYONE } from "@/src/world/population";
import { keys, logLine, redis } from "@/src/world/redis";
import { isCurrentChain } from "@/src/world/world";
import { inngest } from "../client";
import { allClearCheck, curseStarted, hoaxConfirmed, letterForwarded } from "../events";

/**
 * M10: "is it over?"
 *
 * ── DEBOUNCE ───────────────────────────────────────────────────────
 * debounce: { key: "event.data.chainId", period: "30s" }
 *
 *   event ─ 30s timer starts
 *   event ─ timer RESETS to 30s (the earlier event is replaced)
 *   event ─ timer RESETS again
 *   ...30s of silence...
 *   → ONE run, with the LATEST event.
 *
 * One timer per key, so every chain has its own "is it over?" clock.
 * `timeout: "10m"` caps it: even if the chain never goes quiet, the
 * function runs at most 10 minutes after the first event.
 *
 * Every sign of life resets the clock: a new curse, a forward, the hoax
 * confirmation. Debounce applies across ALL of the function's triggers.
 *
 * Compare (they all "reduce runs"):
 *   throttle (M6) → spread runs out over time; every event still runs
 *   batch (M8)    → one run with ALL the events
 *   debounce      → one run with the LAST event, after things calm down
 *
 * Quiet isn't the same as over: a countdown can still be ticking. So if
 * anyone is still cursed, the function re-arms itself by sending
 * all-clear.check, which goes through the same debounce.
 */
export const declareAllClear = inngest.createFunction(
  {
    id: "declare-all-clear",
    triggers: [curseStarted, letterForwarded, hoaxConfirmed, allClearCheck],
    // Break-it switch: ALL_CLEAR_DEBOUNCE=off → runs on every single event.
    debounce:
      process.env.ALL_CLEAR_DEBOUNCE === "off"
        ? undefined
        : { key: "event.data.chainId", period: ALL_CLEAR_QUIET, timeout: "10m" },
  },
  async ({ event, step }) => {
    const { chainId } = event.data;
    const debounced = process.env.ALL_CLEAR_DEBOUNCE !== "off";

    // Stop/Restart: the debounce timer outlives the game. Don't declare
    // all-clear for a chain nobody is playing anymore.
    if (!(await step.run("still-playing", () => isCurrentChain(chainId)))) return { skipped: "chain no longer current" };

    const survey = await step.run("survey-the-damage", async () => {
      type Row = { p: string; chainId?: string; state?: string; apocalypse?: string; generation?: string };
      const people: Row[] = await Promise.all(
        EVERYONE.map(async (p) => ({ ...(await redis.hgetall(keys.person(p))), p })),
      );
      const inChain = people.filter((x) => x.chainId === chainId);
      const hoaxConfirmed = (await redis.exists(`doom:debunked:${chainId}`)) === 1;
      // Once the hoax is confirmed, every countdown in the chain was cancelled
      // (or will be spared on waking, M9). Someone still "cursed" just never got
      // a debunk letter, e.g. cursed after the debunk list was built. Spare them.
      if (hoaxConfirmed) {
        for (const x of inChain.filter((x) => x.state === "cursed")) {
          await redis.hset(keys.person(x.p), { state: "debunked" });
          await logLine(`🧯 ${x.p} was still cursed after the hoax was confirmed. The Bureau spares them anyway.`);
          x.state = "debunked";
        }
      }
      return {
        stillCursed: inChain.filter((x) => x.state === "cursed").map((x) => x.p),
        doomed: inChain.filter((x) => x.state === "doomed").map((x) => ({ who: x.p, apocalypse: x.apocalypse })),
        averted: inChain.filter((x) => x.state === "lifted" || x.state === "debunked").length,
        generations: Math.max(0, ...inChain.map((x) => Number(x.generation ?? 0))) + 1,
        hoaxConfirmed,
        trigger: event.name,
      };
    });

    if (survey.stillCursed.length && debounced) {
      await step.run("not-yet", () =>
        logLine(`🤫 Quiet... but ${survey.stillCursed.length} countdown(s) still ticking. Checking again in ${ALL_CLEAR_QUIET}.`),
      );
      await step.sendEvent("check-again", allClearCheck.create({ chainId }));
      return { allClear: false, stillCursed: survey.stillCursed };
    }

    const report = await step.run("write-post-mortem", async () => {
      const suffered = survey.doomed.map((d) => d.apocalypse).filter(Boolean);
      const text =
        `📰 POST-MORTEM: 1 Grandma, ${survey.generations} generation(s), ` +
        `${survey.averted} apocalypse(s) averted, ${survey.doomed.length} suffered` +
        (suffered.length ? ` (${[...new Set(suffered)].join(", ")})` : "") +
        `. ${survey.hoaxConfirmed ? "Hoax confirmed by the Bureau." : "The chain fizzled out on its own."}`;

      if (debounced) {
        // SET NX: belt and braces, so a stray late event can't publish a second one.
        const first = await redis.set(`doom:allclear:${chainId}`, text, "NX");
        if (!first) return null;
        await logLine(`🕊️ ALL CLEAR. ${ALL_CLEAR_QUIET} of silence. The Bureau stands down.`);
        await logLine(text);
        await logLine(`🔓 Your Delete button is unlocked. Run: npm run send delete`);
      } else {
        const n = await redis.incr("doom:stats:premature-post-mortems");
        await logLine(`📝 Premature post-mortem #${n} (triggered by ${survey.trigger}): ${text}`);
      }
      return text;
    });

    return { allClear: true, report };
  },
);
