// Efekty Apex ze Studia 3D v2: matematyka wiązek, smug, reflektorów, stan efektów obrazu, przytrzymanie podpowiedzi, budżety.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "../../../shared/types.ts";
import { BUDGET } from "../../../shared/worldFx.ts";
import { PartFx, TrailHistory, beamPoints, beamSegments, spotToLight, toWorld, trailQuad, type FxFrame, type FxRenderer } from "./partFx.ts";
import { applyFxSky, buildFxState, fxFog, fxGrade } from "./worldFx.ts";
import { NEUTRAL_GRADE } from "./cinema.ts";
import { HoldTracker, pickPrompt } from "./proximityPrompt.ts";
import { rotationMatrix } from "../../../shared/physics.ts";

const part = (o: Partial<Part> = {}): Part => ({ id: "p", name: "P", shape: "box", kind: "normal", x: 0, y: 5, z: 0, sx: 4, sy: 2, sz: 4, ry: 0, color: "#ffffff", transparency: 0, collide: true, ...o });
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];

test("toWorld: obrót o 90° wokół Y", () => {
  const r = rotationMatrix(0, 90, 0);
  const w = toWorld(r, [10, 0, 0], [1, 0, 0]);
  assert.ok(Math.abs(w[0] - 10) < 1e-6);
  assert.ok(Math.abs(Math.abs(w[2]) - 1) < 1e-6);
});

test("wiązka prosta i wygięta: punkty i odcinki", () => {
  const straight = beamPoints([0, 0, 0], [10, 0, 0], undefined, 0, undefined, 0, 10);
  assert.equal(straight.length, 9, "prosta wiązka ma najwyżej 8 odcinków");
  assert.deepEqual(straight[0], [0, 0, 0]);
  assert.deepEqual(straight[8], [10, 0, 0]);
  const curved = beamPoints([0, 0, 0], [10, 0, 0], [0, 1, 0], 5, [0, 1, 0], 5, 10);
  assert.equal(curved.length, 11);
  assert.ok(curved[5][1] > 1, "środek wygięty w górę");
  const segs = beamSegments(straight, 1, 3);
  assert.equal(segs.length, 8);
  assert.ok(segs[0].size[0] < segs[7].size[0], "szerokość rośnie od początku do końca");
  assert.ok(Math.abs(segs[0].size[2] - 10 / 8 * 1.02) < 1e-6);
});

test("smuga: pasek między próbkami i historia z limitem i czasem życia", () => {
  const q = trailQuad([0, 0, 0], [0, 2, 0], [1, 0, 0], [1, 2, 0]);
  assert.ok(q);
  assert.deepEqual(q!.size.map((x) => Math.round(x * 100) / 100), [2, 0.04, 1.05]);
  assert.equal(trailQuad([0, 0, 0], [0, 2, 0], [0, 0, 0], [0, 2, 0]), null, "bez ruchu nie ma paska");
  const h = new TrailHistory();
  for (let i = 0; i < 100; i++) h.push(i * 10, [i, 0, 0], [i, 1, 0], 0.1, 100);
  assert.equal(h.samples.length, BUDGET.trailSamples);
  h.push(1e6, [999, 0, 0], [999, 1, 0], 0.1, 1);
  assert.equal(h.samples.length, 1, "stare próbki znikają po czasie życia");
  const still = new TrailHistory();
  still.push(0, [0, 0, 0], [0, 1, 0], 0.1, 5);
  still.push(10, [0.01, 0, 0], [0.01, 1, 0], 0.1, 5);
  assert.equal(still.samples.length, 1, "mały ruch nie dodaje próbki (MinLength)");
});

test("reflektor: kierunek wzdłuż ściany, stożek z kąta", () => {
  const p = part();
  const l = spotToLight(p, { color: "#ff0000", range: 30, brightness: 2, angle: 60, face: "bottom" }, I, [0, 5, 0]);
  assert.deepEqual(l.dir!.map((x) => Math.round(x) + 0), [0, -1, 0]);
  assert.ok(Math.abs(l.cone! - Math.PI / 6) < 1e-6);
  assert.deepEqual(l.color, [1, 0, 0]);
  assert.ok(l.pos[1] < 5, "światło tuż przed spodem klocka");
});

test("stan efektów obrazu: domyślne wartości nic nie zmieniają, a ustawione działają", () => {
  assert.equal(buildFxState(undefined), null);
  const s0 = buildFxState({})!;
  assert.deepEqual(s0.ambMul.map((x) => Math.round(x * 100) / 100), [1, 1, 1]);
  assert.equal(s0.grade, null);
  const s = buildFxState({ ambient: "#e0e0e0", outdoorAmbient: "#e0e0e0", exposure: 1, colorCorrection: { brightness: 0, contrast: 0.5, saturation: -1, tint: "#ff8080" }, bloom: { intensity: 1.5, size: 24, threshold: 0.9 }, sunRays: { intensity: 0.5, spread: 1 }, dof: { focusDistance: 30, inFocusRadius: 20, farIntensity: 0.5 }, sunSize: 3 })!;
  assert.ok(s.ambMul[0] > 1.8);
  assert.equal(s.bloom?.amount, 1.5);
  assert.equal(s.bloom?.threshold, 1.75);
  assert.equal(s.rays, 2);
  assert.equal(s.dof?.focus, 30);
  const g = fxGrade({ ...NEUTRAL_GRADE, contrast: 1.1, saturation: 1.1 }, s);
  assert.equal(g.exposure, 2);
  assert.ok(Math.abs(g.contrast - 1.65) < 1e-9);
  assert.ok(Math.abs(g.saturation) < 1e-9);
  assert.ok(Math.abs(g.tint[1] - 128 / 255) < 1e-6);
  assert.strictEqual(fxGrade(NEUTRAL_GRADE, null), NEUTRAL_GRADE);
});

test("mgła i atmosfera: kolor, początek i koniec", () => {
  const st = buildFxState({ fogColor: "#ff0000", fogStart: 50, atmosphere: { density: 0.5, offset: 0, color: "#00ff00", decay: "#0000ff", haze: 2 } })!;
  const sky = { top: [0, 0, 0], hor: [0.5, 0.5, 0.5], bot: [0, 0, 0], fog: [0.2, 0.2, 0.2], tint: [1, 1, 1], ground: [1, 1, 1], stars: 1, clouds: [0, 0, 0, 0], sunDisc: [1, 1, 1, 1], sunDir: [0, 1, 0] };
  applyFxSky(sky, st, 1);
  assert.ok(sky.fog[0] > 0.7 && sky.fog[1] < 0.2, "kolor mgły z FogColor");
  assert.ok(sky.hor[2] > 0.5, "horyzont zmieszany z kolorem w oddali");
  const [s, e] = fxFog(st, 250, 700);
  assert.equal(s, 50);
  assert.ok(e < 700 && e > s);
  const none = buildFxState({ sunSize: 2 })!;
  assert.deepEqual(fxFog(none, 250, 700), [250, 700]);
});

test("przytrzymanie podpowiedzi i wybór najbliższego klocka", () => {
  const h = new HoldTracker();
  assert.equal(h.due(0, 0), false, "bez wciśnięcia nic");
  h.press(1000);
  assert.equal(h.due(1000, 0), true, "bez HoldDuration od razu");
  assert.equal(h.due(1010, 0), false, "tylko raz na wciśnięcie");
  h.release();
  h.press(0);
  assert.equal(h.due(1000, 2), false);
  assert.equal(h.progress(1000, 2), 0.5);
  assert.equal(h.due(2000, 2), true);
  const a = part({ id: "a", x: 5, click: { text: "A", distance: 10, prompt: true } });
  const b = part({ id: "b", x: 2, click: { text: "B", distance: 10, prompt: true } });
  const c = part({ id: "c", x: 1, click: { text: "C", distance: 10 } });
  const d = part({ id: "d", x: 20, click: { text: "D", distance: 1, prompt: true } });
  assert.equal(pickPrompt([a, b, c, d], [0, 2, 0])?.id, "b", "zwykły ClickDetector i za daleki zasięg odpadają");
  assert.equal(pickPrompt([b], [0, 2, 0], () => false)?.id, "b", "bez LOS nie wymaga widoczności");
  const e = part({ id: "e", x: 2, click: { text: "E", distance: 10, prompt: true, los: true } });
  assert.equal(pickPrompt([e], [0, 2, 0], () => false), null, "RequiresLineOfSight zasłonięte");
});

class FakeRend implements FxRenderer {
  boxes = 0;
  decals = 0;
  alphas: number[] = [];
  drawBox(_s: string, _r: number[], _p: number[], _z: number[], _c: number[], alpha = 1) {
    this.boxes++;
    this.alphas.push(alpha);
  }
  drawDecal() { this.decals++; }
  makeTexture() { return {} as WebGLTexture; }
  deleteTexture() {}
  texFor() { return {} as WebGLTexture; }
  inView(x: number) { return Math.abs(x) < 1000; }
}

test("PartFx: budżet wiązek, naklejki, smuga rośnie z ruchem, stary klocek bez efektów nic nie rysuje", () => {
  const r = new FakeRend();
  const fx = new PartFx(r);
  const parts = new Map<string, Part>();
  for (let i = 0; i < 40; i++) {
    const p = part({ id: "b" + i, x: i, beams: [{ a: [0, 0, 0], b: [0, 0, 10], color: "#ffffff", w0: 1, w1: 1 }], decals: [{ img: "brick", face: "top" }] });
    parts.set(p.id, p);
    fx.set(p);
  }
  const frame = (now: number): FxFrame => ({ eye: [0, 5, -20], now, dt: 0.016, parts, pos: (p) => [p.x, p.y, p.z], rot: () => I, maxDist: 500 });
  fx.draw(frame(0));
  assert.equal(fx.stats.beams, BUDGET.beams);
  assert.equal(fx.stats.decals, 40);
  assert.equal(r.decals, 40);
  const plain = new PartFx(r);
  plain.set(part({ id: "old" }));
  assert.equal(plain.active, false);
  const before = r.boxes;
  plain.draw(frame(0));
  assert.equal(r.boxes, before);
  // smuga
  const t = part({ id: "t", trails: [{ a: [0, 0, 0], b: [0, 2, 0], color: "#ffffff", life: 2 }] });
  const tp = new Map([[t.id, t]]);
  const tf = new PartFx(r);
  tf.set(t);
  for (let i = 0; i < 10; i++) {
    t.x = i * 2;
    tf.draw({ eye: [0, 5, -20], now: i * 50, dt: 0.05, parts: tp, pos: (p) => [p.x, p.y, p.z], rot: () => I, maxDist: 500 });
  }
  assert.ok(tf.stats.trails === 1 && r.boxes > before, "smuga narysowana");
  tf.remove("t");
  tf.draw({ eye: [0, 5, -20], now: 600, dt: 0.05, parts: tp, pos: (p) => [p.x, p.y, p.z], rot: () => I, maxDist: 500 });
  assert.equal(tf.stats.trails, 0);
});

test("PartFx: reflektory - najbliższe pierwsze, w granicach budżetu", () => {
  const fx = new PartFx(new FakeRend());
  const parts = new Map<string, Part>();
  for (let i = 0; i < 20; i++) {
    const p = part({ id: "s" + i, x: i * 5, spots: [{ color: "#ffffff", range: 20, brightness: 1, angle: 45, face: "bottom" }] });
    parts.set(p.id, p);
    fx.set(p);
  }
  const l = fx.spotLights({ eye: [0, 5, 0], now: 0, dt: 0, parts, pos: (p) => [p.x, p.y, p.z], rot: () => I, maxDist: 500 });
  assert.equal(l.length, BUDGET.spots);
  assert.ok(l[0].d2 <= l[1].d2);
});
