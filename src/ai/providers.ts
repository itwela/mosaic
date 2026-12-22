import type { ProviderId } from "./types.ts";

export interface Provider {
  id: ProviderId;
  name: string;
  maker: string;
  good: string;                 // what to pick it for, in a few words
  glass: string;                // the colour of its light
  logo: string;
  usage?: string;               // its row in the usage data
  get: { install: string; signIn: string; plan: string };
  models: { id: string; name: string; note?: string }[]; // until the tool lists its own
}

// One colour of glass each, so you can tell who is talking without reading.
export const PROVIDERS: Provider[] = [
  { id: "claude", name: "Claude", maker: "Anthropic", good: "Writing, code and long jobs", glass: "ember", logo: "/agent-logos/claude.svg", usage: "claude",
    get: { install: "curl -fsSL https://claude.ai/install.sh | bash", signIn: "claude auth login", plan: "Uses your Claude plan" },
    models: [{ id: "opus", name: "Opus", note: "Best all-round" }, { id: "fable", name: "Fable", note: "Hardest problems" }, { id: "sonnet", name: "Sonnet", note: "Quicker" }, { id: "haiku", name: "Haiku", note: "Fastest" }] },
  { id: "gpt", name: "GPT", maker: "OpenAI", good: "Pictures, code and second opinions", glass: "teal", logo: "/agent-logos/openai.svg", usage: "codex",
    get: { install: "npm install -g @openai/codex", signIn: "codex login", plan: "Uses your ChatGPT plan" }, models: [] },
  { id: "gemini", name: "Gemini", maker: "Google", good: "Quick answers and looking things up", glass: "violet", logo: "/agent-logos/gemini.svg", usage: "antigravity",
    get: { install: "curl -fsSL https://antigravity.google/cli/install.sh | bash", signIn: "agy", plan: "Uses your Google account" }, models: [] },
  { id: "grok", name: "Grok", maker: "xAI", good: "News and blunt opinions", glass: "ink", logo: "/agent-logos/grok.svg",
    get: { install: "curl -fsSL https://x.ai/cli/install.sh | bash", signIn: "grok login", plan: "Uses your Grok account" }, models: [] },
  { id: "open", name: "DeepSeek", maker: "OpenCode", good: "Free and low cost", glass: "cobalt", logo: "/agent-logos/deepseek.svg", usage: "deepseek",
    get: { install: "curl -fsSL https://opencode.ai/install | bash", signIn: "opencode auth login", plan: "Free models, no account needed" }, models: [] },
];
export const provider = (id: ProviderId) => PROVIDERS.find((p) => p.id === id)!;

// Each company's own logo in its own colours. `light` is the logo for a light ground, `dark` for a dark one
// (OpenAI and xAI draw theirs in plain black or white), `tile` is the ground of the app-icon style mark,
// and `ring` colours usage dials ("" means the text colour, for the black-and-white brands).
export const BRAND: Record<ProviderId, { light: string; dark: string; tile: string; ring: string }> = {
  claude: { light: "/agent-logos/claude.svg", dark: "/agent-logos/claude.svg", tile: "#ffffff", ring: "#D97757" },
  gpt: { light: "/agent-logos/openai-black.svg", dark: "/agent-logos/openai.svg", tile: "#ffffff", ring: "" },
  gemini: { light: "/agent-logos/gemini.svg", dark: "/agent-logos/gemini.svg", tile: "#ffffff", ring: "#3186FF" },
  grok: { light: "/agent-logos/grok-black.svg", dark: "/agent-logos/grok.svg", tile: "#000000", ring: "" },
  open: { light: "/agent-logos/deepseek.svg", dark: "/agent-logos/deepseek.svg", tile: "#ffffff", ring: "#4D6BFE" },
};

// What went wrong, and what to do about it, without the stack trace.
export function plainError(ai: ProviderId, raw: string): { text: string; fix?: "install" | "signin" | "switch" | "retry" } {
  const name = provider(ai).name, r = raw.toLowerCase();
  if (r.includes("not-installed")) return { text: `${name} isn't set up on this computer yet.`, fix: "install" };
  if (/not logged in|log ?in|unauthor|401|authenticat|invalid api key|sign in|oauth|credential/.test(r)) return { text: `${name} needs you to sign in again.`, fix: "signin" };
  if (/usage limit|rate.?limit|quota|429|too many requests|limit reached|hit your limit|out of credits|insufficient balance/.test(r)) return { text: `You've used up your ${name} allowance for now.${limitReset(raw)} Another AI can carry on from here.`, fix: "switch" };
  if (/overloaded|529|503|502|capacity/.test(r)) return { text: `${name} is very busy right now.`, fix: "retry" };
  if (/network|enotfound|econn|fetch failed|timed? ?out|offline|dns|connection/.test(r)) return { text: `${name} couldn't be reached. Check your internet connection.`, fix: "retry" };
  if (/too long|context.*(length|window)|maximum context/.test(r)) return { text: "This chat has grown too long for it. Start a new chat, or hand it to another AI.", fix: "switch" };
  const line = raw.split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
  return { text: line ? `${name} stopped: ${line.slice(0, 240)}` : `${name} stopped without saying why.`, fix: "retry" };
}
function limitReset(raw: string) { const m = raw.match(/resets?\s+(?:at\s+)?([^\n.]{3,40})/i); return m ? ` It resets ${m[1].trim()}.` : ""; }
