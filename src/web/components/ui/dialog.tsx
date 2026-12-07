"use client"

import * as React from "react"
import {
  Dialog,
  DialogBackdrop as DialogBackdropPrimitive,
  DialogClose,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogShortcut as DialogShortcutPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger,
} from "@ui-sdk/react/dialog"
import { renderElement, type PartProps } from "@ui-sdk/react/primitive"
import { XIcon } from "lucide-react"
import { cn } from "cn"

function DialogOverlay({
  className,
  ...props
}: Omit<React.ComponentProps<typeof DialogBackdropPrimitive>, "className"> & {
  className?: string
}) {
  return (
    <DialogBackdropPrimitive
      className={cn(
        "fixed inset-0 bg-black/50 transition-opacity duration-(--duration-overlay) ease-(--easing-enter) data-ending-style:opacity-0 data-ending-style:duration-(--duration-overlay-exit) data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeLabel = "Close",
  mobileSheet = true,
  overlay = <DialogOverlay />,
  ...props
}: Omit<React.ComponentProps<typeof DialogContentPrimitive>, "className"> & {
  className?: string
  showCloseButton?: boolean
  /** The close button's accessible name. */
  closeLabel?: string
  /** Anchor as a bottom sheet with swipe-to-dismiss on mobile viewports. */
  mobileSheet?: boolean
  /** The backdrop behind the dialog. Pass your own, or `null` for none. */
  overlay?: React.ReactElement | null
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const [dragY, setDragY] = React.useState(0)
  const dragState = React.useRef<{
    active: boolean
    locked: boolean
    startX: number
    startY: number
    lastY: number
    lockTime: number
  }>({ active: false, locked: false, startX: 0, startY: 0, lastY: 0, lockTime: 0 })

  const onTouchStart = mobileSheet
    ? (e: React.TouchEvent<HTMLDivElement>) => {
        if (window.innerWidth >= 640 || e.touches.length !== 1) return
        if (e.currentTarget.scrollTop > 1) return
        const target = e.target as HTMLElement | null
        if (target?.closest("input, textarea, select, [data-gallery]")) return
        const t = e.touches[0]!
        dragState.current = {
          active: true,
          locked: false,
          startX: t.clientX,
          startY: t.clientY,
          lastY: 0,
          lockTime: 0,
        }
      }
    : undefined

  const onTouchMove = mobileSheet
    ? (e: React.TouchEvent<HTMLDivElement>) => {
        const st = dragState.current
        if (!st.active) return
        if (e.touches.length !== 1) {
          st.active = false
          st.locked = false
          st.lastY = 0
          setDragY(0)
          return
        }
        const t = e.touches[0]!
        const dx = t.clientX - st.startX
        const dy = t.clientY - st.startY
        if (!st.locked) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
          if (dy <= 0 || dy < Math.abs(dx) * 1.2 || e.currentTarget.scrollTop > 1) {
            st.active = false
            return
          }
          st.locked = true
          st.lockTime = performance.now()
        }
        const nextY = Math.max(0, dy)
        st.lastY = nextY
        setDragY(nextY)
      }
    : undefined

  const finishDrag = mobileSheet
    ? () => {
        const st = dragState.current
        if (!st.active) return
        const elapsed = Math.max(1, performance.now() - st.lockTime)
        const velocity = st.locked ? st.lastY / elapsed : 0
        const shouldClose = st.locked && (st.lastY >= 80 || (st.lastY >= 32 && velocity > 0.11))
        st.active = false
        st.locked = false
        st.lastY = 0
        setDragY(0)
        if (shouldClose) closeRef.current?.click()
      }
    : undefined

  const closeButton = (
    <DialogClose
      ref={closeRef}
      className={cn(
        "absolute top-5 right-4 flex size-7 items-center justify-center rounded-md opacity-70 transition-[scale,opacity] duration-(--duration-state) ease-(--easing-state) outline-none after:absolute after:-inset-2 hover:opacity-100 active:scale-[0.97] focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        !showCloseButton && "sr-only pointer-events-none"
      )}
      tabIndex={showCloseButton ? undefined : -1}
    >
      <XIcon aria-hidden="true" />
      <span className="sr-only">{closeLabel}</span>
    </DialogClose>
  )

  return (
    <>
      {overlay}
      <DialogContentPrimitive
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={finishDrag}
        onTouchCancel={finishDrag}
        style={
          dragY > 0
            ? { transform: `translate3d(0, ${dragY}px, 0)`, transition: "none" }
            : undefined
        }
        className={cn(
          "fixed top-1/2 left-1/2 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-6 text-popover-foreground shadow-(--elevation-overlay) transition-[opacity,scale,translate,transform] duration-(--duration-overlay) ease-(--easing-enter) outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-(--duration-overlay-exit) data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-opacity motion-reduce:data-starting-style:scale-100 motion-reduce:data-ending-style:scale-100 sm:max-w-lg",
          mobileSheet &&
            "max-sm:top-auto max-sm:right-0 max-sm:bottom-(--kb-inset,0px) max-sm:left-0 max-sm:max-h-[calc(100dvh-var(--kb-inset,0px)-2rem)] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-t-2xl max-sm:rounded-b-none max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(1rem,calc(1.5rem+env(safe-area-inset-bottom,0px)-var(--kb-inset,0px)))] max-sm:data-starting-style:translate-y-full max-sm:data-starting-style:scale-100 max-sm:data-starting-style:opacity-100 max-sm:data-ending-style:translate-y-full max-sm:data-ending-style:scale-100 max-sm:data-ending-style:opacity-100 motion-reduce:max-sm:data-starting-style:translate-y-0 motion-reduce:max-sm:data-starting-style:opacity-0 motion-reduce:max-sm:data-ending-style:translate-y-0 motion-reduce:max-sm:data-ending-style:opacity-0",
          className
        )}
        {...props}
      >
        {typeof children === "function" ? (
          (state) => (
            <>
              {mobileSheet && (
                <div
                  aria-hidden="true"
                  className="mx-auto -mb-1 h-1 w-9 shrink-0 rounded-full bg-foreground/20 sm:hidden"
                />
              )}
              {children(state)}
              {closeButton}
            </>
          )
        ) : (
          <>
            {mobileSheet && (
              <div
                aria-hidden="true"
                className="mx-auto -mb-1 h-1 w-9 shrink-0 rounded-full bg-foreground/20 sm:hidden"
              />
            )}
            {children}
            {closeButton}
          </>
        )}
      </DialogContentPrimitive>
    </>
  )
}

function DialogHeader({
  className,
  render,
  ...props
}: Omit<PartProps<"div">, "className"> & { className?: string }) {
  return renderElement(
    "div",
    {
      "data-slot": "dialog-header",
      className: cn(
        "flex flex-col gap-1.5 px-6 text-center sm:pr-6 sm:pl-0 sm:text-left",
        className
      ),
      ...props,
    },
    render
  )
}

function DialogFooter({
  className,
  render,
  ...props
}: Omit<PartProps<"div">, "className"> & { className?: string }) {
  return renderElement(
    "div",
    {
      "data-slot": "dialog-footer",
      className: cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      ),
      ...props,
    },
    render
  )
}

function DialogTitle({
  className,
  ...props
}: Omit<React.ComponentProps<typeof DialogTitlePrimitive>, "className"> & {
  className?: string
}) {
  return (
    <DialogTitlePrimitive
      className={cn(
        "text-base leading-snug font-medium text-balance",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: Omit<
  React.ComponentProps<typeof DialogDescriptionPrimitive>,
  "className"
> & {
  className?: string
}) {
  return (
    <DialogDescriptionPrimitive
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function DialogShortcut({
  className,
  ...props
}: Omit<React.ComponentProps<typeof DialogShortcutPrimitive>, "className"> & {
  className?: string
}) {
  return (
    <DialogShortcutPrimitive
      className={cn(
        "text-xs tracking-widest text-muted-foreground in-[.bg-primary]:text-primary-foreground/70 in-[.text-destructive]:text-current",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogShortcut,
  DialogTitle,
  DialogTrigger,
}
