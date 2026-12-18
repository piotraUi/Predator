// Tor przeszkód: trasa da się przejść (odległości i wysokości skoków), skrypty działają bez błędów,
// punkty kontrolne, monety, sklep i meta robią to, co trzeba.
import { guiEl } from "../gui.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildObby, COINS, demoObby, STAGES, type Step } from "../demos/obby.ts";
import { sanitizeWorld } from "../world.ts";
import { run } from "./simHarness.ts";

/** odstęp między krawędziami dwóch platform w poziomie (prostokąty / koła przybliżone kwadratem) */
function gap(a: Step, b: Step) {
  const gx = Math.max(0, Math.abs(a.x - b.x) - (a.sx + b.sx) / 2);
  const gz = Math.max(0, Math.abs(a.z - b.z) - (a.sz + b.sz) / 2);
  return Math.hypot(gx, gz);
}

test("Tor przeszkód: dane przechodzą sprawdzanie serwera", () => {
  const data = demoObby();
  const clean = sanitizeWorld(data);
  assert.equal(clean.parts.length, data.parts.length);
  assert.equal(clean.guis?.length, 4);
  assert.equal(clean.badges?.length, data.badges?.length);
  for (const p of data.parts) assert.ok(!p.label || p.label.length <= 60, `za długi napis: ${p.label}`);
});

test("Tor przeszkód: każdy skok jest wykonalny dla początkującego", () => {
  const { route } = buildObby();
  assert.ok(route.length > 30);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const g = gap(a, b);
    const rise = b.top - a.top;
    assert.ok(g <= 5, `${a.name} -> ${b.name}: przerwa ${g.toFixed(2)}`);
    assert.ok(rise <= (a.bounce ? 20 : 2), `${a.name} -> ${b.name}: w górę o ${rise}`);
  }
  assert.equal(route[route.length - 1].name, "Meta");
});

test("Tor przeszkód: monety, punkty kontrolne, sklep i meta", () => {
  const data = demoObby();
  assert.equal(data.parts.filter((p) => p.name.startsWith("Moneta_")).length, COINS);
  const r = run(data);
  const click = (sid: string, gui: string, el: string) => {
    const g = data.guis!.find((x) => x.name === gui)!;
    r.sim.handle(sid, "gui", { g: g.id, e: guiEl(g, el)!.id });
  };
  // gracz idzie nisko nad lawą małymi krokami (serwer cofa zbyt szybkie ruchy), a na końcu staje na celu
  const at = { x: 0, z: 5 };
  const walk = (sid: string, x: number, y: number, z: number) => {
    for (;;) {
      const d = Math.hypot(x - at.x, z - at.z);
      if (d < 20) break;
      at.x += ((x - at.x) / d) * 20;
      at.z += ((z - at.z) / d) * 20;
      r.sim.handle(sid, "m", { x: at.x, y: 1, z: at.z, ry: 0, a: "idle" });
      r.advance(0.5);
    }
    at.x = x;
    at.z = z;
    r.sim.handle(sid, "m", { x, y, z, ry: 0, a: "idle" });
    r.advance(0.5);
  };
  const touch = (sid: string, name: string) => {
    const c = r.part(name);
    // moneta wisi 2 nad platformą: gracz staje na platformie pod nią
    walk(sid, c.x, name.startsWith("Moneta") ? c.y - 2 : c.y + c.sy / 2 + 0.1, c.z);
    r.sim.handle(sid, "touch", c.id);
    r.advance(0.5);
  };
  r.join("a", true);
  r.join("b");
  click("a", "Menu", "Graj");
  r.advance(0.5);
  // punkty kontrolne po kolei (pominięcie nie działa)
  touch("a", "Punkt_2");
  assert.equal(r.score("a"), 0);
  for (let i = 1; i < STAGES.length; i++) touch("a", `Punkt_${i}`);
  assert.equal(r.score("a"), STAGES.length - 1);
  assert.ok(r.badges.includes("a:Pierwszy punkt") && r.badges.includes("a:Połowa toru"));
  // monety (od końca toru do początku)
  for (let i = COINS; i >= 1; i--) touch("a", `Moneta_${i}`);
  assert.ok(r.badges.includes("a:Zbieracz monet"), r.badges.join(","));
  // sklep: 15 monet starcza na buty (30)? nie - najpierw meta (+10), potem dalej za mało
  click("a", "HUD", "Sklep");
  click("a", "Sklep", "KupButy");
  r.advance(0.2);
  assert.ok(!r.badges.includes("a:Pierwszy zakup"));
  touch("a", "Meta");
  assert.ok(r.badges.includes("a:Mistrz toru"));
  assert.ok(r.said.some((t) => t.includes("ukończył(a) tor")));
  // 15 + 10 = 25 monet: wystarczy na nic za 30+, więc dokładamy drugi bieg
  click("a", "Wygrana", "Jeszcze");
  r.advance(0.2);
  at.x = 0;
  at.z = 5;
  for (let i = 1; i <= 5; i++) touch("a", `Moneta_${i}`);
  click("a", "Sklep", "KupButy");
  r.advance(0.2);
  assert.ok(r.badges.includes("a:Pierwszy zakup"), r.badges.join(","));
  // znikająca płytka i przeszkody
  at.x = 0;
  at.z = 5;
  touch("b", "Płytka_1");
  r.advance(5);
  r.done();
  assert.deepEqual(r.errors, []);
});
