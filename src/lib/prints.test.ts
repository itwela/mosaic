import { test } from "node:test";
import assert from "node:assert/strict";
import { PRINT, PRINTS, printFor, thanksgivingDay } from "./prints.ts";

const on = (y: number, m: number, d: number, h = 12) => printFor(new Date(y, m - 1, d, h));

test("seasons follow the calendar months", () => {
  assert.equal(on(2027, 1, 15), "winter");
  assert.equal(on(2027, 2, 28), "winter");
  assert.equal(on(2027, 3, 1), "spring");
  assert.equal(on(2027, 5, 31), "spring");
  assert.equal(on(2027, 6, 1), "summer");
  assert.equal(on(2027, 8, 31), "summer");
  assert.equal(on(2027, 9, 1), "autumn");
  assert.equal(on(2027, 11, 30), "autumn");
  assert.equal(on(2026, 12, 1), "winter");
  assert.equal(on(2026, 12, 18), "winter");
});

test("each holiday hangs for its week", () => {
  assert.equal(on(2026, 12, 18), "winter");
  assert.equal(on(2026, 12, 19, 0), "christmas");
  assert.equal(on(2026, 12, 23), "christmas");
  assert.equal(on(2026, 12, 25, 23), "christmas");
  assert.equal(on(2026, 12, 26, 0), "newyear");
  assert.equal(on(2026, 12, 31), "newyear");
  assert.equal(on(2027, 1, 1, 23), "newyear");
  assert.equal(on(2027, 1, 2), "winter");
  assert.equal(on(2027, 2, 7), "winter");
  assert.equal(on(2027, 2, 8), "valentine");
  assert.equal(on(2027, 2, 14), "valentine");
  assert.equal(on(2027, 2, 15), "winter");
  assert.equal(on(2027, 6, 27), "summer");
  assert.equal(on(2027, 6, 28), "july4");
  assert.equal(on(2027, 7, 4), "july4");
  assert.equal(on(2027, 7, 5), "summer");
  assert.equal(on(2027, 10, 24), "autumn");
  assert.equal(on(2027, 10, 25), "halloween");
  assert.equal(on(2027, 10, 31), "halloween");
  assert.equal(on(2027, 11, 1), "autumn");
});

test("Thanksgiving is the fourth Thursday of November", () => {
  assert.equal(thanksgivingDay(2026), 26);
  assert.equal(thanksgivingDay(2027), 25);
  assert.equal(thanksgivingDay(2028), 23);
  assert.equal(thanksgivingDay(2029), 22);
  assert.equal(thanksgivingDay(2030), 28);
  // Thanksgiving week runs Monday to Sunday around the fourth Thursday (Nov 25, 2027)
  assert.equal(on(2027, 11, 21), "autumn");
  assert.equal(on(2027, 11, 22), "thanksgiving");
  assert.equal(on(2027, 11, 25), "thanksgiving");
  assert.equal(on(2027, 11, 28), "thanksgiving");
  assert.equal(on(2027, 11, 29), "autumn");
  for (let y = 2026; y < 2040; y++) { const t = thanksgivingDay(y); assert.equal(new Date(y, 10, t - 3).getDay(), 1); assert.equal(new Date(y, 10, t + 3).getDay(), 0); }
  for (let y = 2026; y < 2040; y++) assert.equal(new Date(y, 10, thanksgivingDay(y)).getDay(), 4);
  // 2030: Thanksgiving is November 28, so its week ends on Sunday, December 1
  assert.equal(on(2030, 11, 25), "thanksgiving");
  assert.equal(on(2030, 12, 1), "thanksgiving");
  assert.equal(on(2030, 12, 2), "winter");
  assert.equal(on(2030, 11, 24), "autumn");
});

test("every print is in the table once", () => {
  assert.equal(new Set(PRINTS.map((p) => p.id)).size, PRINTS.length);
  for (const p of PRINTS) assert.equal(PRINT[p.id], p);
});

// How strongly two colours stand apart (WCAG)
const light = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const apart = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("every print's colours can be read: white on its buttons, its links on its paper", () => {
  for (const p of PRINTS) for (const ed of ["night", "day"] as const) {
    const i = p.ink[ed];
    for (const c of [i.press, i.hover]) assert.ok(apart("#ffffff", c) >= 4.5, `${p.id} ${ed} button ${c}: ${apart("#ffffff", c).toFixed(2)}`);
    assert.ok(apart(i.link, i.paper) >= 4.5, `${p.id} ${ed} link`);
  }
});

test("no two prints share a button colour", () => {
  for (const ed of ["night", "day"] as const) assert.equal(new Set(PRINTS.map((p) => p.ink[ed].press)).size, PRINTS.length);
});
