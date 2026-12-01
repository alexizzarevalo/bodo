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
          className={cn("h-10 pr-11 pointer-fine:text-[15px]", className)}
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
            "absolute top-1.5 right-1.5 rounded-md transition-opacity",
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
