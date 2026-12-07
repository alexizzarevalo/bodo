import React from "react";
import { cn } from "cn";

/** Same drawing as favicon.svg. The two dots double as the connection light. */
export function Logo({ live, label, className }: { live: boolean; label: string; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={20} height={20} role="img" aria-label={label} className={cn("size-5 shrink-0", className)}>
      <g fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round">
        <path d="M5 12H25" />
        <path d="M15 4V29" />
        <path d="M9 18.5L5.5 24.5" />
        <path d="M21 18.5L24.5 24.5" />
      </g>
      <g className={cn("transition-[fill]", live ? "fill-success" : "fill-muted-foreground/60")}>
        <circle cx="22.2" cy="5" r="2.3" />
        <circle cx="27.9" cy="5" r="2.3" />
      </g>
    </svg>
  );
}
