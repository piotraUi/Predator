// Arena: dane przechodzą sprawdzanie serwera, skrypt liczy pokonania i serie, kończy rundę i zapisuje statystyki.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAK, demoArena, ROUND } from "../demos/arena.ts";
import { sanitizeWorld } from "../world.ts";
import { run } from "./simHarness.ts";

test("Arena: dane przechodzą sprawdzanie serwera", () => {
  const data = demoArena();
  const clean = sanitizeWorld(data);
  assert.equal(clean.parts.length, data.parts.length);
  assert.equal(clean.guis?.length, 3);
  assert.equal(clean.tools.length, 6);
  // każde pole z bronią wskazuje na istniejące narzędzie
  for (const p of data.parts.filter((p) => p.kind === "pickup")) assert.ok(data.tools.some((t) => t.id === p.toolId), p.name);
  for (const p of data.parts) assert.ok(!p.label || p.label.length <= 60);
  assert.equal(data.parts.filter((p) => p.kind === "spawn").length, 4);
});

test("Arena: pokonania, seria, koniec rundy i nowa runda", () => {
  const data = demoArena();
  const r = run(data);
  r.join("a", true);
  r.join("b");
  r.advance(1);
  // gracz a pokonuje b pięć razy z rzędu
  const sim = r.sim as unknown as { players: Map<string, unknown>; markDead(p: unknown, k: unknown): void; onRespawned(sid: string): void };
  for (let i = 0; i < 5; i++) {
    sim.markDead(sim.players.get("b"), sim.players.get("a"));
    r.advance(0.5);
    sim.onRespawned("b");
    r.advance(0.5);
  }
  assert.equal(r.score("a"), 5);
  assert.ok(r.badges.includes("a:Pierwsze pokonanie"));
  assert.ok(r.badges.includes("a:Niepowstrzymany"));
  // b przerywa serię a
  sim.markDead(sim.players.get("a"), sim.players.get("b"));
  r.advance(1);
  assert.equal(r.score("b"), 1);
  // koniec rundy: a wygrywa
  r.advance(ROUND);
  assert.ok(r.badges.includes("a:Zwycięzca rundy"), r.badges.join(","));
  assert.ok(r.said.some((t) => t.includes("Rundę wygrywa Gracz_a")));
  // po przerwie punkty od zera
  r.advance(BREAK + 2);
  assert.equal(r.score("a"), 0);
  r.done();
  assert.deepEqual(r.errors, []);
});
