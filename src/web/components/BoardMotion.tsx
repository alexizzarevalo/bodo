import React from "react";

/** Data ids mapped to the element that shows them. A changed id is a new arrival. */
export type Arrivals = ReadonlyMap<string, string>;

interface BoardMotionProps {
  /** Everything on the board worth noticing, whether or not it has a row right now. */
  known: Arrivals;
  /** Changing what is being looked at is not an arrival. */
  scope: string;
  /** Called with arrivals that landed where they can't be seen. */
  onMissed: (ids: string[]) => void;
  children: React.ReactNode;
}

interface Snapshot {
  tops: Map<string, number>;
  anchor: string[];
}

const ARRIVE_MS = 360;
const ARRIVE_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const HIGHLIGHT_MS = 5000;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Page position from layout alone, so animations in flight don't skew it. */
function layoutTop(el: HTMLElement): number {
  let top = 0;
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) {
    top += node.offsetTop;
  }
  return top;
}

/**
 * Slides new rows in and glides the rest out of their way. Rows opt in with
 * data-motion. A class because only getSnapshotBeforeUpdate sees the page as
 * it was just before React changes it.
 */
export class BoardMotion extends React.Component<BoardMotionProps> {
  private root = React.createRef<HTMLElement>();
  private unseen = new Set<string>();

  private elements(): Map<string, HTMLElement> {
    const out = new Map<string, HTMLElement>();
    for (const el of this.root.current?.querySelectorAll<HTMLElement>("[data-motion]") ?? []) {
      out.set(el.dataset.motion!, el);
    }
    return out;
  }

  override componentDidMount() {
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  override componentWillUnmount() {
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  private onVisibility = () => {
    if (document.hidden) return;
    const els = this.elements();
    for (const id of this.unseen) highlight(els.get(id));
    this.unseen.clear();
  };

  override getSnapshotBeforeUpdate(): Snapshot {
    const tops = new Map<string, number>();
    const visible: string[] = [];
    for (const [id, el] of this.elements()) {
      const top = layoutTop(el);
      tops.set(id, top);
      if (top >= scrollY && top < scrollY + innerHeight) visible.push(id);
    }

    // Hold the page still around a field being typed in, or wherever it is scrolled to
    const active = document.activeElement;
    const typingIn =
      active instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(active.tagName)
        ? active.closest<HTMLElement>("[data-motion]")?.dataset.motion
        : undefined;
    return { tops, anchor: typingIn ? [typingIn] : scrollY > 8 ? visible : [] };
  }

  override componentDidUpdate(prev: BoardMotionProps, _state: unknown, before: Snapshot) {
    if (prev.scope !== this.props.scope) return;

    const els = this.elements();
    const after = new Map([...els].map(([id, el]) => [id, layoutTop(el)]));
    const arrived = new Set<string>();
    if (prev.known !== this.props.known) {
      for (const [key, id] of this.props.known) if (!prev.known.has(key)) arrived.add(id);
    }

    // The first row that is still above the one that followed it didn't change
    // places itself, so any shift came from something above it.
    const held = before.anchor.filter((id) => after.has(id));
    const anchor = held.find((id, i) => i === held.length - 1 || after.get(id)! < after.get(held[i + 1]!)!);
    const scrolledFrom = scrollY;
    if (anchor) {
      const shift = after.get(anchor)! - before.tops.get(anchor)!;
      if (shift) window.scrollBy({ top: shift, behavior: "instant" });
    }
    const scrolled = scrollY - scrolledFrom;

    const still = reducedMotion();
    const inView = (top: number) => top > scrollY - innerHeight && top < scrollY + innerHeight;
    for (const [id, el] of els) {
      const top = after.get(id)!;
      const was = before.tops.get(id);
      if (was !== undefined) {
        const delta = was + scrolled - top;
        // Additive, so a second arrival mid-glide adds to the first instead of restarting it
        if (delta && !still && (inView(top) || inView(was + scrolled))) {
          el.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], {
            duration: ARRIVE_MS,
            easing: ARRIVE_EASING,
            composite: "add",
          });
        }
      } else if (arrived.has(id)) {
        el.animate(
          still
            ? [{ opacity: 0 }, {}]
            : [{ opacity: 0, transform: "translateY(-20px) scale(0.96)" }, {}],
          { duration: still ? 200 : ARRIVE_MS, easing: ARRIVE_EASING }
        );
      }
    }

    const missed: string[] = [];
    for (const id of arrived) {
      const el = els.get(id);
      if (document.hidden) this.unseen.add(id);
      else highlight(el);
      const top = after.get(id);
      const visible =
        el && top !== undefined && top >= scrollY - 4 && top + Math.min(el.offsetHeight, 48) <= scrollY + innerHeight;
      if (!visible) missed.push(id);
    }
    if (missed.length > 0) this.props.onMissed(missed);
  }

  override render() {
    return <main ref={this.root}>{this.props.children}</main>;
  }
}

function highlight(el: HTMLElement | undefined) {
  if (!el?.hasAttribute("data-highlight")) return;
  const tint = "color-mix(in oklab, var(--status-live) 14%, transparent)";
  el.animate(
    [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.6 }, {}],
    { duration: HIGHLIGHT_MS, easing: "ease" }
  );
}
