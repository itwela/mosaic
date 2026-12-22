// Colour means who. Each AI and each project has one, and nothing else does.
import type { ProviderId } from "../ai/types.ts";

export const AI_COLOUR: Record<ProviderId, string> = { claude: "#d9572c", gpt: "#0d866c", gemini: "#6a48d7", grok: "#2a2d33", open: "#1f56d8" };
export const GLASS = ["ruby", "amber", "teal", "cobalt", "violet", "rose", "sea", "ember", "opal", "magenta"] as const;
export const COLOUR: Record<string, string> = { ruby: "#c2303f", amber: "#a35f00", teal: "#0b7a75", cobalt: "#1f56d8", violet: "#6a48d7", rose: "#bf3674", sea: "#24774a", ember: "#c94f2a", opal: "#4d5866", magenta: "#9a34aa", ink: "#2a2d33" };
import { LIGHTS, type LightId } from "./lights";

// The wall is a photograph: one for each AI, each project colour and each page, all of them great light on the earth.
export const AI_LIGHT: Record<ProviderId, LightId> = { claude: "mist", gpt: "aurora", gemini: "dusk", grok: "lightning", open: "fjord-moon" };
export const HUE_LIGHT: Record<string, LightId> = { ruby: "ridge", amber: "haze", teal: "iceberg", cobalt: "nightclouds", violet: "violet-aurora", rose: "flamingos", sea: "fjord", ember: "dunes", opal: "alpenglow", magenta: "pink-aurora", ink: "storm" };
export const lightOf = (id: LightId) => LIGHTS[id];
export const hueOf = (i: number) => GLASS[((i % GLASS.length) + GLASS.length) % GLASS.length];
