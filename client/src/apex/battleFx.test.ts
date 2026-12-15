// Efekty wielkiej walki po stronie gracza: lot mołotowa / kamienia po łuku, ogień, kratery i drgania znikają same
// po swoim czasie, wstrząs kamery jest delikatny i tylko blisko, a złe dane od serwera nic nie psują.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AnimeFxPlayer, arcPoint, quakeShake, type V3 } from "./animeFx.ts";
import type { AnimeFx } from "../../../shared/animePack.ts";

function player(eye: V3 = [0, 2, 0]) {
  const bursts: string[] = [];
  const shakes: number[] = [];
  const banners: string[] = [];
  const p = new AnimeFxPlayer(
    { burst: (kind) => void bursts.push(kind) },
    () => null,
    (k) => void shakes.push(k),
    () => eye,
    { banner: (t) => void banners.push(t) },
  );
  return { p, bursts, shakes, banners };
}

test("łuk lotu: start, koniec i najwyższy punkt w połowie", () => {
  const from: V3 = [0, 5, 0], to: V3 = [10, 1, 0];
  assert.deepEqual(arcPoint(from, to, 6, 0), from);
  assert.deepEqual(arcPoint(from, to, 6, 1), to);
  const mid = arcPoint(from, to, 6, 0.5);
  assert.ok(Math.abs(mid[1] - (3 + 6)) < 1e-9 && mid[0] === 5);
  assert.deepEqual(arcPoint(from, to, 6, 2), to, "poza zakresem = koniec");
});

test("drgania ziemi: najwyżej delikatnie, słabną z odległością i znikają po czasie", () => {
  assert.equal(quakeShake(50, 30, 1), 0);
  assert.equal(quakeShake(0, 30, 0), 0);
  assert.ok(quakeShake(0, 30, 2) <= 0.5);
  assert.ok(quakeShake(5, 30, 2) > quakeShake(20, 30, 2));
});

test("mołotow, ogień, krater i drgania znikają same; napis na ekranie; złe dane są pomijane", () => {
  const { p, bursts, shakes, banners } = player();
  const msgs: AnimeFx[] = [
    { k: "throw", item: "molotov", from: [0, 5, 0], to: [10, 0, 0], secs: 1, h: 4 },
    { k: "throw", item: "rock", from: [0, 60, 0], to: [3, 0, 3], secs: 1.3, h: 0 },
    { k: "fire", x: 10, y: 0, z: 0, r: 2, secs: 5 },
    { k: "crater", x: 3, y: 0, z: 3, r: 2.5, secs: 10 },
    { k: "quake", x: 0, z: 0, r: 30, secs: 1 },
    { k: "boom", x: 10, y: 0.5, z: 0 },
    { k: "banner", text: "⚡ WIELKA WALKA ⚡", secs: 3 },
    // złe dane
    { k: "throw", item: "rock", from: [NaN, 0, 0], to: [0, 0, 0], secs: 1 } as AnimeFx,
    { k: "banner", text: "   ", secs: 2 },
  ];
  for (const m of msgs) p.handle(m);
  assert.equal(p.flying.length, 2);
  assert.equal(p.fires.length, 1);
  assert.equal(p.craters.length, 1);
  assert.deepEqual(banners, ["⚡ WIELKA WALKA ⚡"]);
  assert.ok(bursts.includes("fire") && bursts.includes("smoke") && bursts.includes("dust"));
  // rysowanie: mołotow i kamień w locie, krater
  const drawn: string[] = [];
  p.draw((shape) => void drawn.push(shape));
  assert.ok(drawn.includes("sphere") && drawn.includes("cylinder"));
  for (let i = 0; i < 12 * 30; i++) p.update(1 / 30);
  assert.equal(p.flying.length, 0, "loty skończone");
  assert.equal(p.fires.length, 0, "ogień zgasł");
  assert.equal(p.craters.length, 0, "krater zniknął");
  assert.equal(p.quakes.length, 0);
  assert.ok(shakes.length > 0 && Math.max(...shakes) <= 0.8, "wstrząs delikatny");
  const after: string[] = [];
  p.draw((shape) => void after.push(shape));
  assert.equal(after.length, 0, "nic nie zostaje na mapie");
});
