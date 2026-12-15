// Efekty walki anime u gracza: fala, trafienie, smuga i znikanie postaci (bez rysowania - liczymy wywołania cząsteczek).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AnimeFxPlayer, dissolveProgress, impactShake, ringDirs, type FxBody, type V3 } from "./animeFx.ts";

function setup() {
  const bursts: { kind: string; pos: V3; n: number }[] = [];
  let shaken = 0;
  const bodies = new Map<string, FxBody>([["a", { x: 0, y: 10, z: 0, scale: 1, dissolve: null }]]);
  const p = new AnimeFxPlayer(
    { burst: (kind, pos, n = 12) => void bursts.push({ kind, pos, n }) },
    (sid) => bodies.get(sid) ?? null,
    (k) => (shaken = Math.max(shaken, k)),
    () => [0, 10, 5],
  );
  return { p, bursts, bodies, shaken: () => shaken };
}

test("fala uderzeniowa to równy pierścień w poziomie", () => {
  const d = ringDirs(8);
  assert.equal(d.length, 8);
  for (const v of d) {
    assert.equal(v[1], 0);
    assert.ok(Math.abs(Math.hypot(v[0], v[2]) - 1) < 1e-9);
  }
  const { p, bursts } = setup();
  p.handle({ k: "wave", x: 1, y: 2, z: 3, r: 6 });
  assert.ok(bursts.filter((b) => b.kind === "dust").length >= 20);
});

test("postęp znikania rośnie od 0 do 1 i nie wychodzi poza zakres", () => {
  assert.equal(dissolveProgress(0, 6), 0);
  assert.equal(dissolveProgress(3, 6), 0.5);
  assert.equal(dissolveProgress(10, 6), 1);
  assert.equal(dissolveProgress(1, 0), 1);
  assert.ok(dissolveProgress(1, 6) < dissolveProgress(2, 6));
});

test("trafienie: iskry i delikatny wstrząs tylko blisko i tylko przy mocnym ciosie", () => {
  assert.equal(impactShake(5, false), 0);
  assert.equal(impactShake(40, true), 0);
  assert.ok(impactShake(1, true) > 0 && impactShake(1, true) <= 1.2);
  const s = setup();
  s.p.handle({ k: "impact", x: 0, y: 10, z: 0, big: true });
  assert.ok(s.bursts.some((b) => b.kind === "hit"));
  assert.ok(!s.bursts.some((b) => b.kind === "blood"), "bez krwi");
  assert.ok(s.shaken() > 0);
});

test("znikanie ustawia postęp na postaci aż do końca", () => {
  const { p, bodies } = setup();
  p.handle({ k: "dissolve", sid: "a", secs: 2 });
  p.update(1);
  const k1 = bodies.get("a")!.dissolve!.k;
  assert.ok(k1 > 0.3 && k1 < 0.7);
  p.update(1.5);
  assert.equal(bodies.get("a")!.dissolve!.k, 1);
});

test("smuga sypie cząsteczki za lecącą postacią i gaśnie po wyłączeniu", () => {
  const { p, bursts, bodies } = setup();
  p.handle({ k: "trail", sid: "a", on: true, c: "#ffd54f" });
  p.update(0.1);
  bodies.get("a")!.x = 5;
  p.update(0.1);
  const n = bursts.length;
  assert.ok(n >= 5);
  p.handle({ k: "trail", sid: "a", on: false });
  bodies.get("a")!.x = 10;
  p.update(0.1);
  assert.equal(bursts.length, n);
});
