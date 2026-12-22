// What an AI writes, as real headings, lists, tables and code. It only ever
// builds React elements, so nothing in an answer can run as HTML.
import { getHome } from "../ai/home.ts";
import { Fragment, memo, ReactNode, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { G, note } from "./bits";

const isPath = (s: string) => /^(~|\/(Users|Applications|Volumes|private|tmp|opt|var))\/[^\n]*$/.test(s);
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
function go(href: string) {
  if (/^(https?|mailto):/i.test(href)) openUrl(href).catch(() => note("That link couldn't be opened."));
  else { const p = decode(href.replace(/^file:\/\//, "")).replace(/:\d+(:\d+)?$/, ""); if (isPath(p)) invoke("open_path", { path: p.replace(/^~/, home()) }).catch(() => note("That file couldn't be opened.")); }
}
const home = () => getHome() || "~";

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(<?([^)\s>]+)>?[^)]*\)|\[((?:[^\[\]]|\[[^\]]*\])+)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)|\*\*([^\n]+?)\*\*|__([^\n]+?)__|~~([^\n]+?)~~|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0, k = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[2] !== undefined) out.push(isPath(m[2]) && /\.\w{1,5}(:\d+)?$/.test(m[2]) ? <button key={k++} className="md-path" title={m[2]} onClick={() => go(m[2])}>{m[2].split("/").pop()}</button> : <code key={k++}>{m[2]}</code>);
    else if (m[4] !== undefined) out.push(<button key={k++} className="md-link" onClick={() => go(m[4])}>{m[3] || "Picture"}</button>);
    else if (m[6] !== undefined) out.push(<button key={k++} className="md-link" title={m[6]} onClick={() => go(m[6])}>{inline(m[5])}</button>);
    else if (m[7] ?? m[8]) out.push(<strong key={k++}>{inline(m[7] ?? m[8])}</strong>);
    else if (m[9] !== undefined) out.push(<s key={k++}>{inline(m[9])}</s>);
    else if (m[10] ?? m[11]) out.push(<em key={k++}>{inline(m[10] ?? m[11])}</em>);
    else if (m[12]) out.push(<button key={k++} className="md-link" title={m[12]} onClick={() => go(m[12])}>{m[12].replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</button>);
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function Code({ lang, text }: { lang: string; text: string }) {
  const [done, setDone] = useState(false);
  return <div className="md-code"><div className="md-code-bar"><span>{lang || "Text"}</span><button onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}><G n={done ? "check" : "copy"} s={15} />{done ? "Copied" : "Copy"}</button></div><pre><code>{text}</code></pre></div>;
}

type Item = { text: string[]; kids: string[]; task?: boolean };
function blocks(src: string[]): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  const key = () => out.length;
  while (i < src.length) {
    const l = src[i];
    if (!l.trim()) { i++; continue; }
    const fence = l.match(/^\s*(```+|~~~+)\s*([\w+#.-]*)/);
    if (fence) {
      const pad = l.length - l.trimStart().length, body: string[] = [];
      i++;
      while (i < src.length && !src[i].trim().startsWith(fence[1])) body.push(src[i++].replace(new RegExp(`^\\s{0,${pad}}`), ""));
      i++;
      out.push(<Code key={key()} lang={fence[2]} text={body.join("\n")} />);
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (h) { const T = (["h3", "h3", "h4", "h5", "h5", "h5"] as const)[h[1].length - 1]; out.push(<T key={key()}>{inline(h[2])}</T>); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push(<hr key={key()} />); i++; continue; }
    if (/^\s*>/.test(l)) { const q: string[] = []; while (i < src.length && /^\s*>/.test(src[i])) q.push(src[i++].replace(/^\s*>\s?/, "")); out.push(<blockquote key={key()}>{blocks(q)}</blockquote>); continue; }
    if (l.includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(src[i + 1] ?? "")) {
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
      const head = cells(l); i += 2;
      const rows: string[][] = [];
      while (i < src.length && src[i].includes("|") && src[i].trim()) rows.push(cells(src[i++]));
      out.push(<div className="md-table" key={key()}><table><thead><tr>{head.map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, n) => <tr key={n}>{head.map((_, c) => <td key={c}>{inline(r[c] ?? "")}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const li = l.match(/^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/);
    if (li) {
      const depth = li[1].length, ordered = /\d/.test(li[2]), first = parseInt(li[2], 10);
      const items: Item[] = [];
      while (i < src.length) {
        const m = src[i].match(/^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/);
        if (m && m[1].length <= depth + 1 && m[1].length >= depth) {
          if (/\d/.test(m[2]) !== ordered) break;
          const t = m[3].match(/^\[([ xX])\]\s+(.*)$/);
          items.push({ text: [t ? t[2] : m[3]], kids: [], task: t ? t[1] !== " " : undefined }); i++;
        } else if (!src[i].trim()) {
          // a blank line ends the list unless something indented, or another item, follows
          const next = src[i + 1] ?? "";
          if (/^\s{2,}\S/.test(next) && next.length - next.trimStart().length > depth) { items.at(-1)!.kids.push(""); i++; }
          else if (next.match(/^(\s*)([-*+]|\d{1,4}[.)])\s+/) && next.length - next.trimStart().length === depth && /^\s*\d/.test(next) === ordered) i++;
          else break;
        } else if (src[i].length - src[i].trimStart().length > depth) { items.at(-1)!.kids.push(src[i].slice(Math.min(depth + 2, src[i].length - src[i].trimStart().length))); i++; }
        else if (!m && !/^\s*(#|>|```|\|)/.test(src[i])) { items.at(-1)!.text.push(src[i].trim()); i++; }
        else break;
      }
      const rows = items.map((it, n) => <li key={n} data-task={it.task === undefined ? undefined : it.task ? "done" : "open"}>{inline(it.text.join(" "))}{it.kids.length > 0 && blocks(it.kids)}</li>);
      out.push(ordered ? <ol key={key()} start={first}>{rows}</ol> : <ul key={key()}>{rows}</ul>);
      continue;
    }
    const p: string[] = [];
    while (i < src.length && src[i].trim() && !/^\s*(#{1,6}\s|>|```|~~~|[-*+]\s|\d{1,4}[.)]\s)/.test(src[i])) p.push(src[i++]);
    if (!p.length) p.push(src[i++]);
    out.push(<p key={key()}>{p.map((x, n) => <Fragment key={n}>{n > 0 && <br />}{inline(x.trim())}</Fragment>)}</p>);
  }
  return out;
}

export const Markdown = memo(function Markdown({ text }: { text: string }) { return <div className="md">{blocks(text.replace(/\r\n?/g, "\n").split("\n"))}</div>; });
