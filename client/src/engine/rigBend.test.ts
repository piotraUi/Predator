// Łokcie i kolana: proste ciało wygląda dokładnie jak dawna postać, chód / skok / siad / wspinanie zginają stawy,
// nic nie wchodzi pod podłogę, dłoń z narzędziem jedzie z przedramieniem, stare animacje trzymają kończyny prosto,
// a tekstury segmentów (rękaw / szablon 585x559) dzielą się na górną i dolną część.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AvatarAnimator, HAND_GRIP, jointFiller, limbSegments, restPose, rigFrames, toolGrip, type PartFrame, type V3 } from "./avatarAnim.ts";
import { limbSplitRects } from "./limbSplit.ts";
import { BEND_MAX, BEND_MIN, CLASSIC_BODY, LIMB_KEYS, SLIM_BODY } from "../../../shared/rig.ts";
import { ATLAS_CELL, ATLAS_GUTTER } from "../../../shared/ugcCloth.ts";
import type { Anim, AnimDef } from "../../../shared/types.ts";
import { EMOTES } from "../../../shared/types.ts";

const app = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const near = (a: V3, b: V3, eps = 1e-9) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps;
/** najniższy róg prostopadłościanu */
const lowest = (f: PartFrame, size: V3) => {
  let low = Infinity;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) low = Math.min(low, add(f.p, app(f.R, [(sx * size[0]) / 2, (sy * size[1]) / 2, (sz * size[2]) / 2]))[1]);
  return low;
};

test("prosta postać = dawna postać: środki brył, segmenty po połowie kończyny, dłoń w tym samym miejscu", () => {
  const f = rigFrames(restPose());
  assert.ok(near(f.torso.p, [0, 3, 0]));
  assert.ok(near(f.head.p, [0, 4.6, 0]));
  assert.ok(near(f.la.p, [1.5, 3, 0]) && near(f.ra.p, [-1.5, 3, 0]) && near(f.ll.p, [0.5, 1, 0]) && near(f.rl.p, [-0.5, 1, 0]));
  for (const k of LIMB_KEYS) assert.deepEqual(f[(k + "f") as "laf"], f[k], "bez zgięcia część za łokciem = cała kończyna");
  const segs = limbSegments(f);
  assert.equal(segs.length, 8);
  const la = segs.filter((s) => s.limb === "la");
  assert.ok(near(la[0].p, [1.5, 3.5, 0]) && near(la[1].p, [1.5, 2.5, 0]));
  assert.ok(segs.every((s) => s.size[1] === 1));
  assert.equal(jointFiller(f, "la", 0), null);
  // narzędzie: chwyt dokładnie tam, gdzie dawniej (koniec prostej ręki)
  const p = restPose();
  p.ra.x = Math.PI / 2;
  const g = rigFrames(p);
  assert.ok(near(toolGrip(g.raf, p.tool).p, add(g.ra.p, app(g.ra.R, HAND_GRIP))));
});

test("zgięty łokieć: przedramię obraca się w łokciu do przodu, dłoń i narzędzie jadą z nim, kolano zgina goleń do tyłu", () => {
  const p = restPose();
  p.bend.ra = Math.PI / 2;
  p.bend.ll = Math.PI / 2;
  const f = rigFrames(p);
  const elbow: V3 = [-1.5, 3, 0];
  const hand = toolGrip(f.raf, p.tool).p;
  // dłoń 1 jednostkę przed łokciem (przód postaci to -z), na wysokości łokcia (+0.1: wnętrze dłoni patrzy teraz w górę)
  assert.ok(near(hand, [-1.5, 3 + 0.1, -1], 1e-6), `dłoń: ${hand.map((v) => v.toFixed(3))}`);
  assert.ok(Math.abs(Math.hypot(...hand.map((v, i) => v - elbow[i])) - Math.hypot(1, 0.1)) < 1e-9);
  // goleń za kolanem (z > 0)
  const shin = limbSegments(f).find((s) => s.limb === "ll" && s.seg === "lower")!;
  assert.ok(shin.p[2] > 0.4, `goleń do tyłu: z=${shin.p[2].toFixed(2)}`);
  assert.ok(jointFiller(f, "ra", p.bend.ra) !== null);
});

/** klatki animacji z przejściami (jak w grze) */
function* play(anim: Anim, seconds: number, tool = false) {
  const a = new AvatarAnimator(0);
  a.setBody(SLIM_BODY); // klasyczne to R6 i się nie zgina
  for (let t = 0; t < seconds; t += 1 / 60) yield a.update(1 / 60, anim, tool);
}

test("chód: noga w powietrzu zgina kolano, podporowa prawie prosta, stopy nie wchodzą pod podłogę", () => {
  let maxKnee = 0, minKnee = Infinity, maxElbow = 0;
  for (const p of play("walk", 2)) {
    maxKnee = Math.max(maxKnee, p.bend.ll, p.bend.rl);
    minKnee = Math.min(minKnee, p.bend.ll, p.bend.rl);
    maxElbow = Math.max(maxElbow, p.bend.la);
    const f = rigFrames(p, SLIM_BODY);
    for (const s of limbSegments(f, SLIM_BODY)) if (s.limb === "ll" || s.limb === "rl") assert.ok(lowest({ R: s.R, p: s.p }, s.size) > -0.3, "stopa pod podłogą");
  }
  assert.ok(maxKnee > 0.5, `kolano zgina się przy przenoszeniu nogi (${maxKnee.toFixed(2)})`);
  assert.ok(minKnee < 0.2, "noga podporowa prawie prosta");
  assert.ok(maxElbow > 0.2, "łokcie ugięte przy wymachu");
});

test("wszystkie ruchy i emotki: skończone liczby, łokcie i kolana w dozwolonym zakresie; siad i wspinanie zginają kolana", () => {
  const all: Anim[] = ["idle", "walk", "jump", "fall", "swim", "tread", "seated", "drive", "skate", "fly", "climb", "dead", "ragdoll", ...EMOTES];
  for (const anim of all) {
    let maxBend = 0;
    for (const p of play(anim, 1.5)) {
      for (const k of LIMB_KEYS) {
        assert.ok(Number.isFinite(p.bend[k]) && p.bend[k] >= BEND_MIN - 1e-9 && p.bend[k] <= BEND_MAX + 1e-9, `${anim} ${k} ${p.bend[k]}`);
        maxBend = Math.max(maxBend, p.bend[k]);
      }
    }
    if (["walk", "jump", "seated", "sit", "climb", "flip", "dance"].includes(anim)) assert.ok(maxBend > 0.5, `${anim}: zgięte stawy (${maxBend.toFixed(2)})`);
  }
  // siad na ziemi: kolana do góry, nic pod podłogą
  const sits = [...play("sit", 1.5)];
  const f = rigFrames(sits[sits.length - 1], SLIM_BODY);
  for (const s of limbSegments(f, SLIM_BODY)) assert.ok(lowest({ R: s.R, p: s.p }, s.size) > -0.3, `siad: ${s.limb}/${s.seg} pod podłogą ${lowest({ R: s.R, p: s.p }, s.size).toFixed(2)}`);
  assert.ok(lowest(f.torso, SLIM_BODY.torso) > -0.3);
});

test("R6 (klasyczne): żaden ruch ani animacja nie zgina łokci i kolan", () => {
  for (const anim of ["walk", "jump", "seated", "sit", "climb", "flip", "dance"] as Anim[]) {
    const a = new AvatarAnimator(0);
    for (let t = 0; t < 1.5; t += 1 / 60) {
      const p = a.update(1 / 60, anim, false);
      for (const k of LIMB_KEYS) assert.equal(p.bend[k], 0, `${anim} ${k}`);
    }
  }
});

test("trzymanie narzędzia: ręka prosta przed sobą (celowanie i chwyt jak dawniej), picie zgina łokieć", () => {
  const holds = [...play("idle", 1, true)];
  assert.equal(holds[holds.length - 1].bend.ra, 0);
  const a = new AvatarAnimator(0);
  a.setBody(SLIM_BODY);
  a.update(1 / 60, "idle", true);
  a.playAction("drink");
  let maxBend = 0;
  for (let t = 0; t < 1.7; t += 1 / 60) maxBend = Math.max(maxBend, a.update(1 / 60, "idle", true).bend.ra);
  assert.ok(maxBend > 0.6, `łokieć przy piciu (${maxBend.toFixed(2)})`);
});

test("animacje z edytora: stara (bez zgięć) trzyma kończynę prosto, nowa zgina i ustawia minę", () => {
  const old: AnimDef = { id: "o", name: "Stara", duration: 1, loop: true, smooth: true, emote: true, keyframes: [{ t: 0, pose: { joints: { leftArm: [90, 0, 0] }, y: 0 } }] };
  const a = new AvatarAnimator(0);
  a.setBody(SLIM_BODY);
  a.playCustom(old);
  let p = a.update(1 / 60, "walk", false);
  for (let i = 0; i < 60; i++) p = a.update(1 / 60, "walk", false);
  assert.equal(p.bend.la, 0, "ręka z animacji prosta, jak dawniej");
  assert.ok(p.bend.ll > 0 || p.bend.rl > 0, "nogi dalej chodzą z kolanami");
  assert.equal(a.face, null);
  const neu: AnimDef = { ...old, id: "n", keyframes: [{ t: 0, pose: { joints: { leftArm: [90, 0, 0] }, y: 0, bend: { leftArm: 80, rightLeg: 30 }, face: "happy" } }] };
  a.playCustom(neu);
  for (let i = 0; i < 60; i++) p = a.update(1 / 60, "idle", false);
  assert.ok(Math.abs(p.bend.la - (80 * Math.PI) / 180) < 1e-6);
  assert.ok(Math.abs(p.bend.rl - (30 * Math.PI) / 180) < 1e-6, "klatka ze zgięciem kolana rusza tę nogę");
  assert.equal(a.face, "happy");
  // poza na sztywno z edytora (podgląd): mina też
  const b = new AvatarAnimator(0);
  b.update(1 / 60, "idle", false, neu.keyframes[0].pose);
  assert.equal(b.face, "happy");
});

test("tekstury segmentów: górny bierze górną część boków i wierzch, dolny dolną część i spód (rękaw i atlas szablonu)", () => {
  const up = limbSplitRects("sleeve", "upper");
  const lo = limbSplitRects("sleeve", "lower");
  assert.deepEqual(up[0], [[0, 0, 64, 64], [0, 0, 64, 128]]);
  assert.deepEqual(lo[0], [[0, 64, 64, 64], [0, 0, 64, 128]]);
  assert.deepEqual(up[2][0], [0, 192, 64, 64], "wierzch kończyny na górnym segmencie");
  assert.deepEqual(lo[1][0], [0, 128, 64, 64], "spód (mankiet / stopa) na dolnym");
  assert.equal(up[1][0][3], 1, "w łokciu pasek z miejsca cięcia");
  const inner = ATLAS_CELL - 2 * ATLAS_GUTTER;
  const aUp = limbSplitRects("atlas", "upper");
  const aLo = limbSplitRects("atlas", "lower");
  // przód (kratka 5): górna połowa / dolna połowa szablonu
  const front = (rs: typeof aUp) => rs.find(([, d]) => d[0] === 2 * ATLAS_CELL + ATLAS_GUTTER && d[1] === ATLAS_CELL + ATLAS_GUTTER)![0];
  assert.deepEqual(front(aUp), [2 * ATLAS_CELL + ATLAS_GUTTER, ATLAS_CELL + ATLAS_GUTTER, inner, inner / 2]);
  assert.deepEqual(front(aLo), [2 * ATLAS_CELL + ATLAS_GUTTER, ATLAS_CELL + ATLAS_GUTTER + inner / 2, inner, inner / 2]);
  // łokieć w innym miejscu (inne ciało) też działa
  assert.deepEqual(limbSplitRects("sleeve", "upper", 0.4)[0][0], [0, 0, 64, 51]);
  void CLASSIC_BODY;
});
