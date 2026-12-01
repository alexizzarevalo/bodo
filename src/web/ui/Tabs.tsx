import React from "react";

export interface TabItem<T extends string> {
  value: T;
  label: string;
}

interface TabsProps<T extends string> {
  items: Array<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: "bar" | "segment";
  mode?: "filter" | "tab";
  ariaLabel: string;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  variant = "bar",
  mode = "filter",
  ariaLabel,
}: TabsProps<T>) {
  const cls = `tabs ${variant === "bar" ? "tabs-bar" : "tabs-segment"}`;

  if (mode === "tab") {
    return (
      <div className={cls} role="tablist" aria-label={ariaLabel}>
        {items.map((item) => {
          const active = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              className={`tab-btn ${active ? "active" : ""}`}
              onClick={() => onChange(item.value)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <nav className={cls} aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            className={`tab-btn ${active ? "active" : ""}`}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
