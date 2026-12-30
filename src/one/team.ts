// The team: AI workers run by Paperclip on this computer.
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

export interface Company { id: string; name: string; issuePrefix: string }
export interface Worker { id: string; name: string; title: string | null; role: string; status: string; adapterType: string; capabilities: string | null; pausedAt?: string | null; errorReason?: string | null; reportsTo?: string | null; adapterConfig?: { model?: string } | null }
export interface Task { id: string; identifier: string; title: string; description: string | null; status: string; priority: string; assigneeAgentId: string | null; assigneeUserId: string | null; createdAt: string; updatedAt: string; lastActivityAt?: string; companyId: string; parentId: string | null }
export interface Comment { id: string; body: string; createdAt: string; authorAgentId: string | null; authorType?: string }
export interface LiveRun { id: string; agentId: string; agentName: string; issueId: string | null; status: string; startedAt: string | null; currentStatusMessage?: string | null }

export const team = <T,>(path: string, method?: "POST" | "PATCH", body?: unknown) => invoke<T>("team", { path, method, body });

export const GROUPS = [
  { id: "check", name: "For you to check", on: ["in_review"] },
  { id: "stuck", name: "Stuck", on: ["blocked"] },
  { id: "doing", name: "Being done", on: ["in_progress"] },
  { id: "next", name: "Up next", on: ["todo", "backlog"] },
  { id: "done", name: "Done", on: ["done"] },
] as const;

export interface Need { id: string; title: string; why: string; company: string; companyName: string; at: string }
let needs: Need[] = [];
const subs = new Set<() => void>();
export const teamNeeds = { get: () => needs, use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => needs) };

let last = 0;
async function pulse() {
  if (document.hidden || Date.now() - last < 25000) return;
  last = Date.now();
  try {
    const cs = await team<Company[]>("/companies");
    const all = await Promise.all((cs ?? []).map(async (c) => ((await team<Task[]>(`/companies/${c.id}/issues?status=in_review`)) ?? []).filter((t) => t.status === "in_review").map((t) => ({ id: t.id, title: t.title, why: "Finished, ready for you to check", company: c.id, companyName: c.name, at: t.lastActivityAt ?? t.updatedAt }))));
    const next = all.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (JSON.stringify(next) !== JSON.stringify(needs)) { needs = next; subs.forEach((f) => f()); }
  } catch { if (needs.length) { needs = []; subs.forEach((f) => f()); } }
}
export function useTeamPulse() { useEffect(() => { void pulse(); const t = setInterval(() => void pulse(), 30000); return () => clearInterval(t); }, []); }
