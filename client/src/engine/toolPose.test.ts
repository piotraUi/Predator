// Poza picia i jedzenia w przestrzeni: brzeg puszki trafia w usta, pięść nie wchodzi w głowę,
// animator gra nowe ruchy i ignoruje nieznane (np. od nowszego serwera), narzędzie wraca do zwykłego trzymania.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAction, AvatarAnimator, eulerM, HOLD, mulM, restPose, rigFrames, type V3 } from "./avatarAnim.ts";
import { ACTION_TIME } from "../../../shared/toolAnim.ts";
import { ITEM_PRESETS } from "../../../shared/tools.ts";
import type { ActionAnim, ToolPart } from "../../../shared/types.ts";

const app = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** poza trzymania + ruch w chwili q; zwraca położenie uchwytu, punkt przedmiotu w świecie i usta (układ postaci) */
function posed(type: ActionAnim, q: number) {
  const p = restPose();
  p.ra.x = HOLD;
  applyAction(p, type, q, true); // klasyczne ciało to R6: ruchy bez łokcia
  const f = rigFrames(p);
  // tak samo jak silniki: uchwyt na końcu ręki (za łokciem - raf), narzędzie wyprostowane (-HOLD), potem obrót z animacji
  const grip = add(f.raf.p, app(f.raf.R, [0, -1, -0.1]));
  const R = mulM(mulM(f.raf.R, eulerM({ x: -HOLD, y: 0, z: 0 })), eulerM(p.tool));
  const at = (v: V3) => add(grip, app(R, v));
  const mouth = add(f.head.p, app(f.head.R, [0, -0.25, -0.62]));
  /** punkt w układzie głowy (do sprawdzenia, czy jest w środku sześcianu 1.2) */
  const inHead = (w: V3) => {
    const d: V3 = [w[0] - f.head.p[0], w[1] - f.head.p[1], w[2] - f.head.p[2]];
    const Rt = f.head.R;
    return [Rt[0] * d[0] + Rt[3] * d[1] + Rt[6] * d[2], Rt[1] * d[0] + Rt[4] * d[1] + Rt[7] * d[2], Rt[2] * d[0] + Rt[5] * d[1] + Rt[8] * d[2]];
  };
  return { grip, at, mouth, inHead, R };
}
const top = (parts: ToolPart[]): V3 => {
  const p = parts.reduce((a, b) => (b.y + b.sy / 2 > a.y + a.sy / 2 ? b : a));
  return [p.x, p.y + p.sy / 2, p.z];
};
const preset = (n: string) => ITEM_PRESETS.find((t) => t.name === n)!.parts!;

test("Picie: brzeg puszki coli przy ustach, puszka mocno przechylona, pięść przed twarzą (nie w głowie)", () => {
  // środek fazy picia (łyki)
  for (const q of [0.4, 0.5, 0.6, 0.7]) {
    const s = posed("drink", q);
    const rim = s.at([0, 0.8, -0.28]);
    assert.ok(dist(rim, s.mouth) < 0.35, `q=${q}: brzeg ${dist(rim, s.mouth).toFixed(2)} od ust`);
    const up = app(s.R, [0, 1, 0]);
    assert.ok(up[1] < 0.2, `q=${q}: puszka przechylona dnem do góry (${up[1].toFixed(2)})`);
    const fist = s.inHead(s.grip);
    assert.ok(Math.max(Math.abs(fist[0]), Math.abs(fist[1]), Math.abs(fist[2])) > 0.6 + 0.3, `q=${q}: pięść poza głową`);
  }
  // podnoszenie: puszka zbliża się do ust
  const lift = [0, 0.1, 0.2, 0.36].map((q) => dist(posed("drink", q).at([0, 0.8, -0.28]), posed("drink", q).mouth));
  assert.ok(lift[3] < lift[0] && lift[2] < lift[0], lift.map((d) => d.toFixed(2)).join(" "));
});

test("Jedzenie: przy gryzie wierzch popcornu jest tuż przy ustach i nie wchodzi głęboko w głowę", () => {
  const pop = top(preset("Popcorn"));
  for (const q of [0.32, 0.52, 0.72]) {
    const s = posed("eat", q);
    const food = s.at(pop);
    assert.ok(dist(food, s.mouth) < 0.5, `q=${q}: jedzenie ${dist(food, s.mouth).toFixed(2)} od ust`);
    const h = s.inHead(food);
    assert.ok(Math.max(...h.map(Math.abs)) > 0.45, `q=${q}: nie w środku głowy`);
  }
  // między gryzami jedzenie jest dalej niż przy gryzie
  assert.ok(dist(posed("eat", 0.42).at(pop), posed("eat", 0.42).mouth) > dist(posed("eat", 0.32).at(pop), posed("eat", 0.32).mouth));
});

test("Animator: picie rusza narzędzie w dłoni i wraca do trzymania, nieznany ruch nic nie psuje", () => {
  const a = new AvatarAnimator(0);
  a.update(1 / 60, "idle", true);
  a.playAction("drink");
  let maxTilt = 0;
  for (let t = 0; t < ACTION_TIME.drink; t += 1 / 60) maxTilt = Math.max(maxTilt, a.update(1 / 60, "idle", true).tool.x);
  assert.ok(maxTilt > 1, "kubek przechyla się w dłoni");
  for (let t = 0; t < 1; t += 1 / 60) a.update(1 / 60, "idle", true);
  assert.ok(Math.abs(a.pose.tool.x) < 0.01 && Math.abs(a.pose.ra.x - HOLD) < 0.1, "po ruchu zwykłe trzymanie");
  a.playAction("taniec" as ActionAnim);
  a.playAction(null);
  const p = a.update(1 / 60, "idle", true);
  for (const k of ["la", "ra", "head", "upper", "tool"] as const) for (const ax of ["x", "y", "z"] as const) assert.ok(Number.isFinite(p[k][ax]), k + ax);
});
