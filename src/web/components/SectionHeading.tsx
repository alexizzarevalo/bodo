import React from "react";

export function SectionHeading({ children }: { children: string }) {
  return <h2 data-motion={`h:${children}`} className="mb-2 text-[15px] font-semibold text-foreground">{children}</h2>;
}
