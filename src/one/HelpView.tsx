import { AiMark, G } from "./bits";
import { draft, goTo, habits, Place } from "./store";

const TRY: { title: string; what: string; text?: string; mode?: "ask" | "everyone" | "picture" | "video"; go?: Place }[] = [
  { title: "Ask for something", what: "Type it the way you'd say it. Attach a screenshot or a file if it helps.", text: "Look through this folder and tell me, in plain words, what's in it.", mode: "ask" },
  { title: "Ask several at once", what: "Each AI answers on its own. Then one of them writes a single final answer from the best of it.", text: "What are three good ways to spend a free afternoon?", mode: "everyone" },
  { title: "Make a picture", what: "Describe it. It's included with a ChatGPT plan.", text: "A red lighthouse at dusk, painted in gouache", mode: "picture" },
  { title: "Give your team a job", what: "AI teammates work through tasks by themselves and come back when they need you.", go: "team" },
];
const WIN = navigator.userAgent.includes("Windows");
const M = WIN ? "Ctrl" : "⌘", S = WIN ? "Shift" : "⇧";
const KEYS = [[`${M} K`, "Find anything"], [`${M} N`, "Start something new"], [`${M} ,`, "Settings"], [`${M} ${S} S`, "Tuck Mosaic into the corner, and bring it back"], [WIN ? "Right Alt" : "fn", "Hold to talk instead of typing, in any app"], ["Return", "Send. Shift and Return starts a new line"]];

const LEVELS = [
  { name: "Only look", icon: "eye", what: "It can read and answer. It can't change a thing." },
  { name: "Ask me first", icon: "shield", first: true, what: "It looks around, and checks with you before it changes or runs anything." },
  { name: "Just do it", icon: "bolt", what: "It gets on with the work without stopping to ask, whichever AI you use. It still asks you real questions, like which of two ideas you prefer. Use it with folders you trust." },
];
const LIGHTS = [["busy", "Amber", "Something is being worked on."], ["needs", "Red", "It's waiting for you."], ["done", "Green", "It finished."]] as const;

export default function HelpView() {
  return <div className="page help"><header className="bar" data-tauri-drag-region><h1 className="bar-title">Help</h1></header><div className="page-scroll">
    <section className="block"><h2>Try one</h2><div className="try">{TRY.map((t) => <button key={t.title} onClick={() => { if (t.go) { goTo({ at: t.go }); return; } draft.set((d) => ({ n: d.n + 1, text: t.text, mode: t.mode })); goTo({ at: t.mode === "picture" ? "studio" : "home" }); }}><b>{t.title}</b><span>{t.what}</span>{t.text && <q>{t.text}</q>}<G n="right" /></button>)}</div></section>
    <div className="home-cols">
      <section className="block"><h2>Staying in charge</h2><p className="block-say">Every chat has a switch with three positions. Change it any time, even while it works.</p>
        <ol className="lever">{LEVELS.map((l) => <li key={l.name} data-on={l.first || undefined}><span className="lever-stop" aria-hidden="true"><G n={l.icon} s={18} /></span><span className="lever-text"><b>{l.name}{l.first && <em>Where every chat starts</em>}</b><span>{l.what}</span></span></li>)}</ol>
        <p className="block-say">Stop is always one click, and closing a chat never loses it.</p></section>
      <section className="block"><h2>What the lights mean</h2><div className="lights">{LIGHTS.map(([s, n, w]) => <p key={s}><i className="led led-big" data-s={s} /><span><b>{n}</b>{w}</span></p>)}<p><AiMark ai={habits.get().ai} size={28} /><span><b>Colour</b>Each AI has its own colour, so you can tell who is talking.</span></p></div></section>
      <section className="block"><h2>Keys</h2><dl className="keys">{KEYS.map(([k, w]) => <div key={k}><dt>{k.split(" ").map((x) => <kbd key={x} className="key" data-wide={x.length > 2 || undefined}>{x}</kbd>)}</dt><dd>{w}</dd></div>)}</dl></section>
      <section className="block"><h2>Projects and terminals</h2><div className="say"><p>A project keeps its chats, files, links and terminals together. Open one and switch between <b>Overview</b> and <b>Terminals</b> at the top.</p><p>Drag projects in the side to put them in your order. Right-click one to rename it, give it an icon, save it or delete it. Drag a terminal by its grip onto another project to move it there, still running.</p><p>Use the three dots beside a project to rename it or save it as a file for another computer.</p></div></section>
    </div>
  </div></div>;
}
