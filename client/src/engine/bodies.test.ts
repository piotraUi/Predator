// Sześć typów ciała: proporcje i stawy z opisu, picie i jedzenie dosięgają ust każdego ciała, uchwyt narzędzia w dłoni,
// czapki / włosy skalowane do głowy, dodatki ciała (uszy, antena) chowane pod czapką.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, AvatarAnimator, eulerM, eulerOf, HOLD, limbSegments, mouthPoint, mulM, reachMouth, restPose, rigFrames, toolGrip, type V3 } from "./avatarAnim.ts";
import { ACTION_TIME } from "../../../shared/toolAnim.ts";
import { BODIES, CLASSIC_BODY, makeBody, visibleExtras, wearScale, type BodyDef } from "../../../shared/rig.ts";
import { ITEM_PRESETS } from "../../../shared/tools.ts";
import type { ActionAnim, ToolPart } from "../../../shared/types.ts";

const app = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** poza trzymania + ruch w chwili q na danym ciele (jak animator: najpierw ruch z danych, potem sięganie do ust) */
function posed(body: BodyDef, type: ActionAnim, q: number) {
  const p = restPose();
  p.ra.x = HOLD;
  applyAction(p, type, q, !!body.stiff);
  reachMouth(p, body, 1);
  const f = rigFrames(p, body);
  const g = toolGrip(f.raf, p.tool, body);
  const at = (v: V3) => add(g.p, app(g.R, v));
  /** punkt w układzie głowy */
  const inHead = (w: V3) => {
    const d: V3 = [w[0] - f.head.p[0], w[1] - f.head.p[1], w[2] - f.head.p[2]];
    const R = f.head.R;
    return [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
  };
  return { grip: g.p, R: g.R, at, mouth: mouthPoint(f, body), inHead, bend: p.bend.ra };
}
const top = (parts: ToolPart[]): V3 => {
  const p = parts.reduce((a, b) => (b.y + b.sy / 2 > a.y + a.sy / 2 ? b : a));
  return [p.x, p.y + p.sy / 2, p.z];
};

test("sześć różnych ciał: klasyczne pierwsze, każde ma inne proporcje, stawy na brzegach brył, stopy na ziemi", () => {
  assert.equal(BODIES.length, 6);
  assert.equal(BODIES[0], CLASSIC_BODY);
  assert.equal(new Set(BODIES.map((b) => b.id)).size, 6);
  // proporcje klasyczne dają dokładnie ciało klasyczne
  const { id, name, icon, desc } = CLASSIC_BODY;
  assert.deepEqual(makeBody({ id, name, icon, desc: desc!, head: [1.2, 1.2, 1.2], torso: [2, 2, 1], leg: [2, 1, 1], hipX: 0.5, arm: [2, 1, 1] }), (({ stiff: _, ...rest }) => rest)(CLASSIC_BODY));
  const sig = new Set(BODIES.map((b) => JSON.stringify([b.head, b.torso, b.limbs.la.size, b.limbs.ll.size])));
  assert.equal(sig.size, 6, "każde ciało wygląda inaczej");
  for (const b of BODIES) {
    // ręka przy boku tułowia, noga pod tułowiem, głowa na szyi nad tułowiem
    assert.equal(b.limbs.la.root[0], b.torso[0] / 2 + b.limbs.la.size[0] / 2, b.id);
    assert.equal(b.limbs.ra.root[0], -b.limbs.la.root[0]);
    assert.ok(b.limbs.ll.root[0] + b.limbs.ll.size[0] / 2 <= b.torso[0] / 2 + 1e-9, b.id + ": noga w obrysie tułowia");
    assert.equal(b.limbs.ll.root[1], b.limbs.ll.size[1], b.id + ": stopy na ziemi");
    assert.ok(b.neck[1] >= b.torsoCenter[1] + b.torso[1] / 2 - 1e-9);
    assert.ok(b.height >= b.neck[1] + b.head[1] && b.height < 6.5 && b.height > 4, b.id + ": wysokość podobna do zwykłej postaci");
    // stojąca postać: najniższy punkt nóg w 0
    const segs = limbSegments(rigFrames(restPose(), b), b);
    const low = Math.min(...segs.map((s) => s.p[1] - s.size[1] / 2));
    assert.ok(Math.abs(low) < 1e-9, b.id + ": stopy " + low);
    // uchwyt narzędzia na końcu ręki
    assert.equal(b.attach.grip[1], -b.limbs.ra.size[1] / 2);
  }
});

test("picie: na każdym ciele brzeg puszki przy ustach, puszka przechylona, pięść poza głową", () => {
  for (const b of BODIES)
    for (const q of [0.4, 0.5, 0.6, 0.7]) {
      const s = posed(b, "drink", q);
      const rim = s.at([0, 0.8, -0.28]);
      assert.ok(dist(rim, s.mouth) < 0.4, `${b.id} q=${q}: brzeg ${dist(rim, s.mouth).toFixed(2)} od ust`);
      const up = app(s.R, [0, 1, 0]);
      assert.ok(up[1] < 0.2, `${b.id} q=${q}: puszka przechylona (${up[1].toFixed(2)})`);
      const fist = s.inHead(s.grip);
      const half = Math.max(b.head[0], b.head[1], b.head[2]) / 2;
      assert.ok(Math.abs(fist[0]) > b.head[0] / 2 || Math.abs(fist[1]) > b.head[1] / 2 || Math.abs(fist[2]) > b.head[2] / 2 + 0.2, `${b.id} q=${q}: pięść poza głową (${fist.map((v) => v.toFixed(2))}, ${half})`);
      assert.ok(s.bend >= -0.15 && s.bend <= 2.6, `${b.id}: łokieć w zakresie`);
    }
});

test("jedzenie: na każdym ciele popcorn przy ustach przy gryzie", () => {
  const pop = top(ITEM_PRESETS.find((t) => t.name === "Popcorn")!.parts!);
  for (const b of BODIES)
    for (const q of [0.32, 0.52, 0.72]) {
      const s = posed(b, "eat", q);
      assert.ok(dist(s.at(pop), s.mouth) < 0.55, `${b.id} q=${q}: jedzenie ${dist(s.at(pop), s.mouth).toFixed(2)} od ust`);
    }
});

test("ciało klasyczne: sięganie do ust nic nie zmienia (stare ruchy wyglądają jak dawniej)", () => {
  const p = restPose();
  p.ra.x = HOLD;
  applyAction(p, "drink", 0.5);
  const before = JSON.stringify(p);
  reachMouth(p, CLASSIC_BODY, 1);
  assert.equal(JSON.stringify(p), before);
});

test("eulerOf odwraca eulerM", () => {
  for (const r of [{ x: 0.3, y: -1.2, z: 0.7 }, { x: -1.1, y: 2.5, z: -0.4 }, { x: 0, y: 0, z: 0 }]) {
    const back = eulerM(eulerOf(eulerM(r)));
    const m = eulerM(r);
    for (let i = 0; i < 9; i++) assert.ok(Math.abs(back[i] - m[i]) < 1e-9);
  }
  void mulM;
});

test("animator na innym ciele: picie dosięga ust i wraca płynnie do trzymania (bez skoków)", () => {
  for (const b of BODIES) {
    const a = new AvatarAnimator(0);
    a.setBody(b);
    a.update(1 / 60, "idle", true);
    a.playAction("drink");
    let best = Infinity;
    let prev = a.pose.ra.x;
    let jump = 0;
    for (let t = 0; t < ACTION_TIME.drink + 0.6; t += 1 / 60) {
      const p = a.update(1 / 60, "idle", true);
      jump = Math.max(jump, Math.abs(p.ra.x - prev));
      prev = p.ra.x;
      const f = rigFrames(p, b);
      const g = toolGrip(f.raf, p.tool, b);
      best = Math.min(best, dist(add(g.p, app(g.R, [0, 0.8, -0.28])), mouthPoint(f, b)));
    }
    assert.ok(best < 0.4, `${b.id}: najbliżej ${best.toFixed(2)}`);
    assert.ok(jump < 0.25, `${b.id}: skok ręki ${jump.toFixed(2)} rad na klatkę`);
    assert.ok(Math.abs(a.pose.tool.x) < 0.02 && Math.abs(a.pose.ra.x - HOLD) < 0.1, b.id + ": po ruchu zwykłe trzymanie");
  }
});

test("czapki i włosy pasują do głowy: skala każdej osi = głowa / 1.2; uszy i antena chowają się pod czapką", () => {
  assert.deepEqual(wearScale(CLASSIC_BODY), { head: [1, 1, 1], torso: [1, 1, 1] });
  for (const b of BODIES) {
    const k = wearScale(b);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(k.head[i] * 1.2 - b.head[i]) < 1e-9);
    // czapka leży na czubku głowy: punkt czubka klasycznej głowy (0.6) przeskalowany = czubek tej głowy
    assert.ok(Math.abs(0.6 * k.head[1] - b.head[1] / 2) < 1e-9);
    const all = b.extras ?? [];
    const hatted = visibleExtras(b, { hat: "cap" });
    assert.equal(visibleExtras(b, { hat: "none" }).length, all.length);
    assert.ok(hatted.every((e) => !e.underHat));
  }
  const fox = BODIES.find((b) => b.id === "animal")!;
  assert.ok(fox.extras!.some((e) => e.underHat), "uszy zwierzaka chowają się pod czapką");
});
