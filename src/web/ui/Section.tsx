import React from "react";

interface SectionProps {
  title: string;
  emptyText?: string;
  isEmpty?: boolean;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}

export function Section({ title, emptyText, isEmpty, children, footer }: SectionProps) {
  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">{title}</h2>
      </div>
      {isEmpty ? <div className="empty">{emptyText}</div> : children}
      {footer}
    </section>
  );
}
