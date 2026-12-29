// Which exact models each AI offers. Every tool can say so itself, so Mosaic asks
// the tool and never keeps a list of its own that would go out of date.
// Pure: lines in, lines and a list out, so it runs in tests.
import { modelName, whoMade } from "../lib/activity.ts";
import type { ModelInfo, ProviderId } from "./types.ts";

type Json = Record<string, any>;
export interface ModelList { models: ModelInfo[]; auto?: string } // auto: what Automatic means right now
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export function claudeModels(list: Json[]): ModelList {
  const first = list.find((x) => x.value === "default");
  // The exact name, not "opus": that one moves on by itself when a new Opus comes out.
  const models = list.filter((x) => x.value && x.value !== "default").map((x): ModelInfo => ({
    id: x.resolvedModel || x.value, name: text(x.displayName) ?? modelName(x.value), note: text(x.description), alias: x.resolvedModel && x.resolvedModel !== x.value ? x.value : undefined, group: x.overflow ? "Earlier versions" : undefined,
  }));
  return { models, auto: first?.resolvedModel };
}

export function codexModels(list: Json[]): ModelList {
  const models = list.filter((x) => !x.hidden && (x.model || x.id)).map((x): ModelInfo => ({ id: x.model ?? x.id, name: (text(x.displayName) ?? x.id).replace(/^(GPT-[\d.]+)[- ](.+)$/, "$1 $2"), note: text(x.description) }));
  const auto = list.find((x) => x.isDefault);
  return { models, auto: auto && (auto.model ?? auto.id) };
}

// "Gemini Neon (High)" and "Gemini Neon (Low)" are one model that can think for longer or shorter.
const LEVEL = /^(.+?)\s*\((Low|Medium|High|X-?High|Extra High|Max)\)$/i;
const ORDER = ["low", "medium", "high", "xhigh", "max"];
const levelKey = (s: string) => { const k = s.toLowerCase().replace(/[^a-z]/g, ""); return k === "extrahigh" ? "xhigh" : k; };
const levelName = (k: string) => (k === "xhigh" ? "Extra" : k[0].toUpperCase() + k.slice(1));

export function acpModels(ai: ProviderId, r: Json): ModelList {
  const option = (r.configOptions ?? []).find((c: Json) => c.id === "model" || c.category === "model");
  const flat: ModelInfo[] = r.models?.availableModels?.length
    ? r.models.availableModels.map((x: Json) => ({ id: String(x.modelId), name: text(x.name) ?? modelName(String(x.modelId)), note: text(x.description) }))
    : (option?.options ?? []).flatMap((x: Json) => x.options ?? [x]).map((x: Json) => ({ id: String(x.value), name: String(x.name ?? x.value).replace(/^[^/]+\//, "") }));
  const auto = text(r.models?.currentModelId) ?? text(option?.currentValue);
  const out: ModelInfo[] = [], families = new Map<string, { m: ModelInfo; keys: Map<string, string> }>();
  for (const m of flat) {
    if (m.id === "default") continue; // that is what Automatic is
    if (ai !== "open" && whoMade(m.id) !== ai) m.group = "Made by others";
    const l = m.name.match(LEVEL);
    if (!l) { out.push(m); continue; }
    const f = families.get(l[1]);
    if (f) f.keys.set(levelKey(l[2]), m.id);
    else { const one = { m: { ...m, name: l[1] }, keys: new Map([[levelKey(l[2]), m.id]]) }; families.set(l[1], one); out.push(one.m); }
  }
  for (const { m, keys } of families.values()) {
    m.levels = ORDER.filter((k) => keys.has(k)).map((k) => ({ id: keys.get(k)!, name: levelName(k) }));
    m.id = m.levels.find((x) => x.id === auto)?.id ?? keys.get("high") ?? m.levels[m.levels.length - 1].id;
  }
  return { models: [...out.filter((m) => !m.group), ...out.filter((m) => m.group)], auto: auto === "default" ? undefined : auto };
}

export const findModel = (list: ModelInfo[], id?: string) => (id ? list.find((m) => m.id === id || m.alias === id || m.levels?.some((l) => l.id === id)) : undefined);
// "Neon · High". A model that has left the list still reads like a name.
export function sayModel(list: ModelInfo[], id?: string): string | undefined {
  if (!id) return undefined;
  const m = findModel(list, id), level = m && m.levels && m.levels.length > 1 ? m.levels.find((l) => l.id === id)?.name : undefined;
  return m ? (level ? `${m.name} · ${level}` : m.name) : modelName(id.split("/").pop()!);
}

// Opens a tool only far enough to hear its list. Nothing is asked of the AI, so it costs nothing.
export function modelProbe(ai: ProviderId, folder: string): { open: string[]; read(line: string): { send: string[]; list?: ModelList; failed?: string } } {
  const line = (m: Json) => JSON.stringify(m), rpc = (m: Json) => line({ jsonrpc: "2.0", ...m });
  const info = { name: "mosaic", title: "Mosaic", version: "1.0.0" };
  const open = ai === "claude" ? [line({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })]
    : ai === "gpt" ? [line({ id: 1, method: "initialize", params: { clientInfo: info, capabilities: { experimentalApi: true } } }), line({ method: "initialized" }), line({ id: 2, method: "model/list", params: {} })]
    : [rpc({ id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: info } })];
  return { open, read(raw) {
    let m: Json; try { m = JSON.parse(raw); } catch { return { send: [] }; }
    if (!m || typeof m !== "object") return { send: [] };
    if (ai === "claude") {
      if (m.type !== "control_response" || m.response?.request_id !== "models") return { send: [] };
      return Array.isArray(m.response.response?.models) ? { send: [], list: claudeModels(m.response.response.models) } : { send: [], failed: String(m.response.error ?? "no list") };
    }
    if (m.method || m.id === undefined) return { send: [] };
    if (m.error) return { send: [], failed: String(m.error.message ?? "no list") };
    if (ai === "gpt") return m.id === 2 ? { send: [], list: codexModels(m.result?.data ?? []) } : { send: [] };
    if (m.id === 1) return { send: [rpc({ id: 2, method: "session/new", params: { cwd: folder, mcpServers: [] } })] };
    return m.id === 2 ? { send: [], list: acpModels(ai, m.result ?? {}) } : { send: [] };
  } };
}
