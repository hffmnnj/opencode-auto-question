import { describe, expect, test } from "bun:test";
import { detectSyntheticQuestion } from "../src/detection.ts";

function field(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key: "q0",
    title: "x",
    description: "dummy",
    type: "string",
    custom: true,
    options: [{ value: "a", label: "a", description: "b" }],
    ...overrides,
  };
}

// Captured from real subagent Question tool calls in the local OpenCode database.
const OBSERVED_SYNTHETIC: Array<{ title: string; fields: Array<Record<string, unknown>>; first: string }> = [
  { title: "Questions", fields: [field({ title: "x", description: "dummy" })], first: "a" },
  { title: "Questions", fields: [field({ title: "dummy", description: "dummy" })], first: "a" },
  { title: "Questions", fields: [field({ title: "h", description: "dummy", options: [{ value: "x", label: "x", description: "y" }] })], first: "x" },
  { title: "Questions", fields: [field({ title: "t", description: "pick" })], first: "a" },
  { title: "Questions", fields: [field({ title: "probe", description: "probe", options: [{ value: "ok", label: "ok", description: "ok" }] })], first: "ok" },
  { title: "Questions", fields: [field({ title: "x", description: "placeholder" })], first: "a" },
  { title: "Questions", fields: [field({ title: "h", description: "q?", options: [{ value: "x", label: "x", description: "y" }] })], first: "x" },
  { title: "Questions", fields: [field({ title: "dummy", description: "dummy?" })], first: "a" },
  { title: "Questions", fields: [field({ title: "test", description: "test" })], first: "a" },
  { title: "Questions", fields: [field({ title: "h", description: "test", options: [{ value: "o", label: "o", description: "d" }] })], first: "o" },
  { title: "Questions", fields: [field({ title: "ph", description: "placeholder" })], first: "a" },
  { title: "Questions", fields: [field({ title: "x", description: "debug" })], first: "a" },
  { title: "Questions", fields: [field({ title: "noop", description: "Placeholder to satisfy tooling?", options: [{ value: "ok", label: "ok", description: "noop" }] })], first: "ok" },
  { title: "Questions", fields: [field({
    title: "Routing",
    description: "Placeholder — dummy call to test tool routing; please ignore and pick any option.",
    options: [{ value: "OK", label: "OK", description: "Dummy acknowledgment." }],
  })], first: "OK" },
  { title: "Questions", fields: [field({
    title: "x",
    description: "dummy",
    options: [
      { value: "a", label: "a", description: "" },
      { value: "b", label: "b", description: "" },
    ],
  })], first: "a" },
];

const OBSERVED_GENUINE: Array<{ title: string; fields: Array<Record<string, unknown>> }> = [
  { title: "Questions", fields: [field({
    title: "Production rollout",
    description: "May I merge verified Aspire sync fixes into SiteWorld main (which deploys to production), then run the existing one-way imports and verify results for SiteWorks?",
    options: [{ value: "Merge and run (Recommended)", label: "Merge and run (Recommended)" }, { value: "PR and previews only", label: "PR and previews only" }],
  })] },
  { title: "Questions", fields: [field({
    title: "Status",
    description: "Waiting on background verification run; please resume when it completes.",
    options: [{ value: "Acknowledged", label: "Acknowledged" }],
  })] },
  { title: "Questions", fields: [field({
    title: "Wait",
    description: "Placeholder to pause until background test results arrive?",
    options: [{ value: "Proceed", label: "Proceed" }],
  })] },
  { title: "Questions", fields: [field({
    title: "Status",
    description: "Placeholder — no action needed; background verification pending.",
    options: [{ value: "Acknowledged", label: "Acknowledged" }],
  })] },
  { title: "Questions", fields: [field({
    title: "Target DB",
    description: "Which opencode.db should I purge of data older than 4 weeks before Nov 9 2026?",
    options: [{ value: "Prune 13.8GB live DB", label: "Prune 13.8GB live DB" }, { value: "Prune 260KB legacy DB", label: "Prune 260KB legacy DB" }],
  })] },
  { title: "Questions", fields: [field({
    title: "Verdict voice",
    description: "Did you hear the verdict spoken correctly on this round?",
    options: [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }],
  })] },
];

describe("synthetic question detection", () => {
  test("detects every observed dummy/probe form with its first option", () => {
    for (const item of OBSERVED_SYNTHETIC) {
      const detected = detectSyntheticQuestion(item.title, item.fields);
      expect(detected, JSON.stringify(item.fields)).toBeDefined();
      expect(detected!.answer).toEqual({ q0: item.first });
    }
  });

  test("ignores substantive user-facing questions", () => {
    for (const item of OBSERVED_GENUINE) {
      expect(detectSyntheticQuestion(item.title, item.fields), JSON.stringify(item.fields)).toBeUndefined();
    }
  });

  test("answers multiselect with the first option in a one-element array", () => {
    const detected = detectSyntheticQuestion("Questions", [field({
      type: "multiselect",
      options: [
        { value: "a", label: "a", description: "b" },
        { value: "b", label: "b", description: "c" },
      ],
    })]);
    expect(detected).toEqual({ reason: "placeholder-marker", answer: { q0: ["a"] } });
  });

  test("detects short trivial questions even without a placeholder word", () => {
    const detected = detectSyntheticQuestion("Questions", [field({
      title: "h",
      description: "z",
      options: [
        { value: "a", label: "a", description: "b" },
        { value: "b", label: "b", description: "c" },
      ],
    })]);
    expect(detected?.reason).toBe("trivial-placeholder");
    expect(detected?.answer).toEqual({ q0: "a" });
  });

  test("all fields must be trivially shaped and minItems must permit one choice", () => {
    expect(detectSyntheticQuestion("Questions", [field(), field({
      key: "q1",
      description: "Which option should I use for the production rollout?",
      options: [{ value: "Recommended", label: "Recommended" }],
    })])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field({ type: "multiselect", minItems: 2 })])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field({ custom: false })])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field({ options: [] })])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field({ title: "Choice", description: "What next?", options: [
      { value: "a", label: "a", description: "Run the full production migration now" },
    ] })])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field(), field({ key: "q1", title: "x", description: "dummy" }),
      field({ key: "q2", title: "x", description: "dummy" }), field({ key: "q3", title: "x", description: "dummy" })])).toBeUndefined();
  });

  test("rejects malformed or non-question shapes", () => {
    expect(detectSyntheticQuestion("Questions", [])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", "dummy")).toBeUndefined();
    expect(detectSyntheticQuestion(undefined, [field()])).toBeUndefined();
    expect(detectSyntheticQuestion("Questions", [field({ options: [{ value: "other", label: "a" }] })])).toBeUndefined();
  });
});
