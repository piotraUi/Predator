// Fizyka brył w grze: klocek z polem dynamic spada i wysyła zmiany do klientów, skrypt może go kopnąć.
import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorld, makePart, sanitizeWorld } from "../world.ts";
import { run } from "./simHarness.ts";

const SCRIPT = `
onPlayerJoin(function(p)
  setPhysics("Skrzynia", true, 0.2)
  pushPart("Skrzynia", 25, 0, 0)
end)`;

test("sanitizeWorld zachowuje fizykę klocka", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "k", name: "Kula", shape: "sphere", y: 10, dynamic: true, bounce: 0.7 }));
  const s = sanitizeWorld(JSON.parse(JSON.stringify(w)));
  const k = s.parts.find((p) => p.id === "k")!;
  assert.equal(k.dynamic, true);
  assert.equal(k.bounce, 0.7);
  const w2 = emptyWorld();
  w2.parts.push(makePart({ id: "z", name: "Woda", kind: "water", dynamic: true }));
  assert.equal(sanitizeWorld(JSON.parse(JSON.stringify(w2))).parts.find((p) => p.id === "z")!.dynamic, undefined);
});

test("kula z fizyką spada, a zmiany trafiają do klientów", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "k", name: "Kula", shape: "sphere", x: 5, y: 20, z: 5, sx: 4, sy: 4, sz: 4, dynamic: true, bounce: 0.3 }));
  const r = run(w);
  r.join("a", true);
  r.advance(5);
  const k = r.part("Kula");
  assert.ok(k.y < 3 && k.y > 1.5, `kula leży na podłożu, y=${k.y}`);
  const upd = r.sent.filter((m) => m.type === "part").flatMap((m) => m.msg as { id: string; y?: number; tw?: number }[]).filter((c) => c.id === "k");
  assert.ok(upd.length > 3, "serwer wysyłał ruch kuli");
  assert.ok(upd.every((c) => c.tw === 0.07), "z płynnym przejściem");
  r.done();
});

test("Lua: setPhysics i pushPart", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "s", name: "Skrzynia", x: 0, y: 2, z: 20, sx: 4, sy: 4, sz: 4 }));
  w.scripts.push({ id: "s1", name: "fizyka", type: "lua", enabled: true, source: SCRIPT });
  const r = run(w);
  r.join("a", true);
  r.advance(3);
  assert.deepEqual(r.errors, []);
  assert.ok(r.part("Skrzynia").x > 3, `skrzynia została kopnięta, x=${r.part("Skrzynia").x}`);
  r.done();
});

test("połączenie z pola link: zawias trzyma drzwi, a silnik je obraca", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "slup", name: "Slup", x: 0, y: 5, z: 0, sx: 1, sy: 10, sz: 1 }));
  w.parts.push(makePart({ id: "dr", name: "Drzwi", x: 3, y: 5, z: 0, sx: 5, sy: 8, sz: 1, dynamic: true, link: { type: "hinge", to: "Slup", pivot: [0.5, 5, 0], speed: 90 } }));
  const s = sanitizeWorld(JSON.parse(JSON.stringify(w)));
  assert.equal(s.parts.find((p) => p.id === "dr")!.link?.type, "hinge");
  const r = run(w);
  r.join("a", true);
  r.sim.handle("a", "m", { x: 40, y: 3, z: 40, ry: 0, a: "idle" });
  r.advance(3);
  const d = r.part("Drzwi");
  assert.ok(Math.hypot(d.x - 0.5, d.z) < 3.3 && Math.hypot(d.x - 0.5, d.z) > 1.8, `drzwi wiszą na zawiasie: ${d.x}, ${d.z}`);
  assert.ok(Math.abs(d.x - 3) + Math.abs(d.z) > 0.5, `drzwi się obróciły: ${d.x}, ${d.z}`);
  assert.ok(d.y > 3, `drzwi nie spadły: y=${d.y}`);
  r.done();
});

test("explode w grze z klocków: burzy mur, rzuca skrzynię i gracza, daleki mur stoi", () => {
  const w = emptyWorld();
  w.parts.push(makePart({ id: "mur", name: "Mur", x: 5, y: 3, z: 0, sx: 4, sy: 6, sz: 1, destructible: true }));
  w.parts.push(makePart({ id: "daleki", name: "Daleki", x: 80, y: 3, z: 0, sx: 4, sy: 6, sz: 1, destructible: true }));
  w.parts.push(makePart({ id: "sk", name: "Skrzynia", x: -4, y: 2, z: 0, sx: 3, sy: 3, sz: 3, dynamic: true }));
  w.scripts.push({ id: "s1", name: "bum", type: "lua", enabled: true, source: `onChat(function(p, m) explode(0, 2, 0, 14, 80) end)` });
  const r = run(w);
  r.join("a", true);
  r.sim.handle("a", "m", { x: 2, y: 1, z: 3, ry: 0, a: "idle" });
  r.advance(1);
  r.sent.length = 0;
  r.sim.handle("a", "chat", "bum");
  r.advance(0.5);
  const live = (r.sim as unknown as { partsById: Map<string, unknown> }).partsById;
  assert.ok(!live.has("mur"), "mur się rozpadł");
  assert.ok(live.has("daleki"), "daleki mur stoi");
  assert.ok(r.sent.some((m) => m.type === "eject"), "gracz odrzucony");
  assert.ok(r.part("Skrzynia").x < -4.5, `skrzynia odleciała: ${r.part("Skrzynia").x}`);
  assert.deepEqual(r.errors, []);
  r.done();
});
