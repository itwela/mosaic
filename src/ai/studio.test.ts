import { test } from "node:test";
import assert from "node:assert/strict";
(globalThis as any).localStorage ??= { getItem: () => null, setItem() {} };
const { falRequest, MAKERS, money } = await import("./studio.ts");
const o = { shape: "tall", seconds: 5, quality: "480p", size: "1K" } as const;
test("video picks the right Happy Wan model for the pictures given", () => {
  assert.equal(falRequest({ maker: "wan", prompt: "x", from: [], options: o }).model, "alibaba/happy-wan/text-to-video");
  assert.deepEqual([falRequest({ maker: "wan", prompt: "x", from: ["a"], options: o }).model, falRequest({ maker: "wan", prompt: "x", from: ["a"], options: o }).pictureField], ["alibaba/happy-wan/image-to-video", "start_image_url"]);
  assert.equal(falRequest({ maker: "wan", prompt: "x", from: ["a", "b"], options: o }).pictureField, "reference_image_urls");
});
test("the price shown grows with length and quality, and the plan picture is free", () => {
  const wan = MAKERS.find((m) => m.id === "wan")!;
  assert.ok(wan.price({ ...o, seconds: 10 })! === 2 * wan.price(o)!); assert.ok(wan.price({ ...o, quality: "1080p" })! > wan.price(o)!);
  assert.equal(MAKERS.find((m) => m.id === "gpt")!.price(o), null);
  assert.equal(money(0.25), "$0.25"); assert.equal(money(2), "$2");
});
