// Znikanie postaci od stóp do głowy: linia cięcia i przycinanie klocków.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clipAbove, dissolveLine, type V3 } from "./dissolve.ts";

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const near = (a: number[], b: number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} != ${b}`));

test("linia cięcia idzie od stóp do głowy i nie wychodzi poza zakres", () => {
  assert.equal(dissolveLine(0, 6, 0), 0);
  assert.equal(dissolveLine(0, 6, 0.5), 3);
  assert.equal(dissolveLine(0, 6, 2), 6);
  assert.equal(dissolveLine(1, 7, -1), 1);
});

test("klocek nad linią zostaje cały, pod linią znika", () => {
  const p: V3 = [0, 5, 0];
  assert.deepEqual(clipAbove(I, p, [1, 2, 1], 3), { pos: p, size: [1, 2, 1], cut: false, edge: null });
  assert.equal(clipAbove(I, p, [1, 2, 1], 6), null);
});

test("przecięty pionowy klocek jest skracany do części nad linią", () => {
  const c = clipAbove(I, [0, 1, 0], [1, 2, 1], 1)!;
  assert.ok(c.cut);
  near(c.size, [1, 1, 1]);
  near(c.pos, [0, 1.5, 0]);
  // krawędź leży na dole przyciętej części
  near(c.edge!.pos, [0, 1.06, 0]);
  near(c.edge!.size, [1.08, 0.12, 1.08]);
});

test("obrócony do góry nogami klocek też jest przycinany od dołu świata", () => {
  const flip = [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const c = clipAbove(flip, [2, 1, 0], [1, 2, 1], 0.5)!;
  near(c.size, [1, 1.5, 1]);
  near(c.pos, [2, 1.25, 0]);
});

test("klocek leżący na boku: przycinana jest oś najbardziej pionowa", () => {
  // obrót o 90° wokół z: lokalna oś x staje się pionowa
  const rz = [0, -1, 0, 1, 0, 0, 0, 0, 1];
  const c = clipAbove(rz, [0, 2, 0], [4, 1, 1], 1)!;
  near(c.size, [3, 1, 1]);
  near(c.pos, [0, 2.5, 0]);
});
