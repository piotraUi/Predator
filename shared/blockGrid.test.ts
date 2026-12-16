// Teren z bloków (kopalnia): ten sam teren z ziarna, promień trafia w pierwszy blok, uderzenia
// kruszą i niszczą bloki, niezniszczalna ramka, stan dla nowego gracza i fizyka plecaka odrzutowego.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AIR, BlockGrid, HP_UNIT, sanitizeGrid } from "./blockGrid.ts";
import { kopalniaGrid } from "./demos/kopalnia.ts";
import { newBody, newJetpack, NO_INPUT, SolidWorld, stepJetpack } from "./physics2d.ts";
import { DEFAULT_PHYSICS_2D } from "./world2d.ts";
import type { BlockGrid2D } from "./types2d.ts";

const small = (): BlockGrid2D => ({
  x: 0, y: 0, cols: 40, rows: 40, cell: 8, seed: 5, caves: 0, hills: 0, border: 9,
  mats: [
    { id: 1, name: "Ziemia", color: "#7a5230", hp: 1 },
    { id: 2, name: "Kamień", color: "#5f6670", hp: 4 },
    { id: 9, name: "Ramka", color: "#111111", hp: 0 },
  ],
  layers: [{ from: 0, mat: 1 }, { from: 20, mat: 2 }],
  ores: [],
  stamps: [{ c: 0, r: 0, w: 40, h: 5, mat: 0 }],
});

test("teren: z tego samego ziarna zawsze taki sam, inne ziarno = inny", () => {
  const a = new BlockGrid(kopalniaGrid());
  const b = new BlockGrid(kopalniaGrid());
  assert.deepEqual(a.mat, b.mat);
  const c = new BlockGrid({ ...kopalniaGrid(), seed: 7 });
  assert.notDeepEqual(a.mat, c.mat);
  // są jaskinie, rudy w każdej strefie, ramka i płyta pod bazą
  let air = 0;
  const ores = new Set<number>();
  for (let i = 0; i < a.mat.length; i++) {
    if (a.mat[i] === AIR) air++;
    if (a.matDef(a.mat[i])?.value) ores.add(a.mat[i]);
  }
  assert.ok(air / a.mat.length > 0.05 && air / a.mat.length < 0.3, "jaskinie: " + air / a.mat.length);
  assert.equal(ores.size, 10, "wszystkie rudy występują");
  assert.ok(a.unbreakable(a.at(0, 100)) && a.unbreakable(a.at(150, a.rows - 1)), "ramka");
  assert.equal(a.at(150, 0), 30, "płyta pod bazą");
});

test("teren: promień trafia w pierwszy blok i nie przechodzi przez ściany", () => {
  const g = new BlockGrid(small());
  // z powietrza prosto w dół: pierwszy blok w wierszu 5 (y = 40)
  const hit = g.raycast(100, 10, 0, 1, 200)!;
  assert.equal(hit.r, 5);
  assert.ok(Math.abs(hit.y - 40) < 1e-6);
  // za krótki zasięg = nic
  assert.equal(g.raycast(100, 10, 0, 1, 20), null);
  // po skosie też trafia w pierwszy blok (nie przeskakuje)
  const d = g.raycast(20, 20, Math.SQRT1_2, Math.SQRT1_2, 500)!;
  assert.equal(d.r, 5);
});

test("teren: uderzenie kruszy i niszczy bloki, ramki nie da się zniszczyć", () => {
  const g = new BlockGrid(small());
  const changes = g.damageCircle(100, 44, 12, 1);
  assert.ok(changes.length > 0);
  assert.ok(changes.some((c) => c.hp === 0), "ziemia (wytrzymałość 1) znika od mocy 1 w środku");
  for (const c of changes) if (c.hp === 0) assert.equal(g.mat[c.i], AIR);
  // kamień: moc 1 tylko kruszy (4 * HP_UNIT)
  const stone = g.damageCircle(100, 22 * 8, 4, 1);
  assert.ok(stone.every((c) => c.hp > 0 && c.hp < 4 * HP_UNIT));
  // ramka (wytrzymałość 0) nie znika nawet od ogromnej mocy
  const before = g.mat[g.index(0, 30)];
  g.damageCircle(4, 30 * 8 + 4, 20, 1000);
  assert.equal(g.mat[g.index(0, 30)], before);
});

test("teren: nowy gracz dostaje dokładnie ten sam stan (zniszczone + nadkruszone)", () => {
  const g = new BlockGrid(kopalniaGrid());
  g.damageCircle(1600, 100, 30, 50);
  g.damageCircle(1700, 400, 20, 2);
  g.damageCircle(900, 2000, 6, 1);
  const snap = g.snapshot();
  // tunele są ciągłe, więc stan jest krótki
  assert.ok(snap.runs.length < 400, "odcinki: " + snap.runs.length);
  const json = JSON.stringify(snap);
  assert.ok(json.length < 20_000);
  const h = new BlockGrid(kopalniaGrid());
  h.applySnapshot(JSON.parse(json));
  assert.deepEqual(h.mat, g.mat);
  assert.deepEqual(h.hp, g.hp);
  // śmieci z sieci nie psują terenu
  h.applySnapshot({ runs: [-5, 3, "x", 2], dmg: [1e9, 5] });
  assert.deepEqual(h.mat, g.mat);
});

test("teren: sprawdzanie danych odrzuca złe wartości i pilnuje rozmiaru", () => {
  assert.equal(sanitizeGrid({ mats: [] }), undefined);
  const g = sanitizeGrid({ ...small(), cols: 5000, rows: 99999, cell: 1000, caves: 7, mats: [...small().mats, { id: 1, name: "duplikat", color: "zły", hp: 1 }] })!;
  assert.ok(g.cols * g.rows <= 600_000);
  assert.equal(g.cell, 64);
  assert.equal(g.caves, 1);
  assert.equal(g.mats.length, 3);
});

test("plecak odrzutowy: lot w górę zużywa paliwo, na ziemi wraca, bloki są ścianami, stopień jednego bloku", () => {
  const grid = new BlockGrid(small());
  const world = new SolidWorld();
  world.terrain = grid;
  const p = { ...DEFAULT_PHYSICS_2D, gravity: 620, maxSpeed: 120, acceleration: 900, deceleration: 1100, maxFallSpeed: 420 };
  const jet = newJetpack(2, 1250, 170);
  // postać 8x20 stoi na ziemi (wiersz 5 = y 40)
  const b = newBody({ x: 100, y: 19, w: 8, h: 20 });
  for (let i = 0; i < 30; i++) stepJetpack(world, b, NO_INPUT, 1 / 60, p, jet);
  assert.ok(b.onFloor);
  assert.ok(Math.abs(b.box.y + b.box.h - 40) < 0.01, "stoi na bloku: " + (b.box.y + b.box.h));
  // lot w górę
  for (let i = 0; i < 30; i++) stepJetpack(world, b, { ...NO_INPUT, jump: true }, 1 / 60, p, jet);
  assert.ok(b.box.y < 10, "poleciał w górę: " + b.box.y);
  assert.ok(jet.fuel < 2 && jet.fuel > 1, "paliwo: " + jet.fuel);
  // bez paliwa spada i ląduje, paliwo wraca
  jet.fuel = 0;
  for (let i = 0; i < 120; i++) stepJetpack(world, b, NO_INPUT, 1 / 60, p, jet);
  assert.ok(b.onFloor && jet.fuel > 1.5, "wylądował i zatankował: " + jet.fuel);
  // stopień wysokości jednego bloku: postać wchodzi na niego idąc w prawo
  grid.mat[grid.index(16, 4)] = 1;
  const x0 = b.box.x;
  for (let i = 0; i < 60; i++) stepJetpack(world, b, { ...NO_INPUT, right: true }, 1 / 60, p, jet, 120, 8);
  assert.ok(b.box.x > 136, "przeszedł przez stopień: " + (b.box.x - x0));
  // ściana dwóch bloków blokuje
  const wc = Math.ceil((b.box.x + b.box.w) / 8) + 3;
  for (const r of [2, 3, 4]) grid.mat[grid.index(wc, r)] = 1;
  for (let i = 0; i < 120; i++) stepJetpack(world, b, { ...NO_INPUT, right: true }, 1 / 60, p, jet, 120, 8);
  assert.ok(b.box.x + b.box.w <= wc * 8 + 0.01 && b.box.x + b.box.w > wc * 8 - 1, "ściana zatrzymuje: " + (b.box.x + b.box.w));
});
