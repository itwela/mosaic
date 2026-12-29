// Turns each AI tool's own wire protocol into the same few events.
//   Claude Code   stream-json, with permission questions over stdio
//   Codex         app-server JSON-RPC
//   Antigravity, Grok, OpenCode   the Agent Client Protocol
// Pure: lines in, lines and events out. No Tauri, no React, so it runs in tests.
import { acpModels, codexModels } from "./models.ts";
import type { Access, Adapter, AdapterOptions, AiEvent, Ask, Block, ProviderId, Reply, StepBlock, StepKind } from "./types.ts";

type Json = Record<string, any>;

export function makeAdapter(ai: ProviderId, o: AdapterOptions): Adapter {
  if (ai === "claude") return claudeAdapter(o);
  if (ai === "gpt") return codexAdapter(o);
  return acpAdapter(ai, o);
}

// Who can take in something new while still working, the way a terminal does. The
// others have to stop what they are doing first, then carry on with it.
export const joins = (ai: ProviderId) => ai === "claude" || ai === "gpt" || ai === "gemini";

// ── Plain words ──────────────────────────────────────────────────────────────

export const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const oneLine = (s: string, n = 90) => clip(s.replace(/\s+/g, " ").trim(), n);
const MAX_OUTPUT = 12000;
const cut = (s: string) => (s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + "\n…" : s);

// `zsh -lc 'npm test'` is noise: show what is really being run.
export function bareCommand(cmd: string): string {
  const m = cmd.match(/^(?:\S*\/)?(?:zsh|bash|sh)\s+-l?i?c\s+([\s\S]+)$/);
  if (!m) return cmd;
  const s = m[1].trim();
  const q = s[0];
  return (q === "'" || q === '"') && s.endsWith(q) ? s.slice(1, -1).replace(/'\\''/g, "'") : s;
}

export function inside(folder: string, path: string): boolean {
  if (!path || path.startsWith("~") || path.includes("$")) return false;
  if (!path.startsWith("/")) return !path.split("/").includes("..");
  const parts: string[] = [];
  for (const p of path.split("/")) { if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p); }
  const clean = "/" + parts.join("/"), root = folder.replace(/\/+$/, "");
  return clean === root || clean.startsWith(root + "/");
}

// Everyday work that stays in the folder. What isn't on the list counts as risky:
// a list of what is fine can't be talked around the way a list of what is
// dangerous can. ("Just do it" no longer asks about anything; see strictest.)
const FINE = new Set("ls cat head tail wc grep egrep fgrep rg tree stat file which pwd echo printf date sort uniq cut tr diff cmp basename dirname true test mkdir touch cp mv jq sed find cd tsc eslint prettier vitest jest pytest ruff mypy make".split(" "));
const GIT_FINE = new Set("status diff log show add commit ls-files blame rev-parse describe shortlog grep".split(" "));
const RUN_FINE = /^(run|test|t|install|i|ci|add|build|exec|lint|start|list|ls|outdated)$/;
const NPX_FINE = new Set("tsc eslint prettier vitest jest vite next astro playwright tailwindcss biome oxlint".split(" "));
const OUTSIDE = /(^|[\s'"=:(@])(~|\/(?!dev\/null\b))|\.\.(?![\w.])|\$|`|<\(|>\(/;

// Splits on ; & | and new lines that aren't inside quotes. null: too odd to judge.
function pieces(cmd: string): string[] | null {
  const out: string[] = []; let now = "", q = "";
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) { if (c === q) q = ""; else if (c === "\\" && q === '"') now += cmd[i++]; now += cmd[i] ?? ""; continue; }
    if (c === "\\") return null;
    if (c === "'" || c === '"') { q = c; now += c; }
    else if (";|\n".includes(c) || (c === "&" && cmd[i + 1] !== ">" && cmd[i - 1] !== ">")) { out.push(now); now = ""; }
    else now += c;
  }
  if (q) return null;
  out.push(now);
  return out.map((x) => x.trim()).filter(Boolean);
}
function fine(piece: string): boolean {
  const [cmd, ...rest] = piece.replace(/['"]/g, "").split(/\s+/), flags = rest.filter((x) => x.startsWith("-")), plain = rest.filter((x) => !x.startsWith("-"));
  if (cmd === "git") return GIT_FINE.has(rest[0]) && !flags.some((f) => /^--(output|ext-diff|exec|no-index|open-files-in-pager)|^-O/.test(f));
  if (cmd === "find") return !rest.some((x) => /^-(delete|exec|execdir|ok|okdir|fprint|fprintf|fls|fprint0)$/.test(x));
  if (cmd === "sed") return !plain.some((x) => /(^|[;}\d$/])\s*[ewWr](\s|$)|\/[gip\d]*[ew]/.test(x));
  if (cmd === "rg") return !flags.some((f) => /^--(pre|hostname-bin)/.test(f));
  if (cmd === "sort") return !flags.some((f) => /^(-o|--output|--compress)/.test(f));
  if (cmd === "npm" || cmd === "pnpm" || cmd === "yarn" || cmd === "bun") return RUN_FINE.test(rest[0] ?? "") && !flags.some((f) => /^(-g|--global|--prefix|--location|-C|--dir|--cwd)/.test(f)) && !/deploy|publish|release|push|prod/i.test(rest.join(" ")) && rest[0] !== "exec";
  if (cmd === "npx") return NPX_FINE.has(rest[0] ?? "");
  if (cmd === "cargo") return /^(build|check|test|fmt|clippy|tree)$/.test(rest[0] ?? "");
  if (cmd === "go") return /^(build|test|vet|fmt)$/.test(rest[0] ?? "");
  if (cmd === "node" && rest[0] === "--test") return true;
  if (cmd === "node" || cmd === "python3" || cmd === "python") return /^[\w./-]+\.(m?js|cjs|ts|py)$/.test(rest[0] ?? "");
  if (cmd === "make") return !rest.some((x) => /deploy|publish|release|install|clean|push|^-[Cf]/i.test(x));
  return FINE.has(cmd);
}
export function isRisky(cmd: string): boolean {
  const clean = bareCommand(cmd).replace(/[\d&]?>\s*\/dev\/null/g, "").replace(/\d?>&\d/g, "");
  if (!clean.trim() || OUTSIDE.test(clean)) return true;
  const list = pieces(clean);
  return !list || !list.length || !list.every(fine);
}

// Looking around inside the folder changes nothing, so it never needs a question.
const LOOKS = new Set("ls cat head tail wc grep egrep fgrep rg tree stat file which pwd echo date uniq cut diff cmp basename dirname cd".split(" "));
const GIT_LOOKS = new Set("status diff log show ls-files blame rev-parse describe shortlog grep".split(" "));
export function onlyLooks(cmd: string): boolean {
  const clean = bareCommand(cmd).replace(/[\d&]?>\s*\/dev\/null/g, "").replace(/\d?>&\d/g, "");
  return !isRisky(cmd) && !clean.includes(">") && pieces(clean)!.every((p) => { const [c, sub] = p.split(/\s+/); return c === "git" ? GIT_LOOKS.has(sub) : LOOKS.has(c) && !(c === "uniq" && p.split(/\s+/).filter((x) => !x.startsWith("-")).length > 2); });
}

// What the person allows right now. Lowering it counts straight away. Raising "Ask me
// first" to "Just do it" counts straight away too, so a question that comes in after
// the switch is answered for them. A tool started only to look (a group discussion)
// stays looking whatever the chat says.
const strictest = (o: AdapterOptions): Access => (o.access === "look" ? "look" : o.live ? o.live() : o.access);

// A permission question, as opposed to a question the AI asks the person on purpose
// (choices to pick, a form to fill). Under "Just do it" only these are answered for them.
const APPROVALS = /requestApproval$|^(applyPatch|execCommand)Approval$/;
export function isPermission(ask: Ask): boolean {
  if (ask.questions) return false;
  const method = (ask.raw as { method?: unknown } | null)?.method;
  return method === undefined || APPROVALS.test(String(method));
}

export function claudeStep(name: string, input: Json): { what: StepKind; label: string; detail?: string; files?: string[] } {
  const file = input.file_path || input.notebook_path || input.path;
  const f = file ? baseName(file) : "";
  switch (name) {
    case "Read": return { what: "read", label: `Read ${f || "a file"}`, files: file ? [file] : undefined };
    case "Write": return { what: "edit", label: `Wrote ${f || "a file"}`, detail: cut(String(input.content ?? "")), files: file ? [file] : undefined };
    case "Edit": case "MultiEdit": case "NotebookEdit": {
      const edits: Json[] = Array.isArray(input.edits) ? input.edits : [input];
      const detail = edits.map((e) => [...String(e.old_string ?? "").split("\n").filter(Boolean).map((l) => `- ${l}`), ...String(e.new_string ?? e.new_source ?? "").split("\n").filter(Boolean).map((l) => `+ ${l}`)].join("\n")).join("\n\n");
      return { what: "edit", label: `Changed ${f || "a file"}`, detail: cut(detail), files: file ? [file] : undefined };
    }
    case "Bash": return { what: "run", label: oneLine(String(input.description || bareCommand(String(input.command ?? "")) || "Ran a command")), detail: String(input.command ?? "") };
    case "Grep": case "Glob": return { what: "search", label: `Searched for ${oneLine(String(input.pattern ?? "something"), 50)}` };
    case "LS": return { what: "read", label: `Looked in ${f || "a folder"}` };
    case "WebSearch": return { what: "web", label: `Searched the web for ${oneLine(String(input.query ?? ""), 60)}` };
    case "WebFetch": return { what: "web", label: `Read ${hostOf(input.url) || "a web page"}`, detail: String(input.url ?? "") };
    case "Task": case "Agent": return { what: "helper", label: `Sent a helper: ${oneLine(String(input.description ?? "a side job"), 60)}`, detail: String(input.prompt ?? "") };
    case "TodoWrite": case "TaskCreate": case "TaskUpdate": case "EnterPlanMode": case "ExitPlanMode": return { what: "plan", label: "Updated the plan", detail: todoText(input) };
    case "Skill": return { what: "other", label: `Used the ${input.skill ?? "right"} skill` };
    case "ToolSearch": return { what: "other", label: "Looked for the right tool" };
    default: {
      const mcp = name.match(/^mcp__(.+?)__(.+)$/);
      if (mcp) return { what: "other", label: `Used ${words(mcp[1].replace(/^claude_ai_/, ""))}: ${words(mcp[2]).toLowerCase()}`, detail: jsonDetail(input) };
      return { what: "other", label: words(name), detail: jsonDetail(input) };
    }
  }
}
const words = (s: string) => { const t = s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const jsonDetail = (v: Json) => (v && Object.keys(v).length ? cut(JSON.stringify(v, null, 2)) : undefined);
const hostOf = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, ""); } catch { return ""; } };
function todoText(input: Json): string | undefined {
  if (typeof input.plan === "string") return input.plan;
  if (!Array.isArray(input.todos)) return undefined;
  return input.todos.map((t: Json) => `${t.status === "completed" ? "Done" : t.status === "in_progress" ? "Now" : "Next"}: ${t.content}`).join("\n");
}

function askTitle(what: StepKind, label: string): string {
  if (what === "run") return "Can I run this?";
  if (what === "edit") return label.startsWith("Wrote") ? label.replace("Wrote", "Can I write") + "?" : label.replace("Changed", "Can I change") + "?";
  if (what === "read") return label.replace(/^Read/, "Can I open").replace(/^Looked in/, "Can I look in") + "?";
  if (what === "web") return "Can I go online for this?";
  return `Can I use this? ${label}`;
}

function withFiles(text: string, files: string[]): string {
  if (!files.length) return text;
  return `${text}\n\nFiles attached to this message:\n${files.map((f) => `- ${f}`).join("\n")}`;
}

const none = (): Reply => ({ send: [], events: [] });
function parse(line: string): Json | null { try { const v = JSON.parse(line); return v && typeof v === "object" ? v : null; } catch { return null; } }

// ── Claude Code ──────────────────────────────────────────────────────────────

function claudeAdapter(o: AdapterOptions): Adapter {
  let n = 0;
  let message = "";       // streaming blocks are numbered per message
  let stopping = false;
  let busy = false;       // writing, whoever asked
  let mine = "";          // the message sent last, until Claude says it has read it
  const streamed = new Set<string>();
  const unheard = new Set<string>(); // added mid-answer, not yet picked up
  const steps = new Map<string, StepBlock>();
  const out = (m: Json) => JSON.stringify(m);
  const allow = (id: string, input: unknown, more: Json = {}) => out({ type: "control_response", response: { subtype: "success", request_id: id, response: { behavior: "allow", updatedInput: input, ...more } } });
  const deny = (id: string, message: string) => out({ type: "control_response", response: { subtype: "success", request_id: id, response: { behavior: "deny", message } } });

  return {
    open: () => [],
    tighten: (a) => [out({ type: "control_request", request_id: `rules-${++n}`, request: { subtype: "apply_flag_settings", settings: { permissions: { ask: ["Bash", "Edit", "Write", "NotebookEdit"] } } } }), out({ type: "control_request", request_id: `mode-${++n}`, request: { subtype: "set_permission_mode", mode: a === "look" ? "plan" : "manual" } })],
    say: (text, files) => { stopping = false; busy = true; mine = crypto.randomUUID(); return [out({ type: "user", uuid: mine, message: { role: "user", content: [{ type: "text", text: withFiles(text, files) }] } })]; },
    more: (id, text, files) => { unheard.add(id); return { send: [out({ type: "user", uuid: id, message: { role: "user", content: [{ type: "text", text: withFiles(text, files) }] } })], events: [] }; },
    chrome: () => [out({ type: "control_request", request_id: `browser-${++n}`, request: { subtype: "mcp_toggle", serverName: "claude-in-chrome", enabled: true } }), out({ type: "control_request", request_id: `chrome-${++n}`, request: { subtype: "mcp_reconnect", serverName: "claude-in-chrome" } })],
    stop: () => {
      stopping = true;
      // Take back what it hasn't read, or it would start on that the moment it stops.
      const back = [...unheard].map((id) => out({ type: "control_request", request_id: `back-${++n}`, request: { subtype: "cancel_async_message", message_uuid: id } }));
      unheard.clear();
      return [...back, out({ type: "control_request", request_id: `stop-${++n}`, request: { subtype: "interrupt" } })];
    },
    answer(ask, answer) {
      const { request_id, input, suggestions } = ask.raw as Json;
      if (typeof answer === "object") {
        const answers: Json = {};
        for (const q of ask.questions ?? []) answers[q.question] = (answer[q.id] ?? []).join(", ");
        return [allow(request_id, { ...input, answers })];
      }
      if (answer === "no") return [deny(request_id, "The person said no to this. Don't try it another way; carry on without it or ask them what they would prefer.")];
      return [allow(request_id, input, answer === "always" && suggestions?.length ? { updatedPermissions: suggestions.map((x: Json) => ({ ...x, destination: "session" })) } : {})];
    },
    read(line) {
      const m = parse(line);
      if (!m) return none();
      const events: AiEvent[] = [];
      // Helpers talk to Claude, not to the person.
      const nested = !!m.parent_tool_use_id;
      if (m.type === "system" && m.subtype === "init" && m.session_id) events.push({ t: "session", id: m.session_id });
      else if (m.type === "system" && m.subtype === "background_tasks_changed") events.push({ t: "behind", tasks: (m.tasks ?? []).map((t: Json) => oneLine(String(t.description || "Something"), 70)) });
      else if (m.type === "control_response" && String(m.response?.request_id).startsWith("chrome-")) events.push({ t: "chrome", error: m.response.subtype === "error" ? String(m.response.error || "It didn't connect.") : undefined });
      else if (m.type === "stream_event" && !nested) {
        const e = m.event ?? {};
        if (e.type === "message_start") { message = e.message?.id ?? `m${++n}`; if (!busy) { busy = true; events.push({ t: "alone" }); } }
        else if (e.type === "content_block_delta") {
          const id = `${message}:${e.index}`;
          if (e.delta?.type === "text_delta") { streamed.add(message); events.push({ t: "text", id, delta: e.delta.text }); }
          else if (e.delta?.type === "thinking_delta" && e.delta.thinking) events.push({ t: "thought", id, delta: e.delta.thinking });
        }
      } else if (m.type === "assistant" && !nested) {
        const id = m.message?.id ?? `m${++n}`;
        (m.message?.content ?? []).forEach((b: Json, i: number) => {
          if (b.type === "text" && b.text && !streamed.has(id)) events.push({ t: "block", block: { kind: "text", id: `${id}:whole${m.uuid ?? ""}${i}`, text: b.text } });
          else if (b.type === "tool_use" && b.name !== "AskUserQuestion") {
            const step: StepBlock = { kind: "step", id: b.id, state: "working", ...claudeStep(b.name, b.input ?? {}) };
            steps.set(b.id, step);
            events.push({ t: "block", block: step });
          }
        });
      } else if (m.type === "user" && m.isReplay) {
        if (m.uuid === mine) mine = "";
        if (unheard.delete(m.uuid)) events.push({ t: "heard", id: m.uuid });
      } else if (m.type === "user" && !nested && Array.isArray(m.message?.content)) {
        for (const b of m.message.content) {
          const step = b.type === "tool_result" ? steps.get(b.tool_use_id) : undefined;
          if (!step) continue;
          const text = typeof b.content === "string" ? b.content : (b.content ?? []).map((c: Json) => c.text ?? "").join("\n");
          events.push({ t: "block", block: { ...step, state: b.is_error ? "failed" : "done", output: cut(text) || undefined } });
          steps.delete(b.tool_use_id);
        }
      } else if (m.type === "control_request" && m.request?.subtype === "can_use_tool") {
        const { tool_name, input = {}, permission_suggestions } = m.request;
        const raw = { request_id: m.request_id, input, suggestions: permission_suggestions };
        if (tool_name === "AskUserQuestion" && Array.isArray(input.questions)) {
          events.push({ t: "ask", ask: { id: m.request_id, what: "other", title: input.questions.length > 1 ? "A few questions" : "A question for you", raw,
            questions: input.questions.map((q: Json, i: number) => ({ id: `q${i}`, question: q.question, many: !!q.multiSelect, choices: (q.options ?? []).map((c: Json) => ({ label: c.label, description: c.description })) })) } });
          return { send: [], events };
        }
        const step = claudeStep(tool_name, input);
        if (step.what === "read" && step.files?.every((f) => o.attached?.().includes(f))) return { send: [allow(m.request_id, input)], events };
        if (tool_name === "Bash" && !input.run_in_background && onlyLooks(String(input.command ?? ""))) return { send: [allow(m.request_id, input)], events };
        const access = strictest(o);
        if (access === "look") return { send: [deny(m.request_id, "The person asked you only to look and not change or run anything. Tell them what you found or what you would do.")], events };
        // "Just do it": nothing is a question, wherever it is and whatever it does.
        if (access === "go") return { send: [allow(m.request_id, input)], events };
        events.push({ t: "ask", ask: { id: m.request_id, what: step.what, title: askTitle(step.what, step.label), detail: step.detail ?? step.files?.[0], canAlways: !!permission_suggestions?.length, raw } });
      } else if (m.type === "control_request") {
        return { send: [out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Not supported here" } })], events };
      } else if (m.type === "control_cancel_request") events.push({ t: "unask", id: m.request_id });
      else if (m.type === "result") {
        if (m.session_id) events.push({ t: "session", id: m.session_id });
        // Claude also takes a turn when something it left running ends, often just before it
        // reads a new message. The end of that turn isn't the end of the answer.
        if (mine && !stopping && m.origin?.kind && m.origin.kind !== "human") return { send: [], events };
        // Something was added too late for this answer: it goes straight on with that.
        if (unheard.size && !stopping) return { send: [], events };
        const failed = m.is_error || (m.subtype && m.subtype !== "success");
        const why = m.result || (Array.isArray(m.errors) ? m.errors.join("\n") : "") || "Claude stopped early.";
        events.push({ t: "done", stopped: stopping || undefined, error: failed && !stopping ? String(why) : undefined });
        stopping = false; busy = false; mine = "";
      }
      return { send: [], events };
    },
  };
}

// ── Codex ────────────────────────────────────────────────────────────────────

function codexAdapter(o: AdapterOptions): Adapter {
  let n = 0;
  let thread = "";
  let turn = "";
  let waiting: string[] | null = [];   // turns asked for before the thread is open
  let lastError = "";
  let early: [string, string, string[]][] = []; // added before the turn had a number
  const unheard = new Set<string>();
  const calls = new Map<number, string>();
  const changes = new Map<string, Json>();
  const out = (m: Json) => JSON.stringify(m);
  const call = (method: string, params: Json) => { calls.set(++n, method); return out({ id: n, method, params }); };
  // "Ask me first" keeps the disk read-only, so every change has to be asked for.
  const rules = {
    ask: { approvalPolicy: "on-request", sandbox: "read-only" },
    // "Just do it": no approvals and no sandbox, like Claude Code's bypassPermissions.
    go: { approvalPolicy: "never", sandbox: "danger-full-access" },
    look: { approvalPolicy: "never", sandbox: "read-only" },
  }[o.access];
  const input = (text: string, files: string[]) => [{ type: "text", text: withFiles(text, files), text_elements: [] }, ...files.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)).map((path) => ({ type: "localImage", path }))];
  const steer = (id: string, text: string, files: string[]) => { unheard.add(id); return call("turn/steer", { threadId: thread, expectedTurnId: turn, clientUserMessageId: id, input: input(text, files) }); };
  const begun = (id?: string) => { turn = id ?? turn; return turn ? early.splice(0).map((e) => steer(...e)) : []; };
  const start = () => call("thread/start", { cwd: o.folder, ...rules, ...(o.model ? { model: o.model } : {}) });

  function step(i: Json): Block | null {
    const state = i.status === "failed" || i.status === "declined" ? "failed" : i.status === "inProgress" || i.status === "in_progress" ? "working" : "done";
    if (i.type === "commandExecution") {
      const cmd = bareCommand(String(i.command ?? ""));
      const acts: Json[] = i.commandActions ?? [];
      const a = acts.length === 1 ? acts[0] : null;
      const base = { kind: "step" as const, id: i.id, state: state as StepBlock["state"], detail: cmd, output: i.aggregatedOutput ? cut(i.aggregatedOutput) : undefined };
      if (a?.type === "read") return { ...base, what: "read", label: `Read ${baseName(a.path || a.name || "a file")}` };
      if (a?.type === "listFiles") return { ...base, what: "read", label: `Looked in ${a.path ? baseName(a.path) : "the folder"}` };
      if (a?.type === "search") return { ...base, what: "search", label: `Searched for ${oneLine(a.query || "something", 50)}` };
      return { ...base, what: "run", label: oneLine(cmd) || "Ran a command" };
    }
    if (i.type === "fileChange") {
      const list: Json[] = i.changes ?? [];
      const verb = list.length === 1 && list[0].kind?.type === "add" ? "Wrote" : list.length === 1 && list[0].kind?.type === "delete" ? "Removed" : "Changed";
      return { kind: "step", id: i.id, what: "edit", state, label: list.length === 1 ? `${verb} ${baseName(list[0].path)}` : `Changed ${list.length || "some"} files`, detail: cut(list.map((c) => `${c.path}\n${c.diff ?? ""}`).join("\n\n")), files: list.map((c) => c.path) };
    }
    if (i.type === "webSearch") return { kind: "step", id: i.id, what: "web", state: "done", label: i.query ? `Searched the web for ${oneLine(i.query, 60)}` : "Searched the web" };
    if (i.type === "mcpToolCall") return { kind: "step", id: i.id, what: "other", state, label: `Used ${words(i.server ?? "a tool")}: ${words(i.tool ?? "").toLowerCase()}`, detail: jsonDetail(i.arguments), output: i.error?.message };
    if (i.type === "imageGeneration") return i.savedPath ? { kind: "picture", id: i.id, path: i.savedPath } : { kind: "step", id: i.id, what: "picture", state: i.status === "failed" ? "failed" : "working", label: "Painting your picture" };
    if (i.type === "collabAgentToolCall") return { kind: "step", id: i.id, what: "helper", state, label: "Worked with a helper", detail: i.prompt ?? undefined };
    if (i.type === "imageView") return { kind: "step", id: i.id, what: "read", state: "done", label: `Looked at ${baseName(i.path)}` };
    if (i.type === "contextCompaction") return { kind: "step", id: i.id, what: "other", state: "done", label: "Tidied up its memory of this chat" };
    return null;
  }

  return {
    open: () => [
      call("initialize", { clientInfo: { name: "mosaic", title: "Mosaic", version: "1.0.0" }, capabilities: { experimentalApi: true } }),
      out({ method: "initialized" }),
      o.session ? call("thread/resume", { threadId: o.session, cwd: o.folder, ...rules, ...(o.model ? { model: o.model } : {}) }) : start(),
      call("model/list", {}),
    ],
    say(text, files) {
      lastError = "";
      turn = "";
      const build = () => call("turn/start", {
        threadId: thread,
        ...(o.depth && o.depth !== "normal" ? { effort: o.depth === "deep" ? "high" : "low" } : {}),
        input: input(text, files),
      });
      if (thread) return [build()];
      waiting?.push(JSON.stringify({ text, files }));
      return [];
    },
    retell(text) { if (waiting?.length) waiting[0] = JSON.stringify({ ...JSON.parse(waiting[0]), text }); },
    more(id, text, files) { if (turn) return { send: [steer(id, text, files)], events: [] }; early.push([id, text, files]); return none(); },
    stop: () => (thread && turn ? [call("turn/interrupt", { threadId: thread, turnId: turn })] : []),
    answer(ask, answer) {
      const { id, method, params } = ask.raw as Json;
      if (typeof answer === "object") return [out({ id, result: { answers: Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, { answers: v }])) } })];
      if (method === "item/permissions/requestApproval") return [out({ id, result: { permissions: answer === "no" ? {} : params.permissions, scope: answer === "always" ? "session" : "turn" } })];
      if (method === "mcpServer/elicitation/request") return [out({ id, result: { action: answer === "no" ? "decline" : "accept", content: answer === "no" ? null : {} } })];
      return [out({ id, result: { decision: answer === "always" ? "acceptForSession" : answer === "yes" ? "accept" : "decline" } })];
    },
    read(line) {
      const m = parse(line);
      if (!m) return none();
      const events: AiEvent[] = [], send: string[] = [];
      const p: Json = m.params ?? {};
      if (m.id !== undefined && !m.method) {
        const method = calls.get(m.id); calls.delete(m.id);
        if (m.error) {
          if (method === "thread/resume") { events.push({ t: "lost" }); send.push(start()); }
          else if (method === "thread/start" || method === "turn/start" || method === "initialize") events.push({ t: "done", error: m.error.message ?? "Codex could not start." });
        } else if (method === "thread/start" || method === "thread/resume") {
          thread = m.result.thread.id;
          events.push({ t: "session", id: thread });
          const queued = waiting ?? []; waiting = null;
          for (const q of queued) { const { text, files } = JSON.parse(q); send.push(...this.say(text, files)); }
        } else if (method === "turn/start") send.push(...begun(m.result?.turn?.id));
        else if (method === "model/list") events.push({ t: "models", ...codexModels(m.result?.data ?? []) });
        return { send, events };
      }
      if (m.id !== undefined) {
        const raw = { id: m.id, method: m.method, params: p };
        const id = `rpc-${m.id}`;
        // Asked anyway (it was started under "Ask me first", or something it does
        // still checks): under "Just do it" the answer is yes. Its questions still go through.
        if (APPROVALS.test(String(m.method)) && strictest(o) === "go") {
          send.push(...(m.method === "applyPatchApproval" || m.method === "execCommandApproval" ? [out({ id: m.id, result: { decision: "approved" } })] : this.answer({ id, title: "", what: "other", raw }, "yes")));
          return { send, events };
        }
        if (m.method === "item/commandExecution/requestApproval") {
          const cmd = bareCommand(String(p.command ?? ""));
          events.push({ t: "ask", ask: { id, what: p.networkApprovalContext ? "web" : "run", title: p.networkApprovalContext ? `Can I connect to ${p.networkApprovalContext.host ?? "the internet"}?` : "Can I run this?", detail: [cmd, p.reason].filter(Boolean).join("\n\n"), canAlways: true, raw } });
        } else if (m.method === "item/fileChange/requestApproval") {
          const item = changes.get(p.itemId);
          const s = item ? (step(item) as StepBlock) : null;
          events.push({ t: "ask", ask: { id, what: "edit", title: s ? askTitle("edit", s.label) : "Can I change some files?", detail: s?.detail || p.reason || undefined, canAlways: true, raw } });
        } else if (m.method === "item/permissions/requestApproval") events.push({ t: "ask", ask: { id, what: "other", title: "Can I have a bit more access?", detail: p.reason || jsonDetail(p.permissions), canAlways: true, raw } });
        else if (m.method === "item/tool/requestUserInput") events.push({ t: "ask", ask: { id, what: "other", title: p.questions.length > 1 ? "A few questions" : "A question for you", raw, questions: p.questions.map((q: Json) => ({ id: q.id, question: q.question, choices: q.options ?? [] })) } });
        else if (m.method === "mcpServer/elicitation/request") events.push({ t: "ask", ask: { id, what: "other", title: `${words(p.serverName ?? "A tool")} wants to check with you`, detail: p.message, raw } });
        else send.push(out({ id: m.id, error: { code: -32601, message: "Not supported in Mosaic" } }));
        return { send, events };
      }
      switch (m.method) {
        case "turn/started": send.push(...begun(p.turn?.id)); break;
        case "item/agentMessage/delta": events.push({ t: "text", id: p.itemId, delta: p.delta }); break;
        case "item/reasoning/summaryTextDelta": events.push({ t: "thought", id: p.itemId, delta: p.delta }); break;
        case "item/started": case "item/completed": {
          const i: Json = p.item ?? {};
          if (i.type === "fileChange") changes.set(i.id, i);
          if (i.type === "userMessage" && unheard.delete(i.clientId)) events.push({ t: "heard", id: i.clientId });
          if (i.type === "agentMessage" && m.method === "item/completed" && i.text) events.push({ t: "block", block: { kind: "text", id: i.id, text: i.text } });
          const b = step(i);
          if (b) events.push({ t: "block", block: b });
          break;
        }
        case "serverRequest/resolved": events.push({ t: "unask", id: `rpc-${p.requestId}` }); break;
        case "error": if (!p.willRetry) lastError = p.error?.message ?? ""; break;
        case "turn/completed": {
          const t: Json = p.turn ?? {};
          if (t.id && turn && t.id !== turn) break; // a helper's turn
          turn = ""; early = []; unheard.clear();
          events.push({ t: "done", stopped: t.status === "interrupted" || undefined, error: t.status === "failed" ? t.error?.message || lastError || "Codex stopped early." : undefined });
        }
      }
      return { send, events };
    },
  };
}

// ── Agent Client Protocol ────────────────────────────────────────────────────

const ACP_KIND: Record<string, StepKind> = { read: "read", edit: "edit", delete: "edit", move: "edit", search: "search", execute: "run", think: "plan", fetch: "web" };

function acpAdapter(ai: ProviderId, o: AdapterOptions): Adapter {
  let n = 0;
  let session = "";
  let quiet = false;                    // reopening a session replays it; we already have it
  let stopping = false;
  let refused = false;                  // some tools end the turn when told no; that is not a stop
  let part = 0, last = "";              // consecutive chunks belong to one paragraph block
  const waiting: [string, string[]][] = [];
  let current = 0;                      // the newest message we wait on; an older one ending is not the end
  let added: [string, string, string[]][] = []; // for tools that must stop before they can hear more
  const asked = new Set<number>();
  const calls = new Map<number, string>();
  const tools = new Map<string, Json>();
  const always = new Set<string>();     // "every time in this chat", kept here so it can't outlive the chat
  const out = (m: Json) => JSON.stringify({ jsonrpc: "2.0", ...m });
  const call = (method: string, params: Json) => { calls.set(++n, method); return out({ id: n, method, params }); };
  const prompt = (text: string, files: string[]) => { const s = call("session/prompt", { sessionId: session, prompt: [{ type: "text", text: withFiles(text, files) }] }); current = n; last = ""; return s; };
  // Everything added so far goes in as one message.
  const goOn = () => { const all = added; added = []; return { send: [prompt(all.map((x) => x[1]).join("\n\n"), all.flatMap((x) => x[2]))], events: all.map((x): AiEvent => ({ t: "heard", id: x[0] })) }; };
  const fresh = () => call("session/new", { cwd: o.folder, mcpServers: [] });

  function describe(t: Json): Omit<StepBlock, "kind" | "id" | "state"> {
    const raw: Json = t.rawInput && typeof t.rawInput === "object" ? t.rawInput : {};
    const path = t.locations?.[0]?.path || raw.file_path || raw.filePath || raw.path || raw.absolute_path || raw.AbsolutePath || raw.TargetFile;
    const command = raw.command || raw.CommandLine || raw.cmd;
    let what = ACP_KIND[t.kind] ?? "other";
    if (command) what = "run";
    const title = String(t.title ?? "").replace(/`/g, "").trim();
    const diff = (t.content ?? []).filter((c: Json) => c.type === "diff").map((c: Json) => [...String(c.oldText ?? "").split("\n").filter(Boolean).map((l: string) => `- ${l}`), ...String(c.newText ?? "").split("\n").filter(Boolean).map((l: string) => `+ ${l}`)].join("\n")).join("\n\n");
    const isNew = (t.content ?? []).some((c: Json) => c.type === "diff" && !c.oldText) || raw.variant === "Write";
    const label = what === "run" ? oneLine(bareCommand(Array.isArray(command) ? command.join(" ") : String(command ?? title)))
      : what === "edit" && path ? `${t.kind === "delete" ? "Removed" : isNew ? "Wrote" : "Changed"} ${baseName(path)}`
      : what === "read" && path ? `Read ${baseName(path)}`
      : what === "search" ? `Searched for ${oneLine(String(raw.pattern ?? raw.query ?? title), 50)}`
      : oneLine(title.charAt(0).toUpperCase() + title.slice(1)) || "Worked on it";
    return { what, label, detail: cut(what === "run" ? String(Array.isArray(command) ? command.join(" ") : command ?? title) : diff || String(raw.content ?? raw.diff ?? "")) || undefined, files: path ? [path] : undefined };
  }
  // What it would really touch, from the request itself and not the shortened words on screen.
  function real(t: Json): { command: string; paths: string[]; key: string } {
    const raw: Json = t.rawInput && typeof t.rawInput === "object" ? t.rawInput : {};
    const c = raw.command ?? raw.CommandLine ?? raw.cmd, command = Array.isArray(c) ? c.join(" ") : String(c ?? "");
    const named = Object.entries(raw).filter(([k, v]) => typeof v === "string" && /path|file$|cwd|^dir|directory|workdir/i.test(k)).map(([, v]) => String(v));
    const paths = [...(t.locations ?? []).map((l: Json) => l.path), ...(t.content ?? []).filter((x: Json) => x.type === "diff").map((x: Json) => x.path), ...named].filter((x) => typeof x === "string" && x);
    return { command, paths, key: JSON.stringify([t.kind, command, [...new Set(paths)].sort()]) };
  }
  const textOf = (t: Json) => (t.content ?? []).map((c: Json) => (c.type === "content" ? c.content?.text ?? "" : "")).filter(Boolean).join("\n");

  function tool(u: Json): Block {
    const t = { ...(tools.get(u.toolCallId) ?? {}), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) } as Json;
    tools.set(u.toolCallId, t);
    last = "";
    return { kind: "step", id: u.toolCallId, state: t.status === "failed" ? "failed" : t.status === "completed" ? "done" : "working", ...describe(t), output: cut(textOf(t)) || undefined };
  }

  return {
    open: () => [call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "mosaic", title: "Mosaic", version: "1.0.0" } })],
    say(text, files) {
      stopping = false; refused = false; last = "";
      if (!session) { waiting.push([text, files]); return []; }
      return [prompt(text, files)];
    },
    more(id, text, files) {
      added.push([id, text, files]);
      if (!session || !current) return none();        // said as soon as it has opened
      if (joins(ai)) return goOn();
      if (added.length > 1) return none();            // already stopping for the first one
      // Stopping while it waits for an answer: the question goes away with it.
      const open = [...asked]; asked.clear();
      return { send: [out({ method: "session/cancel", params: { sessionId: session } }), ...open.map((id) => out({ id, result: { outcome: { outcome: "cancelled" } } }))], events: open.map((id): AiEvent => ({ t: "unask", id: `acp-${id}` })) };
    },
    retell(text) { if (waiting.length) waiting[0] = [text, waiting[0][1]]; },
    stop: () => { stopping = true; added = []; return session ? [out({ method: "session/cancel", params: { sessionId: session } })] : []; },
    answer(ask, answer) {
      const { id, options, key } = ask.raw as { id: number; options: Json[]; key?: string };
      asked.delete(id);
      if (answer === "no") refused = true;
      if (answer === "always" && key) always.add(key);
      const want = answer === "no" ? ["reject_once", "reject_always"] : ["allow_once", "allow_always"];
      const pick = want.map((k) => options.find((x) => x.kind === k)).find(Boolean);
      return [out({ id, result: { outcome: pick ? { outcome: "selected", optionId: pick.optionId } : { outcome: "cancelled" } } })];
    },
    read(line) {
      const m = parse(line);
      if (!m) return none();
      const events: AiEvent[] = [], send: string[] = [];
      if (m.id !== undefined && !m.method) {
        const method = calls.get(m.id); calls.delete(m.id);
        const opened = (id: string) => {
          session = id; quiet = false;
          events.push({ t: "session", id });
          for (const [t, f] of waiting.splice(0)) send.push(...this.say(t, f));
          if (added.length && current && joins(ai)) { const g = goOn(); send.push(...g.send); events.push(...g.events); }
        };
        if (method === "session/prompt") {
          if (m.id !== current) return none();
          current = 0;
          if (added.length && !stopping) return goOn();
        }
        if (m.error) {
          if (method === "session/resume" || method === "session/load") { quiet = false; events.push({ t: "lost" }); send.push(fresh()); }
          else if (method) events.push({ t: "done", stopped: stopping || undefined, error: stopping ? undefined : m.error.data?.message || m.error.message || "It could not answer." });
          return { send, events };
        }
        const r: Json = m.result ?? {};
        if (method === "initialize") {
          const caps: Json = r.agentCapabilities ?? {};
          if (!o.session) send.push(fresh());
          else if (caps.sessionCapabilities?.resume) send.push(call("session/resume", { sessionId: o.session, cwd: o.folder, mcpServers: [] }));
          else if (caps.loadSession) { quiet = true; send.push(call("session/load", { sessionId: o.session, cwd: o.folder, mcpServers: [] })); }
          else { events.push({ t: "lost" }); send.push(fresh()); }
        } else if (method === "session/new" || method === "session/resume" || method === "session/load") {
          // With a model picked, or an old chat reopened, "current" is not what Automatic means.
          const list = acpModels(ai, r);
          if (list.models.length && !o.model && method === "session/new") events.push({ t: "models", ...list });
          opened(method === "session/new" ? r.sessionId : o.session!);
        } else if (method === "session/prompt") {
          const declined = r.stopReason === "refusal";
          events.push({ t: "done", stopped: stopping || (r.stopReason === "cancelled" && !refused) || undefined, error: declined ? "It declined to answer that." : undefined });
          stopping = false;
        }
        return { send, events };
      }
      if (m.method === "session/request_permission" && m.id !== undefined) {
        const t: Json = { ...(tools.get(m.params.toolCall.toolCallId) ?? {}), ...m.params.toolCall };
        const d = describe(t);
        const ask: Ask = { id: `acp-${m.id}`, what: d.what, title: askTitle(d.what, d.label), detail: d.detail || d.files?.[0], canAlways: m.params.options.some((x: Json) => x.kind === "allow_once"), raw: { id: m.id, options: m.params.options, key: real(t).key } };
        const looks = d.what === "read" || d.what === "search" || d.what === "web" || d.what === "plan";
        const { command, paths, key } = real(t), access = strictest(o);
        const given = paths.length > 0 && paths.every((f) => inside(o.folder, f) || o.attached?.().includes(f));
        const auto = !command && looks && (given || d.what === "plan") ? "yes"
          : access === "look" ? (looks && !command ? null : "no")
          : always.has(key) ? "yes"
          : access === "go" && m.params.options.some((x: Json) => x.kind === "allow_once" || x.kind === "allow_always") ? "yes"
          : null;
        if (auto) send.push(...this.answer(ask, auto)); else { asked.add(m.id); events.push({ t: "ask", ask }); }
        return { send, events };
      }
      if (m.id !== undefined && m.method) return { send: [out({ id: m.id, error: { code: -32601, message: "Not supported in Mosaic" } })], events };
      if (m.method === "session/update" && !quiet) {
        const u: Json = m.params?.update ?? {};
        if (session && m.params?.sessionId && m.params.sessionId !== session) return none(); // a helper's session
        const text = u.content?.text;
        if (u.sessionUpdate === "agent_message_chunk" && text) { if (last !== "text") { last = "text"; part++; } events.push({ t: "text", id: `p${part}`, delta: text }); }
        else if (u.sessionUpdate === "agent_thought_chunk" && text) { if (last !== "thought") { last = "thought"; part++; } events.push({ t: "thought", id: `p${part}`, delta: text }); }
        else if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") events.push({ t: "block", block: tool(u) });
        else if (u.sessionUpdate === "plan") events.push({ t: "block", block: { kind: "step", id: "plan", what: "plan", state: "done", label: "Updated the plan", detail: (u.entries ?? []).map((e: Json) => `${e.status === "completed" ? "Done" : e.status === "in_progress" ? "Now" : "Next"}: ${e.content}`).join("\n") } });
      }
      return { send, events };
    },
  };
}
