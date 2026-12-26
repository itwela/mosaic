import { useEffect, useState } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { PRINT, PRINTS, type PrintId } from "../lib/prints";
import { setPrint, setTheme, THEMES, useChoice, usePrintChoice, useTheme, useToday, type PrintChoice } from "../lib/theme";
import { G, note, Switch, tilde } from "./bits";
import Connections from "./Connections";
import { applyTextSize, goTo, textSize } from "./store";

export function TextSize() {
  const v = textSize.use();
  return <Switch label="Text size" value={String(v)} onChange={(x) => { textSize.set(+x); applyTextSize(); }} options={[{ id: "15", name: "Small" }, { id: "16", name: "Normal" }, { id: "18", name: "Large" }, { id: "20", name: "Largest" }]} />;
}

// The print under every screen: by the calendar (a holiday's on its days, otherwise the season's), or one you pin.
export function PrintPicker() {
  const choice = usePrintChoice(), today = useToday(), ed = useTheme();
  const tile = (id: PrintChoice, look: PrintId, name: string, when: string) => <button key={id} className="print-tile" aria-pressed={choice === id} onClick={() => setPrint(id)}>
    <img src={`/print/thumbs/${look}-${ed}.webp`} alt="" loading="lazy" draggable={false} /><b>{name}</b><small>{when}</small>
  </button>;
  return <div className="print-pick">
    <div className="print-grid" role="group" aria-label="Print">{tile("auto", today, "By the calendar", `${PRINT[today].name} today`)}{PRINTS.filter((p) => !p.holiday).map((p) => tile(p.id, p.id, p.name, p.when))}</div>
    <h3 className="print-sub">Holidays</h3>
    <div className="print-grid" role="group" aria-label="Holiday prints">{PRINTS.filter((p) => p.holiday).map((p) => tile(p.id, p.id, p.name, p.when))}</div>
  </div>;
}

export default function SettingsView() {
  const choice = useChoice();
  const [login, setLogin] = useState<boolean | null>(null), [hooks, setHooks] = useState<boolean | null>(null), [codex, setCodex] = useState<boolean | null>(null);
  const [shots, setShots] = useState(() => localStorage.getItem("mosaic-screenshot-folder") ?? "");
  const [fal, setFal] = useState<string | null>(null), [key, setKey] = useState("");
  const loadFal = () => invoke<string | null>("fal_ready").then((r) => setFal(r ?? null)).catch(() => {});
  useEffect(() => { isEnabled().then(setLogin).catch(() => setLogin(false)); invoke<boolean>("agent_hooks_installed").then(setHooks).catch(() => setHooks(false)); invoke<boolean>("setup_codex_enabled").then(setCodex).catch(() => setCodex(false)); void loadFal(); }, []);
  const oops = (e: unknown) => note(String(e));
  const saveShots = (p: string) => { if (p) localStorage.setItem("mosaic-screenshot-folder", p); else localStorage.removeItem("mosaic-screenshot-folder"); window.dispatchEvent(new Event("mosaic-screenshot-folder")); setShots(p); };
  const line = (name: string, what: React.ReactNode, control: React.ReactNode) => <div className="set"><div><b>{name}</b><small>{what}</small></div><div className="set-do">{control}</div></div>;
  return <div className="page settings">
    <header className="bar" data-tauri-drag-region><h1 className="bar-title">Settings</h1></header>
    <div className="page-scroll"><div className="settings-cols">
      <section className="block"><h2>Your AIs</h2><p className="block-say">Use the accounts you already have. There are no keys to copy.</p><Connections /></section>
      <section className="block"><h2>How it looks</h2>
        {line("Text size", "For chats and menus.", <TextSize />)}
        {line("Day or night", "Terminals stay dark either way.", <Switch label="Day or night" value={choice} onChange={setTheme} options={THEMES} />)}
      </section>
      <section className="block" id="prints"><h2>The print</h2><p className="block-say">The woodblock under every screen. By the calendar it changes with the seasons, and on holidays it hangs the holiday's own. Pick one to keep it.</p><PrintPicker /></section>
      <section className="block"><h2>Pictures and videos</h2>
        {line("ChatGPT pictures", "Come with your ChatGPT plan. Nothing to set up beyond signing in to GPT.", null)}
        {line("fal key", fal === "zen" ? "Using the key Zen Studio already has. Paste one here to use a different one." : fal ? "Saved on this computer only." : "Needed for videos and paid picture makers. You pay fal directly.", <form className="key" onSubmit={(e) => { e.preventDefault(); invoke("set_provider_key", { provider: "fal", key }).then(() => { setKey(""); note("Key saved"); return loadFal(); }).catch(oops); }}><input className="field" type="password" autoComplete="off" placeholder={fal ? "Replace the key" : "Paste your key"} value={key} onChange={(e) => setKey(e.target.value)} aria-label="fal key" /><button className="btn" disabled={!key.trim()}>Save</button>{fal === "mosaic" && <button type="button" className="btn btn-quiet" onClick={() => invoke("set_provider_key", { provider: "fal", key: "" }).then(() => { note("Key removed"); return loadFal(); }).catch(oops)}>Remove</button>}{!fal && <button type="button" className="btn btn-quiet" onClick={() => void openUrl("https://fal.ai/dashboard/keys")}>Get a key</button>}</form>)}
      </section>
      <section className="block"><h2>This computer</h2>
        {line("Screenshot folder", shots ? tilde(shots) : "Choose where your screenshots go, and the newest one is always a click away.", <><button className="btn" onClick={() => open({ directory: true, multiple: false, defaultPath: shots || undefined, title: "Choose screenshot folder" }).then((p) => { if (typeof p === "string") saveShots(p); }).catch(oops)}>{shots ? "Change" : "Choose"}</button>{shots && <button className="btn btn-quiet" onClick={() => saveShots("")}>Clear</button>}</>)}
        {line("Open when I log in", "Mosaic is ready when you sit down.", <input type="checkbox" className="toggle-in" aria-label="Open when I log in" disabled={login === null} checked={!!login} onChange={(e) => { const on = e.target.checked; setLogin(on); (on ? enable() : disable()).catch((x) => { setLogin(!on); oops(x); }); }} />)}
        {line("Permissions", navigator.userAgent.includes("Windows") ? "What Mosaic can do: folders, microphone, voice typing." : "What macOS lets Mosaic do: folders, microphone, voice typing.", <><button className="btn" onClick={() => window.dispatchEvent(new Event("mosaic-open-setup"))}>Check them</button>{!navigator.userAgent.includes("Windows") && <button className="btn btn-quiet" onClick={() => invoke("open_privacy_settings").catch(oops)}>System Settings</button>}</>)}
      </section>
      <section className="block"><h2>Terminals</h2>
        {line("Claude Code tells Mosaic what it's doing", "So the lights are right for Claude running in a terminal. Adds hooks to ~/.claude/settings.json, and keeps a backup.", <button className="btn" disabled={hooks === null} onClick={() => invoke("install_agent_hooks").then(() => { setHooks(true); note("Done. Restart any Claude that is already running."); }).catch(oops)}>{hooks ? "Install again" : "Turn on"}</button>)}
        {line("Codex tells Mosaic when it needs you", "Turns on notifications in ~/.codex/config.toml, and keeps a backup.", codex ? <span className="conn-ok"><G n="check" />On</span> : <button className="btn" disabled={codex === null} onClick={() => invoke("setup_enable_codex").then(() => setCodex(true)).catch(oops)}>Turn on</button>)}
      </section>
      <button className="btn btn-quiet made-by" onClick={() => goTo({ at: "about" })}>About Mosaic</button>
    </div></div>
  </div>;
}
