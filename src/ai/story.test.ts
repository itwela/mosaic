import { test } from "node:test";
import assert from "node:assert/strict";
import { missed, titleFrom, withStory } from "./story.ts";
import type { Chat, Turn } from "./types.ts";

const you = (text: string): Turn => ({ id: text, role: "you", at: 0, blocks: [{ kind: "text", id: "a", text }] });
const ai = (who: any, text: string): Turn => ({ id: text, role: "ai", ai: who, at: 0, blocks: [{ kind: "thought", id: "t", text: "secret" }, { kind: "text", id: "a", text }] });
const chat = (turns: Turn[], seen = {}): Chat => ({ turns, meta: { id: "c", title: "", ai: "claude", folder: "/", access: "ask", sessions: {}, seen, created: 0, at: 0 } });

test("a new AI hears everything, without private thinking", () => {
  const s = missed(chat([you("one"), ai("claude", "two"), you("three")]), "gpt", 2);
  assert.equal(s, "Person: one\n\nClaude: two");
});
test("an AI that has been here only hears what it missed, never itself", () => {
  const c = chat([you("one"), ai("claude", "two"), you("three"), ai("gpt", "four"), you("five")], { claude: 2 });
  assert.equal(missed(c, "claude", 4), "Person: three\n\nGPT: four");
  assert.equal(missed(chat([you("one"), ai("claude", "two"), you("x")], { claude: 1 }), "claude", 2), "");
});
test("a lost session hears its own words again", () => {
  assert.match(missed(chat([you("one"), ai("claude", "two"), you("x")]), "claude", 2), /Claude: two/);
});
test("no story, no wrapper", () => assert.equal(withStory("", "hi"), "hi"));
test("titles are short and readable", () => {
  assert.equal(titleFrom("hey can you fix the login page"), "Can you fix the login page");
  assert.ok(titleFrom("word ".repeat(40)).length <= 53);
  assert.equal(titleFrom("  "), "New chat");
});
