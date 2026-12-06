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
      <span className="relative flex size-[7px] items-center justify-center">
        {pulse && tone === "live" && (
          <span
            aria-hidden="true"
            className="bodo-radar-ring absolute inset-0 rounded-full bg-success/55"
          />
        )}
        <span
          aria-hidden="true"
          className={cn(
            "relative block size-[7px] rounded-full",
            tone === "neutral" && "bg-muted-foreground/60",
            tone === "live" && "bg-success",
            tone === "warn" && "bg-warning",
            tone === "danger" && "bg-destructive",
            pulse && tone === "live" && "ring-[2.5px] ring-success/20"
          )}
        />
      </span>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
