// Starting a chat the way the person last worked, from any screen.
import { newChat, send } from "../ai/chats.ts";
import type { ProviderId } from "../ai/types.ts";
import { goTo, habits, past, usualFolder } from "./store";

export function begin(o: { text: string; files?: string[]; folder?: string; project?: string; ai?: ProviderId; group?: boolean }): string {
  const h = habits.get();
  const everyone = o.group && h.everyone.length > 1 ? h.everyone : undefined;
  const id = newChat({ ai: o.ai ?? (everyone && !everyone.includes(h.ai) ? everyone[0] : h.ai), everyone, discuss: everyone ? h.discuss : undefined, access: h.access, models: h.models, depth: h.depth, chrome: h.chrome, folder: o.folder ?? h.folder ?? usualFolder(past.get()), project: o.project });
  send(id, o.text, o.files);
  goTo({ at: "chat", chat: id });
  return id;
}
