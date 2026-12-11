import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "../types.ts";
import { emptyWorld } from "../world.ts";
import { run } from "./simHarness.ts";

const part = (p: Partial<Part>) => ({ shape: "box", kind: "normal", ry: 0, transparency: 0, collide: true, color: "#c00", sx: 4, sy: 1, sz: 4, ...p }) as Part;

test("rozbijane auto gubi części, wyrzuca kierowcę, a zniszczone wraca na miejsce", () => {
  const w = emptyWorld();
  const car = [part({ id: "seat", name: "Auto", group: "g", kind: "seat", vehicle: "car", breakable: true, x: 0, y: 2, z: 0 })];
  for (let i = 0; i < 20; i++) car.push(part({ id: "c" + i, name: "Auto", group: "g", x: 0, y: 2, z: -i / 2 }));
  w.parts.push(...car);
  const r = run(w);
  r.join("a");
  const parts = () => car.filter((c) => ([...(r.sim as unknown as { partsById: Map<string, Part> }).partsById.values()]).some((p) => p.id === c.id)).length;
  r.sim.handle("a", "sit", "seat");
  r.advance(0.2);
  r.sent.length = 0;
  r.sim.handle("a", "bump", { v: 30 });
  r.advance(0.2);
  const left = parts();
  assert.ok(left < 21 && left > 12, `lekkie uderzenie: zostało ${left}`);
  assert.ok(!r.sent.some((m) => m.type === "eject"), "przy małej prędkości kierowca zostaje");
  r.advance(1);
  r.sim.handle("a", "bump", { v: 70 });
  assert.ok(r.sent.some((m) => m.type === "eject"), "szybkie uderzenie wyrzuca");
  assert.ok(parts() < left);
  r.sim.handle("a", "m", { x: 0, y: 4, z: 0, ry: 0, a: "ragdoll" });
  r.advance(0.5);
  r.advance(1);
  r.sim.handle("a", "sit", "seat");
  r.advance(0.2);
  r.sim.handle("a", "bump", { v: 120 });
  assert.equal(parts(), 0, "zniszczone całkiem");
  r.advance(16);
  assert.equal(parts(), 21, "auto wróciło");
  assert.deepEqual(([...(r.sim as unknown as { partsById: Map<string, Part> }).partsById.values()]).filter((p) => p.debris), []);
  assert.deepEqual(r.errors, []);
  r.done();
});

test("niszczarka mieli pojazd po kawałku, a przy fotelu wyrzuca kierowcę; tłok się rusza", () => {
  const w = emptyWorld();
  const car = [part({ id: "seat", name: "Auto", group: "g", kind: "seat", vehicle: "car", x: 0, y: 2, z: 0 })];
  for (let i = 1; i <= 8; i++) car.push(part({ id: "c" + i, name: "Auto", group: "g", x: 0, y: 2, z: -i * 2, sz: 1 }));
  w.parts.push(...car, part({ id: "shred", name: "N", x: 0, y: 2, z: -40, sx: 12, sy: 4, sz: 2, shred: true, collide: false }));
  w.parts.push(part({ id: "press", name: "P", x: 50, y: 10, z: 0, piston: [0, -8, 0] }));
  const r = run(w);
  const live = () => (r.sim as unknown as { partsById: Map<string, Part> }).partsById;
  r.join("a");
  r.sim.handle("a", "sit", "seat");
  r.advance(0.2);
  const drive = (z: number) => {
    r.sim.handle("a", "m", { x: 0, y: 2.5, z, ry: 0, a: "sit" });
    r.advance(0.2);
  };
  r.sent.length = 0;
  for (let z = -4; z >= -28; z -= 4) drive(z);
  const left = car.filter((c) => live().has(c.id)).length;
  assert.ok(left < 9 && left > 0 && live().has("seat"), `zostało ${left}`);
  assert.ok(r.sent.some((m) => m.type === "partAdd"), "lecą strzępy");
  for (let z = -32; z >= -44; z -= 4) drive(z);
  assert.ok(r.sent.some((m) => m.type === "eject"));
  assert.equal(car.filter((c) => live().has(c.id)).length, 0);
  const heights = new Set<number>();
  for (let i = 0; i < 20; i++) (r.advance(0.15), heights.add(live().get("press")!.y));
  assert.ok(heights.size > 4);
  r.advance(15);
  assert.equal(car.filter((c) => live().has(c.id)).length, 9, "auto wróciło");
  assert.deepEqual(r.errors, []);
  r.done();
});

test("rozbity samolot spada na części, a auto odrzuca przechodnia", () => {
  const w = emptyWorld();
  const plane = [part({ id: "seat", name: "Plane", group: "p", kind: "seat", vehicle: "plane", x: 0, y: 3, z: 0 })];
  for (let i = 1; i <= 5; i++) plane.push(part({ id: "w" + i, name: "Plane", group: "p", x: i * 2, y: 3, z: 0 }));
    w.parts.push(...plane);
  const r = run(w);
  const live = () => (r.sim as unknown as { partsById: Map<string, Part> }).partsById;
  r.join("a");
  r.sim.handle("a", "sit", "seat");
  r.advance(0.2);
  r.sim.handle("a", "m", { x: 0, y: 4, z: 0, ry: 0, a: "sit" });
  r.sim.handle("a", "crash", "wall");
  r.advance(0.2);
  assert.ok(![...live().values()].some((q) => q.group === "p"), "samolot nie wisi w powietrzu");
  assert.ok([...live().values()].filter((q) => q.debris).length >= 5, "spada jako szczątki");
  r.advance(16);
  assert.equal(plane.filter((q) => live().has(q.id)).length, 6, "samolot wrócił");
  assert.deepEqual(r.errors, []);
  r.done();
});

test("auto odrzuca przechodnia", () => {
  const car = [part({ id: "cs", name: "Car", group: "c", kind: "seat", vehicle: "car", x: 0, y: 2, z: 0 }), part({ id: "cb", name: "Car", group: "c", x: 0, y: 2, z: -3 })];
  const w2 = emptyWorld();
  w2.parts.push(...car);
  const r = run(w2);
  r.join("b");
  r.join("c");
  r.sim.handle("b", "m", { x: 0, y: 3.2, z: 0, ry: 0, a: "idle" });
  r.sim.handle("c", "m", { x: 0, y: 1.5, z: -14, ry: 0, a: "idle" });
  r.sim.handle("b", "sit", "cs");
  r.advance(0.2);
  r.sent.length = 0;
  for (let z = 0; z >= -24; z -= 3) {
    r.sim.handle("b", "m", { x: 0, y: 3.2, z, ry: 0, a: "sit" });
    r.advance(0.05);
  }
  assert.ok(r.sent.some((m) => m.type === "eject" && m.sid === "c"), "przechodzień odrzucony");
  assert.deepEqual(r.errors, []);
  r.done();
});

test("zderzenie dwóch rozbijalnych aut psuje oba, a burzy się tylko to, co jest burzliwe", () => {
  const w = emptyWorld();
  const mk = (g: string, x: number, breakable: boolean) => {
    const out = [part({ id: g + "s", name: g, group: g, kind: "seat", vehicle: "car", breakable, x, y: 2, z: 0 })];
    for (let i = 1; i <= 10; i++) out.push(part({ id: g + i, name: g, group: g, x, y: 2, z: -i / 2, sz: 1 }));
    return out;
  };
  const A = mk("A", 0, true), B = mk("B", 0, true);
  B.forEach((p) => (p.z -= 14));
  const wallOk = part({ id: "wall1", name: "Mur", x: 40, y: 3, z: -10, sx: 10, sy: 6, sz: 2, destructible: true });
  const wallNo = part({ id: "wall2", name: "Skała", x: -40, y: 3, z: -10, sx: 10, sy: 6, sz: 2 });
  w.parts.push(...A, ...B, wallOk, wallNo);
  const r = run(w);
  const live = () => (r.sim as unknown as { partsById: Map<string, Part> }).partsById;
  r.join("a");
  r.sim.handle("a", "sit", "As");
  r.advance(0.2);
  for (let z = 0; z >= -14; z -= 3) {
    r.sim.handle("a", "m", { x: 0, y: 2.5, z, ry: 0, a: "sit" });
    r.advance(0.1);
  }
  r.advance(0.3);
  const left = (g: Part[]) => g.filter((c) => live().has(c.id)).length;
  assert.ok(left(A) < 11, `A zostało ${left(A)}`);
  assert.ok(left(B) < 11, `B zostało ${left(B)}`);

  // zwykłe auto w burzliwy mur
  r.advance(20);
  r.sim.handle("a", "m", { x: 40, y: 2.5, z: 0, ry: 0, a: "sit" });
  r.advance(0.2);
  r.sim.handle("a", "bump", { v: 40 });
  assert.ok(!live().has("wall1"), "mur się zburzył");
  r.sim.handle("a", "m", { x: -40, y: 2.5, z: 0, ry: 0, a: "sit" });
  r.advance(1);
  r.sim.handle("a", "bump", { v: 40 });
  assert.ok(live().has("wall2"), "zwykły mur stoi");
  r.advance(30);
  assert.ok(live().has("wall1"), "mur wrócił");
  assert.deepEqual(r.errors, []);
  r.done();
});
