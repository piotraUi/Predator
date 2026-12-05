// NPC ze zdrowiem (broń, śmierć, powrót, chodzenie) i kratownica.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CollisionWorld, stepBody, type Body } from "../physics.ts";
import { emptyWorld, makePart, makeTool, sanitizeWorld } from "../world.ts";
import { run } from "./simHarness.ts";

test("NPC chodzi, dostaje obrażenia od broni, ginie i wraca na miejsce", () => {
  const gun = makeTool("Pistolet", { starter: true, damage: 60, cooldown: 0.1 });
  const data = sanitizeWorld({
    ...emptyWorld(),
    tools: [gun],
    parts: [...emptyWorld().parts, makePart({ name: "Zbir", kind: "npc", x: 0, y: 3, z: -20, sx: 2, sy: 6, sz: 2, npcHp: 100, respawn: 2, collide: false })],
    scripts: [{ id: "s", name: "s", type: "lua", enabled: true, source: `
onNpcHit(function(name, player, hp) say(name .. " " .. hp) end)
onNpcDied(function(name) say("padł " .. name) end)
onPlayerJoin(function() npcWalk("Zbir", 0, 3, -10, 10) end)` }],
  });
  const r = run(data);
  r.join("a");
  r.advance(0.1);
  const npc = data.parts.find((p) => p.name === "Zbir")!;
  assert.equal(npc.z, -10);
  const shoot = () => r.sim.handle("a", "use", { id: data.tools[0].id, ox: 0, oy: 4, oz: 0, dx: 0, dy: 0, dz: -1 });
  r.sim.handle("a", "m", { x: 0, y: 0, z: 0, ry: 0, a: "idle" });
  shoot();
  r.advance(0.2);
  shoot();
  r.advance(0.2);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.said.filter((t) => t.includes("Zbir")), ["Zbir 40", "Zbir 0", "padł Zbir"]);
  assert.equal(r.sim.npcHp("Zbir"), 0);
  r.advance(2.2);
  assert.equal(r.sim.npcHp("Zbir"), 100);
  r.done();
});

test("po kratownicy da się wspiąć", () => {
  const world = new CollisionWorld([
    makePart({ name: "p", x: 0, y: -0.5, z: 0, sx: 100, sy: 1, sz: 100 }),
    makePart({ name: "t", shape: "truss", x: 0, y: 10, z: -3, sx: 2, sy: 20, sz: 2 }),
  ]);
  const body: Body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true };
  for (let i = 0; i < 60; i++) {
    body.vz = -16;
    body.vx = 0;
    stepBody(world, body, 1 / 60, 196);
  }
  assert.ok(body.y > 8, "wysokość " + body.y);
});
