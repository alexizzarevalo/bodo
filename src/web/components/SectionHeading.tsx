import React from "react";

export function SectionHeading({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h2 className="mb-2.5 flex items-baseline gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
      {children}
      {count !== undefined && count > 0 && (
        <span className="font-mono font-normal tracking-normal tabular-nums">{count}</span>
      )}
    </h2>
  );
}
