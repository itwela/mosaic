// Talking and meeting notes use Apple's own speech engine, which came with macOS 26.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

let asked: Promise<boolean> | undefined;
/** False only when this computer is known not to have it. */
export function useVoice() {
  const [can, setCan] = useState(true);
  useEffect(() => { let on = true; (asked ??= invoke<boolean>("voice_supported").then((v) => v !== false, () => true)).then((v) => { if (on) setCan(v); }); return () => { on = false; }; }, []);
  return can;
}
