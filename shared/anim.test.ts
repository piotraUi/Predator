import assert from "node:assert/strict";
import { test } from "node:test";
import { makeAnim, samplePose } from "./anim.ts";
import { makeGameFile, parseGameFile } from "./gamefile.ts";
import type { AnimDef } from "./types.ts";
import { sanitizeAnimation } from "./world.ts";
import { demoArena } from "./demos/arena.ts";

const anim = (loop: boolean): AnimDef => ({
  id: "a", name: "t", duration: 2, loop, smooth: false, emote: false,
  keyframes: [
    { t: 0, pose: { joints: { rightArm: [0, 0, 0] }, y: 0 } },
    { t: 1, pose: { joints: { rightArm: [90, 0, 0] }, y: 1 } },
  ],
});

test("interpolacja liniowa między klatkami", () => {
  const p = samplePose(anim(false), 0.5);
  assert.equal(p.joints.rightArm?.[0], 45);
  assert.equal(p.y, 0.5);
});

test("bez pętli animacja zatrzymuje się na ostatniej klatce", () => {
  assert.equal(samplePose(anim(false), 1.7).joints.rightArm?.[0], 90);
});

test("pętla wraca płynnie do pierwszej klatki", () => {
  // od t=1 do t=2 (koniec) wraca z 90 do 0
  assert.equal(samplePose(anim(true), 1.5).joints.rightArm?.[0], 45);
  assert.equal(samplePose(anim(true), 2.5).joints.rightArm?.[0], 45);
});

test("szablony animacji przechodzą walidację", () => {
  for (const name of ["Machanie", "Disco", "Ukłon", "Siedzenie"]) {
    const a = makeAnim(name);
    assert.deepEqual(sanitizeAnimation(a), a);
  }
});

test("plik .pgame: zapis i odczyt", () => {
  const data = demoArena();
  const text = makeGameFile({ name: "Arena", description: "opis", maxPlayers: 12 }, data);
  const back = parseGameFile(text);
  assert.equal(back.name, "Arena");
  assert.equal(back.maxPlayers, 12);
  assert.equal(back.data.parts.length, data.parts.length);
  assert.equal(back.data.tools.length, data.tools.length);
  assert.throws(() => parseGameFile("{}"), /Predator/);
  assert.throws(() => parseGameFile("nie json"), /JSON/);
});

test("animacja: priorytet, tempo, siła i maska stawów są zachowane, wartości domyślne znikają", async () => {
  const { sanitizeAnimation } = await import("./world.ts");
  const a = sanitizeAnimation({ name: "Machanie", duration: 1, keyframes: [{ t: 0, pose: { joints: { rightArm: [0, 0, -90] } } }], priority: 1, speed: 2, weight: 0.5, mask: ["rightArm", "bzdura"] });
  assert.equal(a.priority, 1);
  assert.equal(a.speed, 2);
  assert.equal(a.weight, 0.5);
  assert.deepEqual(a.mask, ["rightArm"]);
  const b = sanitizeAnimation({ name: "x", duration: 1, keyframes: [], priority: 2, speed: 1, weight: 1 });
  assert.equal(b.priority, undefined);
  assert.equal(b.speed, undefined);
  assert.equal(b.weight, undefined);
});

test("własne obrazy klocków: tylko małe data URL-e, klocek może ich użyć", async () => {
  const { sanitizeWorld, emptyWorld, makePart } = await import("./world.ts");
  const w = emptyWorld() as unknown as Record<string, unknown>;
  const ok = "data:image/png;base64,iVBORw0KGgo=";
  w.textures = { abc: ok, zly: "http://x/y.png", html: "data:text/html;base64,AAAA" };
  (w.parts as unknown[]).push(makePart({ id: "p1", name: "Obraz", texture: "img:abc" }), makePart({ id: "p2", name: "Zły", texture: "img:../x" }));
  const s = sanitizeWorld(JSON.parse(JSON.stringify(w)));
  assert.deepEqual(Object.keys(s.textures ?? {}), ["abc"]);
  assert.equal(s.parts.find((p) => p.id === "p1")!.texture, "img:abc");
  assert.equal(s.parts.find((p) => p.id === "p2")!.texture, undefined);
});
