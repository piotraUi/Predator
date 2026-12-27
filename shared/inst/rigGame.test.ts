// Rig w prawdziwej symulacji gry: NPC chodzi według Humanoid (skrypt z rigu), także gdy gra ma własne skrypty z drzewa.
import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorld, sanitizeWorld } from "../world.ts";
import { run } from "../sim/simHarness.ts";
import { worldToTree, worldWithTree } from "./index.ts";
import { createRig } from "./rig.ts";
import type { WorldData } from "../types.ts";

function gameWith(extraScript: boolean) {
  const tree = worldToTree(emptyWorld());
  createRig(tree, { name: "Wart", behavior: "patrol", walkSpeed: 8 }, [0, 0, 0]);
  if (extraScript) tree.create("Script", tree.service("ServerScriptService"), { props: { Name: "Inny", Source: "print('x')" } });
  return sanitizeWorld(worldWithTree(tree) as WorldData);
}

for (const extra of [false, true]) {
  test(`NPC z rigu patroluje w grze ${extra ? "(gra ze skryptami drzewa)" : "(stara ścieżka skryptów)"}`, () => {
    const data = gameWith(extra);
    const r = run(data);
    r.join("a");
    const npc = () => data.parts.find((p) => p.name === "Wart")!;
    const [x0, z0] = [npc().x, npc().z];
    r.advance(4);
    const moved = Math.hypot(npc().x - x0, npc().z - z0);
    assert.deepEqual(r.errors, []);
    assert.ok(moved > 3, `NPC przeszedł ${moved.toFixed(2)}`);
    r.done();
  });
}
