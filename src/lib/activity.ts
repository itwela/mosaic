// The sums behind the Activity page. Nothing here touches the screen, so it can be tested.
import type { ProviderId } from "../ai/types.ts";

export interface Used { day: string; model: string; input: number; output: number; reread: number }
export interface Said { at: number; words: number; seconds: number }
export type Range = "week" | "month" | "all";
export type Who = ProviderId | "other";

export const whoMade = (model: string): Who => /^claude/i.test(model) ? "claude" : /^(gpt|codex|o\d)/i.test(model) ? "gpt" : /^gemini/i.test(model) ? "gemini" : /^grok/i.test(model) ? "grok" : /^deepseek/i.test(model) ? "open" : "other";

// "claude-opus-5-6" reads "Opus 5.6", "gpt-6.3-astra" reads "GPT 6.3 Astra".
export function modelName(id: string): string {
  const parts = id.replace(/^claude-/, "").replace(/-\d{8}$/, "").replace(/(\d)-(?=\d)/g, "$1.").split("-").filter(Boolean);
  return parts.map((p) => /^gpt$/i.test(p) ? "GPT" : /^deepseek$/i.test(p) ? "DeepSeek" : /^v\d/.test(p) ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)).join(" ");
}

export const tokens = (u: Used) => u.input + u.output;
export const short = (n: number): string => n < 10000 ? Math.round(n).toLocaleString("en-US") : n < 999500 ? `${trim(n / 1e3)}K` : n < 999.5e6 ? `${trim(n / 1e6)}M` : `${trim(n / 1e9)}B`;
const trim = (n: number) => n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, "");

const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// The columns of a chart: a day each, or a week each (Monday to Sunday) when looking at everything.
export interface Slot { from: string; to: string; name: string }
export function slots(range: Range, first: string | undefined, today = new Date()): Slot[] {
  const say = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (range !== "all") {
    const n = range === "week" ? 7 : 30;
    return Array.from({ length: n }, (_, i) => { const d = plus(today, i - n + 1), day = dayOf(d); return { from: day, to: day, name: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) }; });
  }
  const began = first && first <= dayOf(today) ? dateOf(first) : today;
  const out: Slot[] = [];
  for (let d = plus(began, -((began.getDay() + 6) % 7)); d <= today; d = plus(d, 7)) out.push({ from: dayOf(d), to: dayOf(plus(d, 6)), name: `${say(d)} to ${say(plus(d, 6))}` });
  return out;
}

export function fill<T>(rows: T[], cols: Slot[], day: (r: T) => string, n: (r: T) => number): number[] {
  const out = cols.map(() => 0);
  for (const r of rows) { const d = day(r), i = cols.findIndex((c) => d >= c.from && d <= c.to); if (i >= 0) out[i] += n(r); }
  return out;
}

// A round top for the axis, so its lines land on numbers people say out loud.
export function top(most: number): number {
  if (most <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 5, 10].map((k) => k * p).find((v) => v >= most)!;
}

// How much sooner the words were done than by typing them. 40 words a minute is an ordinary typing speed.
export const TYPING = 40;
export const savedMinutes = (rows: Said[]) => { const timed = rows.filter((r) => r.seconds > 0); return Math.max(0, timed.reduce((a, r) => a + r.words / TYPING - r.seconds / 60, 0)); };
export const spokenPace = (rows: Said[]) => { const t = rows.filter((r) => r.seconds > 0), s = t.reduce((a, r) => a + r.seconds, 0); return s ? Math.round(t.reduce((a, r) => a + r.words, 0) / (s / 60)) : 0; };

// Models by how much they did, with where their share is heading: the second half of the time shown against the first.
export interface Lean { model: string; who: Who; total: number; share: number; shift: number | null; line: number[] }
export function leaning(rows: Used[], cols: Slot[]): Lean[] {
  const inside = rows.filter((r) => cols.length && r.day >= cols[0].from && r.day <= cols[cols.length - 1].to);
  const all = fill(inside, cols, (r) => r.day, tokens), sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0), half = Math.floor(cols.length / 2);
  const early = sum(all.slice(0, half)), late = sum(all.slice(half)), every = early + late;
  return [...new Set(inside.map((r) => r.model))].map((model) => {
    const line = fill(inside.filter((r) => r.model === model), cols, (r) => r.day, tokens), total = sum(line);
    return { model, who: whoMade(model), total, share: every ? total / every : 0, shift: early && late ? sum(line.slice(half)) / late - sum(line.slice(0, half)) / early : null, line };
  }).filter((m) => m.total > 0).sort((a, b) => b.total - a.total);
}
