import { openUrl } from "@tauri-apps/plugin-opener";
import { version } from "../../src-tauri/tauri.conf.json";
import { LIGHTS, type LightId } from "../one/lights";

// About Mosaic: who made it, what it is printed with, and the photographs the projects wear, each with its label.
export default function AboutView() {
  return <div className="page about"><header className="bar" data-tauri-drag-region><h1 className="bar-title">About</h1></header><div className="page-scroll about-room">
    <aside className="plate">
      <span className="about-logo"><img src="/cc-logo.svg" alt="" /></span>
      <h2>Mosaic</h2>
      <p className="plate-by">Made by Caveman Creative</p>
      <p>Making tech make sense. Est. 2026, @cavemancreativehq</p>
      <p className="plate-v">Version {version}</p>
      <p className="plate-note">Mosaic is set like a woodblock print. Under every screen is an original print of a still mountain lake, after Hiroshi Yoshida and Kawase Hasui: pines in winter snow, a weeping cherry in spring, a willow with fireflies in summer, a maple in autumn, and a print of its own for each holiday, each with a night and a daytime edition. It changes with the calendar, or you can pick one in Settings. It is set moving in code: snow, petals, fireflies, leaves or sparks drift through it, the reflection shimmers, more falls while your AIs work, and it all scatters from your hand. Titles are in Cabinet Grotesk and everything else in Ranade, both by the Indian Type Foundry (ITF Free Font License).</p>
      <p className="plate-note">Each project wears one of these photographs. Each one is shared freely by the person who took it. Choose one to see it where it lives.</p>
    </aside>
    <section className="gallery" aria-label="Photographs">
      {(Object.keys(LIGHTS) as LightId[]).map((id) => { const l = LIGHTS[id]; return <button key={id} className="hung" onClick={() => openUrl(l.page)} aria-label={`${l.name}, by ${l.by}. Opens on Wikimedia Commons`}>
        <span className="hung-frame"><img src={`/wall/${id}-thumb.webp`} alt="" loading="lazy" /></span>
        <span className="credit"><b>{l.name}</b><span>{l.by}</span><small>{l.license}, Wikimedia Commons</small></span>
      </button>; })}
    </section>
  </div></div>;
}
