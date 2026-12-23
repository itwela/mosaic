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
  assert.equal(on(2026, 12, 23), "winter");
});

test("holidays take over on their days, at any hour", () => {
  assert.equal(on(2026, 12, 24, 0), "christmas");
  assert.equal(on(2026, 12, 25, 23), "christmas");
  assert.equal(on(2026, 12, 26, 0), "winter");
  assert.equal(on(2026, 12, 31, 0), "newyear");
  assert.equal(on(2027, 1, 1, 23), "newyear");
  assert.equal(on(2027, 1, 2), "winter");
  assert.equal(on(2027, 2, 13), "winter");
  assert.equal(on(2027, 2, 14), "valentine");
  assert.equal(on(2027, 7, 4), "july4");
  assert.equal(on(2027, 7, 5), "summer");
  assert.equal(on(2027, 10, 31), "halloween");
  assert.equal(on(2027, 10, 30), "autumn");
});

test("Thanksgiving is the fourth Thursday of November", () => {
  assert.equal(thanksgivingDay(2026), 26);
  assert.equal(thanksgivingDay(2027), 25);
  assert.equal(thanksgivingDay(2028), 23);
  assert.equal(thanksgivingDay(2029), 22);
  assert.equal(thanksgivingDay(2030), 28);
  assert.equal(on(2027, 11, 25), "thanksgiving");
  assert.equal(on(2027, 11, 26), "autumn");
  for (let y = 2026; y < 2040; y++) assert.equal(new Date(y, 10, thanksgivingDay(y)).getDay(), 4);
});

test("every print is in the table once", () => {
  assert.equal(new Set(PRINTS.map((p) => p.id)).size, PRINTS.length);
  for (const p of PRINTS) assert.equal(PRINT[p.id], p);
});
