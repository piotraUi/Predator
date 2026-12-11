import assert from "node:assert/strict";
import test from "node:test";
import { CollisionWorld } from "./physics.ts";
import type { Part } from "./types.ts";
import { Ragdoll } from "./ragdoll.ts";

const part = (p: Partial<Part>) => ({ id: "p", name: "p", shape: "box", x: 0, y: 0, z: 0, sx: 4, sy: 4, sz: 4, ry: 0, color: "#fff", collide: true, ...p }) as Part;

test("ragdoll: leży na podłodze, nie przenika ściany, kończyny trzymają się tułowia", () => {
  const world = new CollisionWorld([part({ id: "floor", y: -1, sx: 200, sy: 2, sz: 200 }), part({ id: "wall", x: 5, y: 10, sx: 2, sy: 20, sz: 40 })]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const rag = new Ragdoll([1, 0, 0], attempt, 1, world);
    for (let i = 0; i < 240; i++) rag.step(1 / 60);
    const torso = rag.pieces.torso.p;
    assert.ok(torso[1] > 0 && torso[1] < 3.6, `tułów leży, y=${torso[1]}`);
    for (const [name, piece] of Object.entries(rag.pieces)) {
      assert.ok(piece.p[0] < 4, `${name} po drugiej stronie ściany, x=${piece.p[0]}`);
      assert.ok(piece.p[1] > 0, `${name} pod podłogą, y=${piece.p[1]}`);
      const d = Math.hypot(piece.p[0] - torso[0], piece.p[1] - torso[1], piece.p[2] - torso[2]);
      assert.ok(d < 3.5, `${name} odpadł, ${d}`);
    }
    rag.free();
  }
});
