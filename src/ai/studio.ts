// Pictures and videos. Jobs live outside the screen and are written down, so a
// video you paid for still arrives if you leave or close Mosaic meanwhile.
import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { v4 as uuid } from "uuid";
import { makeAdapter } from "./protocol.ts";
import { full } from "./home.ts";
import { plainError } from "./providers.ts";
import type { Adapter } from "./types.ts";

export type Shape = "square" | "tall" | "wide";
export interface Maker {
  id: string; name: string; kind: "picture" | "video"; note: string;
  price: (o: Options) => number | null; // dollars; null means it comes with a plan
}
export interface Options { shape: Shape; seconds: number; quality: "480p" | "720p" | "1080p"; size: "1K" | "2K" | "4K" }

// Happy Wan is half price on fal until Jan 14 2027; after that show the full price.
const wan = (q: Options["quality"]) => ({ "480p": 0.05, "720p": 0.1, "1080p": 0.2 })[q] * (Date.now() < Date.parse("2027-01-14T00:00:00Z") ? 1 : 2);
export const MAKERS: Maker[] = [
  { id: "gpt", name: "GPT Image", kind: "picture", note: "Comes with your ChatGPT plan", price: () => null },
  { id: "flux", name: "Flux 2 Pro", kind: "picture", note: "Photographic, very cheap", price: () => 0.03 },
  { id: "banana", name: "Nano Banana Pro", kind: "picture", note: "Best at words in pictures", price: (o) => (o.size === "4K" ? 0.3 : 0.15) },
  { id: "wan", name: "Happy Wan", kind: "video", note: "Good motion at a low price", price: (o) => wan(o.quality) * o.seconds },
];
export const money = (n: number) => (n < 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(2).replace(/\.00$/, "")}`);

export interface Job {
  id: string; maker: string; kind: "picture" | "video"; prompt: string; from: string[]; options: Options; at: number;
  state: "working" | "done" | "failed"; path?: string; error?: string; paid?: number; status_url?: string; response_url?: string; ended?: number;
  waiting?: string; // it was sent and may be paid for, but we can't reach fal right now
}
const KEY = "mosaic-studio-jobs";
let jobs: Job[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } })();
const subs = new Set<() => void>();
function set(next: Job[]) { jobs = next.slice(0, 200); try { localStorage.setItem(KEY, JSON.stringify(jobs)); } catch { /* full */ } subs.forEach((f) => f()); }
const patch = (id: string, p: Partial<Job>) => set(jobs.map((j) => (j.id === id ? { ...j, ...p } : j)));
export const useJobs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => jobs);
export const forget = (id: string) => set(jobs.filter((j) => j.id !== id));

const nameOf = (prompt: string) => prompt.replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" ") || "Picture";
const ASPECT = { square: "1:1", tall: "9:16", wide: "16:9" } as const;

export function make(maker: Maker, prompt: string, from: string[], options: Options): string {
  const job: Job = { id: uuid(), maker: maker.id, kind: maker.kind, prompt, from, options, at: Date.now(), state: "working", paid: maker.price(options) ?? undefined };
  set([job, ...jobs]);
  void (maker.id === "gpt" ? withGpt(job) : withFal(job)).catch((e) => fail(job.id, e, maker.id));
  return job.id;
}

function fail(id: string, e: unknown, maker: string) {
  const raw = String(e), r = raw.toLowerCase();
  const text = raw.includes("no-key") ? "Add your fal key in Settings first. Nothing was charged."
    : /exhausted balance|insufficient|locked|top up|payment/.test(r) ? "Your fal account is out of credit, so nothing was made. Add credit at fal.ai/dashboard/billing and try again."
    : /content|safety|policy|nsfw|moderation/.test(r) ? "It was turned down by the maker's content rules. Try describing it differently."
    : maker !== "gpt" && /timed? ?out|empty reply|reset|recv|network connection/.test(r) ? "The connection dropped while this was being sent, so fal may have it. Check fal.ai/dashboard before trying again, so you don't pay twice."
    : maker === "gpt" ? plainError("gpt", raw).text : raw.replace(/^Error:\s*/, "").slice(0, 240);
  patch(id, { state: "failed", error: text, ended: Date.now(), paid: undefined });
}

// ── With the ChatGPT plan ────────────────────────────────────────────────────
const gpt = new Map<string, { a: Adapter; line: (l: string) => void; exit: (e: string) => void }>();
let hearing = false;
async function hear() {
  if (hearing || !isTauri()) return;
  hearing = true;
  await listen<{ id: string; line: string }>("engine-line", (e) => gpt.get(e.payload.id)?.line(e.payload.line));
  await listen<{ id: string; error: string }>("engine-exit", (e) => gpt.get(e.payload.id)?.exit(e.payload.error));
}
async function withGpt(job: Job) {
  await hear();
  const key = `studio:${job.id}`, folder = full("~/Mosaic");
  const adapter = makeAdapter("gpt", { folder, access: "look", depth: "quick" });
  const out = (lines: string[]) => lines.reduce((p, line) => p.then(() => invoke<void>("engine_send", { id: key, line })), Promise.resolve());
  try {
    const path = await new Promise<string>((ok, no) => {
      let words = "", got = "";
      const limit = setTimeout(() => no("It took too long. Try again."), 6 * 60000);
      const end = (f: () => void) => { clearTimeout(limit); f(); };
      gpt.set(key, { a: adapter, exit: (e) => end(() => (got ? ok(got) : no(e || "It closed unexpectedly."))), line: (l) => {
        const r = adapter.read(l);
        void out(r.send).catch(() => {});
        for (const e of r.events) {
          if (e.t === "block" && e.block.kind === "picture") { got = e.block.path; end(() => ok(got)); }
          else if (e.t === "block" && e.block.kind === "text") words = e.block.text;
          else if (e.t === "ask") void out(adapter.answer(e.ask, "no"));
          else if (e.t === "done" && !got) end(() => no(e.error || words || "No picture came back."));
        }
      } });
      invoke("engine_start", { id: key, options: { provider: "gpt", cwd: folder, access: "look", model: null, effort: null, resume: null } })
        .then(() => out(adapter.open()))
        .then(() => out(adapter.say(`Use your image generation tool to make exactly one picture${job.from.length ? ", based on the attached picture" : ""}. Make it ${job.options.shape === "square" ? "square" : job.options.shape === "tall" ? "portrait, taller than it is wide" : "landscape, wider than it is tall"}. Don't write code, don't ask questions, and don't run commands. What to show:\n\n${job.prompt}`, job.from)))
        .catch((e) => end(() => no(e)));
    });
    patch(job.id, { state: "done", path: await invoke<string>("keep_file", { path, name: nameOf(job.prompt) }), ended: Date.now() });
  } finally { gpt.delete(key); invoke("engine_stop", { id: key }).catch(() => {}); }
}

// ── With fal ─────────────────────────────────────────────────────────────────
export function falRequest(job: Pick<Job, "maker" | "prompt" | "from" | "options">): { model: string; input: Record<string, unknown>; pictureField?: string } {
  const { prompt, from, options: o } = job, aspect_ratio = ASPECT[o.shape];
  if (job.maker === "wan") {
    const base = { prompt, duration: o.seconds, resolution: o.quality, audio: true };
    if (from.length > 1) return { model: "alibaba/happy-wan/reference-to-video", input: { ...base, aspect_ratio }, pictureField: "reference_image_urls" };
    if (from.length === 1) return { model: "alibaba/happy-wan/image-to-video", input: base, pictureField: "start_image_url" };
    return { model: "alibaba/happy-wan/text-to-video", input: { ...base, aspect_ratio } };
  }
  if (job.maker === "banana") return { model: from.length ? "fal-ai/nano-banana-pro/edit" : "fal-ai/nano-banana-pro", input: { prompt, num_images: 1, aspect_ratio, resolution: o.size }, pictureField: from.length ? "image_urls" : undefined };
  return { model: "fal-ai/flux-2-pro", input: { prompt, image_size: { square: "square_hd", tall: "portrait_16_9", wide: "landscape_16_9" }[o.shape] } };
}
async function withFal(job: Job) {
  const r = falRequest(job);
  const q = await invoke<{ status_url?: string; response_url?: string }>("fal_start", { model: r.model, input: r.input, pictures: r.pictureField ? job.from : [], pictureField: r.pictureField ?? null });
  if (!q.status_url || !q.response_url) throw "It didn't accept the request.";
  patch(job.id, q);
  await follow(job.id, q.status_url, q.response_url, job.prompt);
}
// Once fal has the job it may cost money, so nothing but a clear answer from fal
// ends it. Offline, asleep or a hiccup: wait longer each time and keep asking.
const following = new Map<string, () => void>(); // job -> ask again now
export const checkNow = (id: string) => following.get(id)?.();
export const pause = (misses: number) => (misses ? Math.min(4000 * 2 ** misses, 300000) : 4000);
async function follow(id: string, status: string, response: string, prompt: string) {
  if (following.has(id)) return;
  following.set(id, () => {});
  const here = () => jobs.some((j) => j.id === id);
  let misses = 0, ready = false, url = "";
  try {
    while (here()) {
      try {
        if (!ready) {
          const s = await invoke<{ status: string; error?: string }>("fal_check", { url: status });
          if (s.status === "COMPLETED") { if (s.error) throw `final: ${s.error}`; ready = true; }
        }
        if (ready && !url) {
          const out = await invoke<any>("fal_check", { url: response });
          url = out?.video?.url ?? out?.images?.[0]?.url ?? "";
          if (!url) throw "final: Nothing came back.";
        }
        if (url) {
          const path = await invoke<string>("fal_download", { url, name: nameOf(prompt) });
          patch(id, { state: "done", path, ended: Date.now(), waiting: undefined });
          return;
        }
        if (misses) patch(id, { waiting: undefined });
        misses = 0;
      } catch (e) {
        if (String(e).startsWith("final: ")) throw String(e).slice(7);
        misses++;
        if (misses > 2) patch(id, { waiting: "Can't reach fal right now. Mosaic keeps checking, and it will arrive here when it's ready." });
      }
      await new Promise<void>((r) => { const t = setTimeout(r, pause(misses)); following.set(id, () => { clearTimeout(t); r(); }); });
    }
  } finally { following.delete(id); }
}

// Called once when Mosaic opens: pick up what was still being made.
export function resumeJobs() {
  for (const j of jobs.filter((x) => x.state === "working")) {
    if (j.status_url && j.response_url) void follow(j.id, j.status_url, j.response_url, j.prompt).catch((e) => fail(j.id, e, j.maker));
    else if (j.maker !== "gpt") patch(j.id, { state: "failed", error: "Mosaic closed while this was being sent. Check fal.ai/dashboard before trying again, in case it went through." });
    else patch(j.id, { state: "failed", error: "Mosaic closed before this was finished. Try it again." });
  }
}
