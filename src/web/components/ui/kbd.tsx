import * as React from "react"
import { cn } from "cn"

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-foreground/6 px-1 font-mono text-[11px] text-muted-foreground select-none",
        className
      )}
      {...props}
    />
  )
}

export { Kbd }
