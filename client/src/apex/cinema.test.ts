// Narzędzia filmowe Apexa: przechył kamery, głębia ostrości obiektywu, korekcja kolorów, tor kamery, "kamera z ręki".
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyGrade, CameraTrack, cameraUp, circleOfConfusion, ease, handheld, mergeGrade, NEUTRAL_GRADE, orbitPoint, seededRandom } from "./cinema.ts";
import type { V3 } from "./math.ts";

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test("cameraUp: bez przechyłu zwykła góra, z przechyłem prostopadła do patrzenia i długości 1", () => {
  assert.deepEqual(cameraUp([0, 5, -10], [0, 2, 0], 0), [0, 1, 0]);
  const eye: V3 = [3, 4, -12], target: V3 = [0, 2, 0];
  const dir: V3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  for (const roll of [0.1, -0.4, Math.PI / 2]) {
    const up = cameraUp(eye, target, roll);
    close(Math.hypot(...up), 1);
    close(dot(up, dir), 0, 1e-9);
  }
  // 90 stopni: góra leży poziomo
  close(cameraUp([0, 0, -10], [0, 0, 0], Math.PI / 2)[1], 0);
  // patrzenie prosto w dół nie psuje wyniku
  const down = cameraUp([0, 10, 0], [0, 0, 0], 0.3);
  assert.ok(down.every(Number.isFinite));
});

test("circleOfConfusion: ostro w płaszczyźnie ostrości, rozmycie rośnie przed i za nią, 0 bez przysłony", () => {
  assert.equal(circleOfConfusion(10, 10, 2), 0);
  assert.equal(circleOfConfusion(40, 10, 0), 0);
  assert.ok(circleOfConfusion(20, 10, 1) > 0);
  assert.ok(circleOfConfusion(5, 10, 1) > circleOfConfusion(8, 10, 1));
  assert.ok(circleOfConfusion(80, 10, 1) > circleOfConfusion(20, 10, 1));
  assert.ok(circleOfConfusion(1, 10, 3) <= 1);
});

test("korekcja kolorów: neutralna nic nie zmienia, nadpisuje tylko podane pola", () => {
  const c: V3 = [0.2, 0.5, 0.8];
  const out = applyGrade(c, NEUTRAL_GRADE);
  out.forEach((v, i) => close(v, c[i]));
  const g = mergeGrade({ contrast: 1.1, vignette: 0.22 }, { exposure: 1.2, lift: [0.02, 0.03, 0.06] });
  assert.equal(g.contrast, 1.1);
  assert.equal(g.vignette, 0.22);
  assert.equal(g.exposure, 1.2);
  assert.deepEqual(g.gain, [1, 1, 1]);
  // chłodne cienie: ciemny kolor robi się bardziej niebieski
  const dark = applyGrade([0.05, 0.05, 0.05], mergeGrade({}, { lift: [0, 0, 0.1] }));
  assert.ok(dark[2] > dark[0]);
  // brak nadpisania = korekcja automatyczna
  assert.deepEqual(mergeGrade({ saturation: 0.9 }, undefined).saturation, 0.9);
});

test("ease: końce 0 i 1, monotonicznie (poza outBack)", () => {
  for (const k of ["linear", "in", "out", "inOut"] as const) {
    close(ease(k, 0), 0);
    close(ease(k, 1), 1);
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = ease(k, i / 20);
      assert.ok(v >= prev - 1e-12);
      prev = v;
    }
  }
  close(ease("outBack", 1), 1);
  assert.ok(Math.max(...Array.from({ length: 21 }, (_, i) => ease("outBack", i / 20))) > 1, "outBack przestrzeliwuje");
});

test("CameraTrack: klatki kluczowe, przejścia i wartości domyślne", () => {
  const tr = new CameraTrack([
    { t: 2, eye: [10, 0, 0], target: [0, 0, 0], fov: 0.5, roll: 0.2, ease: "linear", aperture: 2, focus: 20 },
    { t: 0, eye: [0, 0, 0], target: [0, 0, 1], aperture: 0, focus: 10 },
  ]);
  assert.equal(tr.duration, 2);
  assert.deepEqual(tr.at(-1).eye, [0, 0, 0]);
  assert.equal(tr.at(-1).fov, 0.8);
  const mid = tr.at(1);
  close(mid.eye[0], 5);
  close(mid.fov, 0.65);
  close(mid.roll, 0.1);
  close(mid.aperture, 1);
  close(mid.focus!, 15);
  assert.deepEqual(tr.at(5).eye, [10, 0, 0]);
  assert.throws(() => new CameraTrack([]));
});

test("handheld i seededRandom: powtarzalne, małe i zależne od ziarna", () => {
  const a = handheld(3.2, 0.5, 1), b = handheld(3.2, 0.5, 1), c = handheld(3.2, 0.5, 2);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (let t = 0; t < 30; t += 0.37) {
    const h = handheld(t, 0.5);
    assert.ok(Math.hypot(...h.eye) < 1 && Math.hypot(...h.target) < 1.5 && Math.abs(h.roll) < 0.02);
  }
  assert.deepEqual(handheld(4, 0).eye.map(Math.abs), [0, 0, 0]);
  const r1 = seededRandom(7), r2 = seededRandom(7);
  const xs = Array.from({ length: 50 }, () => r1());
  assert.deepEqual(xs, Array.from({ length: 50 }, () => r2()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const p = orbitPoint([1, 2, 3], 10, 4, Math.PI / 2);
  close(p[0], 1);
  close(p[1], 6);
  close(p[2], 13);
});
