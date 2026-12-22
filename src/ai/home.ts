// The AIs need real paths: they don't know what ~ means.
let home = "";
export const setHome = (h: string) => { home = h.replace(/\/+$/, ""); };
export const getHome = () => home;
export const full = (p: string) => (home && (p === "~" || p.startsWith("~/")) ? home + p.slice(1) : p);
