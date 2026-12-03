import { expect, test } from "bun:test";
import { closingSentences, waitingPhrase } from "../src/server/waiting";
import { snippet } from "../src/t3/reader";

test("waiting language is caught, finished work is not", () => {
  for (const t of [
    "Done — awaiting merge OK on #155",
    "PR #446 ready for review",
    "Your call on the colors.",
    "Want me to enable it?",
    "Should I roll it out to the rest",
    "Docs preview is up at /lab/button. **Look right?**",
    "Let me know if this works",
    "Ready to ship? 🚀",
  ]) expect(waitingPhrase(t)).not.toBeNull();
  for (const t of [
    "Shipped at 3d2ce2a, CI green.",
    "Fixed the 'why?' tooltip copy",
    "Answered the question about retries.",
    "Merged #155–#159.",
  ]) expect(waitingPhrase(t)).toBeNull();
});

test("a long snippet keeps its last sentence, where the question is", () => {
  const long = `${"Built the docs layout and checked every state on the button page. ".repeat(6)}Roll it out to the other pages?`;
  const s = snippet(long);
  expect(s.length).toBeLessThanOrEqual(222);
  expect(s).toEndWith("Roll it out to the other pages?");
  expect(s).toStartWith("Built the docs layout");
  expect(snippet("  short\n text ")).toBe("short text");

  // A closing question longer than half the room is kept whole, and nothing is cut inside a word
  const question =
    "Want me to fix or unblock that deterministic Linux tests/project-resources.test.ts failure first so Linux alpha.35 ships cleanly?";
  const report = snippet(`${"Merged the release branch and reran the macOS and Windows builds, which pass. ".repeat(4)}${question}`);
  expect(report).toEndWith(question);
  expect(report.length).toBeLessThanOrEqual(222);
  expect(report).toMatch(/^Merged the release branch.* … Want me to/);
  // A last sentence too long for any room starts at a word
  expect(snippet(`Intro. ${"word ".repeat(80)}end?`)).toMatch(/ … …word /);
});

test("describing waiting is not waiting", () => {
  expect(waitingPhrase("Added a hint that flags agents that are waiting on you, and kept snippets.")).toBeNull();
  expect(waitingPhrase("Catches disguised done posts with awaiting language.")).toBeNull();
  expect(waitingPhrase("Still waiting on your OK for the deploy.")).not.toBeNull();
  expect(waitingPhrase("Docs are built. Waiting for your review.")).not.toBeNull();
});

test("snippet strips markdown link URLs and closingSentences never glues across a snippet ellipsis", () => {
  const full = [
    "Yep — **Fable hit 100% on both `mbp-16` accounts** overnight, which is why [🎻 mos orchestrator](t3-thread://v2/740cc563-58fe-41e6-abb9-000000000000/thread-1) stalled.",
    "",
    "- Move `mos-orchestrator` onto Sonnet",
    "- Move `shape-orchestrator` onto Codex",
    "",
    "Want me to make those swaps now?",
  ].join("\n");

  const s = snippet(full);
  expect(s).not.toContain("t3-thread://");
  expect(s).not.toContain("[🎻");
  expect(s).toContain("🎻 mos orchestrator");
  expect(s).toEndWith("Want me to make those swaps now?");

  // Legacy relay fallback: closingSentences must not stitch a cut-off `head …` prefix back in front
  const closed = closingSentences(s);
  expect(closed).not.toContain("Yep —");
  expect(closed).toEndWith("Want me to make those swaps now?");
  expect(
    closingSentences(
      "Yep — **Fable hit 100% on both `mbp-16` accounts** overnight, which is why [🎻 mos … Want me to make those swaps now?"
    )
  ).toBe("…Want me to make those swaps now?");
});
