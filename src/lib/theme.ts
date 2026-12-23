// Day and Night, or whichever the computer is using. The wall behind the
// window follows who you are with, unless you pick a picture for it.
// The Fieldnotes iframes mirror data-theme from their parent.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { LIGHTS, type LightId } from "../one/lights";
import { PRINT, PRINTS, printFor, type PrintId } from "./prints";

export type ThemeId = "day" | "night";
export type ThemeChoice = ThemeId | "auto";
export const THEMES: { id: ThemeChoice; name: string }[] = [{ id: "day", name: "Day" }, { id: "night", name: "Night" }, { id: "auto", name: "Match my Mac" }];

// Which print sits under the app: the one for today's date (a holiday's on its days, otherwise the
// season's), or one you pin.
export type PrintChoice = PrintId | "auto";
const PRINT_CHOICES: { id: PrintChoice }[] = [{ id: "auto" }, ...PRINTS];

export type WallPicture = "live" | LightId;
export const WALLS: { id: WallPicture; name: string }[] = [{ id: "live", name: "Whoever I'm with" }, ...(Object.keys(LIGHTS) as LightId[]).map((id) => ({ id, name: LIGHTS[id].name }))];

// The print look starts at night: a choice saved under the old look does not carry over.
const KEY = "mosaic-print-look", WALL = "mosaic-wall", PRINT_KEY = "mosaic-print";
const dark = matchMedia("(prefers-color-scheme: dark)"), subs = new Set<() => void>();
const read = <T extends string>(key: string, ok: { id: T }[], otherwise: T): T => { try { const v = localStorage.getItem(key); if (ok.some((x) => x.id === v)) return v as T; } catch { /* private window */ } return otherwise; };
let choice: ThemeChoice = read(KEY, THEMES, "night"), wall: WallPicture = read(WALL, WALLS, "live"), print: PrintChoice = read(PRINT_KEY, PRINT_CHOICES, "auto"), today: PrintId = printFor(new Date());
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const getTheme = (): ThemeId => (choice === "auto" ? (dark.matches ? "night" : "day") : choice);
export function applyTheme() { const d = document.documentElement.dataset; d.theme = getTheme(); d.print = getPrint(); paint(); subs.forEach((f) => f()); }
// The app's own colour comes from the print on show: its buttons, links and marks, and the tint of its panes.
// The side stays dark by day too, so its marks always use the night colour. Field notes copies these (mosaic-bridge.js).
function paint() {
  const { ink } = PRINT[getPrint()], now = ink[getTheme()], st = document.documentElement.style;
  for (const [k, v] of [["--main", now.press], ["--main-hover", now.hover], ["--link", now.link], ["--focus", now.link], ["--paper", now.paper], ["--link-side", ink.night.link], ["--paper-side", ink.night.paper]]) st.setProperty(k, v);
  // the voice bubble floats outside this window, so it is told (there is no bubble in a browser)
  if (isTauri()) void invoke("voice_look", { press: now.press, link: now.link, paper: now.paper, night: getTheme() === "night" }).catch(() => {});
}
export const getPrint = (): PrintId => (print === "auto" ? today : print);
export function setPrint(p: PrintChoice) { print = p; save(PRINT_KEY, p); applyTheme(); }
// The calendar moves on by itself: look again every minute, and whenever the window comes back.
const dayChanged = () => { const t = printFor(new Date()); if (t !== today) { today = t; applyTheme(); } };
setInterval(dayChanged, 60_000);
document.addEventListener("visibilitychange", dayChanged);
window.addEventListener("focus", dayChanged);
export function setTheme(t: ThemeChoice) { choice = t; save(KEY, t); applyTheme(); }
export function setWall(w: WallPicture) { wall = w; save(WALL, w); subs.forEach((f) => f()); }
export const useTheme = () => useSyncExternalStore(sub, getTheme);
export const useChoice = () => useSyncExternalStore(sub, () => choice);
export const usePrint = () => useSyncExternalStore(sub, getPrint);
export const useToday = () => useSyncExternalStore(sub, () => today);
export const usePrintChoice = () => useSyncExternalStore(sub, () => print);
export const useWall = () => useSyncExternalStore(sub, () => wall);
dark.addEventListener("change", applyTheme);
