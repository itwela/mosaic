import test from "node:test";
import assert from "node:assert/strict";
import { chatLight, count, follow, lightWords, projectLights, type Watch } from "./light.ts";
import type { TabMeta } from "../lib/agents.ts";

const chat = (o: any = {}) => ({ meta: { unread: o.unread, failed: o.failed, project: o.project }, asks: o.asks ?? [], busy: !!o.busy, unseen: o.unseen });
const run = (steps: [TabMeta["status"], boolean, number, number?][]) => steps.reduce<Watch | undefined>((w, [status, seen, at, readyAt]) => follow(w, { status, agent: "claude", readyAt }, seen, at), undefined)?.light;

test("a chat goes amber, then green, and green goes out once it's opened", () => {
  assert.equal(chatLight(chat({ busy: true })), "busy");
  assert.equal(chatLight(chat({ unread: true })), "done");
  assert.equal(chatLight(chat()), undefined);
});
test("a chat that went wrong is not shown as finished", () => assert.equal(chatLight(chat({ unread: true, failed: true })), "failed"));
test("a question is red until it's been looked at, and never amber", () => {
  assert.equal(chatLight(chat({ busy: true, asks: [1], unseen: true })), "needs");
  assert.equal(chatLight(chat({ busy: true, asks: [1] })), undefined);
});
test("a chat working again after an unread answer is amber", () => assert.equal(chatLight(chat({ busy: true, unread: true })), "busy"));

test("a terminal that finishes while you're away stays green until you look", () => {
  assert.equal(run([["running", false, 0], ["ready", false, 60000]]), "done");
  assert.equal(run([["running", false, 0], ["ready", false, 60000], ["ready", false, 90000]]), "done");
  assert.equal(run([["running", false, 0], ["ready", false, 60000], ["ready", true, 90000], ["ready", false, 95000]]), undefined);
});
test("a terminal that finishes in front of you shows nothing", () => assert.equal(run([["running", true, 0], ["ready", true, 60000], ["ready", false, 70000]]), undefined));
test("a quick answer counts when the agent says so, a redraw does not", () => {
  assert.equal(run([["running", false, 10000], ["ready", false, 13000, 12500]]), "done");
  assert.equal(run([["ready", false, 0], ["running", false, 10000], ["ready", false, 14000, 500]]), undefined);
});
test("an idle terminal was never finished", () => assert.equal(run([["ready", false, 0], ["ready", false, 60000, 59000]]), undefined));
test("an agent that closes after its work is finished", () => assert.equal(run([["running", false, 0], ["idle", false, 60000]]), "done"));
test("a terminal's question is red until seen, and red again for the next one", () => {
  assert.equal(run([["running", false, 0], ["attention", false, 5000]]), "needs");
  assert.equal(run([["attention", false, 0], ["attention", true, 2000], ["attention", false, 4000]]), undefined);
  assert.equal(run([["attention", true, 0], ["running", true, 2000], ["attention", false, 9000]]), "needs");
});

test("a project shows every state it has, from chats and terminals", () => {
  const w = { id: "p", panels: [{ tabs: [{ id: "a" }, { id: "b" }] }] };
  const n = projectLights(w, { a: { status: "running", agent: "claude", light: "busy" }, b: { status: "ready", agent: "claude" } }, [chat({ project: "p", unread: true }), chat({ project: "other", unread: true }), chat({ project: "p", unread: true, failed: true })]);
  assert.deepEqual(n, { needs: 0, failed: 1, done: 1, busy: 1 });
  assert.deepEqual(lightWords(n), ["1 hit a problem", "1 finished", "1 working"]);
  assert.deepEqual(lightWords(count([undefined])), []);
});
