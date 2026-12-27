// Pakiet 6: połączenia (prowadnica, servo, drążek), tarcie i grupy kolizji w symulacji gry.
import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorld, makePart, sanitizeWorld } from "../world.ts";
import { run } from "../sim/simHarness.ts";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

test("sanitizeWorld zachowuje nowe połączenia i pola fizyki", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "a", name: "A" }));
  w.parts.push(makePart({ id: "b", name: "B", dynamic: true, friction: 1.2, density: 3, cgroup: 4, canTouch: false, reflect: 0.4, link: { type: "prismatic", to: "A", axis: [1, 0, 0], min: -1, max: 6 } }));
  const b = sanitizeWorld(clone(w)).parts.find((p) => p.id === "b")!;
  assert.equal(b.link?.type, "prismatic");
  assert.equal(b.link?.max, 6);
  assert.deepEqual([b.friction, b.density, b.cgroup, b.canTouch, b.reflect], [1.2, 3, 4, false, 0.4]);
  const bad = clone(w);
  (bad.parts[1] as { cgroup: number }).cgroup = 99;
  assert.equal(sanitizeWorld(bad).parts[1].cgroup, undefined);
});

test("prowadnica (prismatic) pozwala na ruch tylko wzdłuż osi i w granicach", () => {
  const w = emptyWorld();
  w.gravity = 0;
  w.parts.push(makePart({ id: "a", name: "Szyna", x: 0, y: 20, z: 0, sx: 1, sy: 1, sz: 1 }));
  w.parts.push(makePart({ id: "b", name: "Winda", x: 0, y: 20, z: 3, sx: 2, sy: 2, sz: 2, dynamic: true, link: { type: "prismatic", to: "Szyna", pivot: [0, 20, 1.5], axis: [1, 0, 0], min: -2, max: 5 } }));
  w.scripts.push({ id: "s", name: "kop", type: "lua", enabled: true, source: `onPlayerJoin(function(p) pushPart("Winda", 400, 0, 0) end)` });
  const r = run(w);
  r.join("a", true);
  r.advance(3);
  const d = r.part("Winda");
  assert.deepEqual(r.errors, []);
  assert.ok(d.x > 2 && d.x < 6.5, `przesunęła się wzdłuż osi i stanęła na granicy: x=${d.x}`);
  assert.ok(Math.abs(d.z - 3) < 0.5 && Math.abs(d.y - 20) < 0.5, `poza osią stoi: y=${d.y} z=${d.z}`);
  r.done();
});

test("servo ustawia zawias na kąt docelowy", () => {
  const w = emptyWorld();
  w.gravity = 0;
  w.parts.push(makePart({ id: "s", name: "Slup", x: 0, y: 20, z: 0, sx: 1, sy: 1, sz: 1 }));
  w.parts.push(makePart({ id: "d", name: "Ramie", x: 4, y: 20, z: 0, sx: 6, sy: 1, sz: 1, dynamic: true, link: { type: "servo", to: "Slup", pivot: [0, 20, 0], axis: [0, 1, 0], target: 90, stiffness: 400, damping: 40 } }));
  const r = run(w);
  r.join("a", true);
  r.advance(4);
  const d = r.part("Ramie");
  assert.deepEqual(r.errors, []);
  // ramię o długości 4 od osi po obrocie o 90° leży wzdłuż osi Z
  assert.ok(Math.abs(d.x) < 1.2 && Math.abs(Math.abs(d.z) - 4) < 1.2, `ramię obrócone: x=${d.x} z=${d.z}`);
  r.done();
});

test("drążek (rod) trzyma stałą odległość", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "a", name: "Hak", x: 0, y: 30, z: 0, sx: 2, sy: 2, sz: 2 }));
  w.parts.push(makePart({ id: "b", name: "Waga", x: 0, y: 20, z: 0, sx: 3, sy: 3, sz: 3, dynamic: true, link: { type: "rod", to: "Hak" } }));
  const r = run(w);
  r.join("a", true);
  r.advance(3);
  const d = r.part("Waga");
  assert.ok(Math.abs(30 - d.y - 10) < 1.2, `waga wisi na drążku, y=${d.y}`);
  r.done();
});

test("grupa kolizji: klocki z tą samą grupą przenikają, inne leżą na sobie", () => {
  const stack = (g1?: number, g2?: number) => {
    const w = emptyWorld();
    w.parts.push(makePart({ id: "p", name: "Podloga", x: 0, y: -1, z: 0, sx: 50, sy: 2, sz: 50 }));
    w.parts.push(makePart({ id: "a", name: "Dol", x: 20, y: 1.5, z: 20, sx: 3, sy: 3, sz: 3, dynamic: true, ...(g1 ? { cgroup: g1 } : {}) }));
    w.parts.push(makePart({ id: "b", name: "Gora", x: 20, y: 8, z: 20, sx: 3, sy: 3, sz: 3, dynamic: true, ...(g2 ? { cgroup: g2 } : {}) }));
    const r = run(w);
    r.join("a", true);
    r.advance(4);
    const y = r.part("Gora").y;
    r.done();
    return y;
  };
  const normal = stack();
  const same = stack(3, 3);
  assert.ok(normal > 3.5, `zwykłe leżą jeden na drugim: ${normal}`);
  assert.ok(same < 2.5, `ta sama grupa: przenika: ${same}`);
});

test("tarcie: klocek na pochyłości z wysokim tarciem stoi, z niskim zjeżdża", () => {
  const slide = (friction: number) => {
    const w = emptyWorld();
    w.parts.push(makePart({ id: "r", name: "Rampa", x: 0, y: 5, z: 0, sx: 30, sy: 1, sz: 30, rz: 25, friction }));
    w.parts.push(makePart({ id: "k", name: "Kostka", x: 0, y: 6.3, z: 0, sx: 2, sy: 2, sz: 2, dynamic: true, friction }));
    const r = run(w);
    r.join("a", true);
    r.advance(3);
    const x = r.part("Kostka").x;
    r.done();
    return Math.abs(x);
  };
  assert.ok(slide(0) > slide(2) + 2, "niskie tarcie zjeżdża dalej");
});

test("zawias z granicą: silnik zatrzymuje się na zadanym kącie", () => {
  const w = emptyWorld();
  w.gravity = 0;
  w.parts.push(makePart({ id: "s", name: "Slup", x: 0, y: 20, z: 0, sx: 1, sy: 1, sz: 1 }));
  w.parts.push(makePart({ id: "d", name: "Drzwi", x: 4, y: 20, z: 0, sx: 6, sy: 1, sz: 1, dynamic: true, link: { type: "hinge", to: "Slup", pivot: [0, 20, 0], axis: [0, 1, 0], speed: 60, min: 0, max: 45 } }));
  const r = run(w);
  r.join("a", true);
  r.advance(5);
  const d = r.part("Drzwi");
  const ang = Math.abs((Math.atan2(d.z, d.x) * 180) / Math.PI);
  assert.ok(Math.abs(ang - 45) < 8, `kąt ${ang}`);
  r.done();
});
