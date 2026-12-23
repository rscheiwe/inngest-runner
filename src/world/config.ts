/** Tuning knobs (PRD §3). Env vars override for experiments. */
export const MAX_GENERATION = Number(process.env.MAX_GENERATION ?? 6);

/** How long you have to forward before doom. Any Inngest duration string: "60s", "10m", "1h". */
export const COUNTDOWN = process.env.COUNTDOWN ?? "60s";

/** Friends per forward. */
export const BRANCHING = Number(process.env.BRANCHING ?? 5);

/** M5: chance a bot forwards the letter. The rest mostly ignore it, and a few report it. */
export const BOT_GULLIBILITY = Number(process.env.BOT_GULLIBILITY ?? 0.6);
export const BOT_REPORT_RATE = Number(process.env.BOT_REPORT_RATE ?? 0.1);

/** M8: active curses in one chain before the Bureau declares an outbreak. */
export const OUTBREAK_THRESHOLD = Number(process.env.OUTBREAK_THRESHOLD ?? 10);

/** M8 break-it: BATCH_SIZE=1 shows the one-write-per-event baseline. Free plan max is 5. */
export const BATCH_SIZE = Number(process.env.BATCH_SIZE ?? 5);

/** M9: how long the investigation waits for a human Fact-Checker before escalating. */
export const FACT_CHECK_TIMEOUT = process.env.FACT_CHECK_TIMEOUT ?? "5m";

/** M10: quiet time (no curses, no forwards) before the Bureau declares all-clear. */
export const ALL_CLEAR_QUIET = (process.env.ALL_CLEAR_QUIET ?? "30s") as `${number}s`;
// M11: how long the scorer watches for a forward after a debunk.
export const SCORE_WINDOW = (process.env.SCORE_WINDOW ?? "2m") as `${number}m` | `${number}s`;
// M11: chance a bot forwards anyway after reading each debunk tone.
export const STUBBORNNESS: Record<string, number> = {
  "gentle-grandma": Number(process.env.STUBBORN_GENTLE ?? 0.15),
  "snopes-citation": Number(process.env.STUBBORN_SNOPES ?? 0.45),
};
