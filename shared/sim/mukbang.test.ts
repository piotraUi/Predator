// Mukbang: mapa z modelami z Blendera, zamówienie -> kuchnia -> tacka -> jedzenie gryz po gryzie, limity (monety, pełny brzuszek,
// cudza tacka, dwa dania naraz), wyzwanie na czas, quiz, klienci-NPC, studio LIVE i odznaki - bez błędów Lua.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "./simHarness.ts";
import { CUSTOMERS, DISH_ANIM, DISH_HIDDEN, DISHES, demoMukbang, meshOf, QUIZ, START_COINS, TRAYS } from "../demos/mukbang.ts";
import { MUKBANG_MODELS } from "../demos/mukbangMeshes.ts";
import { MAX_TOOL_PARTS } from "../tools.ts";
import { sanitizeTool, sanitizeWorld } from "../world.ts";
import { ACTION_TIME, isActionAnim, toolActionTime } from "../toolAnim.ts";
import { decodeMesh } from "../meshes.ts";
import type { ToolPart, WorldData } from "../types.ts";
import type { GuiDef } from "../gui.ts";
import type { GameStorage } from "./playerData.ts";

function setup(data: WorldData = demoMukbang(), storage?: GameStorage) {
  const r = run(data, storage);
  const gui = (name: string) => data.guis!.find((g) => g.name === name) as GuiDef;
  const node = (g: string, e: string) => gui(g).elements.find((x) => x.name === e) ?? gui(g).tree!.find((x) => x.name === e)!;
  const click = (sid: string, g: string, e: string) => r.sim.handle(sid, "gui", { g: gui(g).id, e: node(g, e).id });
  const pos: Record<string, { x: number; z: number }> = {};
  /** gracz idzie małymi krokami (serwer cofa teleporty) */
  const walk = (sid: string, x: number, z: number) => {
    const at = (pos[sid] ??= { x: 0, z: 44 });
    for (;;) {
      const d = Math.hypot(x - at.x, z - at.z);
      if (d < 0.01) break;
      const k = Math.min(1, 7 / d);
      at.x += (x - at.x) * k;
      at.z += (z - at.z) * k;
      r.sim.handle(sid, "m", { x: at.x, y: 1, z: at.z, ry: 0, a: "walk" });
      r.advance(0.5);
    }
  };
  /** podchodzi przed klocek (od strony +z, tam gdzie stoją gracze) i go klika */
  const clickPart = (sid: string, name: string) => {
    const p = r.part(name);
    walk(sid, p.x, p.z + 4);
    r.sim.handle(sid, "click", p.id);
  };
  const tool = (name: string) => data.tools.find((t) => t.name === name)!;
  const last = (type: string, sid: string) => [...r.sent].reverse().find((m) => m.type === type && (m.sid === sid || m.sid === "*"))?.msg;
  const inv = (sid: string) => (last("inv", sid) as string[] | undefined) ?? [];
  const told = (sid: string, text: string) => r.sent.some((m) => m.sid === sid && m.type === "chat" && String((m.msg as { text: string }).text).includes(text));
  /** napis elementu GUI u gracza (stan GUI wysyłany przez serwer) */
  const guiText = (sid: string, g: string, e: string) => {
    const msg = [...r.sent].reverse().find((m) => m.sid === sid && m.type === "gui")?.msg as { text: Record<string, string>; props?: Record<string, { Text?: string }> } | undefined;
    const key = gui(g).id + "/" + node(g, e).id;
    return msg?.text[key] ?? msg?.props?.[key]?.Text ?? "";
  };
  /** je przedmiot do końca: kolejne gryzy z przerwą na animację */
  const eatAll = (sid: string, name: string) => {
    const t = tool(name);
    for (let i = 0; i < (t.uses ?? 1); i++) {
      r.sim.handle(sid, "use", { id: t.id, ry: 0 });
      r.advance(t.cooldown + 0.2);
    }
    r.advance(toolActionTime(t, data.animations) + 0.3);
  };
  /** zamawia danie z menu, czeka na kuchnię i odbiera z tacki */
  const order = (sid: string, id: string, tray: number) => {
    clickPart(sid, "Kasa");
    click(sid, "Menu", "D_" + id);
    r.advance(DISHES.find((d) => d.id === id)!.prep + 0.3);
    clickPart(sid, `Danie${tray}_${id}`);
    r.advance(0.2);
  };
  return { data, r, click, clickPart, walk, tool, inv, told, guiText, eatAll, order };
}

test("Mukbang: mapa - modele z Blendera, tacki z ukrytymi daniami, siedzenia i przejście przez serwer", () => {
  const data = demoMukbang();
  const clean = sanitizeWorld(data);
  assert.equal(clean.parts.length, data.parts.length);
  assert.ok(data.parts.length < 1500, "klocki: " + data.parts.length);
  // każdy model z Blendera jest w grze i przechodzi sprawdzanie serwera (z kolorami)
  for (const id of Object.keys(MUKBANG_MODELS)) {
    const m = clean.meshes?.[meshOf(id)];
    assert.ok(m && m.c && m.c.length >= 2, "siatka " + id);
    assert.ok(decodeMesh(m).tris.length / 3 === MUKBANG_MODELS[id].tris);
  }
  // klocki z modelem wskazują istniejące siatki
  const meshParts = data.parts.filter((p) => p.mesh);
  assert.ok(meshParts.length > TRAYS * DISHES.length);
  for (const p of meshParts) assert.ok(data.meshes![p.mesh!], p.name);
  // na każdej tacce każde danie (ukryte, do kliknięcia)
  for (let k = 1; k <= TRAYS; k++)
    for (const d of DISHES) {
      const p = data.parts.find((x) => x.name === `Danie${k}_${d.id}`)!;
      assert.equal(p.transparency, 1);
      assert.ok(p.click && !p.collide);
      // schowane pod podłogą: poza zasięgiem kliknięcia (sama przezroczystość nie blokuje klikania)
      assert.ok(p.y + DISH_HIDDEN > 0 && p.y < -30, p.name + " y=" + p.y);
    }
  // jedzenie w ręce: model z Blendera jako część przedmiotu (zostaje po sprawdzeniu; sushi z klocków - deska i kawałki nigiri),
  // każde danie je się po swojemu (sushi pałeczkami, burger oburącz...), porcjami; części jedzenia przechodzą przez serwer bez zmian
  assert.equal(data.tools.length, DISHES.length);
  for (const t of clean.tools) {
    const d = DISHES.find((x) => x.name === t.name)!;
    assert.ok(t.parts && t.parts.length <= MAX_TOOL_PARTS && (t.parts.some((p) => p.mesh?.startsWith("mb_")) || d.id === "sushi"), t.name);
    assert.ok(t.uses && t.uses >= 2);
    assert.equal(t.anim, DISH_ANIM[d.id], t.name);
    assert.ok(isActionAnim(t.anim));
    // następny gryz dopiero po skończonym ruchu
    assert.ok(t.cooldown >= ACTION_TIME[t.anim as keyof typeof ACTION_TIME], t.name + " odnowienie");
    const food = (ps: ToolPart[] | undefined) => (ps ?? []).map((p) => [p.mesh, p.hand, p.bite, p.shrink, p.during, p.x, p.y, p.z, p.sx, p.sy, p.sz]);
    assert.deepEqual(food(t.parts), food(data.tools.find((x) => x.id === t.id)!.parts), t.name + ": części jedzenia bez zmian po serwerze");
  }
  assert.equal(new Set(clean.tools.map((t) => t.anim)).size, 14, "14 różnych sposobów jedzenia");
  assert.equal(clean.tools.find((t) => t.name === "Cola")!.anim, "straw");
  assert.equal(clean.tools.find((t) => t.name === "Sushi")!.anim, "sushi");
  // sushi: pałeczki w prawej dłoni, deska z pięcioma kawałkami (kęsy 1-5) i sos sojowy w lewej, kawałek na pałeczkach tylko w ruchu
  const sushi = clean.tools.find((t) => t.name === "Sushi")!;
  assert.equal(sushi.parts!.filter((p) => p.name === "Pałeczka").length, 2);
  assert.deepEqual([...new Set(sushi.parts!.filter((p) => p.bite).map((p) => p.bite))], [1, 2, 3, 4, 5]);
  assert.ok(sushi.parts!.filter((p) => p.bite).every((p) => p.hand === "left"));
  assert.ok(sushi.parts!.some((p) => p.name === "Sos sojowy" && p.hand === "left"));
  assert.ok(sushi.parts!.some((p) => p.during && p.name?.includes("na pałeczkach")));
  // zły id modelu w części przedmiotu odpada (zostaje zwykły kształt)
  const bad = sanitizeTool({ ...data.tools[0], parts: [{ ...data.tools[0].parts![0], mesh: "../zly model" }] });
  assert.equal(bad.parts![0].mesh, undefined);
  assert.equal(bad.parts![0].shape, "box");
  // siedzenia: przy stolikach, krzesło LIVE i ławki
  assert.ok(data.parts.filter((p) => p.kind === "seat").length >= 18);
  assert.ok(data.parts.some((p) => p.name === "Krzesło LIVE" && p.kind === "seat"));
  for (let i = 1; i <= CUSTOMERS; i++) assert.ok(data.parts.some((p) => p.name === "Stolik klienta " + i && p.click));
});

test("Mukbang: zamówienie, kuchnia, tacka, jedzenie gryz po gryzie, punkty i odznaka", () => {
  const { r, click, clickPart, tool, inv, told, eatAll } = setup();
  r.join("a");
  r.advance(1);
  clickPart("a", "Kasa");
  assert.ok(r.sent.some((m) => m.sid === "a" && m.type === "gui"), "okno menu");
  click("a", "Menu", "D_burger");
  assert.ok(told("a", "Zamówione: 🍔 Burger"));
  // kucharz jeszcze robi - danie niewidoczne
  assert.equal(r.part("Danie1_burger").transparency, 1);
  r.advance(4.3);
  assert.equal(r.part("Danie1_burger").transparency, 0);
  assert.equal(r.part("Danie1_burger").collide, false);
  assert.ok(r.part("Danie1_burger").y > 3, "danie wyjechało na tackę");
  assert.ok(told("a", "Gotowe!"));
  clickPart("a", "Danie1_burger");
  r.advance(0.2);
  const burger = tool("Burger");
  assert.ok(inv("a").includes(burger.id), "burger w ręce");
  assert.equal(r.part("Danie1_burger").transparency, 1, "tacka pusta");
  assert.ok(r.part("Danie1_burger").y < -30, "i znowu schowane");
  eatAll("a", "Burger");
  assert.ok(!inv("a").includes(burger.id), "zjedzony burger znika");
  // inni widzą jedzenie burgera oburącz i ile zostało (kęsy znikają też u nich)
  const acts = r.sent.filter((m) => m.type === "act" && (m.msg as { tool: string }).tool === burger.id).map((m) => m.msg as { type: string; left: number });
  assert.ok(acts.length === burger.uses && acts.every((a) => a.type === "burger"), "inni widzą jedzenie");
  assert.deepEqual(acts.map((a) => a.left), [3, 2, 1, 0]);
  assert.equal(r.score("a"), 1);
  assert.ok(r.badges.includes("a:Pierwszy kęs"));
  assert.ok(told("a", "Pyszne!"));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Mukbang: limity - monety, cudza tacka, dwa dania naraz, pełny brzuszek i trawienie", () => {
  const { r, click, clickPart, told, eatAll, order, tool, inv } = setup();
  r.join("a");
  r.join("b");
  r.advance(1);
  // b zamawia, a nie może zabrać cudzego dania
  clickPart("b", "Kasa");
  click("b", "Menu", "D_donut");
  r.advance(2.5);
  clickPart("a", "Danie1_donut");
  assert.ok(told("a", "To danie czeka na Gracz_b"));
  assert.equal(r.part("Danie1_donut").transparency, 0);
  // a: dwa dania naraz, trzecie odmowa
  order("a", "cola", 2);
  order("a", "icecream", 2);
  r.advance(2);
  clickPart("a", "Kasa");
  click("a", "Menu", "D_fries");
  assert.ok(told("a", "Masz już 2 dania"));
  // za mało monet: tort kosztuje 20, a zostało 30 - 4 - 6 = 20 -> po zjedzeniu i torcie nie starczy na pizzę
  eatAll("a", "Cola");
  eatAll("a", "Lody");
  order("a", "cake", 2);
  assert.ok(inv("a").includes(tool("Tort").id));
  eatAll("a", "Tort");
  r.advance(1.6);
  clickPart("a", "Kasa");
  click("a", "Menu", "D_pizza");
  assert.ok(told("a", "Brakuje monet"));
  // pełny brzuszek blokuje zamawianie, po chwili trawienia znowu można
  // bogaty gracz (zapis z poprzedniej wizyty), żeby starczyło na kilka dań
  const b = setup(demoMukbang(), { load: () => ({ monety: 200 }), save: () => {} });
  b.r.join("c");
  b.r.advance(1);
  for (const [id, tray] of [["pizza", 1], ["chicken", 1], ["spaghetti", 1], ["burger", 1], ["kebab", 1], ["ramen", 1]] as const) {
    b.order("c", id, tray);
    b.eatAll("c", b.tool(DISHES.find((d) => d.id === id)!.name).name);
    if (b.told("c", "Pełny brzuszek!")) break;
  }
  assert.ok(b.told("c", "Pełny brzuszek!"), "brzuszek pełny po kilku daniach: " + b.r.sent.filter((m) => m.sid === "c" && m.type === "chat").map((m) => (m.msg as { text: string }).text).join(" | "));
  b.r.advance(2);
  b.clickPart("c", "Kasa");
  b.click("c", "Menu", "D_donut");
  assert.ok(b.told("c", "Odpocznij chwilę"));
  b.r.advance(45);
  assert.ok(b.told("c", "możesz znowu zamawiać"));
  b.r.done();
  assert.deepEqual(b.r.errors, []);
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Mukbang: wyzwanie na czas, quiz szefa i klient-NPC (praca kelnera)", () => {
  const { r, click, clickPart, told, eatAll, order, guiText, inv, tool } = setup();
  r.join("a");
  r.advance(1);
  // quiz: dobra odpowiedź daje monety; pytanie jest losowe - szukamy jego treści w wysłanym GUI
  click("a", "HUD", "QuizBtn");
  let good = 0;
  for (let i = 0; i < 6; i++) {
    const shown = guiText("a", "Quiz", "Pytanie");
    const q = QUIZ.find(([text]) => shown === text);
    assert.ok(q, "pytanie w okienku: " + shown);
    click("a", "Quiz", "A" + q![2]);
    good++;
    r.advance(1.2);
  }
  assert.equal(good, 6);
  assert.ok(r.badges.includes("a:Kulinarny mózg"));
  assert.ok(guiText("a", "HUD", "Monety").includes(String(START_COINS + 6 * 4)));
  // wyzwanie: weź z tablicy i wykonaj (sprawdzamy, które wylosowało się w czacie)
  clickPart("a", "Tablica wyzwań");
  const msg = r.sent.filter((m) => m.sid === "a" && m.type === "chat").map((m) => String((m.msg as { text: string }).text)).find((t) => t.startsWith("🎯 Wyzwanie:"))!;
  assert.ok(msg);
  const plan = msg.includes("słodkiego") ? ["donut"] : msg.includes("Azji") ? ["sushi"] : msg.includes("przekąski") ? ["fries", "popcorn"] : msg.includes("colę") ? ["cola", "burger"] : ["donut", "cola"];
  for (const id of plan) {
    order("a", id, 1);
    eatAll("a", DISHES.find((d) => d.id === id)!.name);
  }
  assert.ok(r.badges.includes("a:Mistrz wyzwania"), "wyzwanie: " + msg);
  // klient-NPC: zamów to, co chce, i podaj mu całe danie
  const label = String(r.part("Klient 1").label);
  const wish = DISHES.find((d) => label.includes(d.name) && !DISHES.some((o) => o !== d && o.name.length > d.name.length && label.includes(o.name)))!;
  assert.ok(wish, label);
  r.advance(25);
  order("a", wish.id, 1);
  assert.ok(inv("a").includes(tool(wish.name).id));
  clickPart("a", "Stolik klienta 1");
  r.advance(0.3);
  assert.ok(told("a", "Klient dziękuje"));
  r.advance(toolActionTime(tool(wish.name), []) + 0.5);
  assert.ok(!inv("a").includes(tool(wish.name).id), "danie oddane klientowi");
  assert.equal(r.part("Klient 1").label, "😋 Dziękuję!");
  r.advance(13);
  assert.ok(String(r.part("Klient 1").label).startsWith("🙋 Poproszę"));
  r.done();
  assert.deepEqual(r.errors, []);
});

test("Mukbang: studio LIVE - jedzenie na krześle przed kamerą przyciąga widzów, tablica wyników", () => {
  const { r, order, walk, tool, told } = setup();
  r.join("a");
  r.advance(1);
  order("a", "fries", 1);
  const seat = r.part("Krzesło LIVE");
  walk("a", seat.x, seat.z + 3);
  r.sim.handle("a", "sit", seat.id);
  r.advance(0.5);
  const fries = tool("Frytki");
  for (let i = 0; i < (fries.uses ?? 0); i++) {
    r.sim.handle("a", "use", { id: fries.id, ry: 0 });
    r.advance(fries.cooldown + 0.2);
  }
  const viewers = Number(String(r.part("Ekran LIVE").label).match(/👀 ([\d\s]+)/)?.[1].replace(/\s/g, ""));
  assert.ok(viewers >= 50, "widzowie: " + r.part("Ekran LIVE").label);
  assert.ok(String(r.part("Czat3").label).startsWith("💬 Widz"));
  assert.ok(told("a", "100 widzów") || viewers < 100);
  r.advance(6);
  assert.ok(String(r.part("Tablica rekordów").label).includes("Gracz_a 1"));
  assert.ok(String(r.part("Rekord").label).includes("Gracz_a"));
  // widzowie się rozchodzą, gdy nikt nie je
  r.advance(120);
  assert.ok(String(r.part("Ekran LIVE").label).includes("👀 0 widzów"));
  r.done();
  assert.deepEqual(r.errors, []);
});
