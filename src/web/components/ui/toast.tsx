import * as React from "react"
import {
  Toast as ToastPrimitive,
  ToastAction,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
} from "@ui-sdk/react/toast"

function Toaster() {
  return (
    <ToastRegion
      side="bottom"
      align="center"
      expanded
      className="mb-4 h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*8px)] w-[min(24rem,calc(100vw-2rem))]"
    >
      {(item) => (
        <ToastPrimitive className="absolute inset-x-0 bottom-0 flex h-(--toast-height) translate-x-(--toast-swipe-x,0px) translate-y-[calc(-1*(var(--toast-offset)+var(--toast-index)*8px)+var(--toast-swipe-y,0px))] items-center justify-between gap-3 rounded-xl bg-popover py-2 pr-2 pl-3.5 text-sm text-popover-foreground shadow-(--elevation-overlay) transition-[translate,opacity] duration-(--duration-overlay) ease-(--easing-enter) outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-ending-style:opacity-0 data-ending-style:duration-(--duration-overlay-exit) data-starting-style:opacity-0 data-swiping:transition-none motion-reduce:transition-[opacity]">
          <div className="min-w-0 py-1">
            <ToastTitle className="truncate font-medium" />
            <ToastDescription className="text-[13px] text-pretty text-muted-foreground" />
          </div>
          {item.action && (
            <ToastAction className="relative inline-flex h-8 shrink-0 items-center rounded-lg px-2.5 font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5" />
          )}
        </ToastPrimitive>
      )}
    </ToastRegion>
  )
}

export { Toaster, toast }
