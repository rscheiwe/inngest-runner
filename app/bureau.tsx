"use client";
/**
 * M12: the Bureau's control room. Polls GET /api/state while visible and
 * draws it. Buttons POST /api/action, which sends ONE event each; everything
 * you then see move is Inngest running functions.
 */
import * as React from "react";
import {
  BadgeCheck, EyeOff, Flag, FlaskConical, Forward, Inbox, Landmark, ListChecks, LoaderCircle,
  CircleHelp, CircleStop, Lock, LockOpen, Mails, Play, ShieldCheck, Moon, Network, RotateCcw, ScrollText, Skull, Sun, Trash2, Zap,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Hint, TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/use-theme";

// ── types (mirror app/api/state/route.ts) ──────────────────────────────
type Person = {
  id: string; kind: "you" | "grandma" | "bot"; state: string; generation: number | null;
  deadline: string | null; apocalypse: string | null; from: string | null;
};
type InboxItem = { kind: string; letterId: string; from?: string; body: string; deliveredAt?: string; issuedAt?: string };
type Queued = { letterId: string; to: string; kind: "curse" | "debunk"; generation: number; at: string; status?: "delivering" | "retrying"; attempt?: number; retryAt?: string; reason?: string };
type Tally = { sent: number; stopped: number; forwarded: number };
type State = {
  now: string;
  config: { countdownMs: number; allClearQuiet: string };
  chainId: string | null;
  you: Person & { deleted: boolean };
  inbox: InboxItem[];
  people: Person[];
  queue: Queued[];
  bureau: {
    stage: string; reason: string | null; trail: string[] | null; factChecker: string | null;
    exposures: number; threshold: number; allClear: string | null;
  } | null;
  evals: Record<"gentle-grandma" | "snopes-citation", Tally>;
  timeline: { at: string; text: string }[];
};
type Action = "start" | "stop" | "forward" | "ignore" | "report" | "verify" | "delete";
const ACTION_TOAST: Record<Action, string> = {
  start: "Outbreak started",
  stop: "Stopped",
  forward: "Forwarded",
  ignore: "Ignored",
  report: "Reported",
  verify: "Verdict sent",
  delete: "Deleted",
};

const pretty = (id: string) => id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

// ── data ───────────────────────────────────────────────────────────────
function useWorld() {
  const [state, setState] = React.useState<State | null>(null);
  const [error, setError] = React.useState(false);
  const skew = React.useRef(0); // server clock − browser clock, so countdowns are honest
  const loading = React.useRef(false);
  const active = !!state?.chainId && !state.you.deleted;

  const refresh = React.useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const s = (await res.json()) as State;
      skew.current = Date.parse(s.now) - Date.now();
      setState(s);
      setError(false);
    } catch {
      setError(true);
    } finally {
      loading.current = false;
    }
  }, []);

  React.useEffect(() => {
    function refreshVisible() {
      if (document.visibilityState === "visible") void refresh();
    }

    refreshVisible();
    const id = window.setInterval(refreshVisible, active ? 2_000 : 10_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [active, refresh]);

  return { state, error, refresh, skew };
}

/** Re-render 4×/s so countdowns tick smoothly between polls. */
function useNow(skew: React.RefObject<number>) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + (skew.current ?? 0)), 250);
    return () => clearInterval(id);
  }, [skew]);
  return now;
}

// ── page ───────────────────────────────────────────────────────────────
export function Bureau() {
  const { theme, toggleTheme } = useTheme();
  const { state, error, refresh, skew } = useWorld();
  const now = useNow(skew);
  const [busy, setBusy] = React.useState<Action | null>(null);

  const act = React.useCallback(
    async (action: Action) => {
      setBusy(action);
      try {
        const res = await fetch("/api/action", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const r = (await res.json()) as { ok: boolean; message: string };
        const title = ACTION_TOAST[action];
        if (r.ok) toast.success(title, { description: r.message });
        else toast.error(`${title}: not now`, { description: r.message });
      } catch {
        toast.error("Couldn't reach the Bureau", { description: "Try again in a moment." });
      } finally {
        setBusy(null);
        refresh();
      }
    },
    [refresh],
  );


  const guide = state ? nextStep(state, now) : null;
  const [intro, setIntro] = useIntro();
  const focus = (p: Panel) => cn(guide?.focus === p && "ring-2 ring-primary/50 ring-offset-2 ring-offset-background transition-shadow");

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-dvh flex-col bg-muted/50 lg:h-dvh lg:overflow-hidden">
        <Header
          theme={theme}
          onToggleTheme={toggleTheme}
          chainId={state?.chainId ?? null}
          stage={state?.bureau?.stage ?? null}
          busy={busy === "start"}
          onStart={() => act("start")}
          stopping={busy === "stop"}
          onStop={() => act("stop")}
          canStop={!!state?.chainId}
          error={error}
          act={guide?.act ?? null}
          onHelp={() => setIntro(true)}
        />
        <div className="flex-1 px-2 pb-2 sm:px-3 sm:pb-3 lg:min-h-0">
          <main className="mx-auto flex h-full max-w-[1600px] flex-col rounded-xl border border-border/50 bg-background p-3 shadow-sm lg:min-h-0">

            {!state ? (
              <div className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                {error ? "Can't reach /api/state. Is Redis running?" : "Contacting the Bureau..."}
              </div>
            ) : (
              <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:flex-row">
                <Primitives className="order-last lg:order-first lg:w-60 lg:shrink-0" state={state} />
                <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
                  {guide ? <Guide className="shrink-0" step={guide} busy={busy} act={act} /> : null}
                  <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)_minmax(0,1fr)]">
                    <YourInbox className={cn("lg:col-span-5", focus("inbox"))} state={state} now={now} busy={busy} act={act} recommended={guide?.action?.name ?? null} />
                    <TheSpread className={cn("lg:col-span-7", focus("spread"))} state={state} now={now} />
                    <TheBureau className={cn("lg:col-span-5", focus("bureau"))} state={state} busy={busy} act={act} />
                    <MailGodsQueue className={cn("lg:col-span-3", focus("queue"))} state={state} now={now} />
                    <Timeline className="lg:col-span-4" state={state} />
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
      <Toaster position="bottom-right" theme={theme === "dark" ? "dark" : "light"} richColors closeButton duration={4000} />
      <HowToPlay
        open={intro}
        onOpenChange={setIntro}
        started={!!state?.chainId}
        onStart={() => {
          setIntro(false);
          act("start");
        }}
      />
    </TooltipProvider>
  );
}

// ── Guide: "what do I do now?" ──────────────────────────────────────────
type Panel = "inbox" | "spread" | "bureau" | "queue";
type Step = {
  act: number; // index into ACTS
  title: string;
  body: React.ReactNode;
  inngest: string; // what Inngest is doing right now, in one line
  action?: { name: Action; label: string; icon: React.ComponentType<{ className?: string }> };
  alt?: { name: Action; label: string; icon: React.ComponentType<{ className?: string }> };
  focus?: Panel;
};
const ACTS = ["Start", "Get the letter", "Forward it", "Bureau investigates", "Delete it"];

/** Reads the world and decides the ONE thing the player should do (or watch). */
function nextStep(s: State, now: number): Step {
  const b = s.bureau;
  const you = s.you;
  if (!s.chainId) {
    return {
      act: 0, title: "Start an outbreak",
      body: "Grandma has just discovered the Forward button. Press Start and she'll send you one chain letter.",
      inngest: "Nothing is running yet. Start sends a single chain.started event.",
      action: { name: "start", label: "Start new outbreak", icon: Play },
    };
  }
  if (you.deleted) {
    return {
      act: 5, title: "You deleted one email 🎉",
      body: "That's the whole game: one email, deleted, using all 12 Inngest primitives. Play again to watch it differently.",
      inngest: "The Bureau's all-clear unlocked Delete. The debunk scores can still come in after the game ends.",
      action: { name: "start", label: "Play again", icon: RotateCcw },
    };
  }
  if (b?.allClear) {
    return {
      act: 4, title: "All clear. Delete the email.",
      body: "The Bureau declared the outbreak over, so it's finally safe to delete Grandma's letter.",
      inngest: `declare-all-clear ran once, after ${s.config.allClearQuiet} with no new events (debounce).`,
      action: { name: "delete", label: "Delete the email", icon: Trash2 }, focus: "inbox",
    };
  }
  if (b?.stage === "hoax-confirmed") {
    return {
      act: 3, title: "Hoax confirmed. Wait for the all-clear.",
      body: <>Debunk letters are going out. Every countdown was cancelled, so nobody else can be doomed. Once the Bureau hears nothing new for {s.config.allClearQuiet}, it declares all-clear and <b>Delete</b> unlocks.</>,
      inngest: "hoax.confirmed cancelled every sleeping countdown (cancelOn). Debunks skip the queue (priority) and are A/B tested (experiment + scores).",
      focus: "spread",
    };
  }
  if (b?.stage === "awaiting-fact-check") {
    return {
      act: 3, title: "The Bureau needs a Fact-Checker. That's you.",
      body: "They've traced the letter back to Grandma. Confirm it's a hoax and the Bureau will stop the spread.",
      inngest: "The investigation is paused on step.waitForEvent and costs nothing while it waits. Verify sends the event it's waiting for.",
      action: { name: "verify", label: "Verify: it's a hoax", icon: BadgeCheck }, focus: "bureau",
    };
  }
  if (b?.stage === "investigating") {
    return {
      act: 3, title: "The Bureau is investigating…",
      body: "A case is open. They're following the letter back, person by person, to find patient zero.",
      inngest: "investigate-outbreak is calling trace-patient-zero with step.invoke and waiting for its answer.",
      focus: "bureau",
    };
  }
  if (you.state === "cursed") {
    const left = you.deadline ? Math.max(0, Math.ceil((Date.parse(you.deadline) - now) / 1000)) : null;
    return {
      act: 2, title: `You've been cursed!${left !== null ? ` ${left}s left.` : ""}`,
      body: <>Grandma's letter says to forward it or face doom. <b>Forward</b> saves you and sends it to 5 friends, which starts the outbreak (recommended). <b>Ignore</b> lets the countdown run out.</>,
      inngest: "apocalypse-countdown is in a durable step.sleep. Forwarding sends the event that cancels it (cancelOn).",
      action: { name: "forward", label: "Forward to 5 friends", icon: Forward },
      alt: { name: "ignore", label: "Ignore", icon: EyeOff }, focus: "inbox",
    };
  }
  if (you.state === "lifted" || you.state === "doomed") {
    const doomed = you.state === "doomed";
    return {
      act: 3, title: doomed ? "You ignored it. 💀 Now report it." : "It's spreading. Watch, or report it.",
      body: doomed
        ? "Your countdown ran out. The letter stopped with you, so the Bureau may never notice. Report it to open a case."
        : <>Your friends are panicking and forwarding it too. The Bureau opens a case on its own at {b?.threshold ?? "?"} exposures (it has {b?.exposures ?? 0}). Or press <b>Report</b> to open one now.</>,
      inngest: "Each forward fans out 5 deliver-letter runs. Exposures are counted in batches, and the slow Mail Gods are throttled.",
      action: { name: "report", label: "Report to the Bureau", icon: Flag }, focus: "spread",
    };
  }
  const mine = s.queue.find((q) => q.to === "you" && q.kind === "curse");
  const firstLetter = `${s.chainId}-g0-you`;
  if (!mine && s.inbox.some((letter) => letter.kind === "void-certificate" && letter.letterId === firstLetter)) {
    return {
      act: 1, title: "Grandma's letter couldn't be delivered",
      body: "The Mail Gods gave up. Restart to give Grandma a fresh chance.",
      inngest: "The delivery failed and its onFailure handler issued a Curse Void Certificate.",
      action: { name: "start", label: "Restart outbreak", icon: RotateCcw }, focus: "inbox",
    };
  }
  const st = mine ? letterStatus(mine, now) : null;
  return {
    act: 1,
    title: !mine
      ? "Grandma is writing to you…"
      : st!.tone === "retry"
        ? `Delivery failed. Retrying${mine.retryAt ? ` in ${Math.max(0, Math.ceil((Date.parse(mine.retryAt) - now) / 1000))}s` : ""}…`
        : st!.tone === "send"
          ? `Delivering to you (try ${mine.attempt ?? 1} of ${MAX_ATTEMPTS})…`
          : "Grandma's letter is queued…",
    body: !mine
      ? "Her letter is on its way to the Mail Gods."
      : st!.tone === "retry"
        ? <>The Mail Gods (a deliberately flaky fake email API) rejected it: <span className="font-mono text-xs">{mine.reason}</span>. This is normal. Nothing to do.</>
        : "The Mail Gods are a deliberately flaky fake email API. About half of all tries fail. That's the point: watch Inngest recover.",
    inngest:
      st?.tone === "retry"
        ? "The step threw RetryAfterError, so Inngest schedules exactly one retry of THAT step. The steps that already succeeded won't run again."
        : "deliver-letter is a durable function: each step is saved as it succeeds, and a failed step retries on its own.",
    focus: "queue",
  };
}

function Guide({ step, busy, act, className }: { step: Step; busy: Action | null; act: (a: Action) => void; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-1.5 rounded-lg border border-primary/25 bg-primary/[0.04] px-3 py-1.5 sm:flex-row sm:items-center sm:gap-3", className)} aria-live="polite">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm leading-snug font-semibold text-pretty">
          <span className="mr-1.5 font-mono text-xs font-normal text-primary">Step {Math.min(step.act + 1, ACTS.length)}/{ACTS.length}</span>
          {step.title}
          <span className="ml-1.5 font-normal text-muted-foreground">{step.body}</span>
        </h2>
        <p className="mt-0.5 flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
          <Zap className="mt-px size-3 shrink-0 text-primary" />
          <span><span className="font-medium text-foreground">Inngest:</span> {step.inngest}</span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {step.alt ? (
          <Button size="sm" variant="outline" onClick={() => act(step.alt!.name)} disabled={!!busy}>
            {busy === step.alt.name ? <LoaderCircle className="animate-spin" /> : <step.alt.icon />}
            {step.alt.label}
          </Button>
        ) : null}
        {step.action ? (
          <Button size="sm" variant={step.action.name === "delete" ? "destructive" : "default"} onClick={() => act(step.action!.name)} disabled={!!busy}>
            {busy === step.action.name ? <LoaderCircle className="animate-spin" /> : <step.action.icon />}
            {step.action.label}
          </Button>
        ) : (
          <Badge className="px-2 py-1 text-xs">
            <LoaderCircle className="size-3 animate-spin" /> just watch
          </Badge>
        )}
      </div>
    </section>
  );
}

function Steps({ act, className }: { act: number; className?: string }) {
  return (
    <ol className={cn("flex items-center gap-1 text-[11px]", className)}>
      {ACTS.map((a, i) => (
        <li key={a} className="flex items-center gap-1">
          {i > 0 ? <span className={cn("h-px w-3", i <= act ? "bg-primary" : "bg-border")} /> : null}
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 whitespace-nowrap transition-colors duration-500",
              i < act ? "border-primary/30 bg-primary/10 text-primary" : i === act ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground",
            )}
          >
            {i + 1}. {a}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ── How to play (first visit) ───────────────────────────────────────────
const INTRO_KEY = "doom:intro-seen";

/** Open on the first visit only. localStorage can throw (private mode), so guard it. */
function useIntro() {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    try {
      if (!localStorage.getItem(INTRO_KEY)) setOpen(true);
    } catch {
      setOpen(true);
    }
  }, []);
  const set = React.useCallback((v: boolean) => {
    setOpen(v);
    if (!v) {
      try {
        localStorage.setItem(INTRO_KEY, "1");
      } catch {}
    }
  }, []);
  return [open, set] as const;
}

const HOW = [
  { icon: "👵", title: "Grandma sends you a chain letter", body: "“Forward this to 5 friends within 60 seconds or the APOCALYPSE BEGINS.” A countdown starts." },
  { icon: "📤", title: "Forward it (or don't)", body: "Forward saves you and curses 5 friends, who panic and forward it too. Ignore it and see what happens." },
  { icon: "🏛️", title: "The Bureau investigates", body: "Once enough people are cursed (or you press Report), the Bureau traces the letter back to Grandma and asks you to confirm it's a hoax." },
  { icon: "🗑️", title: "Delete the email", body: "Debunks go out, every countdown stops, and after 30s of quiet the Bureau declares all-clear. Only then can you delete it." },
];

function HowToPlay({
  open, onOpenChange, started, onStart,
}: { open: boolean; onOpenChange: (v: boolean) => void; started: boolean; onStart: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Landmark className="size-3.5" /> The Bureau of Forwarded Doom
          </div>
          <DialogTitle className="text-lg">Your goal: delete one email.</DialogTitle>
          <DialogDescription>
            It's the simplest thing in the world, done in the most complicated way that works: a chain letter outbreak run
            entirely on Inngest, using all 12 of its workflow primitives.
          </DialogDescription>
        </DialogHeader>

        <ol className="flex flex-col gap-2.5">
          {HOW.map((h, i) => (
            <li key={h.title} className="flex gap-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-base">{h.icon}</div>
              <div className="min-w-0">
                <div className="font-medium">
                  <span className="mr-1 font-mono text-xs text-muted-foreground">{i + 1}.</span>
                  {h.title}
                </div>
                <div className="text-muted-foreground">{h.body}</div>
              </div>
            </li>
          ))}
        </ol>

        <div className="grid gap-2 rounded-lg border border-primary/25 bg-primary/[0.04] p-3 text-xs sm:grid-cols-2">
          <div>
            <div className="mb-0.5 font-medium text-foreground">What to do</div>
            <div className="text-muted-foreground">
              Follow the blue bar at the top. It always says what's happening and shows the one button to press. Often there's
              nothing to press: just watch.
            </div>
          </div>
          <div>
            <div className="mb-0.5 font-medium text-foreground">What you're watching</div>
            <div className="text-muted-foreground">
              Every tile, countdown and retry is a real Inngest function run. The Mail Gods fail on purpose, so you can watch
              Inngest retry. The sidebar lights up each primitive as it happens.
            </div>
          </div>
        </div>

        <DialogFooter>
          <span className="mr-auto hidden text-xs text-muted-foreground sm:block">
            Reopen this with <CircleHelp className="inline size-3.5 align-[-2px]" /> in the header.
          </span>
          {started ? (
            <DialogClose asChild>
              <Button>Got it</Button>
            </DialogClose>
          ) : (
            <>
              <DialogClose asChild>
                <Button variant="outline">Look around first</Button>
              </DialogClose>
              <Button onClick={onStart}>
                <Play /> Start the outbreak
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── header (MainHeader pattern from media-strategy) ─────────────────────
function Header({
  theme, onToggleTheme, chainId, stage, busy, onStart, stopping, onStop, canStop, error, act, onHelp,
}: {
  theme: string; onToggleTheme: () => void; chainId: string | null; stage: string | null;
  busy: boolean; onStart: () => void; stopping: boolean; onStop: () => void; canStop: boolean;
  error: boolean; act: number | null; onHelp: () => void;
}) {
  const next = theme === "dark" ? "light" : "dark";
  return (
    <div className="px-3 py-1.5 sm:px-4">
      <div className="mx-auto flex max-w-[1600px] min-w-0 items-center gap-3">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background">
          <Landmark className="size-3.5" />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-sm">
          <span className="truncate font-medium">The Bureau of Forwarded Doom</span>
          {chainId ? (
            <>
              <span className="text-muted-foreground/60">/</span>
              <span className="hidden truncate font-mono text-xs text-muted-foreground 2xl:inline">{chainId}</span>
            </>
          ) : null}
          {stage ? <StageBadge stage={stage} /> : null}
          {error ? <Badge className="border-destructive/40 text-destructive">offline</Badge> : null}
        </div>
        {act !== null ? <Steps act={act} className="hidden xl:flex" /> : null}
        <Hint label="Resets the world. Grandma sends one letter to You.">
          <Button size="xs" variant={chainId ? "outline" : "default"} onClick={onStart} disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}
            <span className="hidden sm:inline">{chainId ? "Restart" : "Start new outbreak"}</span>
            <span className="sm:hidden">{chainId ? "Restart" : "Start"}</span>
          </Button>
        </Hint>
        {canStop ? (
          <Hint label="Cancels every countdown, retry and investigation (one chain.stopped event → cancelOn) and resets the world. Nothing new starts.">
            <Button size="xs" variant="outline" onClick={onStop} disabled={stopping || busy}>
              {stopping ? <LoaderCircle className="animate-spin" /> : <CircleStop />}
              <span className="hidden sm:inline">Stop</span>
            </Button>
          </Hint>
        ) : null}
        <Hint label="How to play" side="bottom">
          <Button variant="ghost" size="icon-sm" onClick={onHelp} aria-label="How to play">
            <CircleHelp />
          </Button>
        </Hint>
        <Hint label={`Switch to ${next} mode`} side="bottom">
          <Button variant="ghost" size="icon-sm" onClick={onToggleTheme} aria-label={`Switch to ${next} mode`}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </Hint>
      </div>
    </div>
  );
}

const STAGES: Record<string, { label: string; className: string }> = {
  quiet: { label: "quiet", className: "" },
  monitoring: { label: "monitoring", className: "border-lifted/40 text-lifted" },
  investigating: { label: "investigating", className: "border-cursed/40 text-cursed" },
  "awaiting-fact-check": { label: "awaiting fact-check", className: "border-cursed/40 text-cursed" },
  "hoax-confirmed": { label: "hoax confirmed", className: "border-debunked/40 text-debunked" },
  "all-clear": { label: "all clear", className: "border-debunked/40 bg-debunked/10 text-debunked" },
};
function StageBadge({ stage }: { stage: string }) {
  const s = STAGES[stage] ?? STAGES.quiet;
  return <Badge className={cn("ml-1 shrink-0", s.className)}>{s.label}</Badge>;
}

// ── Your Inbox ──────────────────────────────────────────────────────────
function YourInbox({
  state, now, busy, act, className, recommended,
}: { state: State; now: number; busy: Action | null; act: (a: Action) => void; className?: string; recommended: Action | null }) {
  const v = (a: Action) => (recommended === a ? (a === "delete" ? "destructive" : "default") : "outline") as "default" | "outline" | "destructive";
  const { you, inbox, bureau, config } = state;
  const letter = inbox.find((i) => i.kind === "curse" && i.from === "grandma");
  const others = inbox.filter((i) => i !== letter);
  const cursed = you.state === "cursed";
  const unlocked = !!bureau?.allClear;
  const left = you.deadline ? Math.max(0, Date.parse(you.deadline) - now) : null;

  return (
    <Card className={className}>
      <CardHeader icon={Inbox} title="Your Inbox" hint={`${inbox.length} item${inbox.length === 1 ? "" : "s"}`} right={<StateDot state={you.state} label />} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
        {!state.chainId ? (
          <Empty>
            Your inbox is peaceful. Suspiciously peaceful.
            <br />
            Press <b>Start new outbreak</b> and Grandma will discover the Forward button.
          </Empty>
        ) : you.deleted ? (
          <div className="rounded-lg border border-debunked/30 bg-debunked/10 p-4 text-sm animate-in fade-in">
            <p className="font-medium">🗑️ You deleted one email.</p>
            <p className="mt-1 text-muted-foreground">It took 12 Inngest primitives, a federal agency, and an A/B test.</p>
            <p className="mt-3">💌 Grandma: “did u get my email? love you 💛”</p>
          </div>
        ) : letter ? (
          <article className="rounded-lg border border-border bg-background">
            <div className="flex items-start gap-3 border-b border-border/60 px-3 py-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-grandma/15 text-base">👵</div>
              <div className="min-w-0 flex-1 text-xs">
                <div className="font-medium text-foreground">Grandma</div>
                <div className="truncate text-muted-foreground">FWD: FWD: FWD: FW: RE: FWD: URGENT!!!!</div>
              </div>
              {cursed && left !== null && !bureau?.factChecker ? <CountdownRing left={left} total={config.countdownMs} size={40} /> : null}
            </div>
            <pre className="px-3 py-2.5 font-sans text-sm whitespace-pre-wrap">{letter.body.split("\n").slice(2).join("\n")}</pre>
          </article>
        ) : (
          <Empty>
            <LoaderCircle className="mx-auto mb-2 size-4 animate-spin" />
            Grandma's letter is in transit. Watch the <b>Mail Gods</b> panel.
          </Empty>
        )}

        {state.chainId && !you.deleted ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ActionButton
              icon={Forward} label="Forward" busy={busy === "forward"} disabled={!cursed}
              hint="Sends letter.forwarded: cancels YOUR countdown (cancelOn) and fans out to 5 friends."
              onClick={() => act("forward")} variant={v("forward")}
            />
            <ActionButton
              icon={EyeOff} label="Ignore" busy={busy === "ignore"} disabled={!cursed}
              hint="Sends nothing. The countdown's durable sleep keeps ticking."
              onClick={() => act("ignore")} variant={v("ignore")}
            />
            <ActionButton
              icon={Flag} label="Report" busy={busy === "report"} disabled={!state.chainId}
              hint="Sends outbreak.declared. Press it 5 times: still ONE investigation (idempotency)."
              onClick={() => act("report")} variant={v("report")}
            />
            <ActionButton
              icon={unlocked ? Trash2 : Lock} label="Delete" busy={busy === "delete"} disabled={!unlocked}
              hint={unlocked ? "The Bureau says it's safe. Delete one email." : `Locked until the Bureau declares all-clear (debounced: ${config.allClearQuiet} of silence).`}
              onClick={() => act("delete")} variant={v("delete")}
            />
          </div>
        ) : null}

        {others.length ? (
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-muted-foreground">Also in your inbox</div>
            {others.slice(-4).reverse().map((i) => (
              <Hint key={i.letterId + i.kind} label={i.body} side="right">
                <div className="truncate rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs">
                  {i.body.split("\n")[0]}
                </div>
              </Hint>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function ActionButton({
  icon: Icon, label, hint, busy, disabled, onClick, variant = "outline",
}: {
  icon: React.ComponentType<{ className?: string }>; label: string; hint: string; busy: boolean;
  disabled: boolean; onClick: () => void; variant?: "default" | "outline" | "destructive";
}) {
  return (
    <Hint label={hint} wrap>
      <Button className="w-full" variant={variant} disabled={disabled || busy} onClick={onClick}>
        {busy ? <LoaderCircle className="animate-spin" /> : <Icon />}
        {label}
      </Button>
    </Hint>
  );
}

function CountdownRing({ left, total, size = 28 }: { left: number; total: number; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, left / total));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`${Math.ceil(left / 1000)} seconds left`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} className="stroke-muted" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} strokeLinecap="round"
          className="stroke-cursed transition-[stroke-dashoffset] duration-300 ease-linear"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-medium tabular-nums">
        {Math.ceil(left / 1000)}
      </span>
    </div>
  );
}

// ── The Spread ──────────────────────────────────────────────────────────
const STATE_STYLE: Record<string, { cell: string; dot: string; label: string }> = {
  safe: { cell: "border-border bg-background text-muted-foreground", dot: "bg-safe", label: "safe" },
  "patient-zero": { cell: "border-grandma/50 bg-grandma/10", dot: "bg-grandma", label: "patient zero" },
  cursed: { cell: "border-cursed/60 bg-cursed/10 doom-pulse", dot: "bg-cursed", label: "cursed" },
  lifted: { cell: "border-lifted/50 bg-lifted/10", dot: "bg-lifted", label: "forwarded" },
  doomed: { cell: "border-foreground/70 bg-foreground text-background doom-shake", dot: "bg-doomed", label: "doomed" },
  debunked: { cell: "border-debunked/50 bg-debunked/10", dot: "bg-debunked", label: "debunked" },
  void: { cell: "border-void/50 bg-void/10", dot: "bg-void", label: "void" },
};
const style = (s: string) => STATE_STYLE[s] ?? STATE_STYLE.safe;
const SPARED = { cell: "border-debunked/40 bg-debunked/5", dot: "bg-debunked", label: "spared (countdown cancelled by hoax.confirmed)" };

function StateDot({ state, label }: { state: string; label?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn("size-2 rounded-full", style(state).dot)} />
      {label ? style(state).label : null}
    </span>
  );
}

function TheSpread({ state, now, className }: { state: State; now: number; className?: string }) {
  const counts: Record<string, number> = {};
  for (const p of state.people) counts[p.state] = (counts[p.state] ?? 0) + 1;
  const deepest = Math.max(0, ...state.people.map((p) => p.generation ?? 0));

  return (
    <Card className={className}>
      <CardHeader
        icon={Network}
        title="The Spread"
        hint={`${state.people.length} people · deepest generation ${deepest}`}
        right={
          <div className="hidden items-center gap-3 md:flex">
            {["cursed", "lifted", "doomed", "debunked"].map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={cn("size-2 rounded-full", style(s).dot)} />
                {style(s).label} <span className="font-mono tabular-nums text-foreground">{counts[s] ?? 0}</span>
              </span>
            ))}
          </div>
        }
      />
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-4 gap-1.5 overflow-auto p-3 sm:grid-cols-6 xl:grid-cols-8">
        {state.people.map((p) => {
          const left = p.deadline ? Math.max(0, Date.parse(p.deadline) - now) : null;
          // After hoax.confirmed, cancelOn killed every countdown; the person is
          // still "cursed" in Redis until the all-clear spares them.
          const spared = p.state === "cursed" && !!state.bureau?.factChecker;
          const s = spared ? SPARED : style(p.state);
          return (
            <Hint
              key={p.id}
              label={[
                pretty(p.id),
                s.label,
                p.generation !== null ? `generation ${p.generation}` : null,
                p.from ? `got it from ${pretty(p.from)}` : null,
                p.apocalypse ? `💀 ${p.apocalypse}` : null,
              ].filter(Boolean).join("\n")}
            >
              <div
                className={cn(
                  "relative flex h-11 min-w-0 flex-col justify-between rounded-md border px-1.5 py-1 text-[11px] leading-tight transition-colors duration-500",
                  s.cell,
                  p.kind === "you" && "ring-2 ring-primary/60 ring-offset-1 ring-offset-background",
                )}
              >
                <span className="truncate font-medium">
                  {p.kind === "you" ? "You" : p.kind === "grandma" ? "👵 Grandma" : pretty(p.id)}
                </span>
                <div className="flex items-end justify-between gap-1">
                  <span className="font-mono text-[10px] opacity-70">{p.generation !== null ? `g${p.generation}` : ""}</span>
                  {spared ? (
                    <ShieldCheck className="size-3.5 text-debunked" />
                  ) : p.state === "cursed" && left !== null ? (
                    <CountdownRing left={left} total={state.config.countdownMs} size={20} />
                  ) : p.state === "doomed" ? (
                    <Skull className="size-3.5" />
                  ) : p.state === "debunked" ? (
                    <BadgeCheck className="size-3.5 text-debunked" />
                  ) : null}
                </div>
              </div>
            </Hint>
          );
        })}
      </div>
    </Card>
  );
}

// ── The Bureau ──────────────────────────────────────────────────────────
const STAGE_ORDER = ["monitoring", "investigating", "awaiting-fact-check", "hoax-confirmed", "all-clear"];

function defcon(state: State) {
  const b = state.bureau;
  if (!b || b.stage === "quiet" || b.stage === "all-clear") return 5;
  if (b.stage === "hoax-confirmed") return 4;
  if (state.people.some((p) => p.state === "doomed")) return 1;
  if (b.stage === "investigating" || b.stage === "awaiting-fact-check") return 2;
  return b.exposures >= b.threshold / 2 ? 3 : 4;
}

function TheBureau({
  state, busy, act, className,
}: { state: State; busy: Action | null; act: (a: Action) => void; className?: string }) {
  const b = state.bureau;
  const level = defcon(state);
  const stageIdx = b ? STAGE_ORDER.indexOf(b.stage) : -1;

  return (
    <Card className={className}>
      <CardHeader icon={Landmark} title="The Bureau" hint={b?.reason ?? "Department of Chain Letter Affairs"} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        {/* DEFCON meter */}
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">Threat level</span>
            <span className={cn("font-mono font-semibold", level <= 2 ? "text-cursed" : level === 3 ? "text-lifted" : "text-debunked")}>
              DEFCON {level}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {[5, 4, 3, 2, 1].map((n) => (
              <div
                key={n}
                className={cn(
                  "h-2 rounded-full transition-colors duration-500",
                  n >= level ? (level <= 2 ? "bg-cursed" : level === 3 ? "bg-lifted" : "bg-debunked") : "bg-muted",
                )}
              />
            ))}
          </div>
          {b ? (
            <div className="mt-1.5 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums text-foreground">{b.exposures}</span> exposures filed (batched).
              Outbreak declared at {b.threshold}.
            </div>
          ) : null}
        </div>

        {/* case file stepper */}
        <ol className="grid grid-cols-5 gap-1 text-[10px] leading-tight">
          {STAGE_ORDER.map((s, i) => (
            <li key={s} className="flex flex-col gap-1">
              <div className={cn("h-1 rounded-full", i <= stageIdx ? "bg-primary" : "bg-muted")} />
              <span className={cn(i === stageIdx ? "font-medium text-foreground" : "text-muted-foreground")}>
                {STAGES[s].label}
              </span>
            </li>
          ))}
        </ol>

        {b?.trail ? (
          <div className="rounded-lg border border-border/60 bg-muted/40 p-3 text-xs">
            <div className="mb-1.5 text-muted-foreground">Trace (step.invoke → trace-patient-zero)</div>
            <div className="flex flex-wrap items-center gap-1">
              {b.trail.map((p, i) => (
                <React.Fragment key={p + i}>
                  {i > 0 ? <span className="text-muted-foreground/60">←</span> : null}
                  <span className={cn("rounded px-1.5 py-0.5", p === "grandma" ? "bg-grandma/15 font-medium" : "bg-background")}>
                    {p === "grandma" ? "👵 Grandma (patient zero) 💛" : pretty(p)}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>
        ) : null}

        {b?.stage === "awaiting-fact-check" ? (
          <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 animate-in fade-in">
            <div className="min-w-0 flex-1 text-xs">
              <div className="font-medium">A Fact-Checker is needed.</div>
              <div className="text-muted-foreground">The investigation is paused on step.waitForEvent. It costs nothing while it waits.</div>
            </div>
            <Button size="sm" onClick={() => act("verify")} disabled={busy === "verify"}>
              {busy === "verify" ? <LoaderCircle className="animate-spin" /> : <BadgeCheck />}
              Verify: it's a hoax
            </Button>
          </div>
        ) : b?.factChecker ? (
          <div className="flex items-center gap-2 text-xs text-debunked">
            <BadgeCheck className="size-4" /> Hoax confirmed by {b.factChecker}. Debunks dispatched (priority lane).
          </div>
        ) : null}

        {b?.allClear ? (
          <div className="rounded-lg border border-debunked/30 bg-debunked/10 p-3 text-xs">
            <div className="mb-1 flex items-center gap-1.5 font-medium"><LockOpen className="size-3.5" /> All clear</div>
            <div className="text-muted-foreground">{b.allClear}</div>
          </div>
        ) : null}

        <Evals evals={state.evals} />
      </div>
    </Card>
  );
}

function Evals({ evals }: { evals: State["evals"] }) {
  const rows = [
    { id: "gentle-grandma", label: "👵 Gentle Grandma", sample: "“Sweetie, it's a hoax. Nothing happens. Love you.”" },
    { id: "snopes-citation", label: "📚 Snopes Citation", sample: "“Per Snopes (1998), this letter is a variant of...”" },
  ] as const;
  const any = rows.some((r) => evals[r.id].sent);
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <FlaskConical className="size-3.5" /> Experiment: which debunk tone stops the spread?
      </div>
      <div className="flex flex-col gap-2">
        {rows.map((r) => {
          const t = evals[r.id];
          const scored = t.stopped + t.forwarded;
          const rate = scored ? t.stopped / scored : null;
          return (
            <Hint key={r.id} label={r.sample} side="left">
              <div className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-2 text-xs">
                <span className="truncate">{r.label}</span>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-chart-2 transition-[width] duration-700" style={{ width: `${(rate ?? 0) * 100}%` }} />
                </div>
                <span className="w-24 text-right font-mono tabular-nums text-muted-foreground">
                  {rate === null ? `${t.sent} sent` : `${Math.round(rate * 100)}% · ${t.stopped}/${scored}`}
                </span>
              </div>
            </Hint>
          );
        })}
      </div>
      {!any ? <div className="mt-1.5 text-[11px] text-muted-foreground">Starts once the hoax is confirmed. Scores land ~2 min later.</div> : null}
    </div>
  );
}

// ── Mail Gods Queue ─────────────────────────────────────────────────────
const MAX_ATTEMPTS = 5; // Inngest default: 4 retries + the first try

/** One line saying what a letter is doing RIGHT NOW. Never just a spinner. */
function letterStatus(l: Queued, now: number): { text: string; tone: "wait" | "send" | "retry" } {
  const n = l.attempt ?? 0;
  if (l.status === "retrying" && l.retryAt) {
    const s = Math.max(0, Math.ceil((Date.parse(l.retryAt) - now) / 1000));
    const why = l.reason?.startsWith("429") ? "429" : "503";
    return { text: s > 0 ? `${why} · retry ${n + 1}/${MAX_ATTEMPTS} in ${s}s` : `retry ${n + 1}/${MAX_ATTEMPTS}…`, tone: "retry" };
  }
  if (l.status === "delivering") return { text: `sending · try ${n}/${MAX_ATTEMPTS}`, tone: "send" };
  return { text: `queued ${Math.round((now - Date.parse(l.at)) / 1000)}s`, tone: "wait" };
}

function QueueStatus({ l, now }: { l: Queued; now: number }) {
  const st = letterStatus(l, now);
  return (
    <Badge
      className={cn(
        "shrink-0",
        st.tone === "retry" && "border-lifted/40 text-lifted",
        st.tone === "send" && "border-primary/40 text-primary",
      )}
    >
      {st.tone === "send" ? <LoaderCircle className="size-3 animate-spin" /> : null}
      {st.text}
    </Badge>
  );
}
function MailGodsQueue({ state, now, className }: { state: State; now: number; className?: string }) {
  const q = state.queue;
  return (
    <Card className={className}>
      <CardHeader icon={Mails} title="Mail Gods" hint={`${q.length} queued`} right={
        <Hint label={"deliver-letter limits:\n• throttle 5 starts / 10s\n• concurrency 3 total, 1 per inbox\n• debunks get +300s priority"}>
          <Badge><Zap className="size-3" /> 5/10s · 3</Badge>
        </Hint>
      } />
      <div className="flex max-h-[22rem] min-h-0 flex-1 flex-col gap-1 overflow-auto p-3 lg:max-h-none">
        {q.length === 0 ? (
          <Empty>The Mail Gods rest.</Empty>
        ) : (
          q.map((l) => (
            <div
              key={l.letterId}
              className={cn(
                "flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs animate-in fade-in slide-in-from-right-1",
                l.kind === "debunk" ? "border-debunked/40 bg-debunked/5" : "border-border/60 bg-background",
              )}
            >
              <span>{l.kind === "debunk" ? "🧯" : "✉️"}</span>
              <span className="min-w-0 flex-1 truncate">{l.to === "you" ? "You" : pretty(l.to)}</span>
              <QueueStatus l={l} now={now} />
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

// ── Timeline ────────────────────────────────────────────────────────────
function Timeline({ state, className }: { state: State; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader icon={ScrollText} title="Timeline" hint="newest first" />
      <ol className="flex max-h-[22rem] min-h-0 flex-1 flex-col overflow-auto px-3 py-2 text-xs lg:max-h-none">
        {state.timeline.length === 0 ? <Empty>Nothing has happened. Yet.</Empty> : null}
        {state.timeline.map((l, i) => (
          <li key={l.at + i} className="flex gap-2 border-b border-border/40 py-1.5 last:border-0">
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">{time(l.at)}</span>
            <span className="min-w-0 break-words">{l.text}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

// ── How this uses all 12 primitives ─────────────────────────────────────
const PRIMITIVES: { n: number; name: string; where: string; what: string; seen: RegExp }[] = [
  { n: 1, name: "Durable steps", where: "deliver-letter", what: "check → write-to-inbox → file-receipt → mark-cursed. A retry re-runs only the failed step, so no letter is delivered twice.", seen: /opened the letter|read the Bureau/ },
  { n: 2, name: "Fail fast", where: "deliver-letter", what: "NonRetriableError for diluted, duplicate or debunked curses → onFailure issues a Curse Void Certificate.", seen: /Void Certificate/ },
  { n: 3, name: "Invoke", where: "apocalypse-countdown, investigate-outbreak", what: "step.invoke choose-apocalypse (AI) and trace-patient-zero, and wait for their results.", seen: /Apocalypse:|traced the chain/ },
  { n: 4, name: "Wait for event", where: "investigate-outbreak", what: "Pauses until a Fact-Checker presses Verify (5 min timeout).", seen: /waiting for a Fact-Checker/ },
  { n: 5, name: "Sleep + cancel", where: "apocalypse-countdown", what: "60s durable sleep; cancelOn letter.forwarded (yours) or hoax.confirmed (everyone's).", seen: /countdown started/ },
  { n: 6, name: "Concurrency keys", where: "deliver-letter", what: "3 deliveries at once, and 1 per inbox (key: event.data.to).", seen: /Mail Gods received/ },
  { n: 7, name: "Throttling", where: "deliver-letter", what: "5 starts / 10s, under the Mail Gods' own 10 / 10s rate limit.", seen: /Mail Gods received/ },
  { n: 8, name: "Debounce", where: "declare-all-clear", what: "Fires only after 30s with no new curses or forwards. Unlocks Delete.", seen: /ALL CLEAR|Premature post-mortem/ },
  { n: 9, name: "Fan-out", where: "spread-curse, investigate-outbreak", what: "One forward → 5 letter.sent events. One verdict → a debunk per victim.", seen: /forwarded the letter to/ },
  { n: 10, name: "Priority", where: "deliver-letter", what: "Debunks jump +300s ahead of queued curses.", seen: /read the Bureau's debunk/ },
  { n: 11, name: "Batching", where: "log-exposures", what: "Up to 5 curse.started events → one Redis write to the Bureau's ledger.", seen: /Bureau ledger/ },
  { n: 12, name: "Agent evals", where: "prepare-debunk, score-debunk", what: "A/B test of debunk tone (group.experiment), an immediate step.score, and a deferred scorer.", seen: /🧪|📈|📉/ },
];

function Primitives({ state, className }: { state: State; className?: string }) {
  const text = state.timeline.map((l) => l.text).join("\n");
  const seen = PRIMITIVES.filter((p) => p.seen.test(text)).length;
  return (
    <Card className={className}>
      <CardHeader icon={ListChecks} title="12 primitives" right={<Badge>{seen}/12</Badge>} />
      <div className="px-4 pt-2 text-[11px] text-muted-foreground">Each one lights up when it happens. Hover for details.</div>
      <ol className="grid min-h-0 flex-1 gap-1 overflow-auto p-2 sm:grid-cols-2 lg:grid-cols-1">
        {PRIMITIVES.map((p) => {
          const lit = p.seen.test(text);
          return (
            <Hint key={p.n} label={p.what} side="right">
              <li
                className={cn(
                  "rounded-md border px-2.5 py-1.5 transition-colors duration-500",
                  lit ? "border-primary/40 bg-primary/5" : "border-transparent",
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-medium">
                  <span className={cn("font-mono text-[10px]", lit ? "text-primary" : "text-muted-foreground")}>
                    {String(p.n).padStart(2, "0")}
                  </span>
                  <span className={cn(!lit && "text-muted-foreground")}>{p.name}</span>
                  {lit ? <span className="ml-auto size-1.5 rounded-full bg-primary" /> : null}
                </div>
                <div className="truncate pl-5 font-mono text-[10px] text-muted-foreground">{p.where}</div>
              </li>
            </Hint>
          );
        })}
      </ol>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-2 py-6 text-center text-xs text-muted-foreground">{children}</div>;
}

