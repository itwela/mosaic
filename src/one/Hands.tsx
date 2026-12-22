// A terminal that opens for one job, such as installing or signing in to an AI.
// You can see everything it does, and answer it if it asks something.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { v4 as uuid } from "uuid";
import Terminal from "../components/Terminal";
import { Sheet } from "./bits";

export function Hands({ title, command, onClose, inline, hint }: { title: string; command: string; onClose: () => void; inline?: boolean; hint?: string }) {
  const [id] = useState(() => uuid());
  const sent = useRef(false);
  useEffect(() => {
    // Give the shell a moment to draw its prompt, then type the command for them.
    const t = setTimeout(() => { if (!sent.current) { sent.current = true; invoke("pty_write", { id, data: `${command}\r` }).catch(() => {}); } }, 1400);
    return () => clearTimeout(t);
  }, [id, command]);
  useEffect(() => () => { if (!inline) invoke("pty_kill", { id }).catch(() => {}); }, [id, inline]);
  const body = <div className="hands"><Terminal id={id} active /></div>;
  if (inline) return body;
  return <Sheet title={title} onClose={onClose} wide>{hint && <p className="hands-hint">{hint}</p>}{body}<div className="sheet-do"><p>Close this when it says it has finished.</p><button className="btn btn-main" onClick={onClose}>Done</button></div></Sheet>;
}
