// Przedmioty z części (Tool z klocków) i zużywanie: serwer liczy użycia, przedmiot znika po skończonym ruchu (picie),
// skrypty dostają usesLeft i mogą dokładać zapas. Do tego gra demo Kino (cola i popcorn).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ITEM_PRESETS } from "../tools.ts";
import type { ToolDef, WorldData } from "../types.ts";
import { emptyWorld, makeTool, sanitizeWorld } from "../world.ts";
import { ACTION_TIME } from "../toolAnim.ts";
import { demoKino } from "../demos/kino.ts";
import { run } from "./simHarness.ts";

const SCRIPT = `
onPlayerJoin(function(p) giveTool(p, "Cola") end)
onToolUse(function(p, tool, left) say(tool .. " zostalo " .. left) end)
onChat(function(p, text)
  if text == "dolej" then
    giveTool(p, "Cola", 2)
    say("cola " .. getToolUses(p, "Cola") .. " miecz " .. getToolUses(p, "Miecz") .. " brak " .. getToolUses(p, "Nie ma"))
  elseif text == "ustaw" then
    say("ustaw " .. tostring(setToolUses(p, "Cola", 7)) .. " " .. getToolUses(p, "Cola"))
  elseif text == "zero" then
    setToolUses(p, "Cola", 0)
    say("po zerze " .. getToolUses(p, "Cola") .. " " .. tostring(hasTool(p, "Cola")))
  end
end)
`;

function world(): WorldData {
  const w = emptyWorld();
  w.tools = [makeTool("Cola"), makeTool("Miecz", { starter: true })];
  w.scripts = [{ id: "s", name: "Bar", type: "lua", source: SCRIPT, enabled: true }];
  return sanitizeWorld(w);
}
const cola = (w: WorldData) => w.tools.find((t) => t.name === "Cola") as ToolDef;

test("Przedmiot zużywalny: 3 łyki coli, ruch picia u innych, licznik użyć, znika dopiero po skończonym piciu", () => {
  const w = world();
  const c = cola(w);
  assert.equal(c.uses, 3);
  assert.equal(c.anim, "drink");
  assert.ok(c.parts && c.parts.length >= 4, "cola jest z części");
  const r = run(w);
  r.join("a");
  r.join("b");
  r.advance(0.2);
  const last = (type: string, sid = "a") => [...r.sent].reverse().find((m) => m.type === type && (m.sid === sid || m.sid === "*"))?.msg;
  assert.ok((last("inv") as string[]).includes(c.id), "skrypt dał colę");
  assert.deepEqual(last("uses"), { [c.id]: 3 });

  const use = () => r.sim.handle("a", "use", { id: c.id, ry: 0 });
  use();
  const act = last("act") as { sid: string; type: string; tool: string };
  assert.deepEqual([act.sid, act.type, act.tool], ["a", "drink", c.id], "inni widzą picie");
  assert.deepEqual(last("uses"), { [c.id]: 2 });
  // za szybko (czas odnowienia) - serwer nie liczy łyku
  use();
  assert.deepEqual(last("uses"), { [c.id]: 2 });
  r.advance(2);
  use();
  r.advance(2);
  use();
  assert.deepEqual(last("uses"), { [c.id]: 0 });
  // ostatni łyk: puszka jest jeszcze w ręce do końca ruchu picia
  assert.ok((last("inv") as string[]).includes(c.id));
  r.advance(ACTION_TIME.drink + 0.2);
  assert.ok(!(last("inv") as string[]).includes(c.id), "pusta puszka znika");
  const eq = last("eq", "*") as { sid: string; tool: string | null };
  assert.deepEqual(eq, { sid: "a", tool: null });
  // po zużyciu nie da się już pić
  const acts = r.sent.filter((m) => m.type === "act").length;
  r.advance(2);
  use();
  assert.equal(r.sent.filter((m) => m.type === "act").length, acts);
  assert.deepEqual(r.said.filter((s) => s.startsWith("Cola zostalo")), ["Cola zostalo 2", "Cola zostalo 1", "Cola zostalo 0"]);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Lua: giveTool z liczbą dokłada użycia, getToolUses / setToolUses, a dotknięcie leżącej coli nie mnoży zapasu", () => {
  const w = world();
  const c = cola(w);
  w.parts.push({ ...w.parts[0], id: "lezy", name: "Lezy", kind: "pickup", toolId: c.id, x: 30, y: 0.5, z: 30, sx: 2, sy: 1, sz: 2 });
  const r = run(w);
  r.join("a");
  r.advance(0.2);
  r.touch("a", "Lezy");
  r.sim.handle("a", "chat", "dolej");
  r.advance(1);
  assert.ok(r.said.includes("cola 5 miecz -1 brak 0"), r.said.join(" | "));
  r.sim.handle("a", "chat", "ustaw");
  r.advance(1);
  assert.ok(r.said.includes("ustaw true 7"));
  r.sim.handle("a", "chat", "zero");
  r.advance(0.2);
  assert.ok(r.said.includes("po zerze 0 false"));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Narzędzie bez ruchu (anim none) nie wysyła akcji, stare narzędzia działają jak dawniej", () => {
  const w = emptyWorld();
  w.tools = [makeTool("Miecz", { starter: true }), makeTool("Apteczka", { starter: true, anim: "none" })];
  const s = sanitizeWorld(w);
  const r = run(s);
  r.join("a");
  r.advance(0.2);
  r.sim.handle("a", "use", { id: s.tools[0].id, ry: 0 });
  assert.equal((r.sent.filter((m) => m.type === "act").at(-1)?.msg as { type: string }).type, "swing");
  const n = r.sent.filter((m) => m.type === "act").length;
  r.sim.handle("a", "use", { id: s.tools[1].id, ry: 0 });
  assert.equal(r.sent.filter((m) => m.type === "act").length, n);
  // bez przedmiotów zużywalnych serwer nie wysyła liczników
  assert.equal(r.sent.filter((m) => m.type === "uses").length, 0);
  r.done();
});

test("Kino: cola (picie) i popcorn (jedzenie) są z części i zużywalne, dystrybutor i maszyna je dają i dolewają", () => {
  const w = sanitizeWorld(demoKino());
  const names = w.tools.map((t) => t.name);
  assert.deepEqual(names.sort(), ["Cola", "Popcorn"]);
  for (const t of w.tools) {
    assert.ok(t.parts && t.parts.length >= 4, t.name + ": z części");
    assert.ok(t.uses && t.uses >= 3, t.name + ": zużywalne");
  }
  assert.equal(w.tools.find((t) => t.name === "Cola")!.anim, "drink");
  assert.equal(w.tools.find((t) => t.name === "Popcorn")!.anim, "eat");
  const pre = ITEM_PRESETS.map((p) => p.name);
  assert.ok(pre.includes("Cola") && pre.includes("Popcorn") && pre.includes("Burger"));

  const r = run(w);
  r.join("a");
  r.advance(1);
  const click = (name: string) => {
    const part = r.part(name);
    r.sim.handle("a", "m", { x: part.x, y: part.y - 3, z: part.z - 3, ry: 0, a: "idle" });
    r.sim.handle("a", "click", part.id);
    r.advance(0.5);
  };
  const colaId = w.tools.find((t) => t.name === "Cola")!.id;
  const uses = () => [...r.sent].reverse().find((m) => m.type === "uses" && m.sid === "a")?.msg as Record<string, number>;
  click("Dystrybutor coli");
  click("Maszyna do popcornu");
  assert.deepEqual(Object.values(uses()).sort(), [3, 5]);
  r.sim.handle("a", "use", { id: colaId, ry: 0 });
  assert.equal(uses()[colaId], 2);
  r.advance(2);
  click("Dystrybutor coli");
  assert.equal(uses()[colaId], 3, "dolewka do pełnej puszki");
  r.done();
  assert.deepEqual(r.errors, []);
});
