import React from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "cn";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./ui/input-group";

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
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend && !busy) onSend();
        }}
      >
        <InputGroup className={cn("h-10", className)}>
          <InputGroupInput
            data-reply=""
            aria-label={label}
            enterKeyHint="send"
            autoComplete="off"
            placeholder={placeholder}
            className="pointer-fine:text-[15px]"
            value={value}
            readOnly={busy}
            onChange={(e) => onChange(e.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-xs"
              aria-label={busy ? "Sending" : "Send"}
              data-pending={busy || undefined}
              disabled={busy || !canSend}
              className={cn(
                "transition-[scale,opacity] duration-(--duration-state) ease-(--easing-state)",
                !canSend && "pointer-events-none scale-90 opacity-0 motion-reduce:scale-100"
              )}
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
      {error && (
        <p className="mt-1.5 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-1.5 text-xs text-success" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
