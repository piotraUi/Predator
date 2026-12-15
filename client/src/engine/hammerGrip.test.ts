// Ban Hammer i mołotow w dłoni: w każdej chwili animacji wyciągnięcia, zamachu, uderzenia i rzutu rączka jest w pięści
// prawej ręki (ten sam chwyt rysuje Apex: toolGrip), obuch nie przechodzi przez własne ciało, a uderzenie idzie do przodu.
// Do tego leżenie przy przytrzymaniu: plecy na podłodze, nic nie wchodzi pod podłogę.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AvatarAnimator, HAND_GRIP, rigFrames, toolGrip, type PartFrame, type V3 } from "./avatarAnim.ts";
import { BAN_HAMMER, findAnimation, MOLOTOV } from "../../../shared/animePack.ts";
import type { ToolPart } from "../../../shared/types.ts";

const app = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** punkt świata w układzie bryły (obrót odwrotny = transpozycja) */
const local = (f: PartFrame, w: V3): V3 => {
  const d = sub(w, f.p);
  const R = f.R;
  return [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
};
const inBox = (f: PartFrame, w: V3, half: V3) => {
  const l = local(f, w);
  return Math.abs(l[0]) < half[0] && Math.abs(l[1]) < half[1] && Math.abs(l[2]) < half[2];
};
const part = (parts: ToolPart[], name: string) => parts.find((p) => p.name === name)!;

/** klatki animacji co 1/60 s (z przejściami animatora) - poza, ręka i chwyt narzędzia */
function* frames(animId: string, tool: boolean) {
  const anim = findAnimation([], animId)!;
  assert.ok(anim, animId);
  const a = new AvatarAnimator(0);
  a.update(1 / 60, "fly", tool);
  a.playCustom(anim);
  for (let t = 0; t <= anim.duration; t += 1 / 60) {
    const pose = a.update(1 / 60, "fly", tool);
    const rig = rigFrames(pose);
    yield { t, rig, grip: toolGrip(rig.ra, pose.tool) };
  }
}

test("chwyt: rączka narzędzia jest w pięści na końcu prawej ręki", () => {
  for (const id of ["@anime-hammer-draw", "@anime-hammer-swing", "@anime-hammer-smash", "@anime-kick"]) {
    for (const { t, rig, grip } of frames(id, true)) {
      // punkt chwytu = koniec ręki (dłoń), dokładnie tam, gdzie go rysuje silnik
      const hand = add(rig.ra.p, app(rig.ra.R, HAND_GRIP));
      assert.ok(Math.hypot(...sub(grip.p, hand)) < 1e-9, `${id} t=${t.toFixed(2)}`);
      // pięść (dolna połowa ręki 1×1×1) obejmuje rączkę: punkty rączki przy dłoni leżą w środku pięści
      const fist: PartFrame = { R: rig.ra.R, p: add(rig.ra.p, app(rig.ra.R, [0, -0.5, 0])) };
      const handle = part(BAN_HAMMER.parts!, "Handle");
      for (const y of [-0.3, 0, 0.3]) {
        const w = add(grip.p, app(grip.R, [handle.x, y, handle.z]));
        assert.ok(inBox(fist, w, [0.55, 0.55, 0.55]), `${id} t=${t.toFixed(2)}: rączka (y=${y}) poza pięścią`);
      }
    }
  }
});

test("Ban Hammer: obuch nie przechodzi przez głowę ani tułów, uderzenie idzie przed postać", () => {
  const head = part(BAN_HAMMER.parts!, "Obuch");
  for (const id of ["@anime-hammer-draw", "@anime-hammer-swing", "@anime-hammer-smash"]) {
    for (const { t, rig, grip } of frames(id, true)) {
      const at = add(grip.p, app(grip.R, [head.x, head.y, head.z]));
      assert.ok(!inBox(rig.head, at, [1.2, 1.2, 1.2]), `${id} t=${t.toFixed(2)}: obuch w głowie`);
      assert.ok(!inBox(rig.torso, at, [1.6, 1.6, 1.1]), `${id} t=${t.toFixed(2)}: obuch w tułowiu`);
    }
  }
  // chwila uderzenia (klatka 0.72 z 1.3 s): obuch nisko i przed postacią (przód to -z)
  const smash = [...frames("@anime-hammer-smash", true)].find((f) => f.t >= 0.8)!;
  const at = add(smash.grip.p, app(smash.grip.R, [head.x, head.y, head.z]));
  assert.ok(at[2] < -3, `obuch przed postacią (z=${at[2].toFixed(2)})`);
  assert.ok(at[1] < 3, `obuch opuszczony (y=${at[1].toFixed(2)})`);
});

test("mołotow: butelka w dłoni przy rzucie, płomyk nad szyjką", () => {
  const flame = part(MOLOTOV.parts!, "Płomień");
  const neck = part(MOLOTOV.parts!, "Szyjka");
  assert.ok(flame.y > neck.y, "płomień nad szyjką");
  for (const { t, rig, grip } of frames("@anime-throw", true)) {
    const fist: PartFrame = { R: rig.ra.R, p: add(rig.ra.p, app(rig.ra.R, [0, -0.5, 0])) };
    assert.ok(inBox(fist, grip.p, [0.55, 0.55, 0.55]), `t=${t.toFixed(2)}: butelka poza dłonią`);
  }
});

test("przytrzymany gracz leży plecami na podłodze (nic nie wchodzi pod podłogę)", () => {
  for (const { t, rig } of frames("@anime-pinned", false)) {
    if (t < 0.35) continue; // przejście z poprzedniej pozy
    // najniższy punkt każdej bryły (pół grubości 0.5) nie schodzi pod stopy
    for (const [f, half] of [[rig.torso, [1, 1, 0.5]], [rig.head, [0.6, 0.6, 0.6]], [rig.la, [0.5, 1, 0.5]], [rig.ra, [0.5, 1, 0.5]], [rig.ll, [0.5, 1, 0.5]], [rig.rl, [0.5, 1, 0.5]]] as [PartFrame, V3][]) {
      let low = Infinity;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) low = Math.min(low, add(f.p, app(f.R, [sx * half[0], sy * half[1], sz * half[2]]))[1]);
      assert.ok(low > -0.25, `t=${t.toFixed(2)}: bryła ${low.toFixed(2)} pod podłogą`);
    }
    // i naprawdę leży: tułów nisko
    assert.ok(rig.torso.p[1] < 1.2, `tułów na ziemi (${rig.torso.p[1].toFixed(2)})`);
  }
});
