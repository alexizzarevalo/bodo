import React from "react";

export type StatusTone = "neutral" | "live" | "warn" | "danger";

interface StatusDotProps {
  tone?: StatusTone;
  pulse?: boolean;
  label?: string;
}

export function StatusDot({ tone = "neutral", pulse = false, label }: StatusDotProps) {
  const cls = ["dot", tone !== "neutral" ? tone : "", pulse ? "pulse" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className="dot-slot">
      <span className={cls} aria-hidden="true" />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
