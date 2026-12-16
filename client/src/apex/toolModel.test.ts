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

test("Jedzenie w dwóch dłoniach: talerz rysuje się w lewej, pałeczki w prawej; kęsy znikają, zjadane maleje, kawałek tylko w ruchu", async () => {
  const { drawTool } = await import("./toolModel.ts");
  const parts: ToolPart[] = [
    { name: "Pałeczki", shape: "cylinder", x: 0, y: 0, z: -0.4, sx: 0.05, sy: 0.9, sz: 0.05, color: "#e0b47a" },
    { name: "Kawałek", shape: "box", x: 0, y: 0, z: -0.85, sx: 0.1, sy: 0.1, sz: 0.2, color: "#ff8a5c", during: [0.3, 0.7] },
    { name: "Deska", shape: "box", x: 0, y: 0, z: 0, sx: 1, sy: 0.1, sz: 0.5, color: "#c98e56", hand: "left" },
    { name: "Nigiri", shape: "box", x: 0.3, y: 0.1, z: 0, sx: 0.2, sy: 0.1, sz: 0.3, color: "#ffffff", hand: "left", bite: 1 },
  ];
  const shape = cachedToolShape({ model: "coffee", color: "#ffffff", parts });
  const drawn = (hand?: "left" | "right", view?: Parameters<typeof drawTool>[7]) => {
    const out: { color: string; size: number[] }[] = [];
    const r = { drawBox: (_s: string, _r: number[], _p: number[], size: number[], c: number[]) => out.push({ color: c.map((v) => Math.round(v * 255)).join(","), size }) };
    drawTool(r as never, shape, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0], 1, undefined, hand, view);
    return out;
  };
  // przedmiot leżący do podniesienia: cały (bez kawałka, który jest tylko w ruchu)
  assert.equal(drawn().length, 3);
  assert.equal(drawn("right").length, 1);
  assert.equal(drawn("left").length, 2);
  // w ręce: widok decyduje (kawałek na pałeczkach w ruchu, zjedzony nigiri znika, deska mniejsza)
  const view = (p: ToolPart) => (p.bite ? null : p.hand === "left" ? { size: [0.5, 0.05, 0.25] as [number, number, number] } : {});
  assert.equal(drawn("right", view).length, 2);
  const left = drawn("left", view);
  assert.equal(left.length, 1);
  assert.deepEqual(left[0].size, [0.5, 0.05, 0.25]);
});
