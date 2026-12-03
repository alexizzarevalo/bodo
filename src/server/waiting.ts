// Phrases an agent uses when the next step is the human's. Matched against `done` posts and against
// the last message of a T3 thread that stopped without asking on the board.
const WAITING = [
  /\bawaiting (?:your|the human|merge|review|approval|a review|sign-?off|an? (?:ok|okay|answer|decision)|ok|okay)\b/i,
  /(?:^|[.!:;—–-]\s*|\b(?:I'?m|I am|we'?re|we are|still|now|just)\s+)waiting (?:on|for) (?:you|your|the human|approval|review|sign-?off)\b/i,
  /\bready for (?:your )?(?:review|approval|a look|merge|sign-?off)\b/i,
  /\b(?:merge|ship|deploy|push) (?:ok|okay|approval)\b/i,
  /\bok(?:ay)? to (?:merge|ship|deploy|push|proceed)\b/i,
  /\byour call\b/i,
  /\b(?:want|would you like) me to\b/i,
  /\b(?:should|shall) I\b/i,
  /\blet me know\b/i,
  /\bneeds? your (?:approval|ok|okay|review|sign-?off|input|decision)\b/i,
];

/** The phrase that makes `text` read like it is waiting on the human, or null. */
export function waitingPhrase(text: string): string | null {
  const plain = text.replace(/[`*_~]/g, "").trim();
  for (const re of WAITING) {
    const m = plain.match(re);
    if (m) return m[0];
  }
  // A closing question, ignoring trailing quotes, brackets and emoji.
  if (/\?[\s"')\]}\p{Extended_Pictographic}]*$/u.test(plain)) return "?";
  return null;
}

/** The closing sentences of `text`, up to about `max` characters: where an agent puts its question. */
export function closingSentences(text: string, max = 140): string {
  const flat = text.trim().replace(/\s+/g, " ");
  // If `text` is already a mid-elided snippet (`head … last`), keep only the tail after ` … `
  // so we never stitch a half-cut prefix back onto the closing question.
  const elided = flat.lastIndexOf(" … ");
  const source = elided >= 0 ? flat.slice(elided + 3).trim() : flat;
  if (source.length <= max) return elided >= 0 ? `…${source}` : source;
  const sentences = source.split(/(?<=[.!?…:])\s+/);
  let out = sentences.pop() ?? "";
  while (sentences.length > 0 && out.length + sentences.at(-1)!.length < max) out = `${sentences.pop()} ${out}`;
  return `…${out}`;
}
