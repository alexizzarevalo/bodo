import React, { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { haptic } from "../haptics";
import { StatusDot, type StatusTone } from "./StatusDot";

export interface Banner {
  id: string;
  tone: StatusTone;
  title: string;
  meta: string;
}

const SHOW_MS = 6000;
const EXIT_MS = 170;
const MAX_SHOWN = 3;

interface ArrivalBannersProps {
  banners: Banner[];
  onOpen: (id: string) => void;
  onDismiss: (id: string) => void;
}

/** Announces arrivals whose row is out of view. Newest at the bottom edge. */
export function ArrivalBanners({ banners, onOpen, onDismiss }: ArrivalBannersProps) {
  const [held, setHeld] = useState(false);
  const shown = banners.slice(0, MAX_SHOWN);

  function open(id: string) {
    // The card goes away under the pointer, so no leave event follows
    setHeld(false);
    onOpen(id);
  }

  return (
    <div
      role="status"
      onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="arrival-banners pointer-events-none fixed inset-x-0 bottom-[calc(1rem+max(env(safe-area-inset-bottom,0px),var(--kb-inset,0px)))] z-40 mx-auto w-[min(24rem,calc(100%-2rem))]"
    >
      {shown.map((b, i) => (
        <BannerCard key={b.id} banner={b} index={i} held={held} onOpen={open} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function BannerCard({
  banner,
  index,
  held,
  onOpen,
  onDismiss,
}: {
  banner: Banner;
  index: number;
  held: boolean;
  onOpen: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [pageHidden, setPageHidden] = useState(document.hidden);
  const remainingRef = useRef(SHOW_MS);
  const drag = useRef({ active: false, startY: 0, lastY: 0, startTime: 0, swiped: false });
  const paused = held || focused || pressed || dragY !== 0 || pageHidden;

  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (paused || leaving) return;
    const startedAt = performance.now();
    const timer = setTimeout(() => {
      remainingRef.current = 0;
      setLeaving(true);
    }, Math.max(0, remainingRef.current));
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (performance.now() - startedAt));
    };
  }, [paused, leaving]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => onDismiss(banner.id), EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving, banner.id, onDismiss]);

  function open() {
    if (drag.current.swiped) {
      drag.current.swiped = false;
      return;
    }
    setLeaving(true);
    onOpen(banner.id);
  }

  return (
    <button
      type="button"
      onClick={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) return;
        drag.current = {
          active: true,
          startY: e.touches[0]!.clientY,
          lastY: 0,
          startTime: performance.now(),
          swiped: false,
        };
      }}
      onTouchMove={(e) => {
        if (!drag.current.active) return;
        if (e.touches.length !== 1) {
          drag.current.active = false;
          drag.current.lastY = 0;
          setDragY(0);
          return;
        }
        const rawDy = e.touches[0]!.clientY - drag.current.startY;
        const dy = rawDy >= 0 ? rawDy : -Math.min(14, Math.sqrt(-rawDy) * 2);
        if (Math.abs(rawDy) > 6) drag.current.swiped = true;
        drag.current.lastY = dy;
        setDragY(dy);
      }}
      onTouchEnd={() => {
        if (!drag.current.active) return;
        const elapsed = Math.max(1, performance.now() - drag.current.startTime);
        const velocity = drag.current.lastY / elapsed;
        const shouldDismiss = drag.current.lastY >= 32 || (drag.current.lastY >= 14 && velocity > 0.11);
        drag.current.active = false;
        drag.current.lastY = 0;
        setDragY(0);
        if (shouldDismiss) {
          haptic("light");
          setLeaving(true);
        }
      }}
      onTouchCancel={() => {
        drag.current.active = false;
        drag.current.lastY = 0;
        setDragY(0);
      }}
      data-leaving={leaving || undefined}
      // Nearer the edge is on top, so shadows fall away from it
      style={
        {
          "--banner-index": index,
          zIndex: MAX_SHOWN - index,
          ...(dragY !== 0
            ? {
                transform: `translate3d(0, calc(var(--banner-index) * -4.5rem + ${dragY}px), 0)`,
                opacity: dragY > 0 ? Math.max(0.25, 1 - dragY / 90) : 1,
                transition: "none",
              }
            : {}),
        } as React.CSSProperties
      }
      className={cn(
        "arrival-banner absolute inset-x-0 bottom-0 flex h-16 items-center gap-3 rounded-2xl bg-popover px-4 text-left text-popover-foreground shadow-(--elevation-overlay) outline-none active:scale-[0.97] focus-visible:ring-3 focus-visible:ring-ring/50",
        leaving ? "pointer-events-none" : "pointer-events-auto"
      )}
    >
      <StatusDot tone={banner.tone} pulse={banner.tone === "live"} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] leading-[22px] font-medium">{banner.title}</span>
        <span className="block truncate text-[13px] leading-5 text-muted-foreground">{banner.meta}</span>
      </span>
    </button>
  );
}
