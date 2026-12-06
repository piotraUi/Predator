// Zamek Zagadek: gracz rozwiązuje wszystkie 4 zagadki tak, jak w grze - czyta księgi i obraz, wpisuje kod,
// powtarza melodię z błysków guzików, zapala lampy i odpowiada strażnikowi skarbu.
import assert from "node:assert/strict";
import { test } from "node:test";
import { demoPuzzleCastle } from "../demos/puzzleCastle.ts";
import { run } from "./simHarness.ts";

function setup() {
  const data = demoPuzzleCastle();
  const r = run(data);
  const part = (name: string) => data.parts.find((p) => p.name === name)!;
  /** podejdź do klocka i kliknij go */
  const at = { x: 0, z: 22 };
  /** podejdź (15 studs/s, jak gracz) do klocka i kliknij go */
  const click = (sid: string, name: string) => {
    const p = part(name);
    const gx = p.x * 0.8, gz = p.z + (name === "Obraz" ? -3 : 3);
    for (let i = 0; i < 400; i++) {
      const d = Math.hypot(gx - at.x, gz - at.z);
      const st = Math.min(d, 0.75);
      if (d > 0.01) (at.x += ((gx - at.x) / d) * st), (at.z += ((gz - at.z) / d) * st);
      r.sim.handle(sid, "m", { x: at.x, y: 0.2, z: at.z, ry: 0, a: "walk" });
      r.advance(0.05);
      if (d < 0.01) break;
    }
    r.sim.handle(sid, "click", p.id);
    r.advance(0.3);
  };
  const lastSaid = () => r.said.at(-1) ?? "";
  const gui = (name: string) => data.guis!.find((g) => g.name === name)!;
  const last = (sid: string) => [...r.sent].reverse().find((m) => m.sid === sid && m.type === "gui")?.msg as { open: string[]; text: Record<string, string> } | undefined;
  const text = (sid: string, g: string, e: string) => last(sid)?.text[gui(g).id + "/" + gui(g).elements.find((x) => x.name === e)!.id] ?? "";
  const isOpen = (sid: string, g: string) => !!last(sid)?.open.includes(gui(g).id);
  return { data, r, part, click, lastSaid, text, isOpen, gui };
}

test("zamek zagadek: wszystkie 4 komnaty rozwiązane jak przez gracza, skarb i rekord czasu", () => {
  const { data, r, part, click, lastSaid, text, isOpen, gui } = setup();
  r.join("a");
  r.advance(0.5);
  assert.ok(isOpen("a", "Start"));
  r.sim.handle("a", "gui", { g: gui("Start").id, e: gui("Start").elements.find((e) => e.name === "Graj")!.id });
  r.advance(0.3);
  assert.match(text("a", "Hud", "Pokoj"), /Komnata 1\/4/);

  // 1. księgi i obraz -> kod
  const digits: Record<string, string> = {};
  for (const [k, icon] of [["Księga czerwona", "🔴"], ["Księga zielona", "🟢"], ["Księga niebieska", "🔵"]]) {
    click("a", k);
    const m = /cyfrę: (\d)/.exec(lastSaid());
    assert.ok(m, lastSaid());
    digits[icon] = m[1];
  }
  click("a", "Obraz");
  const order = [...lastSaid().matchAll(/🔴|🟢|🔵/g)].map((m) => m[0]);
  assert.equal(order.length, 3, lastSaid());
  const code = order.map((i) => digits[i]).join("");
  // obraz pokazuje tę samą kolejność kolorowymi plamami
  const hex: Record<string, string> = { "🔴": "#ff3b4e", "🟢": "#28c76f", "🔵": "#2f7dff" };
  assert.deepEqual([1, 2, 3].map((i) => part("Plama_" + i).color), order.map((i) => hex[i]));
  // zły kod nie otwiera
  click("a", "Kłódka");
  assert.ok(r.sent.some((m) => m.type === "prompt" && (m.msg as { id: string }).id === "kod"));
  r.sim.handle("a", "answer", { id: "kod", text: code === "000" ? "111" : "000" });
  r.advance(0.2);
  assert.equal(part("Drzwi_1").collide, true);
  r.sim.handle("a", "answer", { id: "kod", text: code });
  r.advance(0.5);
  assert.equal(part("Drzwi_1").collide, false, "drzwi 1 otwarte");
  assert.ok(r.badges.includes("a:Pierwsza zagadka"));

  // 2. melodia: zapamiętujemy błyski (guzik robi się biały) i klikamy po kolei - 3 poziomy
  const buttonIds = [1, 2, 3, 4].map((i) => part("Guzik_" + i).id);
  for (let level = 1; level <= 3; level++) {
    const from = r.sent.length;
    click("a", "Dźwignia");
    r.advance(0.4 + (level + 2) * 0.7);
    const seq: number[] = [];
    for (const m of r.sent.slice(from)) {
      if (m.type !== "part") continue;
      for (const q of m.msg as { id: string; color?: string }[]) {
        const i = buttonIds.indexOf(q.id);
        if (i >= 0 && q.color === "#ffffff") seq.push(i + 1);
      }
    }
    assert.equal(seq.length, level + 2, `poziom ${level}: ${seq}`);
    for (const b of seq) click("a", "Guzik_" + b);
  }
  assert.equal(part("Drzwi_2").collide, false, "drzwi 2 otwarte");

  // 3. lampy: szukamy kliknięć, które zapalą wszystkie (jak gracz metodą prób)
  const on = () => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => part("Lampa_" + i).color === "#ffe066");
  const start = on();
  let solution: number[] | null = null;
  for (let mask = 0; mask < 512 && !solution; mask++) {
    const s = [...start];
    const presses: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (!(mask & (1 << i))) continue;
      presses.push(i + 1);
      const x = i % 3, y = Math.floor(i / 3);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < 3 && ny >= 0 && ny < 3) s[ny * 3 + nx] = !s[ny * 3 + nx];
      }
    }
    if (s.every(Boolean)) solution = presses;
  }
  assert.ok(solution, "układ lamp da się rozwiązać");
  for (const l of solution) click("a", "Lampa_" + l);
  assert.ok(on().every(Boolean));
  assert.equal(part("Drzwi_3").collide, false, "drzwi 3 otwarte");
  assert.match(text("a", "Hud", "Pokoj"), /Komnata 4\/4 · Skarbiec/);

  // 4. zagadka strażnika
  click("a", "Skrzynia");
  const q = [...r.sent].reverse().find((m) => m.type === "prompt")!.msg as { question: string };
  const answers: Record<string, string> = { klucze: "pianino", "większa": "dziura", "Ma ręce": "zegar", "pięć córek": "Ania", mokre: "ręcznik", "połowa": "3" };
  const ans = Object.entries(answers).find(([k]) => q.question.includes(k))![1];
  r.sim.handle("a", "answer", { id: "zagadka", text: "nie wiem" });
  r.advance(0.2);
  assert.ok(!isOpen("a", "Wygrana"));
  r.sim.handle("a", "answer", { id: "zagadka", text: ans });
  r.advance(0.5);
  assert.ok(isOpen("a", "Wygrana"));
  assert.match(text("a", "Wygrana", "Czas"), /Czas: \d+:\d\d/);
  assert.ok(r.badges.includes("a:Mistrz zagadek") && r.badges.includes("a:Szybki umysł"));
  assert.ok(part("Skarb").y > 0);
  // po chwili zamek zamyka się z nowymi zagadkami
  r.advance(26);
  assert.equal(part("Drzwi_1").collide, true);
  assert.match(text("a", "Hud", "Pokoj"), /Komnata 1\/4/);
  void data;
  r.done();
  assert.deepEqual(r.errors, []);
});

test("zamek zagadek: zagadki dalszych komnat nie działają, zanim otworzą się drzwi", () => {
  const { r, part, click } = setup();
  r.join("a");
  r.advance(0.3);
  const before = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => part("Lampa_" + i).color);
  click("a", "Lampa_5");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => part("Lampa_" + i).color), before);
  click("a", "Skrzynia");
  assert.ok(!r.sent.some((m) => m.type === "prompt"));
  r.done();
  assert.deepEqual(r.errors, []);
});
