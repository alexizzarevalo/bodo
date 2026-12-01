import React from "react";
import { cn } from "cn";

export type StatusTone = "neutral" | "live" | "warn" | "danger";

interface StatusDotProps {
  tone?: StatusTone;
  pulse?: boolean;
  label?: string;
  className?: string;
}

export function StatusDot({
  tone = "neutral",
  pulse = false,
  label,
  className,
}: StatusDotProps) {
  return (
    <span
      className={cn(
        "pointer-events-none inline-flex h-5 w-3.5 shrink-0 items-center justify-center",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block size-[7px] rounded-full",
          tone === "neutral" && "bg-muted-foreground/60",
          tone === "live" && "bg-(--status-live)",
          tone === "warn" && "bg-(--status-warn)",
          tone === "danger" && "bg-(--status-danger)",
          pulse && tone === "live" && "ring-[3px] ring-(--status-live)/20"
        )}
      />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
