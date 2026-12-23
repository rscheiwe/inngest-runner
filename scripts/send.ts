/**
 * npm run send <scenario> [--wait]
 *
 * Fires events at Inngest from outside the app, the way a webhook, another
 * service, or a cron job in our real apps would. `inngest.send()` POSTs the
 * event to Inngest's event API. With INNGEST_DEV=1 that's the local Dev Server.
 * Inngest then starts every function that has the event as a trigger.
 *
 * --wait polls the Dev Server's REST API until every run started by these
 * events has finished (Completed / Failed / Cancelled), then prints a summary.
 */
export {};

process.env.INNGEST_DEV ??= "1";

const { inngest } = await import("../src/inngest/client");
const { helloDoom, chainStarted, letterSent, letterForwarded, outbreakDeclared, hoaxVerified } = await import("../src/inngest/events");
const { redis, keys } = await import("../src/world/redis");

const chainId = () => `chain-${Date.now().toString(36)}`;

const tenLetters = (chainId: string) =>
  Array.from({ length: 10 }, (_, i) => ({
    letterId: `${chainId}-${i}`,
    chainId,
    from: "grandma",
    to: `victim-${i}`,
    generation: 0,
    kind: "curse" as const,
    body: "FORWARD THIS OR ELSE",
  }));

/** Clear the victims' inboxes and the counters so each experiment starts at zero. */
async function clearExperiment() {
  const victims = Array.from({ length: 10 }, (_, i) => keys.inbox(`victim-${i}`));
  await redis.del(keys.mailGodsCalls, "doom:stats:check-letter-calls", "doom:receipts", ...victims);
}

async function experimentReport() {
  const inboxes = await Promise.all(
    Array.from({ length: 10 }, (_, i) => redis.llen(keys.inbox(`victim-${i}`))),
  );
  console.log("\n📊 EXPERIMENT RESULTS");
  console.table({
    "letters delivered (should be 10)": inboxes.reduce((a, b) => a + b, 0),
    "letters per inbox": inboxes.join(" "),
    "delivery attempts (mail-gods calls)": Number((await redis.get(keys.mailGodsCalls)) ?? 0),
    "check-letter calls": Number((await redis.get("doom:stats:check-letter-calls")) ?? 0),
    "receipts filed": await redis.scard("doom:receipts"),
  });
}

/** M2: show what landed in an inbox (letters and certificates). */
const showInbox = (person: string) => async () => {
  // onFailure is a SEPARATE run (triggered by inngest/function.failed), so it
  // may still be running when the main run reports Failed. Give it up to 15s.
  for (let i = 0; i < 15; i++) {
    const raw = await redis.lrange(keys.inbox(person), 0, -1);
    if (raw.some((j) => j.includes("void-certificate"))) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  const items = (await redis.lrange(keys.inbox(person), 0, -1)).map((j) => JSON.parse(j));
  console.log(`\n📬 ${person}'s inbox (${items.length} item(s)):`);
  for (const it of items.reverse()) console.log(`\n— ${it.kind}: ${it.letterId}\n${it.body}`);
};

type Scenario = { send: () => Promise<{ ids: string[] }>; before?: () => Promise<void>; after?: () => Promise<void> };

const scenarios: Record<string, Scenario> = {
  // M0
  hello: { send: () => inngest.send(helloDoom.create({ name: process.argv[3] ?? "Kevin" })) },

  // M1: Grandma starts an outbreak (resets the world first)
  chain: { send: () => inngest.send(chainStarted.create({ chainId: chainId() })) },

  // M1: 10 letters through the real, stepped deliver-letter
  "ten-letters": {
    before: clearExperiment,
    send: () => inngest.send(tenLetters(chainId()).map((d) => letterSent.create(d))),
    after: experimentReport,
  },

  // M1 "break it": the same 10 letters, but everything crammed into ONE step
  "one-big-step": {
    before: clearExperiment,
    send: () =>
      inngest.send(tenLetters(chainId()).map((data) => ({ name: "doom/letter.sent.one-big-step", data }))),
    after: experimentReport,
  },
};

// M2: a letter past MAX_GENERATION → NonRetriableError → void certificate
scenarios.diluted = {
  before: async () => void (await redis.del(keys.inbox("victim-0"))),
  send: () => {
    const id = chainId();
    return inngest.send(
      letterSent.create({ ...tenLetters(id)[0], letterId: `${id}-diluted`, generation: 99 }),
    );
  },
  after: showInbox("victim-0"),
};

// M2: two different letters of the SAME chain to the same person → one wins, one is "Already doomed"
scenarios.duplicate = {
  before: async () => void (await redis.del(keys.inbox("victim-1"))),
  send: () => {
    const id = chainId();
    const base = tenLetters(id)[1];
    return inngest.send([
      letterSent.create({ ...base, letterId: `${id}-first`, from: "grandma" }),
      letterSent.create({ ...base, letterId: `${id}-second`, from: "aunt-linda" }),
    ]);
  },
  after: showInbox("victim-1"),
};

// M3: You forward your copy. Cancels YOUR countdown. M5: spread-curse sends it to 5 friends.
scenarios.forward = {
  send: async () => {
    const you = await redis.hgetall(keys.person("you"));
    if (!you.curseId) {
      console.log("You aren't holding a curse yet. Run `npm run send chain` first and wait for the letter.");
      process.exit(1);
    }
    // Record that you pressed Forward (the M7 UI button will do the same), then
    // announce it. The EVENT is what cancels the countdown; no code of ours does.
    await redis.hset(keys.person("you"), { state: "lifted" });
    return inngest.send(
      letterForwarded.create({
        curseId: you.curseId,
        chainId: you.chainId,
        from: "you",
        generation: Number(you.generation ?? 0),
        recipients: ["aunt-linda", "uncle-bob", "cousin-greg", "pastor-dave", "your-old-boss"],
      }),
    );
  },
};

// M6: a burst of 20 letters: 15 to different inboxes + 5 to ONE popular inbox.
// Each letter gets its own chain, so "Already doomed" doesn't reject the popular ones.
const burstStartedAt = { t: 0 };
scenarios.burst = {
  before: async () => {
    const old = await redis.keys("doom:stats:*");
    const inboxes = await redis.keys("doom:inbox:victim-*");
    if (old.length + inboxes.length) await redis.del(...old, ...inboxes);
    burstStartedAt.t = Date.now();
  },
  send: () => {
    const base = Date.now().toString(36);
    const to = [...Array.from({ length: 15 }, (_, i) => `victim-${i}`), ...Array(5).fill("victim-popular")];
    return inngest.send(
      to.map((who, i) =>
        letterSent.create({
          letterId: `burst-${base}-${i}`,
          chainId: `burst-${base}-${i}`,
          from: "grandma",
          to: who,
          generation: 0,
          kind: "curse",
          body: "FORWARD THIS OR ELSE",
        }),
      ),
    );
  },
  after: async () => {
    const { meter, MAIL_GODS_RATE_LIMIT } = await import("../src/world/mail-gods");
    const windows = (await redis.smembers(meter.windows)).map(Number).sort();
    const perWindow = await Promise.all(windows.map(async (w) => Number(await redis.get(meter.window(w)))));
    console.log("\n📊 BURST RESULTS (20 letters)");
    console.table({
      "total time": `${Math.round((Date.now() - burstStartedAt.t) / 1000)}s`,
      "most deliveries in progress at once (limit 3)": Number(await redis.zscore(meter.maxInflight, "*all*")),
      "most at once to victim-popular (limit 1)": Number(await redis.zscore(meter.maxInflight, "victim-popular")),
      "Mail Gods calls per 10s window": perWindow.join(" "),
      [`429s (Mail Gods allow ${MAIL_GODS_RATE_LIMIT}/10s)`]: Number((await redis.get(meter.rateLimited)) ?? 0),
      // Count only curse letters (inboxes also hold apocalypses and certificates).
      "curse letters delivered (should be ≤ 20, no dupes)": (await Promise.all(
        [...Array.from({ length: 15 }, (_, i) => `victim-${i}`), "victim-popular"].map(async (p) =>
          (await redis.lrange(keys.inbox(p), 0, -1)).filter((j) => JSON.parse(j).kind === "curse").length,
        ),
      )).reduce((a, b) => a + b, 0),
    });
  },
};

// M7: 30 curse letters queue up, THEN 1 debunk. Where does the debunk start?
const debunkSentAt = { t: 0 };
scenarios["debunk-test"] = {
  before: async () => {
    const old = [...(await redis.keys("doom:stats:*")), ...(await redis.keys("doom:inbox:queue-*"))];
    if (old.length) await redis.del(...old);
  },
  send: async () => {
    const base = Date.now().toString(36);
    const curses = Array.from({ length: 30 }, (_, i) =>
      letterSent.create({
        letterId: `q-${base}-${i}`, chainId: `q-${base}-${i}`, from: "grandma", to: `queue-${i}`,
        generation: 0, kind: "curse", body: "FORWARD THIS OR ELSE",
      }),
    );
    const first = await inngest.send(curses);
    console.log("sent 30 curse letters. Waiting 3s so they're queued...");
    await new Promise((r) => setTimeout(r, 3000));
    debunkSentAt.t = Date.now();
    const debunk = await inngest.send(
      letterSent.create({
        letterId: `q-${base}-debunk`, chainId: `q-${base}-debunk`, from: "the-bureau", to: "queue-debunk",
        generation: 0, kind: "debunk", body: "🧯 It's a hoax. Nothing happens if you don't forward it.",
      }),
    );
    return { ids: [...first.ids, ...debunk.ids] };
  },
  after: async () => {
    const order = await redis.lrange("doom:stats:start-order", 0, -1);
    const pos = order.findIndex((o) => o.startsWith("debunk:"));
    console.log("\n📊 START ORDER (31 runs)");
    console.log(order.map((o, i) => (o.startsWith("debunk") ? `[${i + 1}:🧯DEBUNK]` : `${i + 1}`)).join(" "));
    console.log(`\nThe debunk was sent LAST (31st) and started #${pos + 1}.`);
  },
};

// M9: the current chain, found via You (start-chain always sends to You first).
async function currentChain() {
  const chainId = await redis.hget(keys.person("you"), "chainId");
  if (!chainId) {
    console.log("No chain yet. Run `npm run send chain` and wait for the letter.");
    process.exit(1);
  }
  return chainId;
}

// M9: You report the letter. Run it 3 times: still ONE investigation (idempotency).
scenarios.report = {
  send: async () => {
    const chainId = await currentChain();
    return inngest.send(
      outbreakDeclared.create({
        chainId,
        activeCurses: await redis.hlen(`doom:ledger:${chainId}`),
        reason: "reported by you",
      }),
    );
  },
};

// M9: You are the Fact-Checker. Wakes the investigation's waitForEvent.
scenarios.verify = {
  send: async () => inngest.send(hoaxVerified.create({ chainId: await currentChain(), factChecker: "you (Fact-Checker)" })),
};

// M10: the payoff. Delete ONE email, but only once the Bureau declares all-clear.
scenarios.delete = {
  send: async () => {
    const chainId = await currentChain();
    const report = await redis.get(`doom:allclear:${chainId}`);
    if (!report) {
      console.log("🔒 Delete is locked. The Bureau hasn't declared all-clear for this chain yet.");
      process.exit(1);
    }
    const inbox = keys.inbox("you");
    const letters = (await redis.lrange(inbox, 0, -1)).filter((j) => JSON.parse(j).from === "grandma");
    for (const l of letters) await redis.lrem(inbox, 1, l);
    await redis.hset(keys.person("you"), { state: "safe" });
    const { logLine } = await import("../src/world/redis");
    await logLine("🗑️ You deleted one email.");
    await logLine("💌 Grandma: \"did u get my email? love you 💛\"");
    console.log(`${report}\n\n🗑️ Deleted ${letters.length} email(s) from Grandma. 💌 "did u get my email? love you 💛"`);
    return { ids: [] };
  },
};

const name = process.argv[2];
const wait = process.argv.includes("--wait");
const scenario = name ? scenarios[name] : undefined;
if (!scenario) {
  console.log(`usage: npm run send <scenario> [--wait]\nscenarios: ${Object.keys(scenarios).join(", ")}`);
  process.exit(1);
}

await scenario.before?.();
const { ids } = await scenario.send();
console.log(`sent "${name}": ${ids.length} event(s)`);
console.log("watch it at http://localhost:8288/runs");

if (wait) {
  console.log("waiting for all runs to finish...");
  const terminal = ["Completed", "Failed", "Cancelled"];
  const statuses = new Map<string, string>();
  for (;;) {
    for (const id of ids) {
      const res = await fetch(`http://localhost:8288/v1/events/${id}/runs`).then((r) => r.json());
      for (const run of res.data ?? []) statuses.set(run.run_id, run.status);
    }
    const all = [...statuses.values()];
    if (all.length >= ids.length && all.every((s) => terminal.includes(s))) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  const tally: Record<string, number> = {};
  for (const s of statuses.values()) tally[s] = (tally[s] ?? 0) + 1;
  console.log("runs:", tally);
  await scenario.after?.();
}

redis.disconnect();
