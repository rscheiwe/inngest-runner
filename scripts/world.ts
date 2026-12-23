/**
 * npm run world: print the current state of the world from Redis.
 * It reads Redis directly and doesn't go through Inngest at all. That's the
 * point: Redis is the "real world" our functions act on, and Inngest is the
 * machinery that decides when they act.
 */
import { EVERYONE } from "../src/world/population";
import { keys, redis } from "../src/world/redis";

const rows = [];
for (const p of EVERYONE) {
  const person = await redis.hgetall(keys.person(p));
  const inbox = await redis.llen(keys.inbox(p));
  if (!person.state) continue;
  if (person.state === "safe" && inbox === 0) continue; // hide the boring ones
  const left = person.deadline && person.state === "cursed"
    ? Math.max(0, Math.round((Date.parse(person.deadline) - Date.now()) / 1000))
    : undefined;
  rows.push({
    person: p,
    state: person.state,
    gen: person.generation ?? "",
    "letters in inbox": inbox,
    "countdown": left === undefined ? "" : `${left}s`,
    apocalypse: person.apocalypse ?? "",
  });
}

const stats = {
  "mail-gods calls (delivery attempts)": Number((await redis.get(keys.mailGodsCalls)) ?? 0),
  "check-letter calls": Number((await redis.get("doom:stats:check-letter-calls")) ?? 0),
};

const tally: Record<string, number> = {};
for (const r of rows) tally[r.state] = (tally[r.state] ?? 0) + 1;
const gens = rows.map((r) => Number(r.gen)).filter((g) => !Number.isNaN(g));

console.log("\n🌍 THE WORLD (non-safe people)");
console.table(rows);
console.log("\n🧮 SUMMARY", tally, `| deepest generation: ${gens.length ? Math.max(...gens) : "-"}`);
console.log("\n📊 STATS");
console.table(stats);

const log = (await redis.lrange(keys.log, 0, 14)).map((l) => JSON.parse(l)).reverse();
console.log("\n📜 TIMELINE (latest 15)");
for (const l of log) console.log(`  ${l.at.slice(11, 19)}  ${l.text}`);

redis.disconnect();
