import React, { useEffect, useId, useRef, useState } from "react";
import { copyText } from "../utils";
import { Button } from "./Button";

interface FieldProps {
  label: string;
  hint?: string;
  children: (id: string) => React.ReactNode;
}

export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

interface InlineReplyFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  ariaLabel: string;
  busy?: boolean;
  error?: string;
  autoFocusDesktop?: boolean;
}

export function InlineReplyForm({
  value,
  onChange,
  onSubmit,
  placeholder = "Reply…",
  ariaLabel,
  busy = false,
  error,
  autoFocusDesktop = false,
}: InlineReplyFormProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocusDesktop && !window.matchMedia("(pointer: coarse)").matches) {
      inputRef.current?.focus();
    }
  }, [autoFocusDesktop]);

  return (
    <div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && !busy) onSubmit();
        }}
      >
        <input
          ref={inputRef}
          className="input"
          enterKeyHint="send"
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={busy}
        />
        <Button type="submit" variant="primary" disabled={busy || !value.trim()}>
          {busy ? "…" : "Send"}
        </Button>
      </form>
      {error && (
        <div className="error-text" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

interface CodeSnippetProps {
  title: string;
  code: string;
}

export function CodeSnippet({ title, code }: CodeSnippetProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function handleCopy() {
    const ok = await copyText(code);
    setStatus(ok ? "copied" : "failed");
    setTimeout(() => setStatus("idle"), 1800);
  }

  return (
    <div className="snippet">
      <div className="snippet-head">
        <span className="snippet-title">{title}</span>
        <Button variant="ghost" size="sm" onClick={() => void handleCopy()}>
          {status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
        </Button>
      </div>
      <div className="code-block">{code}</div>
    </div>
  );
}
