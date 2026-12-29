// Which project something belongs to, always by name. Many projects can share a
// folder, so the folder alone never says which one you're in.
import type { Workspace } from "../types";
import { G, Pop } from "./bits";
import { ProjectFace } from "./ProjectIcon";

export const projectOf = (list: Workspace[], id?: string) => (id ? list.find((w) => w.id === id) : undefined);

export default function ProjectPicker({ workspaces, project, onChange, onOpen, className = "" }: { workspaces: Workspace[]; project?: string; onChange: (id?: string) => void; onOpen?: (id: string) => void; className?: string }) {
  const w = projectOf(workspaces, project), face = (x: Workspace) => <ProjectFace id={x.id} i={workspaces.indexOf(x)} />;
  return <Pop label="Choose a project" width={320} button={(on, toggle) => <button type="button" className={`btn btn-project ${className}`} data-none={!w || undefined} aria-expanded={on} onClick={toggle} title={w ? `In the project ${w.name}` : "Not in a project"} aria-label={w ? `Project: ${w.name}` : "No project"}>{w ? face(w) : <G n="panes" s={18} />}<span>{w ? w.name : "No project"}</span></button>}>
    {(close) => <>
      {w && onOpen && <button className="row" onClick={() => { close(); onOpen(w.id); }}><G n="right" /><span className="row-text"><b>Open {w.name}</b></span></button>}
      <div className="pop-title">{onOpen ? "Which project is this chat in?" : "Which project is this for?"}</div>
      <div className="pop-scroll">
        {workspaces.map((x) => <button key={x.id} className="row" aria-pressed={x === w} onClick={() => { if (x !== w) onChange(x.id); close(); }}>{face(x)}<span className="row-text"><b>{x.name}</b></span>{x === w && <G n="check" s={18} />}</button>)}
        <button className="row" aria-pressed={!w} onClick={() => { if (w) onChange(undefined); close(); }}><G n="panes" /><span className="row-text"><b>No project</b></span>{!w && <G n="check" s={18} />}</button>
      </div>
    </>}
  </Pop>;
}
