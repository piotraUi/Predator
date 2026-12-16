// Jedzenie po swojemu na sześciu ciałach (także R6 bez łokci): kęs trafia do ust w chwili gryza, pałeczki / widelec sięgają
// talerza w lewej dłoni, dłoń nie wchodzi w głowę, talerz zostaje poziomo, burger trzymają obie dłonie, własny ruch z edytora też działa.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AvatarAnimator, leftGrip, MOUTH_GAP, mouthPoint, rigFrames, toolGrip, type RigPose, type V3 } from "./avatarAnim.ts";
import { BODIES, CLASSIC_BODY, type BodyDef } from "../../../shared/rig.ts";
import { DISHES, dishTool } from "../../../shared/demos/mukbang.ts";
import { ACTION_CLIPS, animToClip, clipToAnim, heldItem, type HeldItem } from "../../../shared/toolAnim.ts";
import { toolTipPoint } from "../../../shared/tools.ts";
import type { ToolDef } from "../../../shared/types.ts";

const app = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** gra ruch jedzenia na ciele klatka po klatce (60 kl./s) i zbiera pomiary */
function eat(body: BodyDef, tool: ToolDef, held: HeldItem, clip = ACTION_CLIPS[tool.anim as keyof typeof ACTION_CLIPS], custom = false) {
  const a = new AvatarAnimator(0);
  a.setBody(body);
  a.setHeld(held);
  for (let i = 0; i < 40; i++) a.update(1 / 60, "idle", true);
  if (custom) a.playAction(null, clip, "c");
  else a.playAction(tool.anim as never);
  const steps = Math.round(clip.time * 60);
  let biteErr = Infinity, pickErr = Infinity, inHead = -Infinity, maxBend = 0, lhandErr = Infinity, plateTilt = 0;
  const bite = clip.bite ?? 0.5;
  for (let i = 1; i <= steps; i++) {
    const p: RigPose = a.update(1 / 60, "idle", true);
    const q = i / steps;
    const f = rigFrames(p, body);
    const g = toolGrip(f.raf, p.tool, body);
    const bp = add(g.p, app(g.R, held.bite));
    for (const v of [...Object.values(p.ra), ...Object.values(p.la), p.bend.ra, ...Object.values(p.tool)]) assert.ok(Number.isFinite(v), body.id + " NaN");
    maxBend = Math.max(maxBend, Math.abs(p.bend.ra), Math.abs(p.bend.la));
    if (Math.abs(q - bite) <= 1 / steps) biteErr = Math.min(biteErr, dist(bp, add(mouthPoint(f, body), app(f.head.R, [0, 0, -MOUTH_GAP]))));
    if (held.pick) {
      const lg = leftGrip(f, p.ltool, body);
      // talerz poziomo (oś y talerza w górę), gdy ruch go nie przechyla
      plateTilt = Math.max(plateTilt, Math.acos(Math.min(1, lg.R[4])));
      if (p.reach.pick > 0.97) pickErr = Math.min(pickErr, dist(bp, add(lg.p, app(lg.R, [held.pick[0] + p.reach.px, held.pick[1] + p.reach.py, held.pick[2] + p.reach.pz]))));
    }
    if (p.reach.lhand > 0.97) {
      const hand = add(f.laf.p, app(f.laf.R, body === CLASSIC_BODY ? [0, -1, -0.1] : body.attach.grip));
      lhandErr = Math.min(lhandErr, dist(hand, add(g.p, app(g.R, held.support))));
    }
    // dłoń w głowie? (układ głowy; zapas na grubość dłoni)
    const d: V3 = [g.p[0] - f.head.p[0], g.p[1] - f.head.p[1], g.p[2] - f.head.p[2]];
    const R = f.head.R;
    const loc = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
    inHead = Math.max(inHead, Math.min(...[0, 1, 2].map((k) => body.head[k] / 2 + 0.1 - Math.abs(loc[k]))));
  }
  // po ruchu: zwykłe trzymanie
  for (let i = 0; i < 40; i++) a.update(1 / 60, "idle", true);
  return { biteErr, pickErr, inHead, maxBend, lhandErr, plateTilt, after: a.pose };
}

test("Mukbang: każde danie trafia do ust na każdym z 6 ciał (R6 bez łokci też), pałeczki sięgają talerza", () => {
  for (const d of DISHES) {
    const tool = dishTool(d);
    const held = heldItem(tool.parts, toolTipPoint(tool));
    for (const body of BODIES) {
      const r = eat(body, tool, held);
      const id = `${d.id} / ${body.id}`;
      assert.ok(r.biteErr < 0.2, `${id}: kęs ${r.biteErr.toFixed(2)} od ust`);
      if (held.pick && ACTION_CLIPS[tool.anim as keyof typeof ACTION_CLIPS].take !== undefined) assert.ok(r.pickErr < 0.4, `${id}: nabieranie ${r.pickErr.toFixed(2)} od talerza`);
      assert.ok(r.inHead < 0.15, `${id}: dłoń w głowie (${r.inHead.toFixed(2)})`);
      if (body.stiff) assert.equal(r.maxBend, 0, id + ": R6 nie zgina łokci");
      if (held.pick) assert.ok(r.plateTilt < 0.2, `${id}: talerz poziomo (${r.plateTilt.toFixed(2)})`);
      if (tool.anim === "burger") assert.ok(r.lhandErr < 0.15, `${id}: oburącz (${r.lhandErr.toFixed(2)})`);
      assert.ok(Math.abs(r.after.reach.mouth) < 0.01 && Math.abs(r.after.reach.pick) < 0.01, id + ": po ruchu bez sięgania");
    }
  }
});

test("Talerz w lewej dłoni: trzymany przed sobą w spoczynku i w chodzie, na siedząco też; bez talerza lewa ręka jak dawniej", () => {
  const sushi = dishTool(DISHES.find((d) => d.id === "sushi")!);
  const held = heldItem(sushi.parts, toolTipPoint(sushi));
  for (const body of BODIES) {
    for (const anim of ["idle", "walk", "seated"] as const) {
      const a = new AvatarAnimator(0);
      a.setBody(body);
      a.setHeld(held);
      let p!: RigPose;
      for (let i = 0; i < 60; i++) p = a.update(1 / 60, anim, true);
      const f = rigFrames(p, body);
      const lg = leftGrip(f, p.ltool, body);
      const m = mouthPoint(f, body);
      assert.ok(lg.p[2] < m[2] - 0.3 && lg.p[1] < m[1], `${body.id} ${anim}: talerz przed sobą pod brodą`);
    }
    // bez talerza: lewa ręka luźno (jak dawniej)
    const a = new AvatarAnimator(0);
    a.setBody(body);
    a.setHeld(heldItem(dishTool(DISHES[0]).parts, [0, 0.5, 0.3]));
    let p!: RigPose;
    for (let i = 0; i < 60; i++) p = a.update(1 / 60, "idle", true);
    assert.ok(Math.abs(p.la.x) < 0.1, body.id);
  }
});

test("Własny ruch użycia z edytora animacji: kęs w ustach na każdym ciele (sięganie liczy animator)", () => {
  const sushi = dishTool(DISHES.find((d) => d.id === "sushi")!);
  const held = heldItem(sushi.parts, toolTipPoint(sushi));
  // twórca zaczyna od gotowego ruchu sushi i zmienia go (wolniej, inny gryz) - animator i tak trafia do ust
  const anim = clipToAnim("sushi", "Moje sushi", "moje");
  anim.duration = 3.2;
  for (const k of anim.keyframes) k.t = Math.min(3.2, k.t * (3.2 / 2.6));
  anim.bite = 0.7 * 3.2;
  const clip = animToClip(anim);
  for (const body of BODIES) {
    const r = eat(body, sushi, held, clip, true);
    assert.ok(r.biteErr < 0.2, `${body.id}: ${r.biteErr.toFixed(2)}`);
    assert.ok(r.pickErr < 0.35, `${body.id}: nabieranie ${r.pickErr.toFixed(2)}`);
    if (body.stiff) assert.equal(r.maxBend, 0);
  }
});

test("Stare narzędzia: picie i jedzenie bez zmian (bez talerza, bez sięgania)", () => {
  const a = new AvatarAnimator(0);
  a.setBody(CLASSIC_BODY);
  a.setHeld(heldItem([{ shape: "cylinder", x: 0, y: 0.4, z: -0.3, sx: 0.5, sy: 0.9, sz: 0.5, color: "#c00" }], [0, 0.85, -0.28]));
  const b = new AvatarAnimator(0);
  b.setBody(CLASSIC_BODY);
  a.playAction("drink");
  b.playAction("drink");
  for (let i = 0; i < 120; i++) {
    const pa = a.update(1 / 60, "idle", true), pb = b.update(1 / 60, "idle", true);
    for (const k of ["la", "ra", "head", "tool"] as const) for (const ax of ["x", "y", "z"] as const) assert.ok(Math.abs(pa[k][ax] - pb[k][ax]) < 1e-9, `${k}.${ax}`);
  }
});
