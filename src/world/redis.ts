import { Redis } from "ioredis";

/**
 * Shared world state lives in Redis, NOT in memory.
 *
 * Why: Inngest may run each step in a different request, and on Vercel a
 * different server instance. Anything that must survive between steps (or be
 * read by the UI) needs a real store. Step RESULTS are an exception: Inngest
 * remembers those for you (that's M1's whole point).
 */
const globalForRedis = globalThis as unknown as { redis?: Redis };

export const redis =
  globalForRedis.redis ?? new Redis(process.env.REDIS_URL ?? "redis://localhost:6380");

if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis;

/** Key layout, all under the "doom:" prefix. */
export const keys = {
  inbox: (person: string) => `doom:inbox:${person}`, // list of letters (JSON)
  person: (person: string) => `doom:person:${person}`, // hash: state, generation...
  people: "doom:people", // set of all person ids
  log: "doom:log", // list of timeline entries (JSON), newest first
  mailGodsCalls: "doom:stats:mail-gods-calls", // counter of every delivery attempt
};

export type Letter = {
  letterId: string;
  chainId: string;
  from: string;
  to: string;
  generation: number;
  kind: "curse" | "debunk";
  body: string;
  deliveredAt: string;
};

export async function logLine(text: string) {
  await redis.lpush(keys.log, JSON.stringify({ at: new Date().toISOString(), text }));
  await redis.ltrim(keys.log, 0, 199);
}
