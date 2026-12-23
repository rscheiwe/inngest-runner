import * as React from "react";
import { cn } from "@/lib/utils";

/** shadcn-style Card, sized to match media-strategy's panels. */
export function Card({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="card"
      className={cn("flex min-w-0 flex-col rounded-xl border border-border/70 bg-card text-card-foreground shadow-sm", className)}
      {...props}
    />
  );
}

export function CardHeader({
  icon: Icon,
  title,
  hint,
  right,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <h2 className="shrink-0 whitespace-nowrap text-sm font-medium">{title}</h2>
      {hint ? <span className="min-w-0 truncate text-xs whitespace-nowrap text-muted-foreground">{hint}</span> : null}
      <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">{right}</div>
    </header>
  );
}

export function Badge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
