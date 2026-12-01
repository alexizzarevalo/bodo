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
          {expandable && (
            <span className={`chevron ${expanded ? "open" : ""}`} aria-hidden="true">
              ›
            </span>
          )}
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
