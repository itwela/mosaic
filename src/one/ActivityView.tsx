// What you've said through Mosaic, and how much each AI has done, over time.
// Only counts are ever kept, and they stay on this computer.
import { CSSProperties, ReactNode, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { provider } from "../ai/providers.ts";
import { dayOf, fill, leaning, modelName, Range, Said, savedMinutes, short, Slot, slots, spokenPace, tokens, top, Used, Who, whoMade } from "../lib/activity";
import { AiMark, G, Switch } from "./bits";
import "./activity.css";

// Always in this order, so a colour never changes hands when the dates do.
const ORDER: Who[] = ["claude", "gpt", "open", "gemini", "grok", "other"];
const whoName = (w: Who) => (w === "other" ? "Others" : provider(w).name);
const RANGES: { id: Range; name: string }[] = [{ id: "week", name: "7 days" }, { id: "month", name: "30 days" }, { id: "all", name: "All time" }];
const hours = (min: number) => (min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1).replace(/\.0$/, "")} hours`);
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

interface Part { id: string; name: string; tone: string; values: number[] }

function Columns({ cols, parts, unit, label }: { cols: Slot[]; parts: Part[]; unit: string; label: string }) {
  const [on, setOn] = useState<number | null>(null);
  const sums = cols.map((_, i) => parts.reduce((a, p) => a + p.values[i], 0)), max = top(Math.max(0, ...sums));
  const mark = (i: number) => cols[i].name.replace(/^\w{3}, /, "").replace(/ to .*/, "");
  const at = on !== null && on < cols.length ? on : null;
  // a few dates under the chart, never one per column
  const every = Math.max(1, Math.ceil(cols.length / 6));
  return <div className="act-chart">
    <div className="act-plot" role="img" aria-label={label} onPointerLeave={() => setOn(null)} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOn(Math.max(0, Math.min(cols.length - 1, Math.floor(((e.clientX - r.left) / r.width) * cols.length)))); }}>
      {[1, 0.5, 0].map((k) => <span key={k} className="act-line" style={{ bottom: `${k * 100}%` }}><small>{k ? short(max * k) : "0"}</small></span>)}
      <div className="act-cols">{cols.map((c, i) => <span key={c.from} className="act-col" data-on={at === i || undefined}>
        <span className="act-bar" style={{ height: `${(sums[i] / max) * 100}%` }} data-any={sums[i] > 0 || undefined}>{parts.filter((p) => p.values[i] > 0).map((p) => <i key={p.id} data-tone={p.tone} style={{ flexGrow: p.values[i] }} />)}</span>
      </span>)}</div>
      {at !== null && <div className="act-tip" data-side={at > cols.length / 2 ? "left" : "right"} style={{ "--x": `${((at + 0.5) / cols.length) * 100}%` } as CSSProperties}>
        <b>{cols[at].name}</b>
        {parts.length > 1 && [...parts].reverse().filter((p) => p.values[at] > 0).map((p) => <span key={p.id}><i className="act-dot" data-tone={p.tone} />{p.name}<em>{short(p.values[at])}</em></span>)}
        <span className="act-tip-sum">{parts.length > 1 ? "Together" : unit}<em>{parts.length > 1 ? short(sums[at]) : whole(sums[at])}</em></span>
      </div>}
    </div>
    <div className="act-dates" aria-hidden="true">{cols.map((c, i) => <span key={c.from}>{(cols.length - 1 - i) % every === 0 ? mark(i) : ""}</span>)}</div>
  </div>;
}

// One model's share of each column, as a small line.
function Trail({ line, all, tone }: { line: number[]; all: number[]; tone: string }) {
  const pts = line.map((v, i) => [line.length > 1 ? (i / (line.length - 1)) * 116 + 2 : 60, 26 - (all[i] ? v / all[i] : 0) * 24]);
  return <svg className="act-trail" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true" data-tone={tone}><polyline points={pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")} /></svg>;
}

const Big = ({ n, unit, children }: { n: string; unit: string; children: ReactNode }) => <div className="act-big"><p><b>{n}</b><span>{unit}</span></p><div className="act-say">{children}</div></div>;

export default function ActivityView() {
  const [range, setRange] = useState<Range>("month");
  const [used, setUsed] = useState<Used[] | null>(null), [said, setSaid] = useState<{ dictated: Said[]; meetings: Said[] } | null>(null);
  const [bad, setBad] = useState<{ tokens?: string; words?: string }>({}), [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    let on = true;
    const words = () => invoke<{ dictated: Said[]; meetings: Said[] }>("activity_words").then((r) => { if (on) { setSaid(r ?? { dictated: [], meetings: [] }); setBad((b) => ({ ...b, words: undefined })); } }, (e) => { if (on) setBad((b) => ({ ...b, words: String(e) })); });
    const load = () => { setToday(dayOf(new Date())); void words(); invoke<Used[]>("activity_tokens").then((r) => { if (on) { setUsed(r ?? []); setBad((b) => ({ ...b, tokens: undefined })); } }, (e) => { if (on) setBad((b) => ({ ...b, tokens: String(e) })); }); };
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60000);
    const u = listen("activity-words", () => void words());
    return () => { on = false; clearInterval(t); void u.then((f) => f()); };
  }, []);

  const now = useMemo(() => { const [y, m, d] = today.split("-").map(Number); return new Date(y, m - 1, d); }, [today]);
  const at = (s: Said) => dayOf(new Date(s.at));

  const w = useMemo(() => {
    if (!said) return null;
    const firsts = [said.dictated, said.meetings].flatMap((x) => (x.length ? [at(x[0])] : [])).sort();
    const cols = slots(range, firsts[0], now), inside = (s: Said) => at(s) >= cols[0].from && at(s) <= cols[cols.length - 1].to;
    const dictated = said.dictated.filter(inside), meetings = said.meetings.filter(inside), sum = (x: Said[]) => x.reduce((a, s) => a + s.words, 0);
    return { cols, dictated, meetings, typed: sum(dictated), met: sum(meetings), parts: [{ id: "d", name: "Instead of typing", tone: "main", values: fill(dictated, cols, at, (s) => s.words) }, { id: "m", name: "In meetings", tone: "soft", values: fill(meetings, cols, at, (s) => s.words) }].filter((p) => p.values.some(Boolean)) };
  }, [said, range, now]);

  const t = useMemo(() => {
    if (!used) return null;
    const cols = slots(range, used[0]?.day, now), rows = used.filter((u) => u.day >= cols[0].from && u.day <= cols[cols.length - 1].to);
    const parts = ORDER.map((who) => ({ id: who, name: whoName(who), tone: who, values: fill(rows.filter((r) => whoMade(r.model) === who), cols, (r) => r.day, tokens) })).filter((p) => p.values.some(Boolean));
    const add = (k: (u: Used) => number) => rows.reduce((a, r) => a + k(r), 0);
    return { cols, rows, parts, all: fill(rows, cols, (r) => r.day, tokens), total: add(tokens), wrote: add((r) => r.output), reread: add((r) => r.reread), lean: leaning(rows, cols) };
  }, [used, range, now]);

  const legend = (parts: Part[]) => parts.length > 1 && <ul className="act-key">{parts.map((p) => <li key={p.id}><i className="act-dot" data-tone={p.tone} />{p.name}</li>)}</ul>;
  const pace = w ? spokenPace(w.dictated) : 0, saved = w ? savedMinutes(w.dictated) : 0, first = t?.lean[0];

  return <div className="page activity">
    <header className="bar" data-tauri-drag-region><h1 className="bar-title">Activity</h1><div className="bar-do"><Switch label="How far back" value={range} onChange={setRange} options={RANGES} /></div></header>
    <div className="page-scroll"><div className="act">
      <section className="act-part"><h2>Words you've said</h2>
        {bad.words ? <p className="act-none">Mosaic couldn't read your word count. {bad.words}</p> : !w ? <p className="act-none">Counting your words</p> : w.typed + w.met === 0 ? <p className="act-none">{range === "all" ? "Hold fn and talk in any app. Your words are counted here, and what you said is not kept." : "Nothing said in this time. Look further back to see more."}</p> : <>
          <Big n={whole(w.typed + w.met)} unit="words">
            {w.typed > 0 && <span><b>{whole(w.dictated.length)}</b> {w.dictated.length === 1 ? "time" : "times"} you talked instead of typing</span>}
            {w.met > 0 && <span><b>{whole(w.met)}</b> words in meetings</span>}
            {pace > 0 && <span><b>{pace}</b> words a minute, out loud</span>}
            {saved >= 1 && <span title="Compared with typing at 40 words a minute"><b>{hours(saved)}</b> sooner than typing it</span>}
          </Big>
          {legend(w.parts)}
          <Columns cols={w.cols} parts={w.parts} unit="Words" label={`Words said over time, ${whole(w.typed + w.met)} in all`} />
        </>}
      </section>

      <section className="act-part"><h2>Tokens used</h2>
        {bad.tokens ? <p className="act-none">Mosaic couldn't count your tokens. {bad.tokens}</p> : !t ? <p className="act-none">Counting. The first time can take a few seconds</p> : !t.total ? <p className="act-none">{range === "all" ? "Use Claude, GPT or DeepSeek in Mosaic or any terminal, and what they use shows up here." : "Nothing used in this time. Look further back to see more."}</p> : <>
          <Big n={short(t.total)} unit="tokens">
            <span><b>{short(t.wrote)}</b> written for you</span>
            <span><b>{short(t.total - t.wrote)}</b> read for the first time</span>
            <span title="An AI goes back over the chat before each answer. It costs far less, so it isn't in the total."><b>{short(t.reread)}</b> more read again, not in the total</span>
          </Big>
          {legend(t.parts)}
          <Columns cols={t.cols} parts={t.parts} unit="Tokens" label={`Tokens used over time by each AI, ${short(t.total)} in all`} />
        </>}
      </section>

      {t && first && <section className="act-part act-lean"><h2>Who you lean on</h2>
        <p className="act-lead">{first.share >= 0.5 ? `Mostly ${modelName(first.model)}` : `${modelName(first.model)} the most`}, with {Math.round(first.share * 100)}% of your tokens.</p>
        <table><thead><tr><th>Model</th><th className="act-wide">Share over time</th><th>Tokens</th><th>Share</th><th>Lately</th></tr></thead>
          <tbody>{t.lean.map((m) => { const d = m.shift === null ? null : Math.round(m.shift * 100); return <tr key={m.model}>
            <th scope="row"><span className="act-who">{m.who === "other" ? <span className="term-mark"><G n="globe" s={18} /></span> : <AiMark ai={m.who} size={30} />}<b>{modelName(m.model)}</b></span></th>
            <td className="act-wide"><Trail line={m.line} all={t.all} tone={m.who} /></td>
            <td>{short(m.total)}</td>
            <td>{m.share < 0.01 ? "<1%" : `${Math.round(m.share * 100)}%`}</td>
            <td>{d === null ? "" : d === 0 ? "Steady" : <span className="act-shift"><G n="up" s={14} className={d < 0 ? "act-down" : undefined} /><span className="act-word">{d > 0 ? "Up" : "Down"}</span> {Math.abs(d)}</span>}</td>
          </tr>; })}</tbody></table>
        <p className="act-note">Lately compares the second half of this time with the first, in points of share. Counted from Claude Code, Codex and OpenCode on this computer, in and out of Mosaic. Gemini and Grok's own apps don't save a count to read.</p>
      </section>}
    </div></div>
  </div>;
}
