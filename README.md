# The Bureau of Forwarded Doom

> *"FORWARD THIS TO 5 FRIENDS WITHIN 60 SECONDS OR THE APOCALYPSE BEGINS 🙏🙏🙏"*
> — Grandma, patient zero

**The simple thing:** delete one email.
**The most complicated way that works:** a chain-letter outbreak, an exponential spread, a rate-limited mail server, a federal investigation, a human fact-checker, an A/B-tested debunk campaign, and a debounced all-clear. All of it is durable workflows on [Inngest](https://www.inngest.com), and it uses all 12 primitives.

This is an entry for Inngest's [12 Days of \[weird\] Workflows](https://www.inngest.com/12-days-of-workflows) build-a-thon.

![The Bureau of Forwarded Doom](docs/screenshot.png)

- **Live demo:** [The Bureau of Forwarded Doom](https://inngest-runner.vercel.app)
- **Repo:** https://github.com/rscheiwe/inngest-runner

---

## The game

1. 👵 **Grandma sends you a chain letter.** A 60-second apocalypse countdown starts, and Delete is locked.
2. 📤 **Forward it, or don't.** Forwarding lifts your curse and curses 5 friends. About 40 simulated friends think it over, panic, forward, ignore or report it. If you ignore it, your personal apocalypse arrives. It's always kind: *"All your socks are now left socks."*
3. 🏛️ **The Bureau investigates.** Once enough people are cursed (or someone reports it), the Bureau of Forwarded Doom opens **one** case. It traces the letter back to Grandma and waits for **you**, the Fact-Checker, to confirm it's a hoax.
4. 🧯 **Containment.** Your verdict cancels every countdown in the chain at once. Debunk notices (two tones, A/B tested) jump the mail queue ahead of the curses still in flight.
5. 🕊️ **All-clear.** After 30 seconds of quiet, the Bureau publishes a post-mortem and **Delete unlocks**.
6. 🗑️ You delete **one email**. 💌 *"did u get my email? love you 💛"*

Everything you see in the UI is a real Inngest run. The Mail Gods fail on purpose (503s and 429s), so you watch letters retry live.

**Controls:**
- **Start / Restart:** begins a new outbreak and cancels every run from the old one.
- **Stop:** cancels everything and resets the world, without starting a new game.
- **?:** the how-to-play guide.
- The blue **Step n/5** bar always tells you what's happening and which button (if any) to press.

---

## The 12 primitives and where each one lives

| # | Primitive | Function | What it does in the story |
|---|---|---|---|
| 1 | **Durable steps** | [`deliver-letter`](src/inngest/functions/deliver-letter.ts) | `check-letter → write-to-inbox → file-receipt → mark-cursed`. The Mail Gods fail ~20–50% of the time. A retry re-runs only the failed step, so no letter is ever delivered twice. `RetryAfterError` keeps retries to about 3s so the game doesn't stall. |
| 2 | **Fail fast** | [`deliver-letter`](src/inngest/functions/deliver-letter.ts) | `NonRetriableError` for curses that are too diluted (generation > 6), duplicates, or already debunked. `onFailure` mails the recipient a 📜 *Curse Void Certificate*. |
| 3 | **Invoke** | [`apocalypse-countdown`](src/inngest/functions/apocalypse-countdown.ts) → [`choose-apocalypse`](src/inngest/functions/choose-apocalypse.ts); [`investigate-outbreak`](src/inngest/functions/investigate-outbreak.ts) → [`trace-patient-zero`](src/inngest/functions/trace-patient-zero.ts) | `step.invoke` calls another function and durably waits for its typed result. The callee has its own retries (10) and its own trace. |
| 4 | **Wait for event** | [`investigate-outbreak`](src/inngest/functions/investigate-outbreak.ts), [`score-debunk`](src/inngest/functions/score-debunk.ts) | The investigation pauses until a human presses **Verify** (`hoax.verified`, matched on `chainId`, 5-minute timeout). The scorer waits to see whether a debunked person forwards anyway. |
| 5 | **Sleep + cancel** | [`apocalypse-countdown`](src/inngest/functions/apocalypse-countdown.ts) | `step.sleep("60s")`. `cancelOn` cancels it on `letter.forwarded` (your curse only, matched on `curseId`), `hoax.confirmed` (the whole chain), Restart (an `if` expression for a different `chainId`) or Stop. |
| 6 | **Concurrency keys** | [`deliver-letter`](src/inngest/functions/deliver-letter.ts) | 3 deliveries at once overall, and **1 per inbox** (`key: event.data.to`), so two letters can't race into the same person. |
| 7 | **Throttling** | [`deliver-letter`](src/inngest/functions/deliver-letter.ts) | 5 starts per 10s. That's under the Mail Gods' own 10/10s rate limit, which returns 429. |
| 8 | **Debounce** | [`declare-all-clear`](src/inngest/functions/declare-all-clear.ts) | Keyed by `chainId`, 30s period. Every curse or forward resets the timer, so the post-mortem only runs after real quiet. |
| 9 | **Fan-out** | [`spread-curse`](src/inngest/functions/spread-curse.ts), [`investigate-outbreak`](src/inngest/functions/investigate-outbreak.ts) | One forward sends 5 `letter.sent` events. One verdict sends a `debunk.requested` per victim. |
| 10 | **Priority** | [`deliver-letter`](src/inngest/functions/deliver-letter.ts) | `priority.run: "event.data.kind == 'debunk' ? 300 : 0"` lets debunks jump +300s ahead of the curse backlog the throttle holds back. |
| 11 | **Batching** | [`log-exposures`](src/inngest/functions/log-exposures.ts) | Up to 5 `curse.started` events become one Redis write to the Bureau's exposure ledger. Past the threshold, it declares an outbreak (event `id` dedupes it). |
| 12 | **Agent evals** | [`prepare-debunk`](src/inngest/functions/prepare-debunk.ts), [`score-debunk`](src/inngest/functions/score-debunk.ts) | `group.experiment("debunk-tone")` A/B tests *gentle-grandma* against *snopes-citation*. An immediate `step.score` checks whether the notice is readable. A deferred `createScorer` decides whether it actually stopped the spread. |

There are also a few extras:
- `idempotency` on the investigation: a single case per chain, however many people report it.
- Conditional triggers (`if: event.data.isBot`), `step.sendEvent` and `onFailure`.
- `cancelOn` with an `if` expression comparing the trigger event to the cancelling event.

The sidebar in the UI lights up each primitive as it actually happens in the game.

---

## Architecture

```
            ┌──────────────── Next.js 16 app (Vercel) ──────────────┐
 Browser ──►│ /             UI (React 19, Tailwind v4, shadcn-style) │
   polls    │ /api/state    reads the world from Redis               │
            │ /api/action   start / stop / forward / ignore /        │──► inngest.send(event)
            │               report / verify / delete                 │
            │ /api/inngest  serve(): Inngest calls functions here    │◄── HTTP, one step at a time
            └──────────────────────────┬─────────────────────────────┘
                                       │ reads / writes
                                       ▼
                         Redis (docker locally, Upstash in prod)

        Inngest Dev Server (:8288 locally) / Inngest Cloud (prod)
        holds the queue, flow control, sleeps, waits, retries and traces
```

**Mental model:** Inngest doesn't run your code. Your app does. Inngest stores events and run state, decides *when* each step runs, and calls `/api/inngest` to run it. Step results are memoized, which is how a run survives a 60-second sleep, a 5-minute wait for a human, or a crash halfway through, all on serverless.

**Event flow (simplified):**

```
chain.started ─► start-chain ─► letter.sent ─► deliver-letter ─► curse.started ─┬─► apocalypse-countdown ─(sleep 60s)─► invoke choose-apocalypse ─► 💀
                                     ▲                                          ├─► simulate-recipient (bots) ─► letter.forwarded / outbreak.declared
                                     │                                          ├─► log-exposures (batch) ─► outbreak.declared
                                     │                                          └─► declare-all-clear (debounce) ─► 🕊️ post-mortem
               letter.forwarded ─► spread-curse ─(fan-out ×5)─┘
               outbreak.declared ─► investigate-outbreak ─► invoke trace-patient-zero
                                                         ─► waitForEvent hoax.verified (you)
                                                         ─► hoax.confirmed (cancels every countdown)
                                                         ─► debunk.requested ×N ─► prepare-debunk (experiment) ─► letter.sent (priority) + deferred score-debunk
```

### Repo layout

```
app/
  page.tsx, bureau.tsx       the game UI (single client component)
  api/inngest/route.ts       serve({ client, functions })
  api/state/route.ts         world snapshot for the UI
  api/action/route.ts        the buttons
components/ui/               shadcn-style Button, Card, Dialog, Tooltip
src/inngest/
  client.ts                  new Inngest({ id, middleware: [scoreMiddleware()] })
  events.ts                  every event type, plus cancelOnRestart / cancelOnStop
  functions/                 one file per function, each with a teaching comment
  index.ts                   the functions array
src/world/                   the simulated world in Redis: people, Mail Gods, apocalypses, actions
scripts/send.ts              npm run send <scenario>: fire events / run experiments from the CLI
scripts/world.ts             npm run world: print the world as a table
```

---

## Run it locally

Requirements: Node 22+, Docker.

```bash
npm install
docker compose up -d          # Redis on localhost:6380

cat > .env.local <<'EOF'
INNGEST_DEV=1
REDIS_URL=redis://localhost:6380
EOF

npm run dev                   # terminal 1: the app on http://localhost:3000
npm run inngest               # terminal 2: Inngest Dev Server on http://localhost:8288
```

Open http://localhost:3000 and press **Start the outbreak**. Watch the runs, traces, sleeps and cancellations at http://localhost:8288.

Extra failure makes the retries more visible:

```bash
MAIL_GODS_FAILURE_RATE=0.5 npm run dev
```

### CLI playground

```bash
npm run send chain            # start an outbreak without the UI
npm run send forward          # forward your letter
npm run send verify           # be the Fact-Checker
npm run send delete           # try to delete (locked until all-clear)
npm run world                 # print who's cursed, doomed, debunked
```

`scripts/send.ts` has more scenarios, one per milestone, such as `ten-letters` and `one-big-step`.

### Tuning knobs and "break it" switches

| Env var | Default | Effect |
|---|---|---|
| `COUNTDOWN` | `60s` | Time to forward before doom |
| `BRANCHING` | `5` | Friends per forward |
| `MAX_GENERATION` | `6` | Deeper letters fail fast as "too diluted" |
| `BOT_GULLIBILITY` / `BOT_REPORT_RATE` | `0.6` / `0.1` | How bots react |
| `OUTBREAK_THRESHOLD` | `10` | Active curses before the Bureau steps in |
| `FACT_CHECK_TIMEOUT` | `5m` | How long the investigation waits for you |
| `ALL_CLEAR_QUIET` | `30s` | Debounce period |
| `MAIL_GODS_FAILURE_RATE` / `MAIL_GODS_RATE_LIMIT` | `0.2` / `10` | Flakiness and the 429 limit per 10s |
| `MAIL_GODS_RETRY_MS` | `3000` | `RetryAfterError` delay |
| `BACKOFF=default` | — | Use Inngest's exponential backoff instead (30s–2min, and it feels stuck) |
| `FAIL_FAST=0` | — | Permanent errors retry pointlessly instead of failing fast |
| `THROTTLE=off`, `CONCURRENCY_KEY=off`, `PRIORITY=0` | — | Watch the Mail Gods melt, inboxes race, and debunks wait in line |
| `ALL_CLEAR_DEBOUNCE=off` | — | A premature post-mortem on every event |
| `BATCH_SIZE=1` | `5` | One ledger write per event |

---

## Deploy (Vercel + Inngest Cloud + Upstash)

1. Import the repo into Vercel using the Next.js preset and select Node.js **22.x** in the project settings. [Vercel Node.js settings](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
2. Add **Upstash for Redis** from the Vercel Marketplace and connect it to the Production environment. Confirm Vercel has `REDIS_URL`. For a manually configured database, use the `rediss://` connection string from Upstash's **Connect → TCP** tab. [Upstash integration setup](https://upstash.com/docs/redis/howto/vercelintegration)
3. Install the **Inngest Vercel integration**. It sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`. Keep `INNGEST_DEV=1` in your local environment only. Set `INNGEST_SERVE_ORIGIN` in Production to the public site origin, such as `https://inngest-runner.vercel.app`. Then redeploy. [Inngest Vercel setup](https://www.inngest.com/docs/durable-execution/deploying-functions/platforms/vercel#overriding-the-default-hostname)
4. In Inngest Cloud, confirm the app is synced at the public site's `/api/inngest` endpoint. If automatic sync fails, use **Apps → Sync new app** with that endpoint. [Inngest manual sync](https://www.inngest.com/docs/platform-and-operations/apps-and-syncs)
5. Open the production URL in a private window. Start an outbreak, forward Grandma's letter, verify the hoax when prompted, and delete the letter after all-clear. Test Restart and Stop during an active outbreak. In Inngest Cloud, check **Experiments → debunk-tone** for the experiment and its scores.

The public demo shares one world across visitors. Start and Restart have a one-minute cooldown across all viewers. State refreshes every two seconds during play, every ten seconds while idle, and pauses when the tab is hidden.

---

## What I learned (Inngest vs. a homebaked Celery-style queue)

This was a hands-on evaluation of Inngest as a replacement for our own queue code. Things worth knowing:

- **Steps are the unit of retry and memoization.** Put each side effect in its own `step.run`, and a retry never repeats a side effect that already succeeded.
- **Default backoff is slow by design**: 30s to over 2 minutes between attempts. For user-facing flows, throw `RetryAfterError` with an explicit delay.
- **`cancelOn` and `waitForEvent` only see events that arrive *after* the run (or the wait) starts.** Always re-check current state when a run wakes up. Several race fixes here are exactly that.
- **A cancelled run has no cleanup hook.** If you keep your own state (a queue panel, a person's status), the next actor has to tolerate leftovers.
- **Flow control is config, not code.** Concurrency keys, throttle, priority, debounce, batching and idempotency are each one line, and they're visible in the Dev Server. Our homebaked version of these is hundreds of lines.
- **Batched functions can't use `cancelOn`, priority, debounce or idempotency**, so batching gets its own function.
- **The local Dev Server is excellent.** You get full traces, sleeps and waits, and replays. Experiments and scores run locally but are only charted in Cloud.

---

*Weird but kind: no real email is ever sent, every apocalypse is harmless, and Grandma is loved. 💛*
