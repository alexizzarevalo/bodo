import React from "react";

export function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 text-[15px] font-semibold text-foreground">{children}</h2>;
}
