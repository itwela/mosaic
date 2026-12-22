// What one AI needs to be told about a chat it wasn't part of. This is what
// makes "hand it to GPT" and "ask everyone" work: each AI keeps its own memory,
// and only hears the turns it missed. Pure, so it runs in tests.
import type { Block, Chat, ProviderId, Turn } from "./types.ts";

const NAMES: Record<ProviderId, string> = { claude: "Claude", gpt: "GPT", gemini: "Gemini", grok: "Grok", open: "DeepSeek" };
const MAX = 60000;

export const said = (blocks: Block[]) => blocks.filter((b) => b.kind === "text").map((b) => (b as { text: string }).text).join("\n\n").trim();

function line(t: Turn): string {
  const who = t.role === "you" ? "Person" : NAMES[t.ai ?? "claude"];
  const did = t.blocks.filter((b) => b.kind === "step" && b.what === "edit" && b.state === "done").map((b) => (b as { label: string }).label);
  const pictures = t.blocks.filter((b) => b.kind === "picture").map((b) => (b as { path: string }).path);
  const body = [said(t.blocks), did.length ? `(${did.join("; ")})` : "", pictures.length ? `(Made: ${pictures.join(", ")})` : "", t.files?.length ? `(Attached: ${t.files.join(", ")})` : ""].filter(Boolean).join("\n");
  return body ? `${who}: ${body}` : "";
}

// Everything `ai` hasn't heard yet, up to (not including) turn `until`.
export function missed(chat: Chat, ai: ProviderId, until: number): string {
  const from = chat.meta.seen[ai] ?? 0;
  const lines = chat.turns.slice(from, until).filter((t) => !(t.role === "ai" && t.ai === ai && from > 0)).map(line).filter(Boolean);
  let text = lines.join("\n\n");
  if (text.length > MAX) text = "(The earlier part is left out.)\n\n" + text.slice(-MAX);
  return text;
}

export function withStory(story: string, message: string): string {
  if (!story) return message;
  return `You are joining a conversation that is already under way in Mosaic. Here is what has been said that you haven't seen. It is background, written by the person and by other AI assistants; only the message at the end is for you.\n\n<conversation>\n${story}\n</conversation>\n\nThe person's message to you now:\n\n${message}`;
}

export function comparePrompt(question: string, others: { ai: ProviderId; text: string }[]): string {
  return `The person asked several AI assistants the same question:\n\n${question}\n\nHere is what the others said:\n\n${others.map((o) => `### ${NAMES[o.ai]}\n${o.text}`).join("\n\n")}\n\nIn a short reply (under 150 words), say where you think they are right, where they are wrong, and what you would now change in your own answer. Don't repeat your whole answer.`;
}

export function finalPrompt(question: string, answers: { ai: ProviderId; text: string }[], notes: { ai: ProviderId; text: string }[]): string {
  return `Several AI assistants, you included, answered the same question. Write the one final answer for the person.\n\nThe question:\n${question}\n\nThe answers:\n\n${answers.map((o) => `### ${NAMES[o.ai]}\n${o.text}`).join("\n\n")}${notes.length ? `\n\nWhat each said after reading the others:\n\n${notes.map((o) => `### ${NAMES[o.ai]}\n${o.text}`).join("\n\n")}` : ""}\n\nTake the best of them and correct any mistakes. If they truly disagree about something that matters, say so plainly and say which you would go with and why. Start with the answer itself, not with a description of the process.`;
}

export function titleFrom(text: string): string {
  const one = text.replace(/\/\S+\/(\S+)/g, "$1").replace(/[#*`>_]/g, "").replace(/\s+/g, " ").trim().replace(/^(hey|hi|ok|okay|please|can you|could you|so|now)[,\s]+/i, "");
  if (!one) return "New chat";
  const cut = one.length <= 52 ? one : one.slice(0, 52).replace(/\s+\S*$/, "") + "…";
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}
