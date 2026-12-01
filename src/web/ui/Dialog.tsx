import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "./Button";

interface DialogProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EXIT_MS = 150;

export function Dialog({ title, onClose, children }: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pointerDownOnBackdrop = useRef(false);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);
  const [phase, setPhase] = useState<"entering" | "open" | "closing">("entering");

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setPhase("closing");
    setTimeout(() => {
      onClose();
    }, EXIT_MS);
  }, [onClose]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setPhase("open");
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    returnFocusTo.current = document.activeElement as HTMLElement | null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const isCoarse = window.matchMedia("(pointer: coarse)").matches;
    if (!isCoarse) {
      const panel = panelRef.current;
      const firstInput = panel?.querySelector<HTMLElement>("textarea, input, select");
      const fallback = panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstInput || fallback || panel)?.focus();
    } else {
      panelRef.current?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const nodes = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (nodes.length === 0) return;
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      returnFocusTo.current?.focus?.();
    };
  }, [requestClose]);

  return (
    <div
      className="backdrop"
      data-state={phase}
      onPointerDown={(e) => {
        pointerDownOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdrop.current && e.target === e.currentTarget) {
          requestClose();
        }
        pointerDownOnBackdrop.current = false;
      }}
    >
      <div
        ref={panelRef}
        className="panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="panel-head">
          <h2 id={titleId} className="panel-title">
            {title}
          </h2>
          <Button variant="ghost" size="sm" onClick={requestClose}>
            Close
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function DialogFooter({ children }: { children: React.ReactNode }) {
  return <div className="dialog-footer">{children}</div>;
}
