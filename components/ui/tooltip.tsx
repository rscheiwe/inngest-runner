"use client";
/** Borrowed from media-strategy: Radix tooltip + the Hint wrapper. */
import * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

export const TooltipProvider = TooltipPrimitive.Provider;

export function Hint({
  label,
  side = "top",
  wrap = false,
  className,
  children,
}: {
  label?: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  wrap?: boolean;
  className?: string;
  children: React.ReactElement;
}) {
  if (label === null || label === undefined || label === "") return children;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>
        {wrap ? <span className={cn("inline-flex", className)}>{children}</span> : children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-50 max-w-xs overflow-hidden rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs whitespace-pre-line text-slate-100 shadow-md"
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
