// Narzędzia z części (jak Tool z klocków w Roblox Studio): walidacja z limitami, zgodność ze starymi narzędziami, gotowe modele.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ITEM_PRESETS, MAX_TOOL_PARTS, modelParts, TOOL_MODELS, TOOL_PART_LIMIT, TOOL_TEMPLATES, toolIcon, toolParts, toolTipPoint } from "./tools.ts";
import type { ToolModel } from "./types.ts";
import { MAX_TOOL_USES, sanitizeTool, sanitizeWorld } from "./world.ts";

test("Stare narzędzie (sam model) przechodzi walidację bez zmian i bez nowych pól", () => {
  const old = { id: "t1", name: "Miecz", type: "melee", model: "sword", color: "#c9d1d9", damage: 25, range: 7, cooldown: 0.6, heal: 0, boost: 0, starter: true };
  assert.deepEqual(sanitizeTool(old), old);
  assert.deepEqual(sanitizeWorld({ tools: [old] }).tools, [old]);
  // nieznany model / pole z prototypu nie przechodzą
  assert.equal(sanitizeTool({ ...old, model: "constructor" }).model, "sword");
});

test("Części narzędzia: limit liczby, rozmiarów, pozycji, kształtów, przezroczystości i długości nazw", () => {
  const many = Array.from({ length: MAX_TOOL_PARTS + 15 }, (_, i) => ({ shape: "box", x: i, y: 0, z: 0, sx: 1, sy: 1, sz: 1, color: "#ff0000" }));
  const t = sanitizeTool({ name: "X", parts: many });
  assert.equal(t.parts!.length, MAX_TOOL_PARTS);
  assert.ok(t.parts!.every((p) => Math.abs(p.x) <= TOOL_PART_LIMIT));
  const [p] = sanitizeTool({
    parts: [{ name: "a".repeat(200), shape: "truss", x: 1e9, y: -1e9, z: NaN, sx: 0, sy: 1e6, sz: -5, rx: 9999, ry: 45, color: "red", material: "lava", transparency: 1, evil: "<script>" }],
  }).parts!;
  assert.equal(p.name!.length, 30);
  assert.equal(p.shape, "box");
  assert.deepEqual([p.x, p.y, p.z], [TOOL_PART_LIMIT, -TOOL_PART_LIMIT, 0]);
  assert.deepEqual([p.sx, p.sy, p.sz], [0.02, TOOL_PART_LIMIT, 0.02]);
  assert.equal(p.rx, 360);
  assert.equal(p.ry, 45);
  assert.equal(p.rz, undefined, "zerowe obroty nie są zapisywane");
  assert.equal(p.color, "#a3a2a5");
  assert.equal(p.material, "plastic");
  assert.equal(p.transparency, 0.95, "część nie może być całkiem niewidoczna");
  assert.ok(!("evil" in p));
  assert.equal(sanitizeTool({ parts: "nie lista" }).parts, undefined);
  assert.equal(sanitizeTool({ parts: [] }).parts, undefined, "pusta lista = gotowy model");
});

test("Ruch, zużywanie, koniec lufy i ikona narzędzia", () => {
  const t = sanitizeTool({ name: "Cola", anim: "drink", uses: 3.4, tip: [0, 99, "x"], icon: "🥤<b>" });
  assert.equal(t.anim, "drink");
  assert.equal(t.uses, 3);
  assert.deepEqual(t.tip, [0, TOOL_PART_LIMIT, 0]);
  assert.equal(t.icon, "🥤b");
  assert.equal(sanitizeTool({ anim: "taniec" }).anim, undefined);
  assert.equal(sanitizeTool({ anim: "auto" }).anim, undefined, "auto = brak pola");
  assert.equal(sanitizeTool({ uses: 0 }).uses, undefined, "0 = bez limitu");
  assert.equal(sanitizeTool({ uses: -4 }).uses, undefined);
  assert.equal(sanitizeTool({ uses: 1e9 }).uses, MAX_TOOL_USES);
  assert.equal(sanitizeTool({ tip: [1, 2] }).tip, undefined);
  assert.equal(sanitizeTool({ icon: "\u0000\u0007" }).icon, undefined);
  assert.equal(toolIcon({ model: "sword" }), TOOL_MODELS.sword.icon);
  assert.equal(toolIcon({ model: "sword", icon: "🍔" }), "🍔");
});

test("Gotowe modele rozkładają się na części (te same kształty, które rysuje silnik), z uchwytem i końcem lufy", () => {
  for (const m of Object.keys(TOOL_MODELS) as ToolModel[]) {
    const { parts, tip } = modelParts(m, "#123456");
    assert.ok(parts.length >= 2, m);
    assert.equal(parts[0].name, "Handle", m + ": pierwsza część to uchwyt");
    assert.ok(tip.every(Number.isFinite));
    // rozłożony model przechodzi walidację bez strat
    const clean = sanitizeTool({ name: m, model: m, parts, tip });
    assert.deepEqual(clean.parts!.length, parts.length);
    assert.deepEqual(toolTipPoint(clean), tip);
  }
  assert.deepEqual(toolParts({ model: "pistol", color: "#000000" }), modelParts("pistol", "#000000").parts);
});

test("Koniec lufy bez ustawienia: przód (najdalsze -Z) własnego modelu", () => {
  const tip = toolTipPoint({
    model: "sword", color: "#fff",
    parts: [
      { shape: "box", x: 0, y: 0, z: 0, sx: 0.3, sy: 0.6, sz: 0.4, color: "#000000" },
      { shape: "cylinder", x: 0.1, y: 0.4, z: -1, sx: 0.2, sy: 0.2, sz: 1, color: "#000000" },
    ],
  });
  assert.deepEqual(tip, [0.1, 0.1, -1.5]);
});

test("Szablony i gotowe przedmioty z części są poprawne po walidacji", () => {
  for (const tpl of [...TOOL_TEMPLATES, ...ITEM_PRESETS]) {
    const clean = sanitizeTool({ ...tpl, id: "x" });
    // walidacja niczego nie gubi i drugi raz nic nie zmienia
    assert.deepEqual(sanitizeTool(clean), clean, tpl.name);
    assert.deepEqual([clean.name, clean.type, clean.anim, clean.uses, clean.icon, clean.tip, clean.parts?.length], [tpl.name, tpl.type, tpl.anim, tpl.uses, tpl.icon, tpl.tip, tpl.parts?.length], tpl.name);
  }
  for (const it of ITEM_PRESETS) {
    assert.ok(it.parts && it.parts.length <= MAX_TOOL_PARTS && it.uses && it.icon && it.anim, it.name);
    // przedmiot zużywalny ma odnowienie nie krótsze niż jego ruch - inaczej klik w trakcie picia zjadłby kolejny łyk
    assert.ok(it.cooldown >= 1.4, it.name);
  }
});
