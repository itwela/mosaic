import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstIcon, iconForName } from "./iconFor.ts";

test("a name picks an icon that goes with it", () => {
  assert.equal(iconForName("Career"), "g:case");
  assert.equal(iconForName("My Podcast"), "g:mic");
  assert.equal(iconForName("Fall school/2027"), "g:book");
});
test("words inside other words do not count", () => {
  assert.equal(iconForName("Champs"), undefined);
  assert.equal(iconForName("Smart Partners"), undefined);
});
test("a plain name gets an icon nobody else has, and never runs out", () => {
  const used: string[] = [];
  for (let n = 1; n <= 12; n++) used.push(firstIcon(`Project ${n}`, used));
  assert.equal(new Set(used).size, 12);
  assert.match(firstIcon("Project 13", used), /^g:\w+$/);
});
test("every icon it can give is one the icon menu offers", () => {
  const menu = readFileSync(new URL("./ProjectIcon.tsx", import.meta.url), "utf8").split("const SYMBOLS")[1].split("\n")[0];
  const src = readFileSync(new URL("./iconFor.ts", import.meta.url), "utf8");
  const names = [...src.matchAll(/^ {2}\["(\w+)"/gm)].map((m) => m[1]).concat([...src.split("const PLAIN")[1].split("\n")[0].matchAll(/"(\w+)"/g)].map((m) => m[1]));
  for (const n of names) assert.ok(menu.includes(`["${n}"`), n);
});
