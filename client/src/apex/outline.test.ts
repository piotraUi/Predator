// Kontur postaci: wymiary otoczki i to, że rysuje się tylko wtedy, gdy jest włączony.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawOutline, hullSize, type OutlinePart } from "./outline.ts";

const PARTS: OutlinePart[] = [
  { shape: "box", rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 3, 0], size: [2, 2, 1] },
  { shape: "box", rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], pos: [0, 5, 0], size: [1.2, 1.2, 1.2] },
];

test("otoczka jest większa o grubość linii z każdej strony", () => {
  assert.deepEqual(hullSize([2, 2, 1], 0.1), [2.2, 2.2, 1.2]);
  assert.deepEqual(hullSize([2, 2, 1], -1), [2, 2, 1]);
});

test("kontur rysuje po jednej otoczce na klocek, ze skalą postaci", () => {
  const got: { size: number[]; color: string }[] = [];
  drawOutline((_s, _r, _p, size, color) => got.push({ size, color }), PARTS, { color: "#80ffff", width: 0.1 }, 2);
  assert.equal(got.length, 2);
  assert.equal(got[0].color, "#80ffff");
  assert.deepEqual(got[0].size, [2.4, 2.4, 1.4]);
});

test("bez konturu, z zerową grubością albo bez obsługi w rendererze nic się nie rysuje", () => {
  let n = 0;
  const draw = () => void n++;
  drawOutline(draw, PARTS, null);
  drawOutline(draw, PARTS, { color: "#ffffff", width: 0 });
  drawOutline(undefined, PARTS, { color: "#ffffff", width: 0.1 });
  assert.equal(n, 0);
});
