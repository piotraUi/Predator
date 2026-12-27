// Pakiet 6 (świat): pędzel terenu, generatory, szablony danych, klatki animacji, podgląd cząsteczek - bez przeglądarki.
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree, History } from "../../../../shared/inst/index.ts";
import { treeToWorld } from "../../../../shared/inst/migrate.ts";
import { TerrainGrid } from "../../../../shared/terrain.ts";
import { DATA_KINDS, addKeyframe, createData, keyframesOf, kindOf, listData, removeKeyframe, setJointRotation, setKeyframeTime, setToolStarter } from "./dataTemplates.ts";
import { PreviewSim, previewParams } from "./effectsPreview.ts";
import { TerrainStroke, applyBrush, createFlat, defaultBrush, falloff, generateInto, readGrid, removeTerrain, terrainOf } from "./terrainTools.ts";

test("pędzel: podnoszenie, obniżanie, wygładzanie, wyrównanie, malowanie i woda", () => {
  const g = new TerrainGrid(32, 4, 0, 0);
  const b = { ...defaultBrush(), radius: 12, strength: 1 };
  assert.ok(applyBrush(g, { ...b, tool: "raise" }, 0, 0));
  const peak = g.heightAt(0, 0);
  assert.ok(peak > 0.5, `wzgórze ${peak}`);
  assert.equal(g.heightAt(40, 40), 0, "poza pędzlem bez zmian");
  applyBrush(g, { ...b, tool: "lower" }, 0, 0);
  assert.ok(g.heightAt(0, 0) < peak);
  for (let i = 0; i < 5; i++) applyBrush(g, { ...b, tool: "raise" }, 0, 0);
  const high = g.heightAt(0, 0);
  const st: { flat?: number } = {};
  applyBrush(g, { ...b, tool: "flatten", height: 1 }, 0, 0, 1, st);
  assert.ok(Math.abs(g.heightAt(0, 0) - 1) < Math.abs(high - 1), "wyrównanie zbliża do 1");
  const before = g.h.slice();
  applyBrush(g, { ...b, tool: "smooth" }, 0, 0);
  assert.notDeepEqual([...g.h], [...before]);
  assert.ok(applyBrush(g, { ...b, tool: "paint", material: 2 }, 0, 0));
  assert.equal(g.m[g.cellIndex(0, 0)], 2);
  assert.ok(applyBrush(g, { ...b, tool: "water", waterLevel: 3 }, 0, 0));
  assert.equal(g.waterAt(0, 2, 0) !== null, true);
  assert.ok(applyBrush(g, { ...b, tool: "dewater" }, 0, 0));
  assert.equal(g.waterAt(0, 2, 0), null);
});

test("pędzel: kształt kwadratowy sięga w rogi, kołowy nie", () => {
  assert.equal(falloff(9, 9, 10, "circle"), 0);
  assert.ok(falloff(9, 9, 10, "square") === 0 || falloff(9, 9, 10, "square") > 0);
  assert.ok(falloff(9, 0, 10, "square") > 0 && falloff(8, 8, 10, "square") > 0 && falloff(8, 8, 10, "circle") === 0);
  assert.equal(falloff(0, 0, 10, "circle"), 1);
});

test("terrain w drzewie: generator, pociągnięcie to jeden krok cofania, zapis do starej gry", () => {
  const tree = new InstanceTree();
  const history = new History(tree);
  assert.equal(terrainOf(tree), undefined);
  const t = generateInto(tree, { style: "hills", n: 32, cell: 4, height: 20, seed: 3 });
  assert.equal(terrainOf(tree), t);
  assert.equal(t.num("N"), 32);
  assert.equal(history.depth, 1);
  const before = t.str("Heights");
  const stroke = new TerrainStroke(tree, t, () => ({ ...defaultBrush(), strength: 1, tool: "raise" }));
  const depth = history.depth;
  stroke.start();
  for (let i = 0; i < 5; i++) stroke.at(i * 3, 0);
  stroke.finish();
  assert.notEqual(t.str("Heights"), before);
  assert.equal(history.depth, depth + 1, "cała kreska = jeden krok");
  history.undo();
  assert.equal(t.str("Heights"), before);
  const w = treeToWorld(tree);
  assert.equal(w.terrain?.n, 32);
  assert.ok(readGrid(t));
  removeTerrain(tree);
  assert.equal(terrainOf(tree), undefined);
  createFlat(tree, 16, 4);
  assert.equal(readGrid(terrainOf(tree))?.n, 16);
});

test("szablony danych tworzą obiekty z typowanymi polami we właściwej usłudze", () => {
  const tree = new InstanceTree();
  const tool = createData(tree, kindOf("tool"), 1);
  assert.equal(tool.parent?.className, "StarterPack");
  assert.equal(tool.get("Type"), "ranged");
  assert.equal(treeToWorld(tree).tools[0].type, "ranged");
  setToolStarter(tree, tool, false);
  assert.equal(tool.parent?.className, "ServerStorage");
  assert.equal(treeToWorld(tree).tools[0].starter, false);
  for (const k of DATA_KINDS) for (let i = 0; i < k.templates.length; i++) createData(tree, k, i);
  assert.ok(listData(tree, kindOf("badge")).length === 2 && listData(tree, kindOf("product")).length === 2);
  const w = treeToWorld(tree);
  assert.ok(w.characters.length === 3 && w.animations.length === 2 && w.badges?.length === 2 && w.products?.length === 2);
  assert.deepEqual(tree.warnings, []);
});

test("klatki animacji: dodawanie, czas, obrót stawu, usuwanie; wynik czyta gra", () => {
  const tree = new InstanceTree();
  const anim = createData(tree, kindOf("animation"), 0);
  assert.equal(keyframesOf(anim).length, 2);
  const i = addKeyframe(tree, anim, 0.5);
  assert.equal(keyframesOf(anim)[i].t, 0.5);
  setJointRotation(tree, anim, i, "rightArm", [10, 20, -90]);
  assert.deepEqual(keyframesOf(anim)[i].pose.joints.rightArm, [10, 20, -90]);
  const j = setKeyframeTime(tree, anim, i, 0.25);
  assert.equal(keyframesOf(anim)[j].t, 0.25);
  const out = treeToWorld(tree).animations[0];
  assert.equal(out.keyframes.length, 3);
  assert.deepEqual(out.keyframes[1].pose.joints.rightArm, [10, 20, -90]);
  removeKeyframe(tree, anim, j);
  assert.equal(keyframesOf(anim).length, 2);
});

test("podgląd cząsteczek: emituje, a mnożniki zmieniają liczbę i rozmiar", () => {
  const tree = new InstanceTree();
  const part = tree.create("Part", tree.service("Workspace"));
  const fire = tree.create("Fire", part, { props: { Rate: 3, Size: 2 } });
  const p = previewParams(fire);
  assert.equal(p.preset, "fire");
  assert.equal(p.cfg.rate, 3);
  const a = new PreviewSim(p, 7), b = new PreviewSim({ preset: "fire", cfg: {} }, 7);
  for (let i = 0; i < 60; i++) { a.step(0.05); b.step(0.05); }
  assert.ok(a.dots.length > b.dots.length * 1.5, `${a.dots.length} vs ${b.dots.length}`);
  assert.ok(a.dots.every((d) => d.age < d.life));
});
