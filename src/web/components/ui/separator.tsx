import * as React from "react"
import { Separator as SeparatorPrimitive } from "@ui-sdk/react/separator"
import { cn } from "cn"

function Separator({
  className,
  ...props
}: Omit<React.ComponentProps<typeof SeparatorPrimitive>, "className"> & {
  className?: string
}) {
  return (
    <SeparatorPrimitive
      className={cn(
        "shrink-0 bg-border data-horizontal:h-(--border-hairline) data-horizontal:w-full data-vertical:w-(--border-hairline) data-vertical:self-stretch",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
