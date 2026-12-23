// When there is no room for a label, show its icon alone instead of a cut-off word.
// Each rule names a box and the label inside it. A box whose label doesn't fit gets
// data-tight, and the styles in print.css hide the words.
import { RefObject, useLayoutEffect } from "react";

export interface TightRule { box: string; text: string; /** still worth reading when at least this many pixels show */ enough?: number }

// Measured from the words themselves: scrollWidth misses the last pixel or two, which is enough to draw "Laun…".
function isCut(t: HTMLElement) {
  if (!t.clientWidth) return false;
  const c = getComputedStyle(t), range = document.createRange();
  if (c.position === "absolute") return false;
  range.selectNodeContents(t);
  const room = t.getBoundingClientRect().width - parseFloat(c.paddingLeft) - (c.textOverflow === "ellipsis" ? parseFloat(c.paddingRight) : 0) - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth);
  return Math.max(range.getBoundingClientRect().width - room, t.scrollWidth - t.clientWidth - 0.5) > 0.3;
}

export function fit(root: HTMLElement, rules: TightRule[]) {
  const all = rules.map((r) => ({ r, boxes: [...root.querySelectorAll<HTMLElement>(r.box)] }));
  for (const { boxes } of all) for (const b of boxes) delete b.dataset.tight;
  const cut = all.flatMap(({ r, boxes }) => boxes.filter((b) => [...b.querySelectorAll<HTMLElement>(r.text)].some((t) => t.clientWidth < (r.enough ?? Infinity) && isCut(t))));
  for (const b of cut) b.dataset.tight = "";
}

export function useTight(ref: RefObject<HTMLElement | null>, rules: TightRule[]) {
  useLayoutEffect(() => { if (ref.current) fit(ref.current, rules); });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let wide = -1;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== wide) { wide = el.clientWidth; fit(el, rules); } });
    ro.observe(el);
    void document.fonts?.ready.then(() => fit(el, rules));
    return () => ro.disconnect();
  }, [ref, rules]);
}
