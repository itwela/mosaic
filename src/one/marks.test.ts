import { test } from "node:test";
import assert from "node:assert/strict";
import { MARKS, markFor } from "./marks.ts";

const is = (name: string, title: string | null, mark: string, role = "general") => assert.equal(markFor({ name, title, role }), mark, name);

test("a teammate's picture comes from what they do", () => {
  is("Nova Marketing", "Scripts and hooks", "megaphone", "cmo");
  is("QA Verifier", "Verification & QA Engineer", "check");
  is("Video Editor", "Edits clips", "clapper", "engineer");
  is("Invoicing (Stripe)", null, "receipt");
  is("Layout Designer", "Art direction", "layout", "designer");
  is("Milo", "Writer", "quill", "engineer");
});
test("engineers carry their level", () => {
  is("L1 Engineer", null, "rank1"); is("L2 Engineer", null, "rank2"); is("L3 Engineer", null, "rank3"); is("L10 Senior Engineer", null, "crown");
});
test("managers of the same team stay apart", () => {
  assert.equal(new Set([{ name: "Shop PM" }, { name: "Senior Shop PM" }, { name: "Shop Creative PM" }].map(markFor)).size, 3);
});
test("a name with no clue falls back to the role, then to a toolbox", () => {
  is("Ada", null, "crown", "ceo"); is("Ada", null, "toolbox", "something new");
});
test("words inside other words do not count", () => is("Smart Fred", null, "toolbox"));
test("every colour is its own", () => { const c = Object.values(MARKS).map(([x]) => x); assert.equal(new Set(c).size, c.length); });
