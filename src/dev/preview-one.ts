// Stand-ins for the AI, team, library and studio backends, for design work only.
// Nothing here talks to a real service. ?empty shows a brand new person's app.
type Emit = (event: string, payload: unknown) => void;
const q = new URLSearchParams(location.search), empty = q.has("empty");
const M = 60000, H = 60 * M, now = Date.now();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const text = (i: string, t: string) => ({ kind: "text", id: i, text: t });
const step = (i: string, what: string, label: string, more = {}) => ({ kind: "step", id: i, what, label, state: "done", ...more });
const PICS = ["/textures/one/rose.webp", "/textures/aero/park.webp", "/textures/one/studio.webp", "/textures/aero/tree.webp", "/textures/glass.webp", "/textures/aero/skyline.webp", "/textures/glass-art/empty.png", "/textures/aero/dandelion.webp", "/textures/glass-art/icon.png"];

const meta = (n: number, title: string, ai: string, at: number, more = {}) => ({ id: id(n), title, ai, folder: "/Users/you/Desktop/Code/PoC", access: "ask", sessions: {}, seen: {}, created: now - at, at: now - at, ...more });
const CHATS: any[] = [
  { meta: meta(1, "Fix the size guide on the product page", "claude", 4 * M, { unread: true, preview: "The size guide opens on the first tap now, on phones and desktops." }), turns: [
    { id: "a1", role: "you", at: now - 12 * M, blocks: [text("a1t", "the size guide on the product page only opens if you tap it twice on a phone. can you fix it and show me")], files: ["/shots/shot-2.png"] },
    { id: "a2", role: "ai", ai: "claude", at: now - 12 * M, ms: 94000, state: "done", blocks: [
      text("b1", "I'll look at how the size guide opens on a phone."),
      step("s1", "read", "Read SizeGuide.tsx"), step("s2", "search", "Searched for onTouchStart"), step("s3", "edit", "Changed SizeGuide.tsx", { detail: "- <button onMouseEnter={open} onClick={open}>\n+ <button onClick={toggle}>" }), step("s4", "run", "Run the product page tests", { detail: "npx vitest run product", output: "Test Files  3 passed (3)\n     Tests  21 passed (21)" }),
      text("b2", "The size guide opens on the first tap now, on phones and desktops.\n\n**What was wrong:** the button opened on hover *and* on tap. A phone treats the first tap as a hover, so it opened and closed at once.\n\n**What I changed**\n\n- The button only listens for a tap or click, in `SizeGuide.tsx`\n- Pressing Escape closes it and puts you back where you were\n\nI checked it at 390 and 1440 wide, and the product page tests pass.\n\n| Width | Before | Now |\n|---|---|---|\n| 390 | Two taps | One tap |\n| 1440 | Worked | Works |") ] },
    { id: "a3", role: "you", at: now - 6 * M, blocks: [text("a3t", "nice. what would you change next on that page")] },
    { id: "a4", role: "ai", ai: "claude", at: now - 6 * M, ms: 21000, state: "done", blocks: [text("b4", "Three things, in this order:\n\n1. **Say when it arrives.** The delivery date is two taps away. Put it under the price.\n2. **Show the fabric up close.** The second photo is another full-length shot. A close-up answers the question people ask most.\n3. **Keep the button in view.** On a phone the add to bag button scrolls off after the photos.\n\n```css\n.buy-row { position: sticky; bottom: 0; }\n```"), { kind: "picture", id: "p1", path: PICS[1] }] } ] },
  { meta: meta(2, "Name ideas for the spring drop", "claude", 70 * M, { everyone: ["claude", "gpt", "gemini"], preview: "Go with First Light. It's short and says spring without saying it." }), turns: [
    { id: "c1", role: "you", at: now - 75 * M, to: ["claude", "gpt", "gemini"], blocks: [text("c1t", "Give me one name for a spring jewellery drop and say why.")] },
    { id: "c2", role: "ai", ai: "claude", at: now - 75 * M, ms: 8000, stage: "answer", state: "done", blocks: [text("d1", "**First Light.** It's short, easy to say, and points at spring mornings without using the word spring.")] },
    { id: "c3", role: "ai", ai: "gpt", at: now - 75 * M, ms: 11000, stage: "answer", state: "done", blocks: [text("d2", "**Thaw.** One syllable, a little unexpected, and it looks strong engraved on a box.")] },
    { id: "c4", role: "ai", ai: "gemini", at: now - 75 * M, ms: 6000, stage: "answer", state: "done", blocks: [text("d3", "**Petal Season.** It pairs with the floral pieces and reads well in a search result.")] },
    { id: "c5", role: "ai", ai: "claude", at: now - 70 * M, ms: 9000, stage: "final", state: "done", blocks: [text("d4", "Go with **First Light**.\n\nIt's short and says spring without saying it. *Thaw* is the braver choice and would suit a colder, all-silver range. *Petal Season* only fits the floral pieces, so it would age badly if the drop grows.")] } ] },
  { meta: meta(3, "Plan my study week", "gemini", 26 * H, { folder: "/Users/you/Documents/School", pinned: true, preview: "Two short sessions a day, with Sunday off." }), turns: [{ id: "e1", role: "you", at: now - 26 * H, blocks: [text("e1t", "Plan my study week")] }, { id: "e2", role: "ai", ai: "gemini", at: now - 26 * H, ms: 5000, state: "done", blocks: [text("e2t", "Two short sessions a day, with Sunday off.")] }] },
  { meta: meta(4, "Why is the build slow", "gpt", 3 * 24 * H, { preview: "Usage limit reached" }), turns: [{ id: "f1", role: "you", at: now - 72 * H, blocks: [text("f1t", "Why is the build slow")] }, { id: "f2", role: "ai", ai: "gpt", at: now - 72 * H, ms: 2000, state: "failed", error: "You've hit your usage limit. Try again later.", blocks: [] }] },
];

// Claude's own wire format, scripted, so the real adapter is what gets exercised.
const waiting = new Map<string, () => void>();
const LEVELS = ["low", "medium", "high"], acpList = (now: string, xs: [string, string, string?][]) => ({ models: { currentModelId: now, availableModels: xs.map(([modelId, name, description]) => ({ modelId, name, description })) } });
const LISTS: Record<string, unknown> = {
  claude: [["default", "claude-opus-5-6", "Default", ""], ["opus", "claude-opus-5-6", "Opus 5.6", "For complex work and everyday tasks"], ["fable", "claude-fable-5-2", "Fable 5.2", "For your toughest challenges"], ["sonnet", "claude-sonnet-5-6", "Sonnet 5.6", "Most efficient for simpler tasks"], ["haiku", "claude-haiku-5-5", "Haiku 5.5", "Fastest for quick answers"], ["claude-opus-5-5", "claude-opus-5-5", "Opus 5.5", "For complex work and everyday tasks"], ["claude-sonnet-5-5", "claude-sonnet-5-5", "Sonnet 5.5", "Most efficient for simpler tasks"]].map(([value, resolvedModel, displayName, description], i) => ({ value, resolvedModel, displayName, description, overflow: i > 4 || undefined })),
  gpt: { data: [["gpt-6.3-astra", "GPT-6.3-Astra", "Our most capable and intuitive model."], ["gpt-6.2-sol", "GPT-6.2-Sol", "Fast, go-to model for coding and everyday work."], ["gpt-6-luna", "GPT-6-Luna", "Fast and affordable model for easier tasks."]].map(([model, displayName, description], i) => ({ model, displayName, description, isDefault: !i })) },
  gemini: acpList("gemini-4-neon-high", [["neon", "Neon"], ["carbon", "Carbon"], ["hydrogen", "Hydrogen"]].flatMap(([k, n]) => LEVELS.map((l): [string, string] => [`gemini-4-${k}-${l}`, `Gemini ${n} (${l[0].toUpperCase() + l.slice(1)})`])).concat(LEVELS.map((l): [string, string] => [`claude-opus-5-5-${l}`, `Claude Opus 5.5 (${l[0].toUpperCase() + l.slice(1)})`]))),
  grok: acpList("grok-4.7", [["grok-4.7", "Grok 4.7", "Built for complex coding and knowledge work."], ["grok-4.6", "Grok 4.6"], ["composer-2.5", "Composer 2.5"]]),
  open: { configOptions: [{ id: "model", currentValue: "deepseek/deepseek-flash", options: [{ value: "deepseek/deepseek-v4-pro", name: "deepseek/DeepSeek V4 Pro" }, { value: "deepseek/deepseek-flash", name: "deepseek/DeepSeek V4.1 Flash" }] }] },
};
const held = new Set<string>();
function reply(eid: string, line: string, emit: Emit) {
  const m = JSON.parse(line), say = (o: unknown, t: number) => setTimeout(() => emit("engine-line", { id: eid, line: JSON.stringify(o) }), t);
  if (eid.startsWith("models:")) {
    if (q.has("nolist")) return;
    const ai = eid.slice(7);
    if (ai === "claude") say({ type: "control_response", response: { subtype: "success", request_id: "models", response: { models: LISTS.claude } } }, 300);
    else if (m.id) say({ id: m.id, result: m.id === 2 ? LISTS[ai] : {} }, 200);
    return;
  }
  // Something added while it holds: heard a moment later, then the answer finishes.
  if (m.type === "user" && held.has(eid)) { held.delete(eid); const k = Date.now(); say({ type: "user", isReplay: true, uuid: m.uuid, message: { content: [] } }, 2500); say({ type: "stream_event", event: { type: "message_start", message: { id: `z${k}` } } }, 2700); say({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Got it, I'll do that as well. Both are finished." } } }, 2800); say({ type: "result", subtype: "success", session_id: "demo" }, 3200); return; }
  if (m.type === "control_response") { waiting.get(eid)?.(); waiting.delete(eid); return; }
  if (m.type === "control_request") { say({ type: "result", subtype: "success", session_id: "s" }, 50); return; }
  if (m.type !== "user") return;
  // "in the background" leaves something running after the answer.
  if (/in the background/.test(m.message.content[0].text)) say({ type: "system", subtype: "background_tasks_changed", tasks: [{ description: "Build the site and run every test" }] }, 400);
  const ask = m.message.content[0].text, k = Date.now(), words = (id: string, t: string, at: number) => { say({ type: "stream_event", event: { type: "message_start", message: { id } } }, at); t.split(/(?<= )/).forEach((w, i) => say({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: w } } }, at + 20 + i * 18)); return at + 60 + t.split(" ").length * 18; };
  say({ type: "system", subtype: "init", session_id: "demo" }, 40);
  if (/go wrong/i.test(ask)) { say({ type: "result", subtype: "error_during_execution", is_error: true, result: "The connection dropped.", session_id: "demo" }, 900); return; }
  if (/hold/i.test(ask)) { held.add(eid); words(`h${k}`, "I'm looking at that now.", 200); say({ type: "assistant", message: { id: `i${k}`, content: [{ type: "tool_use", id: `t${k}`, name: "Bash", input: { command: "npm run build", description: "Build the site" } }] } }, 900); return; }
  if (/question/i.test(ask)) { say({ type: "control_request", request_id: `r${k}`, request: { subtype: "can_use_tool", tool_name: "AskUserQuestion", input: { questions: [{ question: "Which page should I start with?", options: [{ label: "Home", description: "The most visits" }, { label: "Product page", description: "The most sales" }] }] } } }, 300); waiting.set(eid, () => { const end = words(`w${k}`, "Starting with that one.", 50); say({ type: "result", subtype: "success", session_id: "demo" }, end); }); return; }
  if (/change|fix|make|build/i.test(ask)) {
    const at = words(`a${k}`, "I know what to change. I need to run one command to check it.", 250);
    say({ type: "assistant", message: { id: `b${k}`, content: [{ type: "tool_use", id: `t${k}`, name: "Bash", input: { command: "npm run build && npm test", description: "Build it and run the tests" } }] } }, at);
    say({ type: "control_request", request_id: `r${k}`, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "npm run build && npm test" }, permission_suggestions: [{}] } }, at + 60);
    waiting.set(eid, () => { say({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${k}`, content: "21 passed" }] } }, 200); const end = words(`c${k}`, "Done. It builds, and all 21 tests pass.", 400); say({ type: "result", subtype: "success", session_id: "demo" }, end); });
    return;
  }
  const end = words(`a${k}`, "Here's the short answer. **Yes**, and it takes about ten minutes.\n\n- Start with the photo\n- Then the price\n- Then the button", 250);
  say({ type: "result", subtype: "success", session_id: "demo" }, end);
}

const W = (n: number, name: string, title: string, adapterType: string, more = {}) => ({ id: `w${n}`, name, title, role: n ? "engineer" : "ceo", status: "idle", adapterType, capabilities: title + " for the shop, from first idea to finished work.", ...more });
const WORKERS = [W(0, "Ada", "Runs the team", "claude_local"), W(1, "Milo", "Writer", "codex_local"), W(2, "June", "Designer", "claude_local", { status: "error", errorReason: "Sign-in expired" }), W(3, "Kofi", "Video editor", "gemini_local"), W(4, "Rin", "Researcher", "opencode_local")];
const T = (n: number, title: string, status: string, who: number | null, ago: number, description: string | null = null) => ({ id: `t${n}`, identifier: `SHOP-${n}`, title, description, status, priority: "medium", assigneeAgentId: who === null ? null : `w${who}`, assigneeUserId: null, createdAt: new Date(now - ago).toISOString(), updatedAt: new Date(now - ago).toISOString(), companyId: "c1", parentId: null });
const TASKS = [T(41, "Write five captions for the spring drop", "in_review", 1, 22 * M, "Short, plain, no hashtags. One for each photo in the folder."), T(40, "Cut the workshop footage into a 20 second clip", "in_progress", 3, 2 * M), T(39, "Find ten gift guides that take submissions", "in_progress", 4, 5 * M), T(38, "Redo the product photos on white", "blocked", 2, 3 * H), T(37, "Draft the newsletter", "todo", 1, 9 * H), T(36, "Compare three courier prices", "todo", null, 12 * H), ...Array.from({ length: 15 }, (_, i) => T(20 - i, ["Resize the banner photos", "Reply to the wholesale question", "Fix the typo on the returns page", "Plan next week's posts"][i % 4], "done", i % 5, (i + 1) * 20 * H))];
const comments: Record<string, any[]> = { t41: [{ id: "k1", body: "Five captions are ready.\n\n1. Made slowly, worn daily.\n2. The first one off the bench.\n3. Small enough to forget, good enough to notice.", createdAt: new Date(now - 24 * M).toISOString(), authorAgentId: "w1" }, { id: "k2", body: "Can you make the second one shorter?", createdAt: new Date(now - 23 * M).toISOString(), authorAgentId: null }, { id: "k3", body: "Changed it to **First off the bench.**", createdAt: new Date(now - 22 * M).toISOString(), authorAgentId: "w1" }] };
function team({ path, method, body }: any) {
  if (q.has("noteam") || empty) throw "offline";
  if (method === "POST" && path.endsWith("/issues")) { const t = { ...T(42 + TASKS.length, body.title, "todo", 0, 0, body.description ?? null), assigneeAgentId: body.assigneeAgentId }; TASKS.unshift(t); return t; }
  if (method === "POST" && path.endsWith("/agents")) { const w = { ...W(WORKERS.length, body.name, body.title ?? "", body.adapterType), role: body.role, capabilities: body.capabilities ?? null, reportsTo: body.reportsTo ?? null }; WORKERS.push(w as any); return w; }
  if (method === "POST") { const i = path.split("/")[2]; (comments[i] ??= []).push({ id: String(Math.random()), body: body.body, createdAt: new Date().toISOString(), authorAgentId: null }); return {}; }
  if (method === "PATCH") { const t = TASKS.find((x) => path.endsWith(`/${x.id}`))!; Object.assign(t, body); return t; }
  if (path === "/companies") return [{ id: "c1", name: "Corner Shop", issuePrefix: "SHOP" }, { id: "c2", name: "Design Factory", issuePrefix: "DES" }];
  if (path.includes("/agents")) return path.includes("c1") ? WORKERS : WORKERS.slice(0, 2);
  if (path.includes("/live-runs")) return path.includes("c1") ? [{ id: "r1", agentId: "w3", agentName: "Kofi", issueId: "t40", status: "running", startedAt: new Date(now - 130000).toISOString() }, { id: "r2", agentId: "w4", agentName: "Rin", issueId: "t39", status: "running", startedAt: new Date(now - 305000).toISOString(), currentStatusMessage: "Reading the sixth guide" }] : [];
  if (path.endsWith("/comments")) return comments[path.split("/")[2]] ?? [];
  if (path.includes("/companies/")) return path.includes("c1") ? (path.includes("in_review") ? TASKS.filter((t) => t.status === "in_review") : TASKS) : [];
  return TASKS.find((t) => path.endsWith(`/${t.id}`));
}

if (!empty && !localStorage.getItem("mosaic-studio-jobs")) localStorage.setItem("mosaic-studio-jobs", JSON.stringify([
  { id: "j1", maker: "gpt", kind: "picture", prompt: "A quiet park on a bright morning, seen from the path", from: [], options: { shape: "wide", seconds: 5, quality: "480p", size: "1K" }, at: now - 8 * M, state: "done", path: PICS[1] },
  { id: "j2", maker: "gpt", kind: "picture", prompt: "A rose window in deep ruby, cobalt and amber glass", from: [], options: { shape: "square", seconds: 5, quality: "480p", size: "1K" }, at: now - 20 * M, state: "done", path: PICS[0] },
  { id: "j3", maker: "wan", kind: "video", prompt: "Slow push in on the tree as the wind picks up", from: [], options: { shape: "wide", seconds: 5, quality: "480p", size: "1K" }, at: now - 30 * M, state: "failed", error: "Your fal account is out of credit, so nothing was made. Add credit at fal.ai/dashboard/billing and try again." }]));

const MEET = [["m1", "Spring drop planning", "veh", 3, 42], ["m2", "Courier call", null, 28, 18], ["m3", "Class project catch-up", "coach", 75, 31]].map(([id, title, client, h, minutes]) => ({ id: id as string, title: title as string, app: "Zoom", startedAt: new Date(now - (h as number) * H).toISOString(), endedAt: "", minutes: minutes as number, client: client as string | null, summary: "The drop moves to the second week of March so the photos can be redone.\n\n### Decided\n- Twelve pieces, not twenty\n- Milo writes the captions\n\n### To do\n- Book the studio\n- Send the size list to the workshop", lines: [{ speaker: "You", text: "Are we still good for the first week of March?", start: 0 }, { speaker: "Speaker 1", text: "I'd rather take the extra week and redo the photos.", start: 6 }] }));
let zen = false;
// Half a year of made-up use, the same every time.
const wave = (n: number, k: number) => Math.abs(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1;
const dayAgo = (n: number) => { const d = new Date(now - n * 24 * H); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const USED = Array.from({ length: 180 }, (_, i) => 179 - i).flatMap((n) => ([["claude-opus-5-6", n < 40 ? 2.4e6 : 0], ["claude-opus-5-5", n > 25 ? 1.6e6 : 2e5], ["gpt-6.3-astra", 9e5 - n * 4e3], ["deepseek-flash", n > 60 ? 6e5 : 5e4], ["grok-4.7", n < 12 ? 1e5 : 0]] as [string, number][]).filter(([, m], k) => m > 0 && wave(n, k) > 0.25).map(([model, m], k) => ({ day: dayAgo(n), model, input: Math.round(m * wave(n, k + 9)), output: Math.round(m * 0.2 * wave(n, k + 5)), reread: Math.round(m * 30) })));
const SAID = Array.from({ length: 150 }, (_, i) => ({ at: now - (149 - i) * 9 * H, words: 20 + Math.round(wave(i, 3) * 240) })).map((s) => ({ ...s, seconds: s.words / 1.9 }));
export function oneMocks(cmd: string, a: Record<string, any>, emit: Emit): unknown {
  switch (cmd) {
    case "plugin:path|resolve_directory": return "/Users/you";
    case "engine_detect": return ["claude", "gpt", "gemini", "grok", "open"].map((i, n) => ({ id: i, installed: empty ? false : n !== 3, signed_in: empty ? false : n < 3 || n === 4, path: null }));
    case "engine_start": case "engine_stop": case "chat_save": case "chat_delete": case "reveal_path": case "open_path": case "zen_stop": return null;
    case "chrome_state": return { installed: !q.has("nochrome"), on: true };
    case "engine_send": reply(a.id, a.line, emit); return null;
    case "chats_list": return empty ? [] : CHATS.map((c) => ({ ...c.meta }));
    case "chat_load": return structuredClone(CHATS.find((c) => c.meta.id === a.id) ?? null);
    case "past_sessions": return empty ? [] : [["claude", "Move the terms page onto the shared layout", "/Users/you/Desktop/Code/PoC", 2 * H], ["gpt", "Make a poster for the open day", "/Users/you/Documents/School", 7 * H], ["claude", "What's on my calendar this week", "/Users/you/Documents/Notes", 20 * H], ["claude", "Write the release notes", "/Users/you/Desktop/Code/PoC", 44 * H]].map(([provider, title, cwd, at], n) => ({ provider, id: `past${n}`, title, cwd, at: now - (at as number), path: `/p/${n}` }));
    case "past_read": return [];
    case "team": return team(a);
    case "file_info": return a.paths.map((p: string) => ({ path: p, exists: PICS.includes(p) || p.startsWith("/shots/"), folder: false }));
    case "keep_file": return a.path;
    case "library_list": return empty ? [] : Array.from({ length: 22 }, (_, n) => ({ path: PICS[n % PICS.length], name: PICS[n % PICS.length].split("/").pop(), at: now - n * 5 * H, size: 1, from: n % 2 ? "gpt" : "mosaic" })).filter((x, n, l) => l.findIndex((y) => y.path === x.path) === n);
    case "screenshot_thumbnail": return a.path.startsWith("/shots/") ? undefined : a.path;
    case "activity_tokens": return empty ? [] : USED;
    case "activity_words": return empty ? { dictated: [], meetings: [] } : { dictated: SAID, meetings: SAID.filter((_, i) => i % 21 === 0).map((s) => ({ at: s.at, words: s.words * 9, seconds: 0 })) };
    case "voice_supported": return !q.has("oldmac");
    case "voice_clients": return [["veh", "Corner Shop"], ["coach", "Coaching"]];
    case "voice_meetings": return empty ? [] : MEET.map(({ lines, summary, ...m }) => m);
    case "voice_meeting": return MEET.find((m) => m.id === a.id);
    case "fal_ready": return empty ? null : "zen";
    case "fal_start": return { status_url: "s", response_url: "r" };
    case "fal_check": return a.url === "s" ? { status: "COMPLETED" } : { video: { url: "x" } };
    case "fal_download": return PICS[3];
    case "zen_status": return { up: zen && false, installed: true };
    case "zen_start": zen = true; return null;
    default: return undefined;
  }
}
