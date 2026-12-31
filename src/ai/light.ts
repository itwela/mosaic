// The light a piece of work shows: red needs you (a question, or it went wrong), amber is
// working, green finished. Red and green are news: they go out once you've opened it.
import type { TabMeta } from "../lib/agents.ts";
import type { ChatMeta } from "./types.ts";

export type Light = "needs" | "failed" | "done" | "busy";
export type Lights = Record<Light, number>;

// `unseen`: a question came in while you were somewhere else.
export function chatLight(c: { meta: Pick<ChatMeta, "unread" | "failed">; asks: unknown[]; busy: boolean; unseen?: boolean }): Light | undefined {
  if (c.asks.length) return c.unseen ? "needs" : undefined; // it's waiting, not working
  if (c.busy) return "busy";
  return c.meta.unread ? (c.meta.failed ? "failed" : "done") : undefined;
}

// What is remembered about a terminal between looks at it.
export interface Watch { status: TabMeta["status"]; began?: number; light?: Light }
const REAL_WORK = 8000; // a redraw looks like a few seconds of work; anything longer is the real thing
export function follow(was: Watch | undefined, m: TabMeta, seen: boolean, now: number): Watch {
  const { status } = m;
  if (status === "running") return { status, began: was?.began ?? now, light: "busy" };
  if (status === "attention") return { status, began: was?.began ?? now, light: seen ? undefined : was?.status === status ? was.light : "needs" };
  const worked = was?.began !== undefined && (now - was.began >= REAL_WORK || (m.readyAt ?? 0) >= was.began - 2500);
  return { status, light: !seen && (worked || was?.light === "done") ? "done" : undefined };
}

export function count(all: (Light | undefined)[]): Lights {
  const n: Lights = { needs: 0, failed: 0, done: 0, busy: 0 };
  for (const l of all) if (l) n[l]++;
  return n;
}
// Everything going on in one project: its chats and its terminals.
export const projectLights = (w: { id: string; panels: { tabs: { id: string }[] }[] }, tabs: Record<string, TabMeta>, chats: (Parameters<typeof chatLight>[0] & { meta: { project?: string } })[]): Lights =>
  count([...w.panels.flatMap((p) => p.tabs.map((t) => tabs[t.id]?.light)), ...chats.filter((c) => c.meta.project === w.id).map(chatLight)]);

export const lightWords = (n: Lights): string[] => [
  n.needs && `${n.needs} ${n.needs === 1 ? "needs" : "need"} you`, n.failed && `${n.failed} hit a problem`, n.done && `${n.done} finished`, n.busy && `${n.busy} working`,
].filter((x): x is string => !!x);
