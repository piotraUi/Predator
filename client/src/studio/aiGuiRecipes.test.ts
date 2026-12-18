// Pięć różnych GUI zrobionych tą samą drogą co asystent AI (narzędzie save_gui) według przepisów ze skilla predator-gui-design:
// HUD obby, sklep z kartami, tabela wyników, menu w dwóch kolumnach i ekwipunek z zakładkami. Test sprawdza zapis, motyw,
// brak ostrzeżeń o układzie i to, że skill i opisy narzędzi wymuszają pętlę render_gui. Ustaw GUI_DUMP=folder, żeby zapisać
// GUI do JSON (podgląd: scripts/gui-dump.ts + client/gui-preview.html).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { emptyWorld, sanitizeWorld } from "../../../shared/world.ts";
import { MAIN_PLACE } from "../../../shared/places.ts";
import { TOOLS_3D } from "../../../shared/ai/assistantTools.ts";
import { readSkill } from "../../../shared/ai/skills.ts";
import { assistantPrompt } from "../../../shared/ai/assistantPrompt.ts";
import { tools3d } from "./aiTools3d.ts";

const j = (o: unknown) => JSON.stringify(o);
const dimNode = { cls: "Frame", name: "Tlo", size: [1, 0, 1, 0], bg: "#000000", props_json: j({ BackgroundTransparency: 0.5, Active: true }) };

const RECIPES: Record<string, Record<string, unknown>> = {
  HudObby: {
    name: "HudObby", theme: "cartoon", design: true, open: true,
    tree: [
      { cls: "Frame", name: "Etap", pos: [0, 16, 0, 206], size: [0, 300, 0, 140], bg: "surface", corner: 18, stroke: { role: "stroke", mul: 1 }, shadow: true, padding: 14, children: [
        { cls: "TextLabel", name: "EtapNapis", text: "Etap 2/6", fg: "text", size: [1, 0, 0, 38], props_json: j({ TextSize: 30, FontRole: "heading", BackgroundTransparency: 1, TextXAlignment: "Left" }) },
        { cls: "TextLabel", name: "EtapNazwa", text: "Kamienie nad lawą", fg: "muted", pos: [0, 0, 0, 38], size: [1, 0, 0, 26], props_json: j({ TextSize: 22, MinTextPx: 11, BackgroundTransparency: 1, TextXAlignment: "Left" }) },
        { component: "progress", name: "Postep", value: 2, max: 5, role: "success", label: "", pos: [0, 0, 0, 78], size: [1, 0, 0, 26] },
      ] },
      { component: "counter", name: "Monety", text: "120", icon: "coin", pos: [0, 16, 0, 358], size: [0, 170, 0, 48] },
      { component: "button", name: "Wroc", text: "Do punktu", icon: "refresh", variant: "secondary", pos: [0, 16, 0, 418], size: [0, 224, 0, 68], px: 24 },
      { component: "counter", name: "Czas", text: "0:42.1", icon: "clock", role: "danger", pos: [0.5, 0, 0, 66], anchor: [0.5, 0], size: [0, 220, 0, 52] },
    ],
  },
  Sklep: {
    name: "Sklep", theme: "candy", design: true, modal: true,
    tree: [
      dimNode,
      { cls: "Frame", name: "Okno", pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0, 900, 0, 480], bg: "surface", corner: 22, stroke: { role: "stroke", mul: 1.2 }, shadow: true, children: [
        { cls: "Frame", name: "Naglowek", size: [1, 0, 0, 84], bg: "primary", corner: 22, children: [
          { cls: "TextLabel", name: "Tytul", text: "Sklep", fg: "primaryText", pos: [0, 32, 0, 0], size: [0.5, 0, 1, 0], props_json: j({ TextSize: 40, FontRole: "heading", BackgroundTransparency: 1, TextXAlignment: "Left" }) },
          { component: "counter", name: "Saldo", text: "250", icon: "coin", pos: [1, -90, 0.5, 0], anchor: [1, 0.5] },
          { component: "icon-button", name: "Zamknij", icon: "close", variant: "danger", pos: [1, -16, 0.5, 0], anchor: [1, 0.5], props_json: j({ Action: { type: "close" } }) },
        ] },
        { cls: "Frame", name: "Lista", pos: [0, 28, 0, 108], size: [1, -56, 0, 350], list: { dir: "Horizontal", gap: 16, h: "Center" }, children: [
          { component: "shop-card", name: "Miecz", title: "Miecz", price: "120", icon: "sword", message: "+10 obrażeń" },
          { component: "shop-card", name: "Tarcza", title: "Tarcza", price: "90", icon: "shield", message: "+20 obrony" },
          { component: "shop-card", name: "Mikstura", title: "Mikstura", price: "30", icon: "potion", message: "leczy 50" },
        ] },
      ] },
    ],
  },
  Wyniki: {
    name: "Wyniki", theme: "fantasy", design: true, modal: true,
    tree: [
      dimNode,
      { cls: "Frame", name: "Okno", pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0, 620, 0, 470], bg: "surface", corner: 16, stroke: { role: "stroke", mul: 1.5 }, shadow: true, children: [
        { cls: "Frame", name: "Sztandar", pos: [0.5, 0, 0, -26], anchor: [0.5, 0], size: [0, 380, 0, 70], bg: "primary", corner: 10, children: [
          { cls: "TextLabel", name: "Tytul", text: "Koniec rundy", fg: "primaryText", size: [1, 0, 1, 0], props_json: j({ TextSize: 38, FontRole: "heading", BackgroundTransparency: 1 }) },
        ] },
        { cls: "Frame", name: "Tabela", pos: [0.5, 0, 0, 70], anchor: [0.5, 0], size: [1, -80, 0, 230], list: { gap: 8 }, children: [1, 2, 3].map((i) => ({ cls: "Frame", name: "Miejsce" + i, size: [1, 0, 0, 68], bg: "surface2", corner: 12, children: [
          { cls: "ImageLabel", name: "Medal", icon: "trophy", pos: [0, 18, 0.5, 0], anchor: [0, 0.5], size: [0, 38, 0, 38], props_json: j({ BackgroundTransparency: 1, ImageColor3: ["#f2b500", "#b8bcc6", "#c97a3a"][i - 1] }) },
          { cls: "TextLabel", name: "Gracz" + i, text: ["Kasia - 12", "Olek - 9", "Zosia - 7"][i - 1], fg: "text", pos: [0, 76, 0, 0], size: [1, -90, 1, 0], props_json: j({ TextSize: 28, FontRole: "heading", BackgroundTransparency: 1, TextXAlignment: "Left" }) },
        ] })) },
        { cls: "TextLabel", name: "Twoje", text: "Ty: 5 pokonań", fg: "muted", pos: [0.5, 0, 0, 312], anchor: [0.5, 0], size: [1, -80, 0, 34], props_json: j({ TextSize: 24, MinTextPx: 11, BackgroundTransparency: 1 }) },
        { component: "button", name: "Dalej", text: "Dalej", pos: [0.5, 0, 1, -30], anchor: [0.5, 1], size: [0, 280, 0, 72], px: 30 },
      ] },
    ],
  },
  MenuGry: {
    name: "MenuGry", theme: "scifi", design: true, modal: true, open: true,
    tree: [
      dimNode,
      { cls: "Frame", name: "Okno", pos: [0.5, 0, 0.5, 0], anchor: [0.5, 0.5], size: [0, 940, 0, 500], bg: "surface", corner: 8, stroke: { role: "primary", mul: 1.2 }, shadow: true, children: [
        { cls: "Frame", name: "Tytulowa", size: [0, 340, 1, 0], bg: "surface2", children: [
          { cls: "ImageLabel", name: "Ikona", icon: "target", pos: [0.5, 0, 0, 60], anchor: [0.5, 0], size: [0, 90, 0, 90], props_json: j({ BackgroundTransparency: 1, ImageRole: "primary" }) },
          { cls: "TextLabel", name: "Tytul", text: "STACJA ZETA", fg: "text", pos: [0, 16, 0, 180], size: [1, -32, 0, 100], props_json: j({ TextSize: 44, FontRole: "heading", BackgroundTransparency: 1, TextWrapped: true }) },
        ] },
        { cls: "Frame", name: "Prawa", pos: [0, 372, 0, 36], size: [1, -404, 1, -72], list: { gap: 12 }, children: [
          { component: "button", name: "Graj", text: "Graj", icon: "play", pos: [0, 0, 0, 0], size: [1, 0, 0, 84], px: 34 },
          { component: "button", name: "Sklep", text: "Sklep", icon: "cart", variant: "secondary", size: [1, 0, 0, 68], px: 24 },
          { component: "button", name: "Ustawienia", text: "Ustawienia", icon: "gear", variant: "secondary", size: [1, 0, 0, 68], px: 24 },
          { cls: "TextLabel", name: "Rekord", text: "Rekord: 12 450 punktów", fg: "muted", size: [1, 0, 0, 34], props_json: j({ TextSize: 22, BackgroundTransparency: 1, TextXAlignment: "Left" }) },
        ] },
      ] },
    ],
  },
  Ekwipunek: {
    name: "Ekwipunek", theme: "forest", design: true, modal: true,
    tree: [
      dimNode,
      { component: "window", name: "Okno", title: "Plecak", size: [0, 760, 0, 470], children: [
        { component: "tabs", name: "Zakladki", names: ["Narzędzia", "Zasoby"], size: [1, 0, 1, 0], children: [
          { component: "inventory", name: "Narzedzia", size: [1, 0, 1, 0], slots: 12, items: [{ icon: "tools" }, { icon: "sword" }, { icon: "key" }] },
          { component: "inventory", name: "Zasoby", size: [1, 0, 1, 0], slots: 12, items: [{ icon: "gem", count: 12, role: "accent" }, { icon: "drop", count: 4 }] },
        ] },
      ] },
    ],
  },
};

test("asystent: 5 różnych GUI z przepisów skilla zapisuje się bez ostrzeżeń o układzie", async () => {
  const data = sanitizeWorld(emptyWorld());
  let place = MAIN_PLACE;
  const t = tools3d(
    { data, place: () => place, switchPlace: (id) => (place = id), focusPoint: () => ({ x: 0, y: 0, z: 0 }), selection: () => [], showParts: () => {}, lookAt: () => {}, added: () => {}, updated: () => {}, removed: () => {}, refresh: () => {}, changed: () => {} },
    { images: [] },
  );
  const themes = new Set<string>();
  for (const [name, args] of Object.entries(RECIPES)) {
    const r = (await t.run("save_gui", args)) as { saved: string; theme: string; layout_warnings?: string[]; next: string; buttons: string[] };
    assert.equal(r.saved, name);
    themes.add(r.theme);
    // układ: nic nie wychodzi poza ekran, nie nachodzi na siebie ani na pasek gry (rozmiary dotykowe elementów gotowych komponentów to tylko wskazówka)
    const structural = (r.layout_warnings ?? []).filter((w) => /sticks out|overlaps|top 52|wrapped text|is about/.test(w));
    assert.deepEqual(structural, [], `${name}: ${structural.join(" | ")}`);
    assert.match(r.next, /render_gui/);
    const g = data.guis!.find((x) => x.name === name)!;
    assert.equal(g.design, true);
    assert.ok((g.tree?.length ?? 0) > 8, name + " ma za mało elementów");
    const names = (g.tree ?? []).filter((n) => (n.cls === "TextButton" || n.cls === "ImageButton") && !/^Slot\d+$/.test(n.name)).map((n) => n.name);
    assert.equal(new Set(names).size, names.length, name + ": nazwy przycisków muszą być unikalne");
  }
  assert.ok(themes.size >= 5, "każde GUI ma inny motyw dopasowany do nastroju");
  if (process.env.GUI_DUMP) {
    fs.mkdirSync(process.env.GUI_DUMP, { recursive: true });
    fs.writeFileSync(path.join(process.env.GUI_DUMP, "ai-recipes.json"), JSON.stringify({ name: "ai-recipes", guis: data.guis!.map((g) => ({ ...g, open: true })) }));
  }
});

test("skill predator-gui-design i opisy narzędzi wymuszają pętlę render_gui oraz warianty układu", () => {
  const skill = readSkill("predator-gui-design", 0).text;
  for (const must of ["render_gui", "phone AND desktop", "Layout recipes", "HUD by genre", "Shop", "Scoreboard", "Inventory", "Dialog", "Menu", "design: true", "Themes: pick by mood", "centred box"]) assert.ok(skill.includes(must), "skill bez: " + must);
  const save = TOOLS_3D.find((x) => x.name === "save_gui")!.description;
  const render = TOOLS_3D.find((x) => x.name === "render_gui")!.description;
  assert.match(save, /layout recipe/);
  assert.match(save, /design:true/);
  assert.match(render, /MANDATORY after every save_gui/);
  assert.match(render, /phone AND desktop/);
  assert.match(assistantPrompt("3d", "Test", true), /render_gui/);
});
