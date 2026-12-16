// Apex: koniec świata u gracza - nakładka nieba (piekło i pęknięcia) w obu silnikach wraca dokładnie do nieba gry,
// efekty gasną same po końcu walki, ilość cząsteczek zależy od jakości, liczby z sieci są przycinane.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blastShake, boltPath, RuinFx, toward, type RuinHost } from "./ruinFx.ts";
import { hellSky, SkyOverrideState, snapshotSky, type SkyLike } from "./skyOverride.ts";
import { MAX_PARTICLES, Particles } from "./particles.ts";
import { TIERS } from "./quality.ts";
import type { V3 } from "./animeFx.ts";

const day = (): SkyLike => ({ top: [0.24, 0.56, 0.88], hor: [0.73, 0.88, 1], bot: [0.85, 0.92, 1], fog: [0.73, 0.88, 1], tint: [1, 1, 1], ground: [0.55, 0.55, 0.6], stars: 0.5, clouds: [1, 1, 1, 0.9], sunDisc: [1, 0.97, 0.8, 1], sunDir: [0.4, 0.8, 0.35] });

test("nakładka nieba: piekło co klatkę, a po k = 0 niebo gry dokładnie takie jak przed walką", () => {
  const sky = day();
  const before = snapshotSky(sky);
  const ov = new SkyOverrideState();
  let light = 1;
  ov.set(1, 0.8);
  for (let f = 0; f < 5; f++) {
    light = ov.begin(sky, light);
    // silnik liczy swoje niebo (np. pora dnia) - tu bez zmian
    light = ov.apply(sky, light);
    assert.ok(sky.hor[0] > 0.8 && sky.hor[2] < 0.2, "horyzont czerwony");
    assert.ok(light < 1 && light > 0.6);
  }
  ov.set(0, 0);
  light = ov.begin(sky, light);
  light = ov.apply(sky, light);
  assert.deepEqual(sky, before, "zwykłe niebo wraca co do liczby");
  assert.equal(light, 1);
  // zmiana nieba w trakcie (skrypt setSky): to nowa podstawa, stara kopia nie nadpisuje
  ov.set(0.5, 0);
  ov.begin(sky, 1);
  ov.apply(sky, 1);
  ov.invalidate();
  sky.top = [0, 0, 0];
  ov.begin(sky, 1);
  assert.deepEqual(sky.top, [0, 0, 0]);
  // k = 0 nic nie zmienia
  const s2 = day();
  assert.equal(hellSky(s2, 0.9, 0), 0.9);
  assert.deepEqual(s2, day());
  // złe liczby
  ov.set(NaN, Infinity);
  assert.equal(ov.k, 0);
  assert.equal(ov.rift, 0);
});

test("cząsteczki: limit według jakości (telefony mniej)", () => {
  assert.ok(TIERS.low.particles < TIERS.medium.particles && TIERS.medium.particles < TIERS.high.particles && TIERS.high.particles <= TIERS.ultra.particles);
  const p = new Particles();
  p.budget = TIERS.low.particles;
  p.burst("fire", [0, 0, 0], MAX_PARTICLES);
  assert.equal(p.count, TIERS.low.particles);
});

function host(scale = 1) {
  const calls = { sky: [] as [number, number][], flash: 0, shake: 0, bursts: 0 };
  const eye: V3 = [0, 5, 0];
  const h: RuinHost = {
    fx: { burst: (_k, _p, n = 1) => void (calls.bursts += n) },
    sky: (k, r) => void calls.sky.push([k, r]),
    flash: (v) => void (calls.flash = Math.max(calls.flash, v)),
    shake: (k) => void (calls.shake = Math.max(calls.shake, k)),
    eye: () => eye,
    scale: () => scale,
  };
  return { h, calls };
}

test("koniec świata u gracza: niebo płynnie czerwienieje i pęka, meteoryt z kręgiem, piorun błyska, fala trzęsie; po końcu wszystko gaśnie", () => {
  const { h, calls } = host();
  const fx = new RuinFx(h);
  assert.equal(fx.active, false);
  fx.state({ on: true, sky: 1, rift: 0.9, embers: 1, rumble: 0.6, stage: "piekło", fires: [[3, 0, 3, 2]] });
  for (let i = 0; i < 300; i++) fx.update(1 / 60);
  const [k, rift] = calls.sky.at(-1)!;
  assert.ok(k > 0.9 && rift > 0.85, `niebo ${k.toFixed(2)} / ${rift.toFixed(2)}`);
  assert.ok(calls.bursts > 100, "żar, popiół i ogień");
  assert.ok(calls.shake > 0, "drgania ziemi");
  assert.ok(fx.handle({ k: "meteor", from: [0, 140, 0], to: [10, 0, 10], secs: 1, r: 4 }));
  assert.equal(fx.meteors.length, 1);
  assert.ok(fx.handle({ k: "bolt", x: 5, y: 0, z: 5 }));
  assert.ok(calls.flash > 0.5, "błysk nieba");
  calls.shake = 0;
  assert.ok(fx.handle({ k: "shock", x: 2, y: 0, z: 2, r: 40 }));
  assert.ok(calls.shake > 1, "mocny wstrząs blisko fali");
  assert.equal(fx.handle({ k: "impact", x: 0, y: 0, z: 0 }), false, "zwykłe efekty walki obsługuje AnimeFxPlayer");
  // rysowanie: meteoryt (kula + krąg), piorun, fala
  const drawn: string[] = [];
  fx.draw((shape) => void drawn.push(shape));
  assert.ok(drawn.includes("sphere") && drawn.includes("cylinder") && drawn.includes("box"));
  // koniec walki: stan "off" - niebo wraca, wszystko gaśnie
  fx.state({ on: false });
  for (let i = 0; i < 900; i++) fx.update(1 / 60);
  assert.deepEqual(calls.sky.at(-1), [0, 0], "nakładka nieba wyłączona");
  assert.equal(fx.active, false);
  assert.equal(fx.meteors.length + fx.bolts.length + fx.shocks.length + fx.shards.length, 0);
});

test("mniej efektów na słabym telefonie, limity liczby rzeczy w powietrzu, złe dane z sieci", () => {
  const strong = host(1.2), weak = host(0.35);
  const a = new RuinFx(strong.h), b = new RuinFx(weak.h);
  const st = { on: true, sky: 1, rift: 1, embers: 1, rumble: 0, stage: "", fires: [[1, 0, 1, 3]] };
  a.state(st);
  b.state(st);
  for (let i = 0; i < 300; i++) (a.update(1 / 60), b.update(1 / 60));
  assert.ok(weak.calls.bursts < strong.calls.bursts * 0.5, `${weak.calls.bursts} < ${strong.calls.bursts}`);
  for (let i = 0; i < 50; i++) a.handle({ k: "meteor", from: [0, 100, 0], to: [i, 0, 0], secs: 2, r: 4 });
  assert.ok(a.meteors.length <= 12);
  assert.ok(a.handle({ k: "meteor", from: [NaN, 0, 0] as V3, to: [0, 0, 0], secs: 1, r: 4 }));
  assert.ok(a.meteors.length <= 12 && a.meteors.every((m) => m.from.every(Number.isFinite)));
  assert.ok(a.shards.length <= 8, "spadające kawałki nieba z limitem");
});

test("pomocnicze: piorun od nieba do ziemi, płynne dojście, siła wstrząsu", () => {
  const p = boltPath([0, 170, 0], [5, 0, 5], 10, () => 0.5);
  assert.equal(p.length, 11);
  assert.deepEqual(p[0], [0, 170, 0]);
  assert.deepEqual(p.at(-1), [5, 0, 5]);
  assert.ok(p.every((v, i) => i === 0 || v[1] <= p[i - 1][1]), "w dół");
  assert.equal(toward(0, 1, 1, 10), 1);
  assert.ok(toward(0, 1, 1, 0.1) > 0 && toward(0, 1, 1, 0.1) < 0.2);
  assert.equal(blastShake(100, 50), 0);
  assert.ok(blastShake(0, 50) <= 2.2 && blastShake(10, 50) > blastShake(30, 50));
});
