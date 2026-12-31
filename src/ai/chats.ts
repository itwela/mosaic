// Every conversation, and the AIs working on them. Lives outside React so work
// carries on whatever screen is open.
import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { v4 as uuid } from "uuid";
import { isPermission, makeAdapter } from "./protocol.ts";
import { modelProbe, type ModelList } from "./models.ts";
import { full } from "./home.ts";
import { chatLight } from "./light.ts";
import { comparePrompt, finalPrompt, missed, said, titleFrom, withStory } from "./story.ts";
import type { Access, Adapter, AiEvent, Answer, Ask, Block, Chat, ChatMeta, ProviderId, Turn } from "./types.ts";

// `now`: it should go into the answer being written. `given`: the AI has it and will read it at its next step.
interface Waiting { text: string; files: string[]; id: string; now?: boolean; given?: boolean }
interface Live extends Chat { loaded: boolean; asks: { ai: ProviderId; ask: Ask }[]; next: Waiting[]; busy: boolean; unseen?: boolean; behind?: string[]; linkChrome?: boolean }
interface Run {
  key: string; chat: string; ai: ProviderId; adapter: Adapter; setup: string;
  turn: string | null; alive: boolean; used: number; hadSession: boolean;
  finish?: (r: { stopped?: boolean; error?: string }) => void;
  again?: () => string; // the same message with the whole story, for a session that was lost
  lost?: boolean; files?: string[];
  said?: boolean;     // the message it is answering has gone in, so more can follow
  behind?: number;    // how many things it left running; closing it would end them
  chromeBack?: (error?: string) => void;
  parts?: string[];   // the pieces of this answer: a message added midway starts a new one
}

const chats = new Map<string, Live>();
const runs = new Map<string, Run>();
const models: Partial<Record<ProviderId, ModelList & { at: number }>> = readJson("mosaic-model-lists", {});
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
const NO_LIST: ModelList = { models: [] };
export function useModels(ai: ProviderId): ModelList & { looking: boolean } { useVersion(); return { ...(models[ai] ?? NO_LIST), looking: probes.has(ai) }; }
export function useAllModels(): Partial<Record<ProviderId, ModelList>> { useVersion(); return models; }
export const isLoaded = () => loaded;
export type { Live };

// ── Which models there are ───────────────────────────────────────────────────
const probes = new Map<ProviderId, { read: (line: string) => void; end: () => void }>();
const PROBE = "models:";
function keepModels(ai: ProviderId, list: ModelList) {
  if (!list.models.length) return;
  models[ai] = { ...list, at: Date.now() };
  try { localStorage.setItem("mosaic-model-lists", JSON.stringify(models)); } catch { /* full */ }
  changed();
}
// Asks the tool itself, a few times a day at most, so a new model shows up on its own.
export async function loadModels(ai: ProviderId, olderThan = 6 * 3600e3): Promise<void> {
  if (probes.has(ai) || Date.now() - (models[ai]?.at ?? 0) < olderThan) return;
  const id = PROBE + ai, folder = full("~/.mosaic"), probe = modelProbe(ai, folder);
  const put = async (lines: string[]) => { for (const line of lines) await invoke("engine_send", { id, line }); };
  await new Promise<void>((done) => {
    const timer = setTimeout(done, 25000), end = () => { clearTimeout(timer); done(); };
    probes.set(ai, { end, read: (line) => { const r = probe.read(line); if (r.list) keepModels(ai, r.list); if (r.list || r.failed) end(); else if (r.send.length) put(r.send).catch(end); } });
    changed();
    void startChats().then(() => invoke("engine_start", { id, options: { provider: ai, cwd: folder, access: "look", model: null, effort: null, resume: null } })).then(() => put(probe.open)).catch(end);
  });
  probes.delete(ai); changed();
  await invoke("engine_stop", { id }).catch(() => {});
}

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
    void lookForChrome(); window.addEventListener("focus", () => void lookForChrome());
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

// Whether you have this chat in front of you right now.
const watching = (c: Live) => viewing === c.meta.id && !document.hidden && document.hasFocus();
export function view(id: string | null) {
  viewing = id;
  const c = id ? chats.get(id) : null;
  if (c?.meta.unread) { c.meta = { ...c.meta, unread: false }; save(c); changed(); }
  if (c?.unseen) { c.unseen = false; changed(); }
  badge();
}

export interface NewChat { ai: ProviderId; folder: string; access: Access; project?: string; everyone?: ProviderId[]; discuss?: boolean; models?: ChatMeta["models"]; depth?: ChatMeta["depth"]; chrome?: boolean }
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

// While an AI is working, `now` puts the message into the answer being written; otherwise it waits its turn.
export function send(id: string, text: string, files: string[] = [], now = false) {
  const c = chats.get(id);
  if (!c || (!text.trim() && !files.length)) return;
  if (c.busy) { const item = { id: uuid(), text, files }; c.next = [...c.next, item]; if (now) sendNow(id, item.id); changed(true); return; }
  if (!c.loaded) { void openChat(id).then(() => { if (c.loaded) send(id, text, files); }); return; }
  void round(c, text, files);
}
export function unqueue(id: string, item: string) { const c = chats.get(id); if (c) { c.next = c.next.filter((n) => n.id !== item || n.given); changed(true); } }

export const canJoin = (m: ChatMeta) => !(m.everyone && m.everyone.length > 1);
export function sendNow(id: string, item: string) {
  const c = chats.get(id);
  if (!c?.busy || !canJoin(c.meta)) return;
  c.next = c.next.map((n) => (n.id === item ? { ...n, now: true } : n));
  give(c); changed(true);
}
// Hands over what should go in now. If the AI is still starting up, `speak` calls this again when it's ready.
function give(c: Live) {
  const run = [...runs.values()].find((r) => r.chat === c.meta.id && r.turn && r.finish && r.said);
  if (!run) return;
  for (const n of c.next.filter((x) => x.now && !x.given)) {
    c.next = c.next.map((x) => (x.id === n.id ? { ...x, given: true } : x));
    const r = run.adapter.more(n.id, n.text || "Please look at the attached files.", n.files);
    if (r.send.length) transmit(run, r.send).catch(() => {});
    for (const e of r.events) take(c, run, e);
  }
}
// The AI has read it: what it wrote before stays above the message, what comes next goes below.
function heard(c: Live, run: Run, id: string) {
  const item = c.next.find((n) => n.id === id), i = c.turns.findIndex((t) => t.id === run.turn);
  if (!item || i < 0) return;
  c.next = c.next.filter((n) => n !== item);
  const at = Date.now(), t = c.turns[i];
  const you: Turn = { id, role: "you", at, blocks: [{ kind: "text", id: "a", text: item.text }], files: item.files.length ? item.files : undefined, to: [run.ai], state: "done" };
  if (!t.blocks.length) c.turns = [...c.turns.slice(0, i), you, { ...t, at }, ...c.turns.slice(i + 1)];
  else {
    const next: Turn = { ...t, id: uuid(), at, blocks: [], state: "working" };
    c.turns = [...c.turns.slice(0, i), { ...t, state: "done", ms: at - t.at }, you, next, ...c.turns.slice(i + 1)];
    run.turn = next.id; run.parts = [...(run.parts ?? []), next.id];
  }
  touch(c, item.text);
}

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
  over(c);
}

// Nobody is working in this chat any more: say so, and start on what was waiting.
function over(c: Live) {
  c.busy = false;
  c.meta = { ...c.meta, failed: c.turns[c.turns.length - 1]?.state === "failed", unread: c.meta.unread || !watching(c) };
  touch(c);
  badge();
  if (chats.get(c.meta.id) !== c) return;
  // Something that never got read before the answer ended is simply the next message.
  const [next, ...rest] = c.next.map((n) => ({ id: n.id, text: n.text, files: n.files }));
  c.next = rest;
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
  let mine: Run | undefined;
  const result = await new Promise<{ stopped?: boolean; error?: string }>((finish) => {
    void (async () => {
      try {
        const run = await ready(c, ai, access);
        mine = run;
        run.turn = turn.id; run.parts = [turn.id]; run.said = false; run.finish = finish; run.used = Date.now();
        run.again = () => {
          c.meta = { ...c.meta, seen: { ...c.meta.seen, [ai]: 0 } };
          return stage === "compare" || stage === "final" ? withStory(missed(c, ai, upto), first) : words(ai);
        };
        if (stopAsked.delete(turn.id)) { finish({ stopped: true }); return; }
        run.files = files;
        await transmit(run, run.adapter.say(run.lost ? run.again() : first, files));
        run.said = true;
        if (c.next.some((n) => n.now)) { give(c); changed(true); }
      } catch (e) { finish({ error: String(e) }); }
    })();
  });
  return ended(c, ai, turn, mine, result);
}

function ended(c: Live, ai: ProviderId, turn: Turn, mine: Run | undefined, result: { stopped?: boolean; error?: string }): Turn {
  const { stage } = turn;
  const end = runs.get(runKey(c, ai))?.turn ?? mine?.turn ?? turn.id, parts = mine?.parts ?? [turn.id];
  const settle = (bs: Block[]) => bs.map((b): Block => (b.kind === "step" && b.state === "working" ? { ...b, state: result.error || result.stopped ? "failed" : "done" } : b));
  c.turns = c.turns.map((t) => (t.id !== end && parts.includes(t.id) ? { ...t, blocks: settle(t.blocks) } : t));
  const live = c.turns.find((t) => t.id === end) ?? turn;
  live.state = result.error ? "failed" : result.stopped ? "stopped" : "done";
  live.error = result.error;
  live.ms = Date.now() - live.at;
  live.blocks = settle(live.blocks);
  const run = runs.get(runKey(c, ai));
  // After an error, start fresh next time: the tool may never have opened properly.
  if (run) { run.turn = null; run.said = false; run.finish = undefined; run.again = undefined; run.lost = false; run.used = Date.now(); if (result.error) close(run); }
  c.asks = c.asks.filter((a) => a.ai !== ai);
  if (!result.error && !stage) c.meta.seen[ai] = c.turns.length;
  replace(c, live);
  save(c); changed(true); badge();
  return live;
}

// Something it left running has finished and it is telling you about it, unasked.
function alone(c: Live, run: Run) {
  if (c.busy || run.turn) return;
  const turn: Turn = { id: uuid(), role: "ai", ai: run.ai, at: Date.now(), blocks: [], state: "working" };
  c.busy = true; c.turns = [...c.turns, turn];
  run.turn = turn.id; run.parts = [turn.id]; run.said = true; run.used = Date.now();
  run.finish = (r) => { ended(c, run.ai, turn, run, r); over(c); };
  changed(true);
}

function replace(c: Live, t: Turn) { c.turns = c.turns.map((x) => (x.id === t.id ? { ...t } : x)); }

// A warm session that still matches the chat's settings, or a new one.
async function ready(c: Live, ai: ProviderId, access: Access): Promise<Run> {
  const key = runKey(c, ai);
  const model = c.meta.models?.[ai], depth = c.meta.depth;
  const chrome = ai === "claude" ? usesChrome(c.meta) : undefined;
  const setup = JSON.stringify([access, model, depth, c.meta.folder, chrome]);
  const old = runs.get(key);
  if (old?.alive && old.setup === setup) return old;
  if (old) close(old);
  const session = c.meta.sessions[ai];
  const adapter = makeAdapter(ai, { folder: c.meta.folder, access, session, model, depth, live: () => c.meta.access, attached: () => c.turns.flatMap((t) => t.files ?? []) });
  const run: Run = { key, chat: c.meta.id, ai, adapter, setup, turn: null, alive: true, used: Date.now(), hadSession: !!session };
  runs.set(key, run);
  const effort = ai === "claude" && depth && depth !== "normal" ? (depth === "deep" ? "high" : "low") : undefined;
  try {
    await invoke("engine_start", { id: key, options: { provider: ai, cwd: c.meta.folder, access, model: model || null, effort: effort ?? null, resume: session ?? null, chrome: chrome ?? null } });
    await transmit(run, adapter.open());
    // Someone who turned the browser off in a terminal and on here means here.
    if (chrome && c.linkChrome && adapter.chrome) await transmit(run, adapter.chrome());
    c.linkChrome = false;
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
  if (key.startsWith(PROBE)) { probes.get(key.slice(PROBE.length) as ProviderId)?.read(line); return; }
  const run = runs.get(key), c = run && chats.get(run.chat);
  if (!run || !c) return;
  const r = run.adapter.read(line);
  if (r.send.length) transmit(run, r.send).catch(() => {});
  for (const e of r.events) take(c, run, e);
}

function take(c: Live, run: Run, e: AiEvent) {
  const { ai } = run;
  if (e.t === "session") { if (c.meta.sessions[ai] !== e.id) { c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [ai]: e.id } }; save(c); } return; }
  if (e.t === "models") { keepModels(ai, e); return; }
  if (e.t === "alone") { alone(c, run); return; }
  if (e.t === "behind") { run.behind = e.tasks.length; run.used = Date.now(); c.behind = e.tasks; changed(true); return; }
  if (e.t === "chrome") { run.chromeBack?.(e.error); run.chromeBack = undefined; return; }
  if (e.t === "heard") { heard(c, run, e.id); changed(true); return; }
  if (e.t === "lost") { c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [ai]: undefined }, seen: { ...c.meta.seen, [ai]: 0 } }; run.hadSession = false; run.lost = true; if (run.again) run.adapter.retell?.(run.again()); return; }
  // A step that began before a message was added finishes where it stands, above it.
  const about = e.t === "block" ? e.block.id : e.t === "text" || e.t === "thought" ? e.id : "";
  const turn = (about && about !== "plan" && run.parts && run.parts.length > 1 ? c.turns.find((t) => run.parts!.includes(t.id) && t.blocks.some((b) => b.id === about)) : undefined) ?? (run.turn ? c.turns.find((t) => t.id === run.turn) : undefined);
  if (e.t === "done") { run.finish?.({ stopped: e.stopped, error: e.error }); return; }
  if (!turn) return;
  if (e.t === "ask") { c.asks = [...c.asks, { ai, ask: e.ask }]; c.unseen = !watching(c); changed(true); badge(true); return; }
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
  if (key.startsWith(PROBE)) { probes.get(key.slice(PROBE.length) as ProviderId)?.end(); return; }
  const run = runs.get(key), c = run && chats.get(run.chat);
  if (!run || !c) return;
  run.alive = false; runs.delete(key); pipes.delete(key);
  if (run.behind) { c.behind = undefined; changed(true); }
  if (!run.finish) return;
  // A session the tool no longer has: start clean and tell it the story so far.
  if (run.hadSession && run.again && /session|conversation|not found|no rollout/i.test(error) && !c.turns.find((t) => t.id === run.turn)?.blocks.length) {
    const { finish, again, turn, files } = run;
    c.meta = { ...c.meta, sessions: { ...c.meta.sessions, [run.ai]: undefined } };
    void ready(c, run.ai, JSON.parse(run.setup)[0]).then((next) => { next.turn = turn; next.parts = turn ? [turn] : []; next.finish = finish; next.again = again; return transmit(next, next.adapter.say(again(), files ?? [])).then(() => { next.said = true; give(c); }); }).catch((e) => finish({ error: String(e) }));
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
// Hands back what was still waiting, so nothing you wrote is lost.
export function stop(id: string): { text: string; files: string[] } {
  const c = chats.get(id);
  if (!c) return { text: "", files: [] };
  const back = { text: c.next.map((n) => n.text).filter(Boolean).join("\n\n"), files: c.next.flatMap((n) => n.files) };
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
  return back;
}

function close(r: Run) { const c = chats.get(r.chat); if (c && r.behind) c.behind = undefined; r.alive = false; runs.delete(r.key); pipes.delete(r.key); invoke("engine_stop", { id: r.key }).catch(() => {}); }
// Quiet sessions are put away; the next message reopens them where they left off. Not while
// they have something running: that would end it, and nobody would hear how it went.
function tidy() { const now = Date.now(); for (const r of [...runs.values()]) if (!r.turn && !r.behind && now - r.used > 10 * 60000) close(r); }

// ── Your browser ─────────────────────────────────────────────────────────────
// Claude reaches it through its own extension, and only when it was started that way.
export interface Browser { installed: boolean; on: boolean } // `on`: Claude uses it in terminals too
let browser: Browser = { installed: false, on: false };
export async function lookForChrome() { const b = await invoke<Browser | null>("chrome_state").catch(() => null); if (b && (b.installed !== browser.installed || b.on !== browser.on)) { browser = b; changed(true); } }
export function useChrome(): Browser { useVersion(); return browser; }
export const usesChrome = (m: { chrome?: boolean; everyone?: ProviderId[] }) => !(m.everyone && m.everyone.length > 1) && browser.installed && (m.chrome ?? browser.on);
export function setChrome(id: string, on: boolean) {
  const c = chats.get(id);
  if (!c) return;
  c.linkChrome = on;
  setMeta(id, { chrome: on });
  // Let go of the browser now rather than at the next message, unless that would cut something off.
  const run = runs.get(runKey(c, "claude"));
  if (!on && run && !run.turn && !c.busy && !run.behind) close(run);
}
// Answers with what went wrong, if anything. "later": nothing is running yet, so the next message connects.
export function reconnectChrome(id: string): Promise<string | undefined> {
  const c = chats.get(id), run = c && runs.get(runKey(c, "claude"));
  if (!c) return Promise.resolve(undefined);
  if (!run?.alive || !run.adapter.chrome || !JSON.parse(run.setup)[4]) { c.linkChrome = true; return Promise.resolve("later"); }
  return new Promise((done) => {
    const t = setTimeout(() => { run.chromeBack = undefined; done("It didn't answer."); }, 15000);
    run.chromeBack = (e) => { clearTimeout(t); done(e); };
    transmit(run, run.adapter.chrome!()).catch((e) => run.chromeBack?.(String(e)));
  });
}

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
  for (const c of chats.values()) { const l = chatLight(c); if (l && l !== "busy") n++; }
  if (!isTauri()) return;
  const w = getCurrentWindow();
  if (n !== lastBadge) { lastBadge = n; w.setBadgeCount(n || undefined).catch(() => {}); }
  if (bounce && !document.hasFocus()) w.requestUserAttention(UserAttentionType.Informational).catch(() => {});
}
