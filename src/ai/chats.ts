// Every conversation, and the AIs working on them. Lives outside React so work
// carries on whatever screen is open.
import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { v4 as uuid } from "uuid";
import { isPermission, makeAdapter } from "./protocol.ts";
import { full } from "./home.ts";
import { comparePrompt, finalPrompt, missed, said, titleFrom, withStory } from "./story.ts";
import type { Access, Adapter, AiEvent, Answer, Ask, Block, Chat, ChatMeta, ModelInfo, ProviderId, Turn } from "./types.ts";

interface Waiting { text: string; files: string[]; id: string }
interface Live extends Chat { loaded: boolean; asks: { ai: ProviderId; ask: Ask }[]; next: Waiting[]; busy: boolean }
interface Run {
  key: string; chat: string; ai: ProviderId; adapter: Adapter; setup: string;
  turn: string | null; alive: boolean; used: number; hadSession: boolean;
  finish?: (r: { stopped?: boolean; error?: string }) => void;
  again?: () => string; // the same message with the whole story, for a session that was lost
  lost?: boolean; files?: string[];
}

const chats = new Map<string, Live>();
const runs = new Map<string, Run>();
const models: Partial<Record<ProviderId, ModelInfo[]>> = readJson("mosaic-models", {});
let viewing: string | null = null;
let loaded = false;

function readJson<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(key) ?? "") ?? fallback; } catch { return fallback; } }

// ── Telling React ────────────────────────────────────────────────────────────
const subs = new Set<() => void>();
let version = 0, queued = false;
function changed(now = false) {
  version++;
  if (now) { subs.forEach((f) => f()); return; }
  if (queued) return;
  queued = true; // streaming: at most one paint's worth of updates
  requestAnimationFrame(() => { queued = false; subs.forEach((f) => f()); });
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useVersion = () => useSyncExternalStore(subscribe, () => version);

export function useChat(id: string | null): Live | null { useVersion(); return id ? chats.get(id) ?? null : null; }
export function useChats(): Live[] { useVersion(); return [...chats.values()].filter((c) => c.turns.length || !c.loaded).sort((a, b) => b.meta.at - a.meta.at); }
export function useModels(ai: ProviderId): ModelInfo[] { useVersion(); return models[ai] ?? []; }
export const isLoaded = () => loaded;
export type { Live };

// ── Keeping them ─────────────────────────────────────────────────────────────
// Saved a moment after each change, and at least every two seconds while an
// answer streams in. One write at a time per chat, and never after it's deleted.
const saving = new Map<string, number>(), since = new Map<string, number>(), writing = new Map<string, Promise<void>>();
function write(c: Live): Promise<void> {
  const { id } = c.meta;
  clearTimeout(saving.get(id)); saving.delete(id); since.delete(id);
  const p = (writing.get(id) ?? Promise.resolve()).then(() => (chats.get(id) === c ? invoke<void>("chat_save", { id, chat: JSON.stringify({ meta: c.meta, turns: c.turns }) }) : undefined)).catch((e) => console.error("[mosaic] chat not saved", e));
  writing.set(id, p);
  return p;
}
function save(c: Live, soon = true) {
  const { id } = c.meta;
  if (!c.loaded || !c.turns.length || chats.get(id) !== c) return;
  if (!soon) { void write(c); return; }
  clearTimeout(saving.get(id));
  if (!since.has(id)) since.set(id, Date.now());
  saving.set(id, window.setTimeout(() => void write(c), Math.max(0, Math.min(700, 2000 - (Date.now() - since.get(id)!)))));
}
export function saveAllNow() { for (const id of [...saving.keys()]) { const c = chats.get(id); if (c) void write(c); } }

let starting: Promise<void> | null = null;
export function startChats(): Promise<void> {
  return (starting ??= (async () => {
    if (isTauri()) {
      await listen<{ id: string; line: string }>("engine-line", (e) => onLine(e.payload.id, e.payload.line));
      await listen<{ id: string; code: number | null; error: string }>("engine-exit", (e) => onExit(e.payload.id, e.payload.code, e.payload.error));
    }
    const metas = await invoke<ChatMeta[] | null>("chats_list").catch(() => []);
    for (const m of metas ?? []) if (!chats.has(m.id)) chats.set(m.id, { meta: { ...m, sessions: m.sessions ?? {}, seen: m.seen ?? {} }, turns: [], loaded: false, asks: [], next: [], busy: false });
    loaded = true;
    changed(true);
    window.addEventListener("beforeunload", saveAllNow);
    setInterval(tidy, 60000);
  })());
}

export async function openChat(id: string) {
  const c = chats.get(id);
  if (!c || c.loaded) return;
  try {
    const full = await invoke<Chat>("chat_load", { id });
    if (c.loaded) return;
    // Anything still "working" was cut off when Mosaic closed.
    c.turns = full.turns.map((t) => (t.state === "working" ? { ...t, state: "stopped", error: "Mosaic was closed before this was finished.", blocks: t.blocks.map((b) => (b.kind === "step" && b.state === "working" ? { ...b, state: "failed" } : b)) } : t));
    c.loaded = true;
  } catch (e) { console.error("[mosaic] chat not opened", e); }
  changed(true);
}

export function view(id: string | null) {
  viewing = id;
  const c = id ? chats.get(id) : null;
  if (c?.meta.unread) { c.meta.unread = false; save(c); changed(); }
  badge();
}

export interface NewChat { ai: ProviderId; folder: string; access: Access; project?: string; everyone?: ProviderId[]; discuss?: boolean; models?: ChatMeta["models"]; depth?: ChatMeta["depth"] }
export function newChat(o: NewChat): string {
  const now = Date.now();
  const meta: ChatMeta = { id: uuid(), title: "New chat", sessions: {}, seen: {}, created: now, at: now, ...o, folder: full(o.folder) };
  chats.set(meta.id, { meta, turns: [], loaded: true, asks: [], next: [], busy: false });
  changed(true);
  return meta.id;
}

const ORDER: Access[] = ["look", "ask", "go"];
export function setMeta(id: string, patch: Partial<ChatMeta>) {
  const c = chats.get(id);
  if (!c) return;
  const apply = () => {
    const before = c.meta, folder = patch.folder ? full(patch.folder) : before.folder;
    // Some tools keep a conversation with its folder, so a move starts them afresh with the story so far.
    c.meta = { ...before, ...patch, folder, ...(folder !== before.folder ? { sessions: {}, seen: {} } : {}) };
    if (patch.access && ORDER.indexOf(patch.access) < ORDER.indexOf(before.access)) for (const r of runs.values()) if (r.chat === id && r.turn && r.adapter.tighten) transmit(r, r.adapter.tighten(patch.access)).catch(() => {});
    // Switched to "Just do it" with a permission question on screen: that is a yes.
    // Questions the AI asked on purpose, and tools started only to look, stay as they are.
    if (patch.access === "go" && before.access !== "go") for (const a of [...c.asks]) {
      const r = runs.get(runKey(c, a.ai));
      if (isPermission(a.ask) && r && JSON.parse(r.setup)[0] !== "look") answer(id, a.ask, "yes");
    }
    save(c); changed(true);
  };
  if (c.loaded) apply(); else void openChat(id).then(apply);
}

export async function removeChat(id: string): Promise<() => Promise<void>> {
  const c = chats.get(id);
  if (c) { stop(id); if (c.turns.length) await write(c); }
  for (const r of [...runs.values()]) if (r.chat === id) { const f = r.finish; close(r); f?.({ stopped: true }); }
  chats.delete(id); clearTimeout(saving.get(id)); saving.delete(id); changed(true); badge();
  await writing.get(id);
  await invoke("chat_delete", { id }).catch(() => {});
  return async () => { if (!c) return; await invoke("chat_delete", { id, restore: true }).catch(() => {}); chats.set(id, c); save(c); changed(true); };
}

// Carry on a conversation that began in a terminal.
export async function adoptPast(p: { provider: "claude" | "gpt"; id: string; title: string; cwd: string; path: string }, access: Access): Promise<string> {
  for (const c of chats.values()) if (c.meta.sessions[p.provider] === p.id) return c.meta.id;
  const words = await invoke<{ role: "you" | "ai"; text: string }[]>("past_read", { provider: p.provider, path: p.path });
  const id = newChat({ ai: p.provider, folder: p.cwd, access });
  const c = chats.get(id)!;
  c.turns = words.map((w) => ({ id: uuid(), role: w.role, ai: w.role === "ai" ? p.provider : undefined, at: Date.now(), state: "done", blocks: [{ kind: "text", id: "a", text: w.text }] }));
  c.meta = { ...c.meta, title: p.title, named: true, sessions: { [p.provider]: p.id }, seen: { [p.provider]: c.turns.length }, preview: said(c.turns.at(-1)?.blocks ?? []).slice(0, 160) };
  save(c); changed(true);
  return id;
}

// ── Talking ──────────────────────────────────────────────────────────────────

export function send(id: string, text: string, files: string[] = []) {
  const c = chats.get(id);
  if (!c || (!text.trim() && !files.length)) return;
  if (c.busy) { c.next.push({ id: uuid(), text, files }); changed(true); return; }
  if (!c.loaded) { void openChat(id).then(() => { if (c.loaded) send(id, text, files); }); return; }
  void round(c, text, files);
}
export function unqueue(id: string, item: string) { const c = chats.get(id); if (c) { c.next = c.next.filter((n) => n.id !== item); changed(true); } }

async function round(c: Live, text: string, files: string[]) {
  const everyone = c.meta.everyone && c.meta.everyone.length > 1 ? c.meta.everyone : null;
  c.busy = true;
  c.turns.push({ id: uuid(), role: "you", at: Date.now(), blocks: [{ kind: "text", id: "a", text }], files: files.length ? files : undefined, to: everyone ?? [c.meta.ai], state: "done" });
  if (!c.meta.named) c.meta = { ...c.meta, title: titleFrom(text || files.map((f) => f.split("/").pop()).join(", ")), named: true };
  const start = c.turns.length - 1;
  touch(c, text);
  const prompt = text || "Please look at the attached files.";
  if (!everyone) await speak(c, c.meta.ai, (ai) => withStory(missed(c, ai, start), prompt), files);
  else {
    const get = (ts: Turn[]) => ts.filter((t) => t.state === "done" && said(t.blocks)).map((t) => ({ ai: t.ai!, text: said(t.blocks) }));
    // Several AIs at once must not edit the same files, so a group only looks.
    const answers = await Promise.all(everyone.map((ai) => speak(c, ai, () => withStory(missed(c, ai, start), prompt), files, "answer", "look")));
    const good = get(answers);
    const stopped = answers.some((t) => t.state === "stopped");
    let notes: Turn[] = [];
    if (!stopped && c.meta.discuss && good.length > 1) {
      notes = await Promise.all(good.map((g) => speak(c, g.ai, () => comparePrompt(prompt, good.filter((x) => x.ai !== g.ai)), [], "compare", "look")));
    }
    if (!stopped && !notes.some((t) => t.state === "stopped") && good.length > 1) {
      const lead = good.some((g) => g.ai === c.meta.ai) ? c.meta.ai : good[0].ai;
      await speak(c, lead, () => finalPrompt(prompt, good, get(notes)), [], "final", "look");
    }
    // Each has heard everything up to its own last words; the rest it gets next time.
    for (const t of answers) if (t.state === "done") c.meta.seen[t.ai!] = c.turns.map((x) => x.ai === t.ai && x.state === "done").lastIndexOf(true) + 1;
  }
  c.busy = false;
  if (viewing !== c.meta.id || document.hidden || !document.hasFocus()) c.meta = { ...c.meta, unread: true };
  touch(c);
  badge();
  if (chats.get(c.meta.id) !== c) return;
  const next = c.next.shift();
  if (next) void round(c, next.text, next.files);
}

function touch(c: Live, preview?: string) {
  const last = preview ?? said([...c.turns].reverse().find((t) => t.role === "ai" && said(t.blocks))?.blocks ?? []);
  c.meta = { ...c.meta, at: Date.now(), preview: (last || c.meta.preview || "").replace(/[#*`>_|]/g, "").replace(/\s+/g, " ").trim().slice(0, 160) };
  save(c); changed(true);
}

const runKey = (c: Live, ai: ProviderId) => `${c.meta.id}:${ai}`;

async function speak(c: Live, ai: ProviderId, words: (ai: ProviderId) => string, files: string[], stage?: Turn["stage"], access: Access = c.meta.access): Promise<Turn> {
  const turn: Turn = { id: uuid(), role: "ai", ai, at: Date.now(), blocks: [], state: "working", stage };
  const first = words(ai), upto = c.turns.length;
  c.turns.push(turn); changed(true);
  const result = await new Promise<{ stopped?: boolean; error?: string }>((finish) => {
    void (async () => {
      try {
        const run = await ready(c, ai, access);
        run.turn = turn.id; run.finish = finish; run.used = Date.now();
        run.again = () => {
          c.meta = { ...c.meta, seen: { ...c.meta.seen, [ai]: 0 } };
          return stage === "compare" || stage === "final" ? withStory(missed(c, ai, upto), first) : words(ai);
        };
        if (stopAsked.delete(turn.id)) { finish({ stopped: true }); return; }
        run.files = files;
        await transmit(run, run.adapter.say(run.lost ? run.again() : first, files));
      } catch (e) { finish({ error: String(e) }); }
    })();
  });
  const live = c.turns.find((t) => t.id === turn.id) ?? turn;
  live.state = result.error ? "failed" : result.stopped ? "stopped" : "done";
  live.error = result.error;
  live.ms = Date.now() - live.at;
  live.blocks = live.blocks.map((b) => (b.kind === "step" && b.state === "working" ? { ...b, state: result.error || result.stopped ? "failed" : "done" } : b));
  const run = runs.get(runKey(c, ai));
  // After an error, start fresh next time: the tool may never have opened properly.
  if (run) { run.turn = null; run.finish = undefined; run.again = undefined; run.lost = false; run.used = Date.now(); if (result.error) close(run); }
  c.asks = c.asks.filter((a) => a.ai !== ai);
  if (!result.error && !stage) c.meta.seen[ai] = c.turns.length;
  replace(c, live);
  save(c); changed(true); badge();
  return live;
}

function replace(c: Live, t: Turn) { c.turns = c.turns.map((x) => (x.id === t.id ? { ...t } : x)); }

// A warm session that still matches the chat's settings, or a new one.
async function ready(c: Live, ai: ProviderId, access: Access): Promise<Run> {
  const key = runKey(c, ai);
  const model = c.meta.models?.[ai], depth = c.meta.depth;
  const setup = JSON.stringify([access, model, depth, c.meta.folder]);
  const old = runs.get(key);
  if (old?.alive && old.setup === setup) return old;
  if (old) close(old);
  const session = c.meta.sessions[ai];
  const adapter = makeAdapter(ai, { folder: c.meta.folder, access, session, model, depth, live: () => c.meta.access, attached: () => c.turns.flatMap((t) => t.files ?? []) });
  const run: Run = { key, chat: c.meta.id, ai, adapter, setup, turn: null, alive: true, used: Date.now(), hadSession: !!session };
  runs.set(key, run);
  const effort = ai === "claude" && depth && depth !== "normal" ? (depth === "deep" ? "high" : "low") : undefined;
  try {
    await invoke("engine_start", { id: key, options: { provider: ai, cwd: c.meta.folder, access, model: model || null, effort: effort ?? null, resume: session ?? null } });
    await transmit(run, adapter.open());
  } catch (e) { run.alive = false; runs.delete(key); throw e; }
  return run;
}

// One line at a time, in order.
const pipes = new Map<string, Promise<void>>();
function transmit(run: Run, lines: string[]): Promise<void> {
  const p = (pipes.get(run.key) ?? Promise.resolve()).catch(() => {}).then(async () => { for (const line of lines) await invoke("engine_send", { id: run.key, line }); });
  pipes.set(run.key, p);
  return p;
}

function onLine(key: string, line: string) {
  const run = runs.get(key), c = run && chats.get(run.chat);
  if (!run || !c) return;
  const r = run.adapter.read(line);
  if (r.send.length) transmit(run, r.send).catch(() => {});
  for (const e of r.events) take(c, run, e);
}

function take(c: Live, run: Run, e: AiEvent) {
  const { ai } = run;
  if (e.t === "session") { if (c.meta.sessions[ai] !== e.id) { c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [ai]: e.id } }; save(c); } return; }
  if (e.t === "models") { models[ai] = e.models; try { localStorage.setItem("mosaic-models", JSON.stringify(models)); } catch { /* full */ } changed(); return; }
  if (e.t === "lost") { c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [ai]: undefined }, seen: { ...c.meta.seen, [ai]: 0 } }; run.hadSession = false; run.lost = true; if (run.again) run.adapter.retell?.(run.again()); return; }
  const turn = run.turn ? c.turns.find((t) => t.id === run.turn) : undefined;
  if (e.t === "done") { run.finish?.({ stopped: e.stopped, error: e.error }); return; }
  if (!turn) return;
  if (e.t === "ask") { c.asks = [...c.asks, { ai, ask: e.ask }]; changed(true); badge(true); return; }
  if (e.t === "unask") { c.asks = c.asks.filter((a) => a.ask.id !== e.id); changed(true); badge(); return; }
  const blocks = turn.blocks.slice();
  if (e.t === "text" || e.t === "thought") {
    const i = blocks.findIndex((b) => b.id === e.id && b.kind === e.t);
    if (i < 0) blocks.push({ kind: e.t, id: e.id, text: e.delta });
    else blocks[i] = { ...(blocks[i] as { kind: "text"; id: string; text: string }), text: (blocks[i] as { text: string }).text + e.delta };
  } else if (e.t === "block") {
    const i = blocks.findIndex((b) => b.id === e.block.id);
    if (i < 0) blocks.push(e.block); else blocks[i] = { ...blocks[i], ...e.block } as Block;
  }
  replace(c, { ...turn, blocks });
  save(c); changed();
}

function onExit(key: string, code: number | null, error: string) {
  const run = runs.get(key), c = run && chats.get(run.chat);
  if (!run || !c) return;
  run.alive = false; runs.delete(key); pipes.delete(key);
  if (!run.finish) return;
  // A session the tool no longer has: start clean and tell it the story so far.
  if (run.hadSession && run.again && /session|conversation|not found|no rollout/i.test(error) && !c.turns.find((t) => t.id === run.turn)?.blocks.length) {
    const { finish, again, turn, files } = run;
    c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [run.ai]: undefined } };
    void ready(c, run.ai, JSON.parse(run.setup)[0]).then((next) => { next.turn = turn; next.finish = finish; next.again = again; return transmit(next, next.adapter.say(again(), files ?? [])); }).catch((e) => finish({ error: String(e) }));
    return;
  }
  run.finish({ stopped: stopping.has(key) || undefined, error: stopping.has(key) ? undefined : error || `It closed unexpectedly (code ${code ?? "none"}).` });
  stopping.delete(key);
}

export function answer(id: string, ask: Ask, a: Answer) {
  const c = chats.get(id), entry = c?.asks.find((x) => x.ask.id === ask.id);
  const run = c && entry && runs.get(runKey(c, entry.ai));
  if (!c || !entry) return;
  c.asks = c.asks.filter((x) => x !== entry);
  if (run) transmit(run, run.adapter.answer(ask, a)).catch(() => {});
  changed(true); badge();
}

const stopping = new Set<string>(), stopAsked = new Set<string>();
export function stop(id: string) {
  const c = chats.get(id);
  if (!c) return;
  c.next = [];
  for (const t of c.turns) if (t.state === "working" && t.ai) {
    const run = runs.get(runKey(c, t.ai));
    if (!run?.finish) { stopAsked.add(t.id); continue; }
    for (const a of c.asks.filter((x) => x.ai === t.ai)) transmit(run, run.adapter.answer(a.ask, "no")).catch(() => {});
    transmit(run, run.adapter.stop()).catch(() => {});
    // Ask nicely, then insist.
    const turn = run.turn;
    setTimeout(() => { if (run.turn === turn && run.finish) { stopping.add(run.key); const f = run.finish; close(run); f({ stopped: true }); stopping.delete(run.key); } }, 4000);
  }
  c.asks = [];
  changed(true); badge();
}

function close(r: Run) { r.alive = false; runs.delete(r.key); pipes.delete(r.key); invoke("engine_stop", { id: r.key }).catch(() => {}); }
// Quiet sessions are put away; the next message reopens them where they left off.
function tidy() { const now = Date.now(); for (const r of [...runs.values()]) if (!r.turn && now - r.used > 10 * 60000) close(r); }

// Try the last message again, or give it to someone else.
export function retry(id: string, ai?: ProviderId) {
  const c = chats.get(id);
  if (!c || c.busy) return;
  const i = c.turns.map((t) => t.role).lastIndexOf("you");
  if (i < 0) return;
  const t = c.turns[i];
  const hasWork = c.turns.slice(i + 1).some((x) => said(x.blocks));
  if (ai && ai !== c.meta.ai) c.meta = { ...c.meta, ai, everyone: undefined };
  if (hasWork) { void round(c, ai ? "Please carry on from where the last answer stopped." : "Please carry on from where you stopped.", []); return; }
  c.turns = c.turns.slice(0, i);
  for (const k of Object.keys(c.meta.seen) as ProviderId[]) c.meta.seen[k] = Math.min(c.meta.seen[k] ?? 0, i);
  void round(c, said(t.blocks), t.files ?? []);
}

// ── The Dock ─────────────────────────────────────────────────────────────────
let lastBadge = -1;
function badge(bounce = false) {
  let n = 0;
  for (const c of chats.values()) if (c.asks.length || c.meta.unread) n++;
  if (!isTauri()) return;
  const w = getCurrentWindow();
  if (n !== lastBadge) { lastBadge = n; w.setBadgeCount(n || undefined).catch(() => {}); }
  if (bounce && !document.hasFocus()) w.requestUserAttention(UserAttentionType.Informational).catch(() => {});
}
