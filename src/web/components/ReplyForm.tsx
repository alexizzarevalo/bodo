import React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "cn";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface ReplyFormProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  busy?: boolean;
  error?: string;
  notice?: string;
  className?: string;
}

/** Send sits inside the field and appears once there is something to send, so nothing resizes. */
export function ReplyForm({
  label,
  placeholder,
  value,
  onChange,
  onSend,
  busy = false,
  error,
  notice,
  className,
}: ReplyFormProps) {
  const canSend = value.trim().length > 0;
  return (
    <div>
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend && !busy) onSend();
        }}
      >
        <Input
          data-reply=""
          aria-label={label}
          enterKeyHint="send"
          autoComplete="off"
          placeholder={placeholder}
          className={cn("pr-11", className)}
          value={value}
          readOnly={busy}
          onChange={(e) => onChange(e.target.value)}
        />
        <Button
          type="submit"
          size="icon-xs"
          aria-label={busy ? "Sending" : "Send"}
          data-pending={busy || undefined}
          disabled={busy || !canSend}
          className={cn(
            "absolute top-1 right-1 rounded-md transition-opacity",
            !canSend && "invisible opacity-0"
          )}
        >
          <ArrowUp aria-hidden="true" className="size-3.5" />
        </Button>
      </form>
      {error && (
        <p className="mt-1.5 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-1.5 text-xs text-(--status-live)" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

/** Earlier replies under a post. */
export function ReplyList({
  replies,
  className,
  children,
}: {
  replies: Array<{ id: string; author: string; message: string }>;
  className?: string;
  children: (message: string) => React.ReactNode;
}) {
  if (replies.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1 border-l-2 border-foreground/10 pl-3", className)}>
      {replies.map((r) => (
        <div key={r.id} className="flex gap-1.5 text-[13px] text-muted-foreground">
          <span className="shrink-0 font-medium text-foreground">{r.author}</span>
          <div className="min-w-0">{children(r.message)}</div>
        </div>
      ))}
    </div>
  );
}
