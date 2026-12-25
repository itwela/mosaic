import test from "node:test";
import assert from "node:assert/strict";
import { fill, leaning, modelName, savedMinutes, short, slots, top, whoMade } from "./activity.ts";

const today = new Date(2026, 11, 25);
const used = (day: string, model: string, n: number) => ({ day, model, input: n, output: 0, reread: 999 });

test("models read like names", () => {
  assert.deepEqual(["claude-opus-5-6", "claude-haiku-4-5-20251001", "gpt-6.3-astra", "deepseek-v4.1-flash-free"].map(modelName), ["Opus 5.6", "Haiku 4.5", "GPT 6.3 Astra", "DeepSeek V4.1 Flash Free"]);
  assert.deepEqual(["claude-fable-5-2", "gpt-6.2-sol", "deepseek-flash", "hy4-flash-free"].map(whoMade), ["claude", "gpt", "open", "other"]);
});
test("numbers stay short, and never read 1000K", () => assert.deepEqual([950, 9999, 12345, 999999, 21_885_000, 1.2e9].map(short), ["950", "9,999", "12.3K", "1M", "21.9M", "1.2B"]));
test("days end today; weeks start on Monday and cover the first day", () => {
  const w = slots("week", undefined, today);
  assert.equal(w.length, 7); assert.equal(w[6].from, "2026-12-25");
  const a = slots("all", "2026-12-08", today);
  assert.deepEqual(a.map((s) => s.from), ["2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.equal(slots("all", undefined, today).length, 1);
});
test("weeks survive the clocks changing", () => { const a = slots("all", "2026-10-01", today); assert.ok(a.every((s, i) => !i || s.from > a[i - 1].to)); });
test("only what falls inside is added up", () => assert.deepEqual(fill([used("2026-12-25", "a", 3), used("2026-12-01", "a", 9)], slots("week", undefined, today), (r) => r.day, (r) => r.input), [0, 0, 0, 0, 0, 0, 3]));
test("leaning shows shares and which way they moved", () => {
  const l = leaning([used("2026-12-19", "a", 100), used("2026-12-25", "a", 50), used("2026-12-25", "b", 50)], slots("week", undefined, today));
  assert.equal(l[0].model, "a"); assert.equal(l[0].share, 0.75); assert.equal(l[0].shift, -0.5); assert.equal(l[1].shift, 0.5);
  assert.deepEqual(leaning([], slots("week", undefined, today)), []);
});
test("the axis tops out on a round number", () => assert.deepEqual([0, 7, 1261, 21.9e6, 100].map(top), [1, 10, 2000, 4e7, 100]));
test("time saved leaves out dictations with no clock on them", () => assert.equal(savedMinutes([{ at: 0, words: 400, seconds: 120 }, { at: 0, words: 400, seconds: 0 }]), 8));
