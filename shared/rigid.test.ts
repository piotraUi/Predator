import assert from "node:assert/strict";
import { test } from "node:test";
import { makeUnion } from "./csg.ts";
import { CollisionWorld } from "./physics.ts";
import { RigidWorld } from "./rigid.ts";
import type { Part } from "./types.ts";

const part = (o: Partial<Part>): Part => ({
  id: "p", name: "p", shape: "box", kind: "normal", x: 0, y: 0, z: 0, sx: 4, sy: 4, sz: 4, ry: 0, color: "#fff", transparency: 0, collide: true, ...o,
});
const floor = part({ id: "floor", name: "Podłoże", sx: 200, sy: 1, sz: 200, y: -0.5 });

function world(parts: Part[]) {
  const cw = new CollisionWorld([floor, ...parts]);
  return { cw, rw: new RigidWorld(cw, 196.2) };
}
const run = (rw: RigidWorld, secs: number, pushers: Parameters<RigidWorld["step"]>[1] = []) => {
  for (let i = 0; i < secs * 20; i++) rw.step(0.05, pushers);
};

test("kula spada na podłogę i zatrzymuje się na niej", () => {
  const ball = part({ id: "b", shape: "sphere", y: 20, sx: 4, sy: 4, sz: 4, dynamic: true, bounce: 0.4 });
  const { rw } = world([ball]);
  rw.add(ball);
  run(rw, 6);
  const b = rw.bodies.get("b")!;
  assert.ok(Math.abs(b.y - 2) < 0.15, `kula leży na podłodze, y=${b.y}`);
  assert.ok(b.sleeping, "kula usypia");
});

test("sprężysta kula odbija się wyżej niż mało sprężysta", () => {
  const peak = (bounce: number) => {
    const ball = part({ id: "b", shape: "sphere", y: 30, sx: 4, sy: 4, sz: 4, dynamic: true, bounce });
    const { rw } = world([ball]);
    const b = rw.add(ball)!;
    let landed = false, top = 0;
    for (let i = 0; i < 400; i++) {
      rw.step(0.05);
      if (!landed && b.y < 2.5) landed = true;
      else if (landed) top = Math.max(top, b.y);
      if (landed && b.vy < 0 && top > 3) break;
    }
    return top;
  };
  assert.ok(peak(0.9) > peak(0.2) + 2);
});

test("pudło ślizga się po popchnięciu i hamuje", () => {
  const box = part({ id: "c", y: 2, dynamic: true });
  const { rw } = world([box]);
  const b = rw.add(box)!;
  rw.push("c", 30, 0, 0);
  run(rw, 0.5);
  assert.ok(b.x > 2, "przesunęło się");
  run(rw, 6);
  assert.ok(Math.hypot(b.vx, b.vz) < 0.2, "zahamowało");
});

test("gracz idący w pudło je popycha", () => {
  const box = part({ id: "c", y: 2, x: 6, dynamic: true });
  const { rw } = world([box]);
  const b = rw.add(box)!;
  let px = 0;
  for (let i = 0; i < 40; i++) {
    px += 16 * 0.05;
    rw.step(0.05, [{ x: px, y: 0, z: 0, vx: 16, vz: 0 }]);
  }
  assert.ok(b.x > 12, `pudło popchnięte, x=${b.x}`);
});

test("pudło nie przenika przez ścianę", () => {
  const wall = part({ id: "w", x: 20, y: 5, sx: 2, sy: 10, sz: 40 });
  const box = part({ id: "c", y: 2, dynamic: true });
  const { rw } = world([wall, box]);
  const b = rw.add(box)!;
  rw.push("c", 120, 0, 0);
  run(rw, 3);
  assert.ok(b.x < 18.1, `pudło zostało przed ścianą, x=${b.x}`);
});

test("nie ma limitu liczby brył", () => {
  const { rw } = world([]);
  for (let i = 0; i < 400; i++) assert.ok(rw.add(part({ id: "p" + i, x: (i % 20) * 6 - 60, z: Math.floor(i / 20) * 6 - 60, y: 3, dynamic: true })));
  run(rw, 2);
  assert.equal(rw.bodies.size, 400);
});

test("pudła układają się w stos", () => {
  const boxes = [0, 1, 2].map((i) => part({ id: "s" + i, y: 3 + i * 5, dynamic: true, bounce: 0 }));
  const { rw } = world(boxes);
  for (const b of boxes) rw.add(b);
  run(rw, 5);
  boxes.forEach((b, i) => assert.ok(Math.abs(b.y - (2 + i * 4)) < 0.2, `pudło ${i} na y=${b.y}`));
});

test("deska na krawędzi przewraca się i obraca", () => {
  const ledge = part({ id: "l", y: 2, x: -4, sx: 4, sy: 4, sz: 4 });
  const plank = part({ id: "d", y: 4.6, x: 0, sx: 10, sy: 1, sz: 4, dynamic: true });
  const { rw } = world([ledge, plank]);
  rw.add(plank);
  run(rw, 3);
  assert.ok(Math.abs(plank.rz ?? 0) > 20, `deska przechylona, rz=${plank.rz}`);
});

test("spaw, lina i zawias trzymają klocki", () => {
  const hook = part({ id: "h", y: 30, sx: 1, sy: 1, sz: 1 });
  const weight = part({ id: "w", y: 25, sx: 2, sy: 2, sz: 2, dynamic: true });
  const stuck = part({ id: "k", y: 29, x: 10, sx: 2, sy: 2, sz: 2, dynamic: true });
  const post = part({ id: "p", y: 5, x: -20, sx: 1, sy: 10, sz: 1 });
  const door = part({ id: "d", y: 5, x: -17, sx: 5, sy: 8, sz: 0.5, dynamic: true });
  const wall = part({ id: "m", y: 29, x: 12, sx: 2, sy: 2, sz: 2 });
  const { rw } = world([hook, weight, stuck, post, door, wall]);
  rw.add(weight);
  rw.add(stuck);
  rw.add(door);
  rw.joint("lina", { type: "rope", a: "h", b: "w", length: 8 });
  rw.joint("spaw", { type: "weld", a: "m", b: "k" });
  rw.joint("zawias", { type: "hinge", a: "p", b: "d", pa: [0.5, 0, 0], speed: 0.5 });
  run(rw, 3);
  assert.ok(Math.abs(weight.y - 22) < 0.5, `ciężar wisi na linie, y=${weight.y}`);
  assert.ok(Math.abs(stuck.y - 29) < 0.3, `przyspawany nie spada, y=${stuck.y}`);
  assert.ok(Math.abs(door.ry) > 20, `silnik zawiasu obraca drzwi, ry=${door.ry}`);
  assert.ok(Math.abs(door.y - 5) < 0.5, `drzwi wiszą na zawiasie, y=${door.y}`);
  rw.unjoint("spaw");
  run(rw, 3);
  assert.ok(stuck.y < 3, `po usunięciu spawu spada, y=${stuck.y}`);
});

test("ruchomy Union ma prawdziwe dziury, a kolory części zostają", () => {
  const meshes: Record<string, import("./meshes.ts").PartMesh> = {};
  const made = makeUnion(
    [part({ id: "a", sx: 12, sy: 2, sz: 12, y: 8, color: "#ff0000" }), part({ id: "g", sx: 2, sy: 2, sz: 12, x: 7, y: 8, color: "#00ff00" })],
    [part({ id: "h", sx: 6, sy: 6, sz: 6, y: 8, color: "#0000ff" })],
    meshes,
    "u1",
  );
  meshes.u1 = made.mesh;
  assert.deepEqual(made.mesh.c!.map((g) => g[0]).sort(), ["#0000ff", "#00ff00", "#ff0000"]);
  const ring = { ...made.part, dynamic: true, bounce: 0 };
  // słupek pod dziurą: obręcz ma na niego opaść i przejść nim przez środek
  const peg = part({ id: "peg", x: -1, y: 3, sx: 2, sy: 6, sz: 2 });
  const cw = new CollisionWorld([floor, peg, ring], meshes);
  const rw = new RigidWorld(cw, 196.2);
  const b = rw.add(ring);
  run(rw, 4);
  assert.ok(b.y < 2, `obręcz spadła przez słupek na podłogę, y=${b.y}`);
});
