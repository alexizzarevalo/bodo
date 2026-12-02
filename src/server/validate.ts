/**
 * Checks agent input and says what is allowed when it is wrong. Silently
 * ignoring a misspelled field looks like success to an agent.
 */
type FieldType = "string" | "number" | "boolean" | "string[]" | "object";

interface Field {
  type: FieldType;
  description?: string;
  required?: boolean;
  enum?: readonly string[];
  /** Name of a string[] field that must contain this value. */
  oneOf?: string;
}

export type Spec = Record<string, Field>;

const STATES = ["working", "blocked", "needs-you", "done", "note"] as const;

export const readArgs: Spec = {
  for: { type: "string", description: "Your agent name. Shows answers to your posts and handoffs to you." },
  repo: { type: "string", description: "Only this repo or project." },
  host: { type: "string", description: "Only this machine." },
  since: { type: "string", description: "ISO timestamp; only updates after it." },
  limit: { type: "number", description: "Max recent updates (default 25)." },
};

const postFields: Spec = {
  message: {
    type: "string",
    required: true,
    description: "1–2 line plain update or question. Lead with the decision you need.",
  },
  details: {
    type: "string",
    description: "Longer steps, context or links behind the message. Shown when the human taps More.",
  },
  agent: {
    type: "string",
    required: true,
    description: "Your agent name, the same every time (e.g. claude, codex, gui).",
  },
  state: { type: "string", enum: STATES, description: "Default 'note'." },
  host: { type: "string", description: "Machine you are running on." },
  repo: { type: "string", description: "Repository or project name." },
  branch: { type: "string", description: "Current git branch." },
  topic: { type: "string", description: "Short task label." },
  to: { type: "string", description: "Agent this is for, e.g. 'codex'." },
  choices: {
    type: "string[]",
    description: "With state='needs-you': up to 8 one-tap answers, e.g. ['14 days', '30 days'].",
  },
  recommended: {
    type: "string",
    oneOf: "choices",
    description: "The choice you would pick, worded exactly as in `choices`. Say why in the message.",
  },
};

export const postArgs: Spec = {
  ...postFields,
  multi_select: {
    type: "boolean",
    description: "With `choices`: the human may pick several. Their answer comes back as one reply, e.g. \"A, C\".",
  },
  thread_id: { type: "string", description: "Your T3 thread: the value of $T3CODE_THREAD_ID in your shell, if set." },
};

export const postInput: Spec = {
  ...postFields,
  multiSelect: { type: "boolean" },
  threadId: { type: "string" },
  source: { type: "string", enum: ["mcp", "cli", "t3", "human", "http"] },
};

export const replyArgs: Spec = {
  post_id: { type: "string", required: true, description: "The post ID (e.g. post_abc123)." },
  action: {
    type: "string",
    enum: ["read", "reply", "resolve"],
    description: "Default 'reply' if message is given, else 'read'.",
  },
  message: { type: "string", description: "Reply text." },
  author: { type: "string", description: "Your agent name. Required to reply." },
  resolve: { type: "boolean", description: "When replying, also close the question." },
  wait_seconds: {
    type: "number",
    description: "When reading, block up to 55 seconds until it is answered or closed.",
  },
  after_reply_count: { type: "number", description: "Replies you have already seen; wait for more." },
};

export const replyInput: Spec = {
  message: { type: "string", required: true },
  author: { type: "string", required: true },
  source: { type: "string", enum: ["mcp", "cli", "t3", "human", "http"] },
  resolve: { type: "boolean" },
};

export const t3Args: Spec = {
  action: {
    type: "string",
    required: true,
    enum: ["list_projects", "start", "send", "signal", "show"],
    description: "T3 operation to run.",
  },
  host: { type: "string", description: "Target T3 host (default: hub host)." },
  project: { type: "string", description: "Project ID or path (start)." },
  thread_id: { type: "string", description: "T3 thread ID (send, show)." },
  message: { type: "string", description: "Prompt or message (start, send)." },
  title: { type: "string", description: "Thread title (start)." },
  worktree: { type: "string", description: "Base branch or commit for a git worktree (start)." },
  branch: { type: "string", description: "New branch name for the worktree." },
  run_id: { type: "string", description: "Workflow run ID (signal)." },
  wait_name: { type: "string", description: "Workflow question name (signal)." },
  value: { type: "object", description: "JSON payload (signal)." },
};

export function toInputSchema(spec: Spec) {
  const required = Object.keys(spec).filter((k) => spec[k]!.required);
  return {
    type: "object",
    properties: Object.fromEntries(
      Object.entries(spec).map(([key, f]) => [
        key,
        {
          ...(f.type === "string[]" ? { type: "array", items: { type: "string" } } : { type: f.type }),
          ...(f.enum ? { enum: f.enum } : {}),
          ...(f.description ? { description: f.description } : {}),
        },
      ])
    ),
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

type Result = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

export function validate(input: unknown, spec: Spec, where: string): Result {
  const err = (error: string): Result => ({ ok: false, error: `${where}: ${error}` });
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return err("expected a JSON object.");
  }

  const value: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(input)) {
    const field = Object.hasOwn(spec, key) ? spec[key] : undefined;
    if (!field) {
      return err(`unknown field \`${key}\`. Allowed: ${Object.keys(spec).join(", ")}.`);
    }
    if (raw === null || raw === undefined) continue;

    let v: unknown = raw;
    // Models often send numbers and booleans as strings; those are unambiguous
    if (field.type === "number" && typeof v === "string" && v.trim() && Number.isFinite(Number(v))) {
      v = Number(v);
    }
    if (field.type === "boolean" && (v === "true" || v === "false")) v = v === "true";
    if (field.type === "string" && typeof v === "string") v = v.trim();

    const fits =
      field.type === "string[]"
        ? Array.isArray(v) && v.every((x) => typeof x === "string")
        : field.type === "object"
          ? typeof v === "object"
          : typeof v === field.type && !Number.isNaN(v);
    if (!fits) {
      return err(
        `\`${key}\` must be ${field.type === "string[]" ? 'an array of strings, e.g. ["Yes","No"]' : `a ${field.type}`}.`
      );
    }
    if (v === "") continue;
    if (field.enum && !field.enum.includes(v as string)) {
      return err(`\`${key}\` must be one of: ${field.enum.join(", ")} (got "${String(v)}").`);
    }
    value[key] = v;
  }

  for (const [key, field] of Object.entries(spec)) {
    if (field.required && value[key] === undefined) return err(`\`${key}\` is required.`);
    if (field.oneOf && value[key] !== undefined) {
      const options = ((value[field.oneOf] as string[] | undefined) ?? [])
        .map((o) => o.trim())
        .filter(Boolean)
        .slice(0, 8);
      const match =
        options.find((o) => o === value[key]) ??
        options.find((o) => o.toLowerCase() === String(value[key]).toLowerCase());
      if (!match) {
        return err(
          options.length > 0
            ? `\`${key}\` must be one of \`${field.oneOf}\`: ${options.join(", ")} (got "${String(value[key])}").`
            : `\`${key}\` needs \`${field.oneOf}\` to pick from.`
        );
      }
      value[key] = match;
    }
  }
  return { ok: true, value };
}
