// What the whole window shares: where you are, which AIs are ready, what is
// left on each plan, and a few choices that are remembered.
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Access, ChatMeta, ProviderId } from "../ai/types.ts";
import { firstIcon, iconForName } from "./iconFor.ts";

function box<T>(value: T, key?: string) {
  let v = value;
  if (key) try { const s = localStorage.getItem(key); if (s !== null) v = JSON.parse(s); } catch { /* use the default */ }
  const subs = new Set<() => void>();
  return {
    get: () => v,
    set(next: T | ((old: T) => T)) {
      v = typeof next === "function" ? (next as (o: T) => T)(v) : next;
      if (key) try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private or full */ }
      subs.forEach((f) => f());
    },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => v),
  };
}

export interface Ready { id: ProviderId; installed: boolean; signed_in: boolean; path: string | null }
export const ready = box<Ready[] | null>(null, "mosaic-ais");
let looking: Promise<void> | null = null;
export const findAis = () => (looking ??= invoke<Ready[]>("engine_detect").then((r) => { if (Array.isArray(r) && r.length) ready.set(r); }).catch(() => {}).finally(() => { looking = null; }));
export const isReady = (list: Ready[] | null, ai: ProviderId) => { const r = list?.find((x) => x.id === ai); return !!r && r.installed && r.signed_in; };

// How people last liked to work, so the next chat starts that way.
export interface Habits { ai: ProviderId; access: Access; everyone: ProviderId[]; discuss: boolean; models: NonNullable<ChatMeta["models"]>; depth: NonNullable<ChatMeta["depth"]>; folder?: string; chrome?: boolean }
export const habits = box<Habits>({ ai: "claude", access: "ask", everyone: [], discuss: false, models: {}, depth: "normal" }, "mosaic-habits");

export interface Past { provider: "claude" | "gpt"; id: string; title: string; cwd: string; at: number; path: string }
export const past = box<Past[]>([]);
export function usePast() {
  useEffect(() => { void loadPast(); }, []);
  return past.use();
}
let pastAt = 0;
export async function loadPast() {
  if (Date.now() - pastAt < 60000) return;
  pastAt = Date.now();
  const list = await invoke<Past[]>("past_sessions").catch(() => []);
  past.set(Array.isArray(list) ? list : []);
}

// The folder someone works in most, or a new one of their own.
export function usualFolder(list: Past[]): string {
  const n = new Map<string, number>();
  for (const p of list) if (p.cwd && !p.cwd.startsWith("/private/tmp") && !p.cwd.startsWith("/tmp")) n.set(p.cwd, (n.get(p.cwd) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "~/Mosaic";
}

// How much of each plan is left, 0 to 100. The tightest limit is the one that matters.
export interface UsageWindow { name: string; left: number; resets?: number }
export interface Left { percent: number; resets?: number; note?: string; windows?: UsageWindow[] }
export const left = box<Partial<Record<ProviderId, Left>>>({}, "mosaic-left");
export async function loadLeft() {
  const u = await invoke<Record<string, { ok: boolean; data?: any }>>("provider_usage").catch(() => null);
  if (!u) return;
  const next: Partial<Record<ProviderId, Left>> = {};
  // Every limit an AI has, as how much is left; the tightest one is the headline.
  const from = (xs: ({ name: string; used: number; resets?: number } | null)[]): Left | undefined => {
    const windows = xs.filter((y): y is { name: string; used: number; resets?: number } => !!y && Number.isFinite(y.used)).map((y) => ({ name: y.name, left: Math.max(0, Math.min(100, Math.round(100 - y.used))), resets: y.resets }));
    if (!windows.length) return undefined;
    const t = [...windows].sort((x, y) => x.left - y.left)[0];
    return { percent: t.left, resets: t.resets, windows };
  };
  const c = u.claude?.ok ? u.claude.data : null;
  const cw = (w: any, name: string) => w && { name, used: w.utilization, resets: w.resets_at_epoch ? w.resets_at_epoch * 1000 : Date.parse(w.resets_at) || undefined };
  if (c) next.claude = from([cw(c.five_hour, "5-hour"), cw(c.seven_day, "Week"), ...(c.limits ?? []).filter((l: any) => l.kind !== "session" && l.kind !== "weekly_all" && typeof l.percent === "number").map((l: any) => ({ name: `${l.scope?.model?.display_name ?? "Model"} week`, used: l.percent, resets: Date.parse(l.resets_at) || undefined }))]);
  const g = u.codex?.ok ? u.codex.data : null;
  const gw = (w: any) => w && { name: (w.window_minutes ?? 0) > 1440 ? "Week" : "5-hour", used: w.used_percent, resets: w.resets_at ? w.resets_at * 1000 : undefined };
  if (g) next.gpt = from([gw(g.primary), gw(g.secondary)]);
  const a = u.antigravity?.ok ? u.antigravity.data?.summary?.groups : null;
  if (Array.isArray(a)) {
    const own = a.filter((x: any) => /gemini/i.test(x.displayName ?? ""));
    const best = new Map<string, { name: string; used: number; resets?: number }>();
    for (const b of own.flatMap((x: any) => x.buckets ?? [])) { const name = /five|hour/i.test(b.window ?? "") ? "5-hour" : "Week", used = 100 - 100 * (b.remaining_fraction ?? 1), was = best.get(name); if (!was || used > was.used) best.set(name, { name, used, resets: Date.parse(b.reset_time) || undefined }); }
    next.gemini = from([best.get("5-hour") ?? null, best.get("Week") ?? null]);
  }
  const d = u.deepseek?.ok ? u.deepseek.data?.balance_infos?.[0] : null;
  if (d) next.open = { percent: 100, note: `${d.currency === "USD" ? "$" : ""}${d.total_balance} credit` };
  for (const k of Object.keys(next) as ProviderId[]) if (!next[k]) delete next[k];
  left.set(next);
}

// Where you are. A chat or a project can be open on top of a place.
export type Place = "home" | "studio" | "team" | "library" | "meetings" | "activity" | "project" | "chat" | "all" | "commands" | "fieldnotes" | "settings" | "help" | "about";
export interface Spot { at: Place; chat?: string; project?: string }
export const spot = box<Spot>({ at: "home" });
const trail: Spot[] = [];
export function goTo(s: Spot) {
  const now = spot.get();
  if (JSON.stringify(now) === JSON.stringify(s)) return;
  trail.push(now); if (trail.length > 40) trail.shift();
  spot.set(s);
}
export const goBack = () => spot.set(trail.pop() ?? { at: "home" });

// Folder and last-used side of each project.
export interface ProjectPrefs { folder?: string; side?: "overview" | "panes"; photo?: string; icon?: string; /** Mosaic picked the icon, so it may follow the name */ autoIcon?: boolean }
export const projects = box<Record<string, ProjectPrefs>>({}, "mosaic-projects");
export const setProject = (id: string, p: ProjectPrefs) => projects.set((all) => ({ ...all, [id]: { ...all[id], ...p } }));
// A new project starts with an icon. It follows the name until you choose one yourself.
export const giveIcon = (w: { id: string; name: string }, others: { id: string }[]) => setProject(w.id, { icon: firstIcon(w.name, others.map((o) => projects.get()[o.id]?.icon)), autoIcon: true });
export const followName = (id: string, name: string) => { const icon = projects.get()[id]?.autoIcon && iconForName(name); if (icon) setProject(id, { icon }); };

// Reading size for the new screens, in pixels per rem.
export const textSize = box<number>(16, "mosaic-text-size");
export const applyTextSize = () => { document.documentElement.style.setProperty("--reading", String(textSize.get() / 16)); };

// Things other screens hand to the writing box.
export const draft = box<{ text?: string; files?: string[]; mode?: "ask" | "picture" | "video" | "everyone"; n: number }>({ n: 0 });
// Words handed from one screen to another are used once, by whoever shows them.
let used = 0;
export const freshSeed = (n?: number) => !!n && n !== used;
export const tookSeed = (n: number) => { used = n; };
