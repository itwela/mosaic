// The look of whoever you are with, or of the project or page you are in,
// and whether work is going on (the print ground under the UI swells while it is).
import { useChats } from "../ai/chats.ts";
import { PROVIDERS } from "../ai/providers.ts";
import type { Workspace } from "../types";
import { AI_LIGHT, HUE_LIGHT, hueOf } from "./colours";
import { type LightId } from "./lights";
import { type Look, lookOf, projectPick, useLooks } from "./photos";
import { habits, isReady, projects, ready, spot } from "./store";

export interface WallView { colour: string; mark?: string; picture?: string; /* "hero": large, on the right. "middle": centred. Pictures fill the window. */ place?: "hero" | "middle"; /* how much to darken a picture, so words read on it */ dim?: number; /* where a picture's subject sits across it, 0 left to 1 right: a narrow window keeps it in view */ focus?: number }

export function useWallView(workspaces: Workspace[]): { view: WallView; look: Look; working: boolean; quiet: boolean } {
  const here = spot.use(), chats = useChats(), list = ready.use(), h = habits.use();
  projects.use(); useLooks();
  const on = PROVIDERS.filter((p) => isReady(list, p.id)).map((p) => p.id);
  const ai = list && on.length && !on.includes(h.ai) ? on[0] : h.ai;
  const chat = here.at === "chat" ? chats.find((c) => c.meta.id === here.chat) : undefined;
  const project = here.at === "project" ? workspaces.findIndex((w) => w.id === here.project) : -1;
  const working = chat ? chat.busy : here.at === "home" && chats.some((c) => c.busy);
  const who = chat?.meta.ai ?? ai;
  const light: LightId | string = project >= 0 ? projectPick(workspaces[project].id, project)
    : here.at === "team" ? "rio"
    : here.at === "library" || here.at === "studio" ? "milkyway"
    : AI_LIGHT[who];
  const look = lookOf(light, project >= 0 ? HUE_LIGHT[hueOf(project)] : AI_LIGHT[who]);
  // the print shows in full where there is room for it (Home, Studio) and sinks back on busy pages
  const quiet = here.at !== "home" && here.at !== "studio";
  return { view: { colour: look.sky, picture: look.full, focus: look.focus }, look, working, quiet };
}
