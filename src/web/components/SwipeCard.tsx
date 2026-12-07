import React, { useRef, useState } from "react";
import { cn } from "cn";
import { haptic } from "../haptics";

interface SwipeCardProps {
  direction: "right" | "left";
  enabled?: boolean;
  threshold?: number;
  maxDrag?: number;
  actionLabel: string;
  actionIcon: React.ReactNode;
  actionClassName: string;
  radiusClassName?: string;
  className?: string;
  onTrigger: () => void;
  children: React.ReactNode;
}

/**
 * Mobile horizontal swipe-action shell (iOS Mail / Reminders style).
 * Renders the reveal layer only while actively swiping so cards at rest keep
 * their exact shadows and borders with zero bleed.
 */
export function SwipeCard({
  direction,
  enabled = true,
  threshold = 80,
  maxDrag = 112,
  actionLabel,
  actionIcon,
  actionClassName,
  radiusClassName = "rounded-xl",
  className,
  onTrigger,
  children,
}: SwipeCardProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const state = useRef({
    active: false,
    locked: false,
    ticked: false,
    startX: 0,
    startY: 0,
    lastOffset: 0,
    lockTime: 0,
    suppressClickUntil: 0,
  });

  const sign = direction === "right" ? 1 : -1;

  const onTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-gallery], input, textarea, select")) return;
    const t = e.touches[0]!;
    state.current.active = true;
    state.current.locked = false;
    state.current.ticked = false;
    state.current.startX = t.clientX;
    state.current.startY = t.clientY;
    state.current.lastOffset = 0;
    state.current.lockTime = 0;
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const st = state.current;
    if (!st.active) return;
    if (e.touches.length !== 1) {
      st.active = false;
      st.locked = false;
      st.ticked = false;
      st.lastOffset = 0;
      setDragging(false);
      setOffset(0);
      return;
    }
    const t = e.touches[0]!;
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    const along = dx * sign;

    if (!st.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (along <= 0 || Math.abs(dx) < Math.abs(dy) * 1.5) {
        st.active = false;
        return;
      }
      st.locked = true;
      st.lockTime = performance.now();
      setDragging(true);
    }

    const clamped = Math.max(0, along);
    const damped =
      clamped <= threshold
        ? clamped
        : Math.min(maxDrag, threshold + (clamped - threshold) * 0.35);
    const next = damped * sign;
    st.lastOffset = next;
    setOffset(next);

    if (!st.ticked && damped >= threshold) {
      st.ticked = true;
      haptic("medium");
    } else if (st.ticked && damped < threshold * 0.85) {
      st.ticked = false;
    }
  };

  const finish = () => {
    const st = state.current;
    if (!st.active) return;
    const absLast = Math.abs(st.lastOffset);
    const elapsed = Math.max(1, performance.now() - st.lockTime);
    const velocity = st.locked ? absLast / elapsed : 0;
    const triggered = st.locked && (absLast >= threshold || (absLast >= 32 && velocity > 0.11));
    if (st.locked) st.suppressClickUntil = Date.now() + 300;
    st.active = false;
    st.locked = false;
    st.ticked = false;
    st.lastOffset = 0;
    setDragging(false);
    setOffset(0);
    if (triggered) onTrigger();
  };

  const onClickCapture = (e: React.MouseEvent) => {
    if (Date.now() < state.current.suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const absOffset = Math.abs(offset);
  const ready = absOffset >= threshold;

  return (
    <div
      className={cn(
        "relative",
        enabled && "touch-pan-y",
        absOffset > 0 && "overflow-hidden",
        absOffset > 0 && radiusClassName,
        className
      )}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={finish}
      onTouchCancel={finish}
      onClickCapture={onClickCapture}
    >
      {absOffset > 0 && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center gap-1.5 px-4 text-[13px] font-medium select-none",
            radiusClassName,
            direction === "right" ? "justify-start" : "justify-end",
            actionClassName
          )}
        >
          <span
            className={cn(
              "inline-flex items-center gap-1.5 transition-[scale,opacity] duration-(--duration-state) ease-(--easing-state)",
              ready ? "scale-105 opacity-100" : "scale-95 opacity-75"
            )}
          >
            {actionIcon}
            <span>{actionLabel}</span>
          </span>
        </div>
      )}
      <div
        className={cn(
          !dragging && "transition-transform duration-[220ms] ease-(--easing-enter) motion-reduce:transition-none"
        )}
        style={absOffset > 0 ? { transform: `translate3d(${offset}px, 0, 0)` } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
