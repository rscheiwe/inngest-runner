import { eventType, staticSchema } from "inngest";

/**
 * Every event in the system, in one place.
 *
 * An event is a named JSON payload: `{ name, data, id?, ts? }`. Events are the
 * ONLY way work starts in Inngest. Functions subscribe to event names
 * (triggers), and sending an event starts every function subscribed to it.
 *
 * `eventType` + `staticSchema<T>()` gives us compile-time types only (no
 * runtime validation). The same object is used for:
 *   - triggers:    createFunction({ triggers: [helloDoom] }, ...)
 *   - sending:     inngest.send(helloDoom.create({ ... }))
 *   - matching:    waitForEvent / cancelOn (later milestones)
 *
 * Naming convention: "<app-prefix>/<noun>.<past-tense-verb>". An event records
 * something that HAPPENED. It isn't a command.
 */

// M0: a throwaway event to prove the whole loop works.
export const helloDoom = eventType("doom/hello", {
  schema: staticSchema<{ name: string }>(),
});

// ── M1 ──────────────────────────────────────────────────────────────

/** Someone pressed "start a new outbreak". */
export const chainStarted = eventType("doom/chain.started", {
  schema: staticSchema<{ chainId: string }>(),
});

/**
 * M12: pressing Restart starts a NEW chain. Every run still working on an OLD
 * chain (sleeping countdowns, letters waiting to retry, an investigation
 * waiting for a fact-checker) should stop, or it keeps writing into the new
 * game. cancelOn with `if` instead of `match`: cancel when the incoming
 * chain.started (async) is for a DIFFERENT chain than the one this run is for.
 */
export const cancelOnRestart = {
  event: chainStarted,
  if: "async.data.chainId != event.data.chainId",
} as const;

/** Someone pressed Stop. The game ends and nothing should keep running. */
export const chainStopped = eventType("doom/chain.stopped", {
  schema: staticSchema<{ chainId: string | null }>(),
});

/**
 * Stop cancels EVERY waiting run, whatever chain it belongs to. With no
 * `match` and no `if`, any chain.stopped event cancels the run.
 */
export const cancelOnStop = { event: chainStopped } as const;

export type LetterSent = {
  letterId: string;
  chainId: string;
  from: string;
  to: string;
  generation: number; // grandma's letter is 0; each forward adds 1
  kind: "curse" | "debunk";
  body: string;
  variant?: string; // M11: which debunk tone this letter used
};

/** A letter was handed to the mail system. deliver-letter picks it up. */
export const letterSent = eventType("doom/letter.sent", {
  schema: staticSchema<LetterSent>(),
});

export type CurseStarted = {
  curseId: string; // one curse = one person holding one copy of the letter
  chainId: string;
  holder: string;
  generation: number;
  isBot: boolean;
};

/** A letter landed in an inbox, and that person's countdown begins (M3). */
export const curseStarted = eventType("doom/curse.started", {
  schema: staticSchema<CurseStarted>(),
});

// ── M3 ──────────────────────────────────────────────────────────────

export type LetterForwarded = {
  curseId: string; // which curse this forward breaks (cancels that countdown)
  chainId: string;
  from: string;
  generation: number; // the forwarder's generation; their recipients get generation + 1
  recipients: string[]; // spread-curse fans these out into new letters (M5)
};

/** Someone forwarded their copy. Cancels THEIR countdown (and in M5, spreads the curse). */
export const letterForwarded = eventType("doom/letter.forwarded", {
  schema: staticSchema<LetterForwarded>(),
});

/** The Bureau proved the letter is a hoax (M9). Cancels EVERY countdown in the chain. */
export const hoaxConfirmed = eventType("doom/hoax.confirmed", {
  schema: staticSchema<{ chainId: string }>(),
});

// ── M8 ──────────────────────────────────────────────────────────────

/**
 * Enough people are cursed that the Bureau takes notice. ALWAYS sent with
 * `id: "outbreak-<chainId>"`: Inngest drops a second event with the same id
 * (within 24h), so the outbreak is declared ONCE even if many batches cross
 * the threshold.
 */
export const outbreakDeclared = eventType("doom/outbreak.declared", {
  schema: staticSchema<{ chainId: string; activeCurses: number; reason: string }>(),
});

// ── M9 ──────────────────────────────────────────────────────────────

/** A Fact-Checker (you, via `npm run send verify`) confirms the letter is a hoax. */
export const hoaxVerified = eventType("doom/hoax.verified", {
  schema: staticSchema<{ chainId: string; factChecker: string }>(),
});

// ── M10 ─────────────────────────────────────────────────────────────

/** declare-all-clear re-arms itself with this when it wakes up too early. */
export const allClearCheck = eventType("doom/all-clear.check", {
  schema: staticSchema<{ chainId: string }>(),
});

// ── M11 ─────────────────────────────────────────────────────────────

/** The Bureau wants one person debunked. prepare-debunk picks the tone (experiment). */
export const debunkRequested = eventType("doom/debunk.requested", {
  schema: staticSchema<{ chainId: string; to: string; factChecker: string }>(),
});

/** Someone read their debunk. A stubborn bot might forward the letter anyway. */
export const debunkRead = eventType("doom/debunk.read", {
  schema: staticSchema<{ chainId: string; holder: string; variant: string; generation: number; isBot: boolean }>(),
});
