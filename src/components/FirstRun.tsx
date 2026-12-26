import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { enable, isEnabled } from "@tauri-apps/plugin-autostart";
import PrintGround from "../one/PrintGround";
import { Mark } from "../one/bits";
import { usePrint, useTheme } from "../lib/theme";
import Connections from "../one/Connections";
import { G } from "../one/bits";
import { isReady, ready } from "../one/store";
import "./FirstRun.css";

const WIN = navigator.userAgent.includes("Windows");
const steps = [
  WIN ? ["Your folders", "Needed, so your projects open here. Mosaic checks it can open Desktop, Documents and Downloads.", "Check"]
    : ["Your folders", "Needed, so your projects open here. macOS asks once each for Desktop, Documents and Downloads.", "Allow"],
  ["Every other folder", "Fewer interruptions from macOS. Turn on Mosaic in the list that opens, then come back.", "Open the list"],
  ["Screenshots", "Pick the folder your screenshots save to, and the newest is always ready to attach.", "Choose folder"],
  [WIN ? "Open when I sign in" : "Open when I log in", "Mosaic is ready when you sit down.", "Turn on"],
  ["Claude's status", "Shows when Claude is working, finished or waiting for you in a terminal. Your Claude settings are backed up first.", "Turn on"],
  ["GPT's questions", "Shows when GPT is waiting for a yes in a terminal. Your Codex settings are backed up first.", "Turn on"],
  WIN ? ["Microphone", "Hold Right Alt and talk instead of typing, in any app. Your voice stays on this PC and is never saved. If Windows has the mic off for apps, this opens the setting.", "Allow"]
    : ["Microphone", "Hold the fn key and talk instead of typing. Your voice stays on this Mac and is never saved.", "Allow"],
  ["Talk in any app", "Use the fn key everywhere, not only here. Turn on mosaic-voice in the list that opens.", "Open the list"],
  ["Meeting notes", "Hears the other people on a call too, so the notes are complete.", "Allow"],
];
// Windows has no Full Disk Access, needs no Accessibility grant for the voice key, and meeting notes aren't built there yet.
const HIDDEN = WIN ? [1, 7, 8] : [];
const SHOWN = steps.map((_, i) => i).filter(i => !HIDDEN.includes(i));
const VOICE = [6, 7, 8] as const;
const VOICE_KIND = ["microphone", "accessibility", "systemAudio"];
export default function FirstRun({ onDone, rechecking = false }: { onDone: (skipped: boolean) => void; rechecking?: boolean }) {
  const night = useTheme() === "night", print = usePrint();
  const fixture = import.meta.env.DEV && (window as Window & { __MOSAIC_PREVIEW__?: boolean }).__MOSAIC_PREVIEW__ ? new URLSearchParams(location.search).get("setup") : null;
  const [done, setDone] = useState<boolean[]>([fixture === "done" || fixture === "progress", false, !!localStorage.getItem("mosaic-screenshot-folder"), false, false, false, false, false, false]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const foldersRequested = useRef(false);
  const [diskWaiting, setDiskWaiting] = useState(false);
  const [keyWaiting, setKeyWaiting] = useState(false);
  const [micWaiting, setMicWaiting] = useState(false);
  const [error, setError] = useState("");
  const requiredReady = done[0];
  // New here: connect an AI first, then sort out what macOS allows.
  const [stage, setStage] = useState<"ais" | "allow">(rechecking || fixture ? "allow" : "ais");
  const anyReady = ready.use()?.some((r) => isReady([r], r.id));
  function mark(i: number, yes = true) { setDone(v => v.map((x, n) => n === i ? yes : x)); }
  useEffect(() => {
    let active = true;
    void Promise.allSettled([invoke<boolean>("setup_disk_access"), isEnabled(), invoke<boolean>("agent_hooks_installed"), invoke<boolean>("setup_codex_enabled")]).then(results => {
      if (!active) return;
      [1, 3, 4, 5].forEach((step, i) => { const r = results[i]; if (r.status === "fulfilled") mark(step, r.value === true); });
    });
    VOICE.forEach((step, i) => { invoke<boolean>("voice_permission", { kind: VOICE_KIND[i], request: false }).then(ok => { if (active) mark(step, ok); }, () => {}); });
    // Windows doesn't prompt per folder, so checking them up front asks nothing of you.
    if (WIN) { foldersRequested.current = true; invoke("setup_folders").then(() => { if (active) mark(0); }, () => {}); }
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    const recheck = async () => {
      if (lock.current) return;
      const disk = await invoke<boolean>("setup_disk_access").catch(() => false);
      if (!active) return;
      mark(1, disk);
      const key = await invoke<boolean>("voice_permission", { kind: "accessibility", request: false }).catch(() => false);
      if (active) mark(7, key);
      const mic = await invoke<boolean>("voice_permission", { kind: "microphone", request: false }).catch(() => false);
      if (active) mark(6, mic);
      if (foldersRequested.current) {
        const folders = await invoke("setup_folders").then(() => true, () => false);
        if (active) mark(0, folders);
      }
    };
    window.addEventListener("focus", recheck);
    return () => { active = false; window.removeEventListener("focus", recheck); };
  }, []);
  async function perform(i: number): Promise<boolean> {
    switch (i) {
      case 0:
        foldersRequested.current = true;
        mark(0, false);
        await invoke("setup_folders");
        break;
      case 1:
        if (await invoke<boolean>("setup_disk_access")) break;
        await invoke("setup_open_disk_settings"); setDiskWaiting(true); return false;
      case 2: {
        const path = await open({ directory: true, multiple: false, title: "Choose screenshot folder" });
        if (typeof path !== "string") return false;
        localStorage.setItem("mosaic-screenshot-folder", path);
        window.dispatchEvent(new Event("mosaic-screenshot-folder")); break;
      }
      case 3: await enable(); if (!await isEnabled()) throw new Error("Launch at login is not enabled yet."); break;
      case 4: await invoke("install_agent_hooks"); if (!await invoke<boolean>("agent_hooks_installed")) throw new Error("Hooks could not be verified."); break;
      case 5: await invoke("setup_enable_codex"); if (!await invoke<boolean>("setup_codex_enabled")) throw new Error("Codex notifications could not be verified."); break;
      // If macOS can't show its prompt here, the helper opens the Microphone settings page instead.
      case 6: if (!await invoke<boolean>("voice_permission", { kind: "microphone", request: true })) { setMicWaiting(true); return false; } break;
      case 7: if (!await invoke<boolean>("voice_permission", { kind: "accessibility", request: true })) { setKeyWaiting(true); return false; } break;
      case 8: if (!await invoke<boolean>("voice_permission", { kind: "systemAudio", request: true })) throw new Error("Meeting audio could not be turned on."); break;
    }
    mark(i); return true;
  }
  async function run(index?: number) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      for (const i of index === undefined ? SHOWN.filter(i => !done[i]) : [index]) {
        // Full Disk Access is manual; continue other steps while it is pending.
        const ok = await perform(i);
        if (!ok && i !== 1 && i !== 6 && i !== 7) break;
      }
    } catch (e) { setError(String(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  if (stage === "ais") return <div className="first-run"><PrintGround night={night} print={print} /><section className="one setup-ais" aria-label="Connect your AIs">
    <Mark s={52} /><h1>Welcome to Mosaic</h1><p>Every AI you use, in one place. Sign in to at least one to start. Use an account you already have.</p>
    <Connections /><div className="sheet-do"><p>You can add the others later in Settings.</p><button className={anyReady ? "btn btn-main" : "btn btn-quiet"} onClick={() => setStage("allow")}>{anyReady ? "Next" : "Skip for now"}</button></div>
  </section></div>;
  const waits = (i: number) => (i === 1 && diskWaiting) || (i === 6 && micWaiting) || (i === 7 && keyWaiting);
  return <div className="first-run"><PrintGround night={night} print={print} /><section className="one setup-ais setup-allow" aria-label="Set up Mosaic">
    <Mark s={52} />
    <h1>{rechecking ? "One quick check" : "What may Mosaic do?"}</h1>
    <p>{rechecking ? WIN ? "Mosaic needs to confirm folder access after this update. Your terminals reopen afterward." : "macOS needs you to confirm folder access again after this update. Your terminals reopen afterward." : "Only the first one is needed. Turn on the rest now or later in Settings."}</p>
    <div className="conns setup-steps">{steps.map(([title, what, action], i) => HIDDEN.includes(i) ? null : <div key={title} className="conn setup-step" data-state={done[i] ? "ready" : undefined}>
      <div className="row-text"><b>{title}</b><small>{what}</small></div>
      {done[i] ? <span className="conn-ok"><G n="check" /><span>On</span></span> : <button className={i === 0 ? "btn btn-main" : "btn"} disabled={busy} onClick={() => void run(i)}>{waits(i) ? "Check again" : action}</button>}
    </div>)}</div>
    {error && <p className="setup-error" role="alert">{error}</p>}
    <div className="sheet-do"><button className="btn btn-quiet" disabled={busy} onClick={() => requiredReady ? void run() : onDone(true)}>{requiredReady ? (SHOWN.some(i => !done[i]) ? "Turn on the rest" : "Check again") : "Skip for now"}</button><button className="btn btn-main" disabled={busy} onClick={() => requiredReady ? onDone(false) : void run(0)}>{busy ? (WIN ? "Working…" : "Waiting for macOS") : requiredReady ? "Open Mosaic" : "Allow my folders"}</button></div>
  </section></div>;
}
