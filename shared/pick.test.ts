import assert from "node:assert/strict";
import { test } from "node:test";
import { pickRay, rayPart, surfaceBelow } from "./pick.ts";
import { makePart } from "./world.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("prostopadłościan: trafienie z góry i z boku, pudło obok", () => {
  const p = makePart({ x: 0, y: 1, z: 0, sx: 4, sy: 2, sz: 4 });
  near(rayPart(p, 0, 10, 0, 0, -1, 0), 8);
  near(rayPart(p, -10, 1, 0, 1, 0, 0), 8);
  assert.equal(rayPart(p, 3, 10, 0, 0, -1, 0), null);
  // za plecami promienia
  assert.equal(rayPart(p, 0, 10, 0, 0, 1, 0), null);
});

test("obrócony klocek: obrót o 45 stopni wokół Y zmienia zasięg w osi X", () => {
  const p = makePart({ x: 0, y: 0, z: 0, sx: 2, sy: 2, sz: 2, ry: 45 });
  // róg obróconego sześcianu sięga 1.414 w osi X
  near(rayPart(p, -10, 0, 0, 1, 0, 0), 10 - Math.SQRT2);
  const flat = makePart({ x: 0, y: 0, z: 0, sx: 2, sy: 2, sz: 2 });
  near(rayPart(flat, -10, 0, 0, 1, 0, 0), 9);
  // obrót wokół Z kładzie długi klocek: z 10 na 1 w osi Y
  const stick = makePart({ x: 0, y: 0, z: 0, sx: 1, sy: 10, sz: 1, rz: 90 });
  near(rayPart(stick, 0, 20, 0, 0, -1, 0), 19.5);
  near(rayPart(stick, 4, 20, 0, 0, -1, 0), 19.5);
});

test("kula, walec i klin", () => {
  const s = makePart({ shape: "sphere", x: 0, y: 0, z: 0, sx: 4, sy: 4, sz: 4 });
  near(rayPart(s, 0, 10, 0, 0, -1, 0), 8);
  // róg obwiedni kuli to pudło
  assert.equal(rayPart(s, 1.9, 10, 1.9, 0, -1, 0), null);
  const c = makePart({ shape: "cylinder", x: 0, y: 0, z: 0, sx: 4, sy: 2, sz: 4 });
  near(rayPart(c, 0, 10, 0, 0, -1, 0), 9);
  near(rayPart(c, -10, 0, 0, 1, 0, 0), 8);
  assert.equal(rayPart(c, 1.9, 10, 1.9, 0, -1, 0), null);
  // klin wznosi się w stronę +z: przy z = -1.5 góra jest niska, przy z = +1.5 wysoka
  const w = makePart({ shape: "wedge", x: 0, y: 0, z: 0, sx: 2, sy: 2, sz: 4 });
  const low = rayPart(w, 0, 10, -1.5, 0, -1, 0)!;
  const high = rayPart(w, 0, 10, 1.5, 0, -1, 0)!;
  assert.ok(high < low, `${high} < ${low}`);
  near(high, 10 - 0.75);
});

test("pickRay: najbliższy klocek, przezroczyste i niekolidujące też, pomijanie", () => {
  const low = makePart({ id: "a", x: 0, y: 0, z: 0, sx: 4, sy: 2, sz: 4 });
  const ghost = makePart({ id: "b", x: 0, y: 3, z: 0, sx: 4, sy: 2, sz: 4, collide: false, transparency: 0.7 });
  const hit = pickRay([low, ghost], 0, 20, 0, 0, -1, 0);
  assert.equal(hit?.part?.id, "b");
  near(hit!.dist, 16);
  const hit2 = pickRay([low, ghost], 0, 20, 0, 0, -1, 0, { skip: (p) => p.id === "b" });
  assert.equal(hit2?.part?.id, "a");
  near(hit2!.point[1], 1);
  assert.equal(pickRay([low], 50, 20, 0, 0, -1, 0), null);
  near(surfaceBelow([low, ghost], 0, 0, 100, { skip: (p) => p.id === "b" }), 1);
  assert.equal(surfaceBelow([low], 50, 0, 100), null);
});

test("pickRay: teren jest trafiany tylko gdy jest przed klockiem", () => {
  const terrain = { raycast: () => 5 } as never;
  const box = makePart({ id: "a", x: 0, y: 0, z: 0, sx: 4, sy: 2, sz: 4 });
  // klocek w odległości 9 jest dalej niż teren (5)
  const hit = pickRay([box], 0, 10, 0, 0, -1, 0, { terrain });
  assert.equal(hit?.part, null);
  near(hit!.dist, 5);
  const closer = { raycast: () => 50 } as never;
  assert.equal(pickRay([box], 0, 10, 0, 0, -1, 0, { terrain: closer })?.part?.id, "a");
});
