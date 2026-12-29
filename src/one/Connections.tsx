// Which AIs are ready, and a guided way to add the rest.
import { useEffect, useState } from "react";
import { PROVIDERS, Provider } from "../ai/providers.ts";
import { AiMark, G, Pop } from "./bits";
import { Allowance } from "./Composer";
import { Hands } from "./Hands";
import { findAis, loadLeft, ready } from "./store";

// A tool that was installed a second ago isn't on this terminal's list of places to look yet.
const look = (cmd: string) => `env PATH="$HOME/.local/bin:$HOME/.opencode/bin:$HOME/.grok/bin:$PATH" ${cmd}`;

export default function Connections() {
  const list = ready.use();
  const [job, setJob] = useState<{ p: Provider; what: "install" | "signIn" } | null>(null);
  useEffect(() => { void findAis(); void loadLeft(); const f = () => void findAis(); window.addEventListener("focus", f); return () => window.removeEventListener("focus", f); }, []);
  return <div className="conns">
    {PROVIDERS.map((p) => { const r = list?.find((x) => x.id === p.id), state = !list ? "wait" : !r?.installed ? "install" : !r.signed_in ? "signIn" : "ready"; return <div key={p.id} className="conn" data-state={state}>
      <AiMark ai={p.id} size={44} lit={state === "ready"} /><div className="row-text"><b>{p.name}</b><small>{state === "ready" ? p.get.plan : p.good}</small></div>
      {state === "ready" ? <span className="conn-ok"><Allowance ai={p.id} /><G n="check" /><span>Ready</span></span> : state === "wait" ? <span className="conn-ok">Checking</span> : <button className="btn btn-main" onClick={() => setJob({ p, what: state as "install" | "signIn" })}>{state === "install" ? "Set up" : "Sign in"}</button>}
      {state === "ready" && <Pop label={`${p.name} options`} align="end" width={230} button={(on, t) => <button className="btn-round" aria-label={`${p.name} options`} aria-expanded={on} onClick={t}><G n="more" s={18} /></button>}>{(close) => <button className="row" onClick={() => { close(); setJob({ p, what: "signIn" }); }}><G n="again" />Change account</button>}</Pop>}
    </div>; })}
    {job && <Hands title={job.what === "install" ? `Set up ${job.p.name}` : `Sign in to ${job.p.name}`} command={job.what === "install" ? `${job.p.get.install} && ${look(job.p.get.signIn)}` : look(job.p.get.signIn)} hint={job.what === "install" ? `This installs ${job.p.maker}'s own app, then opens your browser so you can sign in with your account.` : `Your browser will open so you can sign in with your ${job.p.maker} account. Mosaic never sees your password.`} onClose={() => { setJob(null); void findAis(); }} />}
  </div>;
}
