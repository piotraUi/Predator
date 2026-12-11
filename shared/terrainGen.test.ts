import assert from "node:assert/strict";
import { test } from "node:test";
import { generateTerrain, TERRAIN_STYLES } from "./terrainGen.ts";
import { sanitizeTerrain, TerrainGrid } from "./terrain.ts";

test("generator terenu: każdy styl daje poprawny teren, a ziarno zmienia kształt", () => {
  for (const style of TERRAIN_STYLES) {
    const t = generateTerrain({ style, n: 32, cell: 4, height: 30, seed: 3 });
    assert.ok(sanitizeTerrain(t), style);
    const g = TerrainGrid.decode(t)!;
    const hs = [...g.h];
    if (style !== "flat") assert.ok(Math.max(...hs) - Math.min(...hs) > 3, style + " ma wzgórza");
  }
  const a = TerrainGrid.decode(generateTerrain({ style: "hills", n: 32, seed: 1 }))!;
  const b = TerrainGrid.decode(generateTerrain({ style: "hills", n: 32, seed: 2 }))!;
  assert.notDeepEqual([...a.h], [...b.h]);
  // wyspa: woda dookoła i ląd na środku
  const isle = TerrainGrid.decode(generateTerrain({ style: "island", n: 32, cell: 4, height: 30 }))!;
  assert.ok(isle.heightAt(0, 0) > 5 && !Number.isNaN(isle.w[0]));
});
