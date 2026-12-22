// The photograph a project shows: one of the eighteen, or a picture of your own.
// Your own picture gets the same set the built-in ones have: a large copy for the
// wall, a small one for tiles, a blurred one behind the glass, and colours
// measured from the picture so words on it stay readable.
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import { HUE_LIGHT, hueOf } from "./colours";
import { LIGHTS, type LightId } from "./lights";
import { projects } from "./store";

export interface Look { full: string; thumb: string; frost: string; sky: string; deep: string; night: string; focus: number; light?: LightId; own?: string }

export const lightLook = (l: LightId): Look => ({ full: `/wall/${l}.webp`, thumb: `/wall/${l}-thumb.webp`, frost: `/wall/${l}-frost.webp`, sky: LIGHTS[l].sky, deep: LIGHTS[l].deep, night: LIGHTS[l].night, focus: LIGHTS[l].focus, light: l });
export const isLight = (x: string | undefined): x is LightId => !!x && x in LIGHTS;

// What a project shows: its own choice, or the photo that goes with its place in the list.
export const projectPick = (id: string, i: number): LightId | string => projects.get()[id]?.photo ?? HUE_LIGHT[hueOf(i)];

// Your own pictures load once, then stay in memory.
const own = new Map<string, Look | "loading" | "failed">();
let version = 0;
const subs = new Set<() => void>();
const changed = () => { version++; subs.forEach((f) => f()); };
export const useLooks = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);

export function lookOf(pick: LightId | string, fallback: LightId): Look {
  if (isLight(pick)) return lightLook(pick);
  const got = own.get(pick);
  if (got && got !== "loading" && got !== "failed") return got;
  if (!got) { own.set(pick, "loading"); void build(pick).then((l) => { own.set(pick, l); changed(); }, () => { own.set(pick, "failed"); changed(); }); }
  return lightLook(fallback);
}

async function build(path: string): Promise<Look> {
  const [thumb, full] = await Promise.all([invoke<string>("photo_data", { path, size: 640 }), invoke<string>("photo_data", { path, size: 2048 })]);
  const img = new Image(); img.src = thumb; await img.decode();
  const w = 160, h = Math.max(1, Math.round((160 * img.naturalHeight) / img.naturalWidth));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!; g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  let r = 0, gr = 0, b = 0, n = 0, best = { s: -1, h: 0 };
  const hues = new Array(36).fill(0);
  for (let i = 0; i < px.length; i += 4) {
    r += px[i]; gr += px[i + 1]; b += px[i + 2]; n++;
    const [hh, ss, ll] = hsl(px[i], px[i + 1], px[i + 2]);
    if (ss > 0.25 && ll > 0.15 && ll < 0.85) hues[Math.floor(hh / 10) % 36] += ss;
  }
  hues.forEach((v, i) => { if (v > best.s) best = { s: v, h: i * 10 + 5 }; });
  const sky = hex(r / n, gr / n, b / n);
  const hue = best.s > 0 ? best.h : hsl(r / n, gr / n, b / n)[0], sat = best.s > 0 ? 0.62 : 0.12;
  // A fill white words read on (4.7:1 or better), and a lighter one that reads on night glass.
  let deep = 0.5; while (deep > 0.12 && contrast(fromHsl(hue, sat, deep), [255, 255, 255]) < 4.7) deep -= 0.02;
  let night = deep; while (night < 0.8 && contrast(fromHsl(hue, sat, night), [22, 24, 30]) < 5) night += 0.02;
  // The blurred copy that sits behind the glass.
  const f = document.createElement("canvas"); f.width = 640; f.height = Math.round((640 * img.naturalHeight) / img.naturalWidth);
  const fg = f.getContext("2d")!; fg.filter = "blur(14px)"; fg.drawImage(img, -20, -20, f.width + 40, f.height + 40);
  return { full, thumb, frost: f.toDataURL("image/jpeg", 0.8), sky, deep: hex(...fromHsl(hue, sat, deep)), night: hex(...fromHsl(hue, sat, night)), focus: 0.5, own: path };
}

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
const lum = ([r, g, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

// A project's photo as a tile background.
export const projectArt = (id: string, i: number) => ({ "--art": `url("${lookOf(projectPick(id, i), HUE_LIGHT[hueOf(i)]).thumb}")` }) as React.CSSProperties;
