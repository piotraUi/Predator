// Pojazdy w skryptach: sitIn / unsit / getSeat / resetVehicle / getFlight / onCrash i samolot w strażniku ruchu.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part, WorldData } from "../types.ts";
import { emptyWorld, makePart } from "../world.ts";
import { run } from "./simHarness.ts";

function world(source: string): WorldData {
  const w = emptyWorld();
  const g = "samolot1";
  const parts: Part[] = [
    makePart({ name: "Pas", x: 0, y: -1, z: 0, sx: 2000, sy: 2, sz: 2000 }),
    makePart({ name: "Kadłub", group: g, x: 0, y: 2, z: 0, sx: 3, sy: 2.6, sz: 12, collide: false }),
    makePart({ name: "Skrzydło", group: g, x: 0, y: 2, z: 0, sx: 16, sy: 0.4, sz: 3, collide: false }),
    makePart({ name: "Fotel", group: g, kind: "seat", vehicle: "plane", x: 0, y: 3.2, z: 1, sx: 1.8, sy: 0.4, sz: 1.8, collide: false }),
    makePart({ name: "Auto", kind: "seat", vehicle: "car", x: 40, y: 1, z: 0, sx: 2, sy: 0.4, sz: 2 }),
  ];
  return { ...w, parts: [...parts, ...w.parts.filter((p) => p.kind === "spawn")], scripts: [{ id: "s", name: "Test", type: "lua", enabled: true, source }] };
}

/** czat ma ochronę przed spamem (0,7 s) - odczekujemy przed każdą wiadomością */
const chat = (r: ReturnType<typeof run>, sid: string, text: string) => {
  r.advance(0.8);
  r.sim.handle(sid, "chat", text);
};

const SCRIPT = `
onChat(function(p, m)
  if m == "lec" then say("sitIn=" .. tostring(sitIn(p, "Fotel")) .. " seat=" .. tostring(getSeat(p))) end
  if m == "stan" then
    local f = getFlight(p)
    if f then say("lot " .. f.speed .. " " .. f.throttle .. " " .. f.altitude .. " " .. tostring(f.onGround) .. " " .. f.pitch)
    else say("lot nil") end
  end
  if m == "wysiadz" then unsit(p) say("seat=" .. tostring(getSeat(p))) end
  if m == "reset" then say("reset=" .. tostring(resetVehicle("Fotel"))) end
  if m == "znowu" then unsit(p) resetVehicle("Fotel") sitIn(p, "Fotel") end
end)
onCrash(function(p, why) say("crash " .. why) end)
onDied(function(p) say("died, reset=" .. tostring(resetVehicle("Fotel"))) end)
`;

test("pojazdy: sitIn sadza gracza w samolocie, getFlight czyta stan lotu od pilota", () => {
  const r = run(world(SCRIPT));
  r.join("a");
  r.advance(0.2);
  chat(r, "a", "lec");
  r.advance(0.2);
  assert.ok(r.said.includes("sitIn=true seat=Fotel"), r.said.join(" | "));
  assert.ok(r.sent.some((m) => m.type === "seat" && (m.msg as { sid: string; id: string | null }).sid === "a" && !!(m.msg as { id: string | null }).id));
  // drugi raz nie da się usiąść (już siedzi), a drugi gracz nie usiądzie na zajętym fotelu
  r.join("b");
  chat(r, "b", "lec");
  r.advance(0.2);
  assert.ok(r.said.includes("sitIn=false seat=nil"), r.said.join(" | "));

  chat(r, "a", "stan");
  r.advance(0.2);
  assert.ok(r.said.includes("lot nil"), "bez danych od pilota");
  // pilot leci: 200 km/h, gaz 80%, nos 10°
  const fotel = r.part("Fotel");
  r.sim.handle("a", "m", { x: fotel.x, y: 60, z: -50, ry: 0, a: "drive", fl: [200, 80, 10, -5, 0, 0] });
  chat(r, "a", "stan");
  r.advance(0.2);
  assert.ok(r.said.some((t) => /^lot 200 80 6\d false 10$/.test(t)), r.said.join(" | "));
  // inni widzą pochylenie i przechył samolotu w migawce pozycji
  const snap = [...r.sent].reverse().find((m) => m.type === "s")!.msg as unknown[][];
  assert.deepEqual(snap.find((e) => e[0] === "a")!.slice(6), [10, -5]);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("pojazdy: resetVehicle odstawia samolot, onCrash i unsit działają", () => {
  const r = run(world(SCRIPT));
  r.join("a");
  chat(r, "a", "lec");
  r.advance(0.2);
  // samolot odleciał: wysiadamy daleko od startu - model zostaje tam, gdzie pilot
  r.sim.handle("a", "m", { x: 0, y: 3.4, z: -30, ry: 0, a: "drive", fl: [10, 0, 0, 0, 1, 0] });
  r.advance(0.1);
  chat(r, "a", "reset");
  r.advance(0.2);
  assert.ok(r.said.includes("reset=false"), "zajęty pojazd nie wraca");
  chat(r, "a", "wysiadz");
  r.advance(0.2);
  assert.ok(r.said.includes("seat=nil"));
  assert.ok(Math.abs(r.part("Kadłub").z - -31) < 0.01, `kadłub z=${r.part("Kadłub").z}`);
  chat(r, "a", "reset");
  r.advance(0.2);
  assert.ok(r.said.includes("reset=true"));
  assert.equal(r.part("Kadłub").z, 0);
  // wysiadka + reset + sitIn w jednym kroku: gracze dostają miejsce modelu na pasie przed wiadomością "seat"
  chat(r, "a", "lec");
  r.sim.handle("a", "m", { x: 0, y: 3.4, z: -30, ry: 0, a: "drive", fl: [10, 0, 0, 0, 1, 0] });
  r.advance(0.1);
  const before = r.sent.length;
  chat(r, "a", "znowu");
  const after = r.sent.slice(before);
  const iSeat = after.findIndex((m) => m.type === "seat" && !!(m.msg as { id: string | null }).id);
  const iHome = after.findIndex((m) => m.type === "part" && (m.msg as { id: string; z: number }[]).some((q) => q.id === r.part("Kadłub").id && q.z === 0));
  assert.ok(iSeat > 0 && iHome >= 0 && iHome < iSeat, `part@${iHome} seat@${iSeat}`);
  chat(r, "a", "wysiadz");
  // rozbicie: najpierw onCrash, potem śmierć - wtedy fotel jest wolny i samolot wraca
  chat(r, "a", "lec");
  r.advance(0.2);
  r.sim.handle("a", "crash", "wall");
  r.sim.handle("a", "died", null);
  r.advance(0.2);
  assert.ok(r.said.includes("crash wall"), r.said.join(" | "));
  assert.ok(r.said.includes("died, reset=true"), r.said.join(" | "));
  // rozbicie bez samolotu się nie liczy
  r.sim.handle("a", "crash", "ground");
  r.advance(0.2);
  assert.equal(r.said.filter((t) => t.startsWith("crash")).length, 1);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("pojazdy: szybki lot samolotem nie jest cofany przez strażnika ruchu", () => {
  const r = run(world(SCRIPT));
  r.join("a");
  r.advance(3.5);
  chat(r, "a", "lec");
  r.advance(0.1);
  // 110 studs/s w poziomie i 60 w górę, wysyłane 15 razy na sekundę
  let x = 0, y = 3.4, z = 0;
  for (let i = 0; i < 150; i++) {
    z -= 110 / 15;
    y += 50 / 15;
    r.sim.handle("a", "m", { x, y, z, ry: 0, a: "drive", fl: [396, 100, 25, 0, 0, 0] });
    r.advance(1 / 15);
  }
  assert.ok(!r.sent.some((m) => m.sid === "a" && m.type === "tp"), "brak cofnięć");
  r.done();
});
