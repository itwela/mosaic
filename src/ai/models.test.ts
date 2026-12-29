import { test } from "node:test";
import assert from "node:assert/strict";
import { acpModels, claudeModels, codexModels, findModel, modelProbe, sayModel } from "./models.ts";

test("claude: exact versions, the old short names still match, earlier ones apart", () => {
  const { models, auto } = claudeModels([
    { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)" },
    { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus 5.6", description: "For complex work" },
    { value: "claude-opus-5-5", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5", overflow: true },
  ]);
  assert.deepEqual(models.map((m) => [m.id, m.name, m.group]), [["claude-opus-5-6", "Opus 5.6", undefined], ["claude-opus-5-5", "Opus 5.5", "Earlier versions"]]);
  assert.equal(auto, "claude-opus-5-6");
  assert.equal(findModel(models, "opus")?.name, "Opus 5.6");
  assert.equal(sayModel(models, "claude-haiku-4-5-20251001"), "Haiku 4.5");
});

test("codex: hidden ones stay hidden", () => {
  const { models, auto } = codexModels([{ model: "gpt-6.3-astra", displayName: "GPT-6.3-Astra", isDefault: true }, { model: "x", displayName: "X", hidden: true }]);
  assert.deepEqual(models.map((m) => m.name), ["GPT-6.3 Astra"]); assert.equal(auto, "gpt-6.3-astra");
});

test("gemini: one row a model, with its thinking levels, others' models last", () => {
  const at = (modelId: string, name: string) => ({ modelId, name });
  const { models, auto } = acpModels("gemini", { models: { currentModelId: "gemini-4-neon-high", availableModels: [at("claude-opus-5-5-low", "Claude Opus 5.5 (Low)"), at("gemini-4-neon-high", "Gemini Neon (High)"), at("gemini-4-neon-xhigh", "Gemini Neon (XHigh)"), at("gemini-4-neon-low", "Gemini Neon (Low)"), at("gemini-pro-orchestrator", "Orchestrator (Carbon)")] } });
  assert.deepEqual(models.map((m) => m.name), ["Gemini Neon", "Orchestrator (Carbon)", "Claude Opus 5.5"]);
  assert.deepEqual(models[0].levels!.map((l) => l.name), ["Low", "High", "Extra"]);
  assert.equal(models[0].id, "gemini-4-neon-high"); assert.equal(models[2].group, "Made by others");
  assert.equal(sayModel(models, auto), "Gemini Neon · High"); assert.equal(findModel(models, "gemini-4-neon-low"), models[0]);
});

test("grok and opencode lists", () => {
  const g = acpModels("grok", { models: { currentModelId: "grok-4.7", availableModels: [{ modelId: "default", name: "Auto" }, { modelId: "gpt-6-sol", name: "GPT 6 Sol" }, { modelId: "grok-4.7", name: "Grok 4.7" }] } });
  assert.deepEqual(g.models.map((m) => m.name), ["Grok 4.7", "GPT 6 Sol"]);
  const o = acpModels("open", { configOptions: [{ id: "model", currentValue: "deepseek/deepseek-flash", options: [{ value: "deepseek/deepseek-flash", name: "deepseek/DeepSeek V4.1 Flash" }] }] });
  assert.deepEqual(o, { models: [{ id: "deepseek/deepseek-flash", name: "DeepSeek V4.1 Flash" }], auto: "deepseek/deepseek-flash" });
});

test("asking a tool for its list never asks the AI anything", () => {
  for (const ai of ["claude", "gpt", "gemini", "grok", "open"] as const) {
    const p = modelProbe(ai, "/w");
    assert.ok(!/session\/prompt|turn\/start|"type":"user"/.test(p.open.join()));
    for (const l of ["", "nope", "null", "[]", "42", "{}"]) assert.deepEqual(p.read(l).send, []);
  }
  const p = modelProbe("grok", "/w");
  assert.equal(JSON.parse(p.read('{"id":1,"result":{}}').send[0]).method, "session/new");
  assert.ok(p.read('{"id":2,"error":{"message":"no"}}').failed);
});
