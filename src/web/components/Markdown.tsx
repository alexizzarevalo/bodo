import React, { useLayoutEffect, useRef, useState } from "react";
import { cn } from "cn";
import { t3LinkProps } from "../utils";
import { useAnimateLayout } from "./BoardMotion";

/**
 * The small subset of Markdown agents use in status updates: fenced code,
 * inline code, bold, links, bare URLs and lists. Builds React nodes, so
 * message text can never inject HTML.
 */
const INLINE =
  /(`+)([^`\n]+?)\1(?!`)|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(((?:https?:\/\/|t3-thread:\/\/|t3code:\/\/)[^\s)]+)\)|(https?:\/\/[^\s<>"'`]+)/g;

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const props =
    href.startsWith("t3-thread://") || href.startsWith("t3code://")
      ? t3LinkProps(href)
      : { href, target: "_blank", rel: "noreferrer" };
  return (
    <a
      {...props}
      className="rounded-xs text-foreground underline decoration-foreground/30 underline-offset-3 transition-colors outline-none hover:decoration-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </a>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    let end = m.index + m[0].length;
    const key = m.index;
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[2] !== undefined) {
      out.push(
        <code
          key={key}
          className="rounded-sm bg-foreground/6 px-1 py-px font-mono text-[0.92em] text-foreground box-decoration-clone"
        >
          {m[2]}
        </code>
      );
    } else if (m[3] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(m[3])}
        </strong>
      );
    } else if (m[4] !== undefined) {
      out.push(
        <ExternalLink key={key} href={m[5]!}>
          {m[4]}
        </ExternalLink>
      );
    } else {
      // Trailing punctuation belongs to the sentence, and ")" only when unbalanced.
      let url = m[6]!.replace(/[.,;:!?*]+$/, "");
      if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1);
      end = m.index + url.length;
      out.push(
        <ExternalLink key={key} href={url}>
          {url.replace(/^https?:\/\/(www\.)?/, "")}
        </ExternalLink>
      );
    }
    last = end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = text.trim().split(/^```[^\n]*\n([\s\S]*?)(?:\n```[ \t]*$|$(?![\s\S]))/m);
  return (
    <div className={cn("wrap-anywhere", className)}>
      {blocks.map((block, i) => {
        if (i % 2 === 1) {
          return (
            <pre
              key={i}
              className="my-1.5 rounded-md bg-foreground/6 px-2.5 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground"
            >
              {block}
            </pre>
          );
        }
        const body = block.replace(/^\n+|\n+$/g, "");
        if (!body) return null;
        return (
          <React.Fragment key={i}>
            {body.split("\n").map((line, j) => {
              const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
              if (item) {
                return (
                  <div key={j} className="flex gap-1.5">
                    <span className="shrink-0 tabular-nums">{item[1] ? `${item[1]}.` : "•"}</span>
                    <span className="min-w-0">{renderInline(item[2]!)}</span>
                  </div>
                );
              }
              const heading = /^#{1,4}\s+(.*)$/.exec(line);
              if (heading) {
                return (
                  <div key={j} className="font-semibold text-foreground">
                    {renderInline(heading[1]!)}
                  </div>
                );
              }
              return line.trim() ? (
                <div key={j}>{renderInline(line)}</div>
              ) : (
                <div key={j} className="h-[0.5em]" />
              );
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** One line of plain text for dense rows: the same message without its markup. */
export function plainText(text: string): string {
  return text
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/\[([^\]\n]+)\]\((?:https?|t3-thread|t3code):\/\/[^\s)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

interface ClampedMarkdownProps {
  text: string;
  /** Longer text that shows along with the rest. */
  details?: string | null;
  className?: string;
  /** What this is, for a screen reader hearing only "More". */
  label?: string;
  /** Whether the `o` key opens it. */
  hotkey?: boolean;
  /** Set when whatever this sits in opens and closes it, instead of its own button. */
  open?: boolean;
  /** How many lines show while it is closed. */
  lines?: number;
}

/** Clamps to three lines and offers the rest only when there is more to see. */
export function ClampedMarkdown({
  text,
  details,
  className,
  label,
  hotkey,
  open,
  lines = 3,
}: ClampedMarkdownProps) {
  const animateLayout = useAnimateLayout();
  const ref = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  const expanded = open ?? opened;
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  // One line ends in an ellipsis, which a fade can't do
  if (lines === 1 && !expanded && open !== undefined) {
    return (
      <div className={className}>
        <p className="truncate">{plainText(text)}</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div ref={ref} style={expanded ? undefined : { maxHeight: `${lines}lh` }} className={cn(
          !expanded && "overflow-hidden",
          !expanded &&
            overflows &&
            "mask-[linear-gradient(to_bottom,#000_calc(100%-1lh),transparent)]"
        )}>
        <Markdown text={text} />
      </div>
      {expanded && details && (
        <Markdown text={details} className="mt-2 text-[15px] leading-normal text-muted-foreground" />
      )}
      {open === undefined && (overflows || expanded || details) && (
        <button
          type="button"
          aria-expanded={expanded}
          data-toggle={hotkey ? "" : undefined}
          onClick={() => animateLayout(() => setOpened((v) => !v))}
          className="relative mt-0.5 rounded-sm text-[13px] font-medium text-foreground/80 transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3"
        >
          {expanded ? "Less" : "More"}
          {label && <span className="sr-only"> {label}</span>}
        </button>
      )}
    </div>
  );
}
