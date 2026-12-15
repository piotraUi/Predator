// Narzędzia z częściami z własnym modelem (ToolPart.mesh): jedzenie z Blendera w ręce rysuje się siatkami gry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cachedToolShape, toolShape } from "./toolModel.ts";
import { registerWorldMeshes } from "./worldMeshes.ts";
import { encodeMesh } from "../../../shared/meshes.ts";
import type { ToolPart } from "../../../shared/types.ts";

const cube = () => encodeMesh([[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0, 0.5, 0], [0, -0.5, 0.5]], [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);

test("ToolPart.mesh: kolorowy model = jedna siatka na kolor, jednokolorowy = kolor części, nieznany = zwykły kształt", () => {
  const keys: string[] = [];
  const r = { registerMesh: (k: string) => keys.push(k), registerColors: () => {} };
  registerWorldMeshes(r, { tFood: { ...cube(), c: [["#ff0000", 2], ["#00ff00", 2]] }, tPlain: cube() });
  assert.ok(keys.includes("mesh:tFood#1") && keys.includes("mesh:tPlain"));
  const part = (mesh: string): ToolPart => ({ shape: "sphere", x: 0, y: 0.3, z: -0.4, sx: 0.8, sy: 0.5, sz: 0.8, color: "#123456", mesh });
  const food = toolShape({ model: "coffee", color: "#ffffff", parts: [part("tFood")] });
  assert.deepEqual(food.prims.map((p) => [p.shape, p.color]), [["mesh:tFood#0", "#ff0000"], ["mesh:tFood#1", "#00ff00"]]);
  assert.deepEqual(food.prims[0].size, [0.8, 0.5, 0.8]);
  const plain = toolShape({ model: "coffee", color: "#ffffff", parts: [part("tPlain")] });
  assert.deepEqual(plain.prims.map((p) => [p.shape, p.color]), [["mesh:tPlain", "#123456"]]);
  const missing = toolShape({ model: "coffee", color: "#ffffff", parts: [part("brakModelu")] });
  assert.deepEqual(missing.prims.map((p) => p.shape), ["sphere"]);
});

test("ToolPart.mesh: model wczytany później podmienia zapasowy kształt w pamięci podręcznej", () => {
  const tool = { model: "coffee" as const, color: "#ffffff", parts: [{ shape: "box" as const, x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ffffff", mesh: "tLate" }] };
  assert.equal(cachedToolShape(tool).prims[0].shape, "box");
  registerWorldMeshes({ registerMesh: () => {}, registerColors: () => {} }, { tLate: cube() });
  assert.equal(cachedToolShape(tool).prims[0].shape, "mesh:tLate");
});
