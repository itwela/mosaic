// Voice typing inside Mosaic's own window, on Windows.
//
// Windows never shows keys typed into Mosaic's window to the system keyboard hook that runs voice
// everywhere else (src-tauri/src/voice/win.rs), and a synthetic Ctrl+V doesn't reach it either.
// So here the page reports Right Alt itself, and places the words when Mosaic is in front:
// where the cursor is, else the message box on screen, else the last terminal used.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { terminalAt } from "../components/Terminal";

const send = (kind: "down" | "up" | "escape" | "other") => void invoke("voice_key", { kind }).catch(() => {});
const answer = (action: "landed" | "nowhere" | "paste") => void invoke("voice_bubble", { action }).catch(() => {});

let held = false, releasedAt = 0, lastTerminal: string | null = null;

function onDown(e: KeyboardEvent) {
  if (e.code === "AltRight") {
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat && !held) { held = true; send("down"); }
    return;
  }
  if (e.key === "Escape") send("escape");
  // Another key while holding (or just after a tap) means Right Alt was a modifier.
  else if (held || performance.now() - releasedAt < 400) send("other");
}

function onUp(e: KeyboardEvent) {
  if (e.code !== "AltRight") return;
  e.preventDefault(); e.stopPropagation();
  if (held) { held = false; releasedAt = performance.now(); send("up"); }
}

function watch(w: Window) {
  w.addEventListener("keydown", onDown, true);
  w.addEventListener("keyup", onUp, true);
  w.addEventListener("focusin", (e) => { const t = terminalAt(e.target as Node); if (t) lastTerminal = t; }, true);
}

// Field notes and other same-origin frames get their own key events.
function watchFrames() {
  const hook = (f: HTMLIFrameElement) => {
    const add = () => { try { const w = f.contentWindow; if (w && !(w as any).__mosaicVoice) { (w as any).__mosaicVoice = true; watch(w); } } catch { /* another origin */ } };
    add(); f.addEventListener("load", add);
  };
  document.querySelectorAll("iframe").forEach(hook);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (n instanceof HTMLIFrameElement) hook(n);
    else if (n instanceof HTMLElement) n.querySelectorAll("iframe").forEach(hook);
  }))).observe(document.body, { childList: true, subtree: true });
}

const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
const typeable = (el: Element | null): el is HTMLElement =>
  !!el && !(el as HTMLElement).classList?.contains("xterm-helper-textarea") &&
  (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url|email|)$/.test(el.type)) || (el as HTMLElement).isContentEditable) &&
  !(el as HTMLInputElement).readOnly && !(el as HTMLInputElement).disabled;

function typeInto(el: HTMLElement, text: string, doc: Document = document) {
  el.focus();
  const v = (el as HTMLTextAreaElement).value;
  const at = (el as HTMLTextAreaElement).selectionStart ?? v?.length ?? 0;
  const glue = v && at > 0 && !/\s/.test(v[at - 1]) ? " " : "";
  // insertText keeps React's state and the undo history in step, like a real paste.
  return doc.execCommand("insertText", false, glue + text);
}

function toTerminal(id: string, text: string) {
  void invoke("pty_write", { id, data: text }).catch(() => {});
  const host = [...document.querySelectorAll(".xterm")].find((x) => terminalAt(x) === id);
  host?.querySelector<HTMLTextAreaElement>("textarea.xterm-helper-textarea")?.focus();
}

function place(text: string): "landed" | "nowhere" | "paste" {
  let active = document.activeElement;
  // A frame has the cursor: reach in if it's ours, otherwise let Windows paste.
  if (active instanceof HTMLIFrameElement) {
    let doc: Document | null = null;
    try { doc = active.contentDocument; } catch { /* another origin */ }
    if (!doc) return "paste";
    const inner = doc.activeElement;
    if (typeable(inner)) return typeInto(inner, text, doc) ? "landed" : "paste";
    active = null;
  }
  const term = terminalAt(active);
  if (term) { toTerminal(term, text); return "landed"; }
  if (typeable(active)) return typeInto(active, text) ? "landed" : "paste";
  // Nothing has the cursor: the message box on this screen, the Home one first.
  const boxes = [...document.querySelectorAll<HTMLTextAreaElement>(".hero .composer textarea, .composer textarea")].filter(shown);
  if (boxes[0]) { const b = boxes[0]; b.setSelectionRange(b.value.length, b.value.length); return typeInto(b, text) ? "landed" : "nowhere"; }
  // Or the terminal you used last, if it's on screen.
  if (lastTerminal && [...document.querySelectorAll(".xterm")].some((x) => shown(x) && terminalAt(x) === lastTerminal)) { toTerminal(lastTerminal, text); return "landed"; }
  return "nowhere";
}

export function installVoice() {
  if (!isTauri() || !navigator.userAgent.includes("Windows")) return;
  watch(window);
  watchFrames();
  // If the window loses focus mid-hold, the key-up goes elsewhere: let go here too.
  window.addEventListener("blur", () => { if (held) { held = false; send("up"); } });
  void listen<{ text: string }>("voice-text", (e) => answer(place(e.payload.text)));
}
