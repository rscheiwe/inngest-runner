import { EVERYONE } from "./population";
import { keys, logLine, redis } from "./redis";

export type PersonState = "safe" | "cursed" | "lifted" | "doomed" | "void" | "debunked";

export async function resetWorld() {
  const existing = await redis.keys("doom:*");
  if (existing.length) await redis.del(...existing);
  const pipe = redis.pipeline();
  for (const p of EVERYONE) {
    pipe.sadd(keys.people, p);
    pipe.hset(keys.person(p), { state: "safe" });
  }
  await pipe.exec();
  await logLine("🌍 The world has been reset. Everyone is safe. For now.");
}

/**
 * Is this chain the game being played right now? After Stop there is no
 * current chain, and after Restart it's a different one. cancelOn only kills
 * runs that already exist, so runs that START afterwards (a letter fanned out
 * a moment before Stop) check this and bow out.
 */
export async function isCurrentChain(chainId: string) {
  return (await redis.get("doom:current-chain")) === chainId;
}

export async function setPerson(person: string, fields: Record<string, string | number>) {
  await redis.hset(keys.person(person), fields);
}

/**
 * Atomically record that `person` now holds this chain's curse.
 * Returns false if a DIFFERENT letter of this chain got there first.
 * Two letters racing to the same person can't both get through.
 */
export async function claimHolder(chainId: string, person: string, letterId: string) {
  const key = `doom:holders:${chainId}`;
  // HSETNX only writes if `person` isn't in the hash yet (atomic).
  await redis.hsetnx(key, person, letterId);
  // If the step is retried after the claim, the stored letterId is our own, so it still counts as ours.
  return (await redis.hget(key, person)) === letterId;
}

/** M2: the consolation prize for a letter that was rejected for good. */
export async function issueVoidCertificate(person: string, letterId: string, reason: string) {
  await redis.lpush(
    keys.inbox(person),
    JSON.stringify({
      kind: "void-certificate",
      letterId,
      body: `📜 CURSE VOID CERTIFICATE\nThe Bureau of Forwarded Doom certifies that letter ${letterId} is null and void.\nReason: ${reason}\nYou may go about your day.`,
      issuedAt: new Date().toISOString(),
    }),
  );
  await logLine(`📜 ${person} received a Curse Void Certificate (${reason}).`);
}

/** M9: once the Bureau confirms the hoax, the chain is dead. */
export const debunkedKey = (chainId: string) => `doom:debunked:${chainId}`;
export async function isDebunked(chainId: string) {
  return (await redis.exists(debunkedKey(chainId))) === 1;
}

export async function getPerson(person: string) {
  return redis.hgetall(keys.person(person));
}

/**
 * M12: what the UI shows as the Mail Gods' queue. A letter is "queued" from
 * the moment it's sent until its deliver-letter run starts (check-letter).
 * Inngest holds the real queue; this is a mirror so the UI can draw it.
 */
export const QUEUE_KEY = "doom:queue";
type Queued = { letterId: string; to: string; kind: "curse" | "debunk"; generation: number };
export async function enqueueLetters(letters: Queued[]) {
  if (!letters.length) return;
  const at = new Date().toISOString();
  await redis.hset(QUEUE_KEY, Object.fromEntries(letters.map((l) => [l.letterId, JSON.stringify({ ...l, at })])));
}
/** The run started: the letter is with the Mail Gods now (maybe for several attempts). */
export async function markDelivering(letterId: string, attempt: number) {
  const raw = await redis.hget(QUEUE_KEY, letterId);
  if (!raw) return;
  await redis.hset(QUEUE_KEY, letterId, JSON.stringify({ ...JSON.parse(raw), status: "delivering", attempt: attempt + 1 }));
}
/** M12: a delivery attempt failed; the UI shows "retrying in Ns". */
export async function markRetrying(letterId: string, attempt: number, retryAt: Date, reason: string) {
  const raw = await redis.hget(QUEUE_KEY, letterId);
  if (!raw) return;
  await redis.hset(
    QUEUE_KEY,
    letterId,
    JSON.stringify({ ...JSON.parse(raw), status: "retrying", attempt: attempt + 1, retryAt: retryAt.toISOString(), reason }),
  );
}
export async function dequeueLetter(letterId: string) {
  await redis.hdel(QUEUE_KEY, letterId);
}

/** M12: the Bureau's case file for a chain (stage, trail, fact-checker). */
export const caseKey = (chainId: string) => `doom:case:${chainId}`;
export async function updateCase(chainId: string, fields: Record<string, string>) {
  await redis.hset(caseKey(chainId), fields);
}
