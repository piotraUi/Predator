import assert from "node:assert/strict";
import { test } from "node:test";
import { scaleResult } from "./gizmo.ts";

test("skalowanie jak w Roblox Studio: przeciwna ściana stoi w miejscu", () => {
  // ciągniemy prawą ścianę (+X) o 3: klocek 4 → 7, środek o 1,5 w prawo, lewa ściana bez zmian
  assert.deepEqual(scaleResult([4, 2, 6], 0, 1, 3, 1), { size: [7, 2, 6], shift: 1.5 });
  // ciągniemy dolną ścianę (-Y) w dół o 2: środek schodzi w dół, góra bez zmian
  assert.deepEqual(scaleResult([4, 2, 6], 1, -1, 2, 1), { size: [4, 4, 6], shift: -1 });
  // zmniejszanie nie schodzi poniżej minimum
  assert.deepEqual(scaleResult([4, 2, 6], 2, 1, -50, 1), { size: [4, 2, 1], shift: -2.5 });
});

test("skalowanie: Ctrl na obie strony, Shift z proporcjami", () => {
  assert.deepEqual(scaleResult([4, 2, 6], 0, 1, 1, 1, true), { size: [6, 2, 6], shift: 0 });
  assert.deepEqual(scaleResult([4, 2, 6], 0, 1, 4, 1, false, true), { size: [8, 4, 12], shift: 2 });
});
