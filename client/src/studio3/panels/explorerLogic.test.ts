// Eksplorator: filtr, spłaszczanie drzewa, reguły przeciągania, zaznaczanie zakresu, miejsce dla nowych obiektów.
import { test } from "node:test";
import assert from "node:assert/strict";
import { History, InstanceTree, allClasses } from "../../../../shared/inst/index.ts";
import { applyDrop, defaultParentFor, flatten, indexClasses, insertChoices, parseFilter, planDrop, rangeIds, uniqueSiblingName } from "./explorerLogic.ts";

function sample() {
  const t = new InstanceTree();
  const ws = t.service("Workspace");
  const house = t.create("Model", ws, { props: { Name: "Dom" } });
  const wall = t.create("Part", house, { props: { Name: "Ściana" } });
  const door = t.create("Part", house, { props: { Name: "Drzwi" } });
  const floor = t.create("Part", ws, { props: { Name: "Podłoga" } });
  const script = t.create("Script", t.service("ServerScriptService"), { props: { Name: "Start" } });
  indexClasses(allClasses().map((c) => c.name));
  return { t, ws, house, wall, door, floor, script };
}

test("płaska lista: usługi zwinięte, rozwinięcie pokazuje dzieci z głębokością", () => {
  const { t, ws, house } = sample();
  let rows = flatten(t, { filter: null, expanded: new Set() });
  assert.deepEqual(rows.map((r) => r.inst.id).slice(0, 3), ["Workspace", "Players", "Lighting"]);
  assert.ok(rows.every((r) => r.depth === 0));
  rows = flatten(t, { filter: null, expanded: new Set([ws.id, house.id]) });
  const names = rows.slice(0, 6).map((r) => `${r.depth}:${r.inst.name}`);
  assert.deepEqual(names, ["0:Workspace", "1:Dom", "2:Ściana", "2:Drzwi", "1:Podłoga", "0:Players"]);
  assert.equal(rows[1].hasKids && rows[1].open, true);
});

test("filtr: bez polskich znaków, po klasie, przodkowie pasujących zostają", () => {
  const { t, door } = sample();
  const rows = flatten(t, { filter: parseFilter("sciana"), expanded: new Set() });
  assert.deepEqual(rows.map((r) => r.inst.name), ["Workspace", "Dom", "Ściana"]);
  assert.equal(rows[2].match, true);
  assert.equal(rows[0].match, false);
  const byClass = flatten(t, { filter: parseFilter("class:Script"), expanded: new Set() });
  assert.deepEqual(byClass.map((r) => r.inst.name), ["ServerScriptService", "Start"]);
  const polish = flatten(t, { filter: parseFilter("klasa:klocek drzwi"), expanded: new Set() });
  assert.ok(polish.some((r) => r.inst === door));
  assert.equal(parseFilter("   "), null);
  assert.equal(flatten(t, { filter: parseFilter("nie ma takiego"), expanded: new Set() }).length, 0);
});

test("przeciąganie: reguły rodzica, pętle, usługi, przed/po", () => {
  const { t, ws, house, wall, floor, script } = sample();
  assert.equal(planDrop(t, [floor], house, "inside").ok, true);
  assert.equal(planDrop(t, [house], wall, "inside").ok, false, "model nie wejdzie w swoje dziecko");
  assert.equal(planDrop(t, [house], house, "inside").ok, false);
  assert.equal(planDrop(t, [ws], house, "inside").ok, false, "usługi się nie przenosi");
  assert.equal(planDrop(t, [script], ws, "inside").ok, true, "skrypt może być w Workspace");
  assert.equal(planDrop(t, [floor], t.service("Lighting"), "inside").ok, false, "klocek nie wejdzie do Lighting");
  assert.equal(planDrop(t, [floor], ws, "before").ok, false, "przed usługą nie wolno");
  const p = planDrop(t, [floor], wall, "after");
  assert.ok(p.ok && p.parent === house && p.index === 1);
});

test("przeciąganie: zastosowanie to jeden krok cofania i zachowuje kolejność", () => {
  const { t, house, wall, door, floor } = sample();
  const hist = new History(t);
  const before = t.service("Workspace").children.map((c) => c.id);
  const plan = planDrop(t, [door, wall], floor, "before");
  assert.ok(plan.ok);
  assert.equal(applyDrop(t, [door, wall], plan), 2);
  assert.deepEqual(t.service("Workspace").children.map((c) => c.name), ["Dom", "Ściana", "Drzwi", "Podłoga"], "ściana przed drzwiami jak w drzewie");
  assert.equal(house.children.length, 0);
  assert.equal(hist.depth, 1);
  hist.undo();
  assert.deepEqual(t.service("Workspace").children.map((c) => c.id), before);
  assert.deepEqual(house.children.map((c) => c.name), ["Ściana", "Drzwi"]);
});

test("zakres Shift i wybór rodzica dla nowego obiektu", () => {
  const { t, ws, house, wall, floor } = sample();
  const rows = flatten(t, { filter: null, expanded: new Set([ws.id, house.id]) });
  assert.deepEqual(rangeIds(rows, house.id, floor.id), ["i", ...[]].slice(1).concat(rows.slice(1, 5).map((r) => r.inst.id)));
  assert.deepEqual(rangeIds(rows, floor.id, house.id), rangeIds(rows, house.id, floor.id));
  assert.equal(defaultParentFor(t, "Part", [])?.id, "Workspace");
  assert.equal(defaultParentFor(t, "Part", [wall])?.id, house.id, "wall to liść? nie - klocek przyjmuje dzieci tylko przez Model");
  assert.equal(defaultParentFor(t, "Script", [])?.id, "ServerScriptService");
  assert.equal(defaultParentFor(t, "ScreenGui", [])?.id, "StarterGui");
  assert.equal(defaultParentFor(t, "PointLight", [wall])?.id, wall.id);
  assert.equal(defaultParentFor(t, "Nieistnieje", []), null);
});

test("menu wstawiania i unikalne nazwy", () => {
  const { t, house } = sample();
  const groups = insertChoices("Workspace", allClasses().map((c) => ({ name: c.name, label: c.label, category: c.category })));
  const all = [...groups.values()].flat().map((c) => c.name);
  assert.ok(all.includes("Part") && all.includes("Model") && !all.includes("Workspace") && !all.includes("ScreenGui"));
  assert.equal(uniqueSiblingName(house, "Drzwi"), "Drzwi 2");
  assert.equal(uniqueSiblingName(house, "Okno"), "Okno");
  void t;
});
