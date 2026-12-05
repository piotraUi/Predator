// Bryły z pliku i siatki klocków.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeMesh, encodeMesh } from "../meshes.ts";
import { emptyWorld, makePart, sanitizeWorld } from "../world.ts";
import { convexHull, splitHulls, type Point } from "./hulls.ts";
import { standIn } from "./standIns.ts";

const cube = (x: number): Point[] => Array.from({ length: 8 }, (_, i) => [x + (i & 1), (i >> 1) & 1, (i >> 2) & 1]);

test("otoczka sześcianu: 12 trójkątów na zewnątrz; dwie kostki dzielą się poprawnie", () => {
  const h = convexHull(cube(0))!;
  assert.equal(h.tris.length, 36);
  assert.ok(Math.abs(h.volume - 1) < 1e-6);
  const two = splitHulls([...cube(0), ...cube(3)], 2, 8);
  assert.deepEqual(two.map((x) => x.tris.length / 3), [12, 12]);
});

test("siatka klocka przechodzi przez zapis świata", () => {
  const alt = standIn("Workspace/Bron/XM1404/Body", [1, 1, 4])!;
  const def = encodeMesh(alt.shape.points, alt.shape.tris);
  assert.equal(decodeMesh(def).tris.length, alt.shape.tris.length);
  const world = sanitizeWorld({ ...emptyWorld(), meshes: { m0: def, "zła nazwa": def }, parts: [makePart({ mesh: "m0" })] });
  assert.deepEqual(Object.keys(world.meshes!), ["m0"]);
  assert.equal(world.parts[0].mesh, "m0");
});
