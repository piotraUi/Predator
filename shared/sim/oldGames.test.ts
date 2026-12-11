// Stare gry muszą działać po zmianach (skrypty Lua, fizyka, API jak w Robloxie).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as showcase from "../demos/apexShowcase.ts";
import type { WorldData } from "../types.ts";
import { run } from "./simHarness.ts";

test("Apex Showcase: kule i skrzynie z fizyką leżą na świecie, a skrypt je popycha", () => {
  const make = Object.values(showcase).find((f) => typeof f === "function") as () => WorldData;
  const w = make();
  const moving = w.parts.filter((p) => p.dynamic);
  assert.ok(moving.length > 5);
  const r = run(w);
  r.join("a", true);
  r.advance(30);
  assert.deepEqual(r.errors, []);
  for (const p of moving) assert.ok(p.y > -5 && Math.abs(p.x) < 600 && Math.abs(p.z) < 600, `${p.name} uciekł: ${p.x} ${p.y} ${p.z}`);
  r.done();
});
