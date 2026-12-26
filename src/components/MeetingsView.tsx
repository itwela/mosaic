import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { G, note, Pop, Switch } from "../one/bits";
import { Markdown } from "../one/markdown";
import { draft, goTo } from "../one/store";

// Meeting capture isn't built for Windows yet; dictation is.
const WIN = navigator.userAgent.includes("Windows");

type Item = { id: string; title: string; app: string; startedAt: string; minutes: number; client?: string | null };
type Line = { speaker: string; text: string; start: number };
type Meeting = Item & { endedAt: string; summary: string; lines: Line[] };

// Wispr's imported notes carry tokens like <@person3:n=Nadia> and <@speaker:1>.
function clean(s: string) {
  return s.replace(/<@[^>]*?n=([^>]+)>/g, "$1").replace(/<@speaker:(\d+)>/g, "Speaker $1").replace(/<[^>]+>/g, "");
}

function when(iso: string) {
  const d = new Date(iso.replace(" +00:00", "Z").replace(" ", "T"));
  if (isNaN(+d)) return "";
  const today = new Date();
  const days = Math.floor((+new Date(today.toDateString()) - +new Date(d.toDateString())) / 864e5);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function MeetingsView({ visible, openId }: { visible: boolean; openId: string | null }) {
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [m, setM] = useState<Meeting | null>(null);
  const [tab, setTab] = useState<"summary" | "transcript">("summary");
  const [q, setQ] = useState("");
  const [rec, setRec] = useState(false);
  const [reading, setReading] = useState(false); // narrow windows show the list or the note
  const [shut, setShut] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("mt-shut") || "[]")); } catch { return new Set(); }
  });
  const toggleGroup = (id: string) => setShut((prev) => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    try { localStorage.setItem("mt-shut", JSON.stringify([...n])); } catch {}
    return n;
  });
  const [clients, setClients] = useState<[string, string][]>([]);
  useEffect(() => { if (visible) invoke<[string, string][]>("voice_clients").then((c) => setClients(c ?? [])).catch(() => {}); }, [visible]);
  const setClient = (id: string, client: string) => {
    const c = client || null;
    setItems((l) => l.map((i) => (i.id === id ? { ...i, client: c } : i)));
    setM((x) => (x && x.id === id ? { ...x, client: c } : x));
    invoke("voice_set_meeting_client", { id, client: c }).catch(() => load());
  };

  useEffect(() => {
    const u = listen<{ type?: string }>("voice-event", (e) => {
      const t = e.payload?.type;
      if (t === "meeting-started") setRec(true);
      else if (t === "meeting-writing" || t === "meeting-empty") setRec(false);
    });
    return () => { u.then((f) => f()); };
  }, []);
  const toggleNotes = () => {
    const start = !rec;
    setRec(start);
    invoke("voice_notes", { start }).catch(() => setRec(!start));
  };

  const load = () => invoke<Item[]>("voice_meetings").then((r) => { const l = r ?? []; setItems(l); setSel((s) => s ?? l[0]?.id ?? null); }).catch(() => {});
  useEffect(() => { if (visible) load(); }, [visible]);
  useEffect(() => { const u = listen("voice-meetings-changed", () => load()); return () => { u.then((f) => f()); }; }, []);
  useEffect(() => { if (openId) { setSel(openId); setTab("summary"); setReading(true); load(); } }, [openId]);
  useEffect(() => { if (sel) invoke<Meeting>("voice_meeting", { id: sel }).then(setM).catch(() => setM(null)); }, [sel]);

  const shown = items.filter((i) => i.title.toLowerCase().includes(q.toLowerCase()));
  const names = new Map(clients);
  const groups = [
    ...clients.map(([id, name]) => ({ id, name, rows: shown.filter((i) => i.client === id) })),
    { id: "", name: "No client", rows: shown.filter((i) => !i.client || !names.has(i.client)) },
  ].filter((g) => g.rows.length);
  // Unsorted first so new meetings that need a client are easy to spot.
  groups.sort((a, b) => (a.id === "" ? -1 : b.id === "" ? 1 : 0));
  const copy = () => {
    if (!m) return;
    const text = tab === "summary" ? `${m.title}\n\n${clean(m.summary)}` : m.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n");
    navigator.clipboard.writeText(text).then(() => note("Copied"), () => {});
  };

  const back = () => setReading(false);
  return <div className="page meetings" style={{ display: visible ? undefined : "none" }} data-reading={reading || undefined}>
    <header className="bar" data-tauri-drag-region>
      <button className="btn-round meet-back" onClick={back} aria-label="Back to all meetings"><G n="left" /></button>
      <h1 className="bar-title">Meetings</h1>
      <div className="bar-do">{!WIN && <button className={rec ? "btn" : "btn btn-main"} data-recording={rec || undefined} onClick={toggleNotes}><G n={rec ? "stop" : "mic"} s={18} />{rec ? "Stop taking notes" : "Take notes"}</button>}</div>
    </header>
    <div className="meet-cols">
      <aside className="block meet-list">
        <label className="find"><G n="search" s={18} /><input placeholder="Find a meeting" aria-label="Find a meeting" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <div className="meet-rows">
          {groups.map((g) => <section key={g.id}>
            <button className="meet-group" aria-expanded={!(shut.has(g.id) && !q)} onClick={() => toggleGroup(g.id)}><span className="clip-text">{g.name}</span><small>{g.rows.length}</small><G n="down" s={16} className="turnable" /></button>
            {!(shut.has(g.id) && !q) && g.rows.map((i) => <button key={i.id} className="row" aria-pressed={i.id === sel} onClick={() => { setSel(i.id); setTab("summary"); setReading(true); }}><span className="row-text"><b>{i.title || "Untitled"}</b><small>{when(i.startedAt)}{i.minutes ? `, ${i.minutes} min` : ""}</small></span></button>)}
          </section>)}
          {!shown.length && <p className="block-say">{items.length ? "Nothing matches that." : WIN ? "Meeting notes are coming to Windows. Hold Right Alt anywhere to dictate." : "When a call starts in Zoom, Meet, Teams, FaceTime, Slack or Discord, Mosaic asks if you want notes. They stay on this computer."}</p>}
        </div>
      </aside>
      <section className="block meet-note">
        {m ? <>
          <div className="meet-head"><div><h2>{m.title || "Untitled"}</h2><p>{when(m.startedAt)}{m.minutes ? `, ${m.minutes} min` : ""}{m.app ? `, ${m.app}` : ""}</p></div>
            <div className="meet-do">
              <Switch label="What to read" value={tab} onChange={setTab} options={[{ id: "summary", name: "Summary" }, { id: "transcript", name: "Every word" }]} />
              <Pop label="Client" align="end" width={260} button={(on, t) => <button className="btn" aria-expanded={on} onClick={t}><span className="clip-text">{(m.client && names.get(m.client)) || "No client"}</span><G n="down" s={16} /></button>}>{(close) => <div className="pop-scroll">{[["", "No client"] as [string, string], ...clients].map(([id, name]) => <button key={id} className="row" aria-pressed={(m.client ?? "") === id} onClick={() => { setClient(m.id, id); close(); }}><span className="row-text"><b>{name}</b></span>{(m.client ?? "") === id && <G n="check" s={18} />}</button>)}</div>}</Pop>
              <button className="btn btn-quiet" onClick={copy}><G n="copy" s={18} />Copy</button>
              <button className="btn btn-quiet" onClick={() => { draft.set((d) => ({ n: d.n + 1, mode: "ask", text: `Here are my notes from "${m.title || "a meeting"}":\n\n${m.summary ? clean(m.summary) : m.lines.map((l) => `${l.speaker}: ${l.text}`).join("\n")}\n\n` })); goTo({ at: "home" }); }}><G n="ask" s={18} />Ask about it</button>
            </div></div>
          {tab === "summary" ? (m.summary ? <Markdown text={clean(m.summary)} /> : <p>No summary was written for this one. Every word is still here.</p>) : <div className="meet-lines">{m.lines.map((l, i) => <p key={i} data-you={l.speaker === "You" || undefined}><b>{l.speaker}</b><span>{l.text}</span></p>)}</div>}
        </> : <p className="block-say">{items.length ? "Choose a meeting to read it." : "Your notes will open here."}</p>}
      </section>
    </div>
  </div>;
}
