/**
 * M12: GET /api/state. One snapshot of the whole world, polled by the page
 * while the demo is visible. It only reads Redis. It never talks to Inngest: the UI shows
 * the EFFECTS of the functions, and the Inngest dashboard shows the runs.
 */
import { BOTS, EVERYONE, GRANDMA, YOU } from "@/src/world/population";
import { keys, redis } from "@/src/world/redis";
import { caseKey, QUEUE_KEY } from "@/src/world/world";
import { ALL_CLEAR_QUIET, COUNTDOWN, OUTBREAK_THRESHOLD } from "@/src/world/config";


export async function GET() {
  const chainId = (await redis.get("doom:current-chain")) ?? (await redis.hget(keys.person(YOU), "chainId"));

  const pipe = redis.pipeline();
  for (const p of EVERYONE) pipe.hgetall(keys.person(p));
  pipe.lrange(keys.inbox(YOU), 0, -1);
  pipe.lrange(keys.log, 0, 79);
  pipe.hgetall(QUEUE_KEY);
  pipe.hgetall("doom:eval:gentle-grandma");
  pipe.hgetall("doom:eval:snopes-citation");
  const res = (await pipe.exec())!.map(([, v]) => v);

  const people = EVERYONE.map((id, i) => {
    const p = (res[i] ?? {}) as Record<string, string>;
    return {
      id,
      kind: id === YOU ? "you" : id === GRANDMA ? "grandma" : "bot",
      state: p.state ?? "safe",
      generation: p.generation === undefined ? null : Number(p.generation),
      deadline: p.state === "cursed" ? p.deadline ?? null : null,
      apocalypse: p.apocalypse ?? null,
      from: p.from ?? null,
    };
  });
  let i = EVERYONE.length;
  const inbox = (res[i++] as string[]).map((j) => JSON.parse(j)).reverse();
  const timeline = (res[i++] as string[]).map((j) => JSON.parse(j));
  const queue = Object.values(res[i++] as Record<string, string>)
    .map((j) => JSON.parse(j))
    .filter((l) => !chainId || l.letterId.startsWith(`${chainId}-`)) // a restart's leftovers aren't this game's
    .sort((a, b) => (a.at < b.at ? -1 : 1));
  const evals = {
    "gentle-grandma": numbers(res[i++] as Record<string, string>),
    "snopes-citation": numbers(res[i++] as Record<string, string>),
  };

  let bureau = null;
  if (chainId) {
    const [caseFile, ledgerSize, debunkedBy, allClear] = await Promise.all([
      redis.hgetall(caseKey(chainId)),
      redis.hlen(`doom:ledger:${chainId}`),
      redis.get(`doom:debunked:${chainId}`),
      redis.get(`doom:allclear:${chainId}`),
    ]);
    bureau = {
      stage: allClear ? "all-clear" : (caseFile.stage ?? (ledgerSize ? "monitoring" : "quiet")),
      reason: caseFile.reason ?? null,
      trail: caseFile.trail ? (JSON.parse(caseFile.trail) as string[]) : null,
      factChecker: debunkedBy,
      exposures: ledgerSize,
      threshold: OUTBREAK_THRESHOLD,
      allClear,
    };
  }

  const you = people[0];
  return Response.json({
    now: new Date().toISOString(),
    config: { countdownMs: toMs(COUNTDOWN), allClearQuiet: ALL_CLEAR_QUIET },
    chainId,
    you: { ...you, deleted: !!(res[0] as Record<string, string>)?.deleted },
    inbox,
    people,
    bots: BOTS.length,
    queue,
    bureau,
    evals,
    timeline,
  });
}

function numbers(h: Record<string, string>) {
  return { sent: Number(h.sent ?? 0), stopped: Number(h.stopped ?? 0), forwarded: Number(h.forwarded ?? 0) };
}

function toMs(d: string) {
  const m = /^(\d+)\s*(s|m|h)$/.exec(d);
  return m ? Number(m[1]) * { s: 1_000, m: 60_000, h: 3_600_000 }[m[2] as "s" | "m" | "h"] : 60_000;
}
