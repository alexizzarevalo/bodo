import React from "react";

interface RowProps {
  leading?: React.ReactNode;
  title: React.ReactNode;
  context?: React.ReactNode;
  time?: string;
  body?: React.ReactNode;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  afterHeader?: React.ReactNode;
  children?: React.ReactNode;
}

function ChevronRight({ open }: { open: boolean }) {
  return (
    <svg
      className={`chevron-icon ${open ? "open" : ""}`}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.5 2.5L8 6L4.5 9.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Row({
  leading,
  title,
  context,
  time,
  body,
  expandable = false,
  expanded = false,
  onToggle,
  afterHeader,
  children,
}: RowProps) {
  const headerContent = (
    <>
      <div className="row-head">
        <div className="row-subject">
          {leading}
          <div className="row-subject-text">
            <span className="row-title">{title}</span>
            {context && <span className="row-context">{context}</span>}
          </div>
        </div>
        <div className="row-right">
          {time && <span className="time">{time}</span>}
          {expandable && <ChevronRight open={expanded} />}
        </div>
      </div>
      {body && <div className={`row-body ${leading ? "indented" : ""}`}>{body}</div>}
    </>
  );

  return (
    <div className="row">
      {expandable ? (
        <button
          type="button"
          className="row-trigger"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {headerContent}
        </button>
      ) : (
        <div className="row-static">{headerContent}</div>
      )}
      {afterHeader}
      {expanded && children && <div className="row-expanded">{children}</div>}
    </div>
  );
}
