// Oś czasu animacji: wygładzanie klatek, wstawianie / przesuwanie / usuwanie, ścieżki, odtwarzanie, zgodność z grą (sanitize).
import assert from "node:assert/strict";
import { test } from "node:test";
import { samplePose } from "./anim.ts";
import { advance, applyEase, clearTrackAt, duplicateKey, fitKeysToDuration, insertKey, keyHasTrack, keyIndexAt, moveKey, removeKey, setBendAt, setEase, setHeightAt, setJointAt, snapTime, timeToX, trackKeys, xToTime, wallDuration } from "./animTimeline.ts";
import type { AnimDef } from "./types.ts";
import { sanitizeAnimation } from "./world.ts";

const base = (): AnimDef => ({
  id: "a", name: "t", duration: 2, loop: false, smooth: true, emote: false,
  keyframes: [{ t: 0, pose: { joints: { rightArm: [0, 0, 0] }, y: 0 } }, { t: 2, pose: { joints: { rightArm: [100, 0, 0] }, y: 0 } }],
});

test("wygładzanie: końce są zawsze 0 i 1, środki różnią się, skok czeka do końca", () => {
  for (const e of ["linear", "smooth", "in", "out", "inout", "step"] as const) {
    assert.equal(applyEase(e, 0), 0, e);
    assert.equal(applyEase(e, 1), 1, e);
  }
  assert.equal(applyEase("linear", 0.5), 0.5);
  assert.equal(applyEase("in", 0.5), 0.25);
  assert.equal(applyEase("out", 0.5), 0.75);
  assert.equal(applyEase("inout", 0.5), 0.5);
  assert.equal(applyEase("step", 0.99), 0);
});

test("samplePose uwzględnia ease klatki, a bez ease zostaje po staremu (smooth/liniowo)", () => {
  const a = base();
  const mid = (an: AnimDef) => samplePose(an, 0.5).joints.rightArm![0];
  a.smooth = false;
  assert.equal(mid(a), 25);
  a.smooth = true;
  assert.ok(Math.abs(mid(a) - 100 * (0.25 * 0.25 * (3 - 0.5))) < 1e-9);
  a.keyframes[0].ease = "in";
  assert.ok(Math.abs(mid(a) - 100 * 0.0625) < 1e-9);
  a.keyframes[0].ease = "step";
  assert.equal(mid(a), 0);
  assert.equal(samplePose(a, 2).joints.rightArm![0], 100);
});

test("ease przechodzi przez sanitizeAnimation (zapis w grze), nieznane wartości znikają", () => {
  const a = base();
  a.keyframes[0].ease = "inout";
  (a.keyframes[1] as { ease?: string }).ease = "bounce";
  const s = sanitizeAnimation(a);
  assert.equal(s.keyframes[0].ease, "inout");
  assert.equal(s.keyframes[1].ease, undefined);
  // stare animacje bez ease: zapis bez zmian
  assert.deepEqual(sanitizeAnimation(base()).keyframes.map((k) => "ease" in k), [false, false]);
});

test("wstawienie klatki zachowuje wygląd animacji w tej chwili i nie dubluje klatek", () => {
  const a = base();
  a.smooth = false;
  const r = insertKey(a, 1);
  assert.equal(r.keys.length, 3);
  assert.equal(r.keys[r.index].t, 1);
  assert.equal(r.keys[r.index].pose.joints.rightArm![0], 50);
  const again = insertKey({ ...a, keyframes: r.keys }, 1.005);
  assert.equal(again.keys.length, 3);
  assert.equal(again.index, r.index);
  assert.equal(a.keyframes.length, 2, "wejście nie zmienione");
});

test("ustawienie stawu, zgięcia i wysokości tworzy klatkę i zapisuje ścieżkę", () => {
  const a = base();
  const j = setJointAt(a, 1, "head", [10, 20, 30]);
  assert.deepEqual(j.keys[j.index].pose.joints.head, [10, 20, 30]);
  assert.ok(keyHasTrack(j.keys[j.index], "head"));
  const b = setBendAt({ ...a, keyframes: j.keys }, 1, "leftLeg", 40);
  assert.equal(b.keys[b.index].pose.bend?.leftLeg, 40);
  assert.ok(keyHasTrack(b.keys[b.index], "leftLeg"));
  const y = setHeightAt({ ...a, keyframes: b.keys }, 1, -0.5);
  assert.deepEqual(trackKeys(y.keys, "y"), [y.index]);
  const cleared = clearTrackAt(y.keys, y.index, "head");
  assert.ok(!keyHasTrack(cleared[y.index], "head"));
  assert.deepEqual(trackKeys(base().keyframes, "rightArm"), [0, 1]);
});

test("pusta animacja: pierwsza klatka zaczyna z pustej pozy", () => {
  const r = setJointAt({ keyframes: [], duration: 1, loop: false, smooth: true }, 0, "head", [5, 0, 0]);
  assert.equal(r.keys.length, 1);
  assert.deepEqual(Object.keys(r.keys[0].pose.joints), ["head"]);
});

test("przesuwanie klatki nie przeskakuje sąsiadów ani nie wychodzi poza animację", () => {
  const a = base();
  const mid = insertKey(a, 1);
  const m1 = moveKey(mid.keys, mid.index, 5, 2);
  assert.ok(m1.keys[m1.index].t < 2 && m1.keys[m1.index].t > 1.9);
  const m2 = moveKey(mid.keys, mid.index, -3, 2);
  assert.ok(m2.keys[m2.index].t > 0);
  const last = moveKey(mid.keys, 2, 9, 2);
  assert.equal(last.keys[2].t, 2);
  assert.deepEqual(m1.keys.map((k) => k.t).slice().sort((x, y) => x - y), m1.keys.map((k) => k.t));
});

test("usuwanie, powielanie, ease klatki, skracanie animacji", () => {
  const a = base();
  const mid = insertKey(a, 1);
  assert.equal(removeKey(mid.keys, mid.index).length, 2);
  const d = duplicateKey({ keyframes: mid.keys, duration: 2 }, mid.index, 1.5)!;
  assert.equal(d.keys.length, 4);
  assert.equal(duplicateKey({ keyframes: d.keys, duration: 2 }, 0, 1.5), undefined, "to samo miejsce");
  assert.equal(setEase(d.keys, 1, "out")[1].ease, "out");
  assert.equal("ease" in setEase(setEase(d.keys, 1, "out"), 1, undefined)[1], false);
  const fit = fitKeysToDuration(d.keys, 1.2);
  assert.ok(fit.every((k) => k.t <= 1.2));
  assert.deepEqual(fit.map((k) => k.t), fit.map((k) => k.t).slice().sort((x, y) => x - y));
  assert.equal(new Set(fit.map((k) => k.t)).size, fit.length, "bez zlania klatek");
  assert.equal(keyIndexAt(fit, fit[1].t), 1);
});

test("czas <-> piksele i przyciąganie", () => {
  const ax = { duration: 4, width: 400 };
  assert.equal(timeToX(1, ax), 100);
  assert.equal(xToTime(100, ax), 1);
  assert.equal(timeToX(1, { ...ax, zoom: 2 }), 200);
  assert.equal(snapTime(1.234, 4, 0.05), 1.25);
  assert.equal(snapTime(9, 4), 4);
  assert.equal(snapTime(-1, 4), 0);
  assert.equal(snapTime(1.234, 4, 0), 1.234);
});

test("odtwarzanie: szybkość, pętla, koniec bez pętli, pauza", () => {
  const an = { duration: 2, loop: false, speed: 2 };
  let p = advance({ t: 0, playing: true }, 0.5, an);
  assert.equal(p.t, 1);
  p = advance(p, 0.6, an);
  assert.deepEqual(p, { t: 2, playing: false });
  assert.deepEqual(advance({ t: 1.5, playing: true }, 1, { ...an, loop: true }), { t: 1.5, playing: true });
  assert.deepEqual(advance({ t: 0.5, playing: false }, 1, an), { t: 0.5, playing: false });
  assert.equal(wallDuration(an), 1);
});
