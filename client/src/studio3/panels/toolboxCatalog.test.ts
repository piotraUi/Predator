// Toolbox: każdy stary model, przedmiot i dźwięk da się wstawić jako obiekty; usługa "toolbox" to jeden krok cofania.
import { test } from "node:test";
import assert from "node:assert/strict";
import { InstanceTree, treeToWorld } from "../../../../shared/inst/index.ts";
import { TOOLBOX } from "../../studio/toolbox.ts";
import { createContext } from "../context.ts";
import { classIconIds } from "./iconIds.ts";
import { buildItem, buildModel, findModel, itemCatalog, modelKey, searchModels, SOUND_LIBRARY } from "./toolboxCatalog.ts";
import { createToolboxService } from "./toolbox.ts";

test("katalog zawiera wszystkie modele ze starego Zestawu", () => {
  const keys = new Set(searchModels("").map(modelKey));
  for (const m of TOOLBOX) assert.ok(keys.has(modelKey(m)), modelKey(m));
  assert.ok(keys.size >= 100);
  assert.equal(findModel("Natura/tree")?.name, "Drzewo");
  assert.ok(searchModels("sciana").length > 0, "szukanie bez polskich znaków");
  assert.ok(classIconIds().length > 10);
});

test("każdy model buduje się w obiekty bez ostrzeżeń i wraca do starego formatu", () => {
  for (const m of TOOLBOX) {
    const f = buildModel(m, { x: 10, y: 0, z: 5 }, new Set());
    assert.ok(f.world.length >= 1, m.id);
    const t = new InstanceTree();
    for (const n of f.world) t.paste(n, t.service("Workspace"));
    assert.equal(t.warnings.length, 0, m.id);
    const w = treeToWorld(t);
    assert.ok(w.parts.length >= 1, m.id);
  }
});

test("usługa toolbox: model, przedmiot i dźwięk to po jednym kroku cofania, nazwy unikalne", () => {
  const tree = new InstanceTree();
  const { ctx, dispose } = createContext({ root: null as never, tree, docName: "t", headless: true });
  const svc = createToolboxService(ctx);
  const a = svc.insertModel("Natura/tree");
  const b = svc.insertModel("Natura/tree");
  assert.ok(a.length === 1 && b.length === 1);
  assert.notEqual(tree.get(a[0])!.name, tree.get(b[0])!.name);
  assert.equal(ctx.history.depth, 2);
  ctx.history.undo();
  assert.equal(tree.get(b[0]), undefined);
  const into = svc.insertModelUnder!("Podstawowe/box", tree.service("Workspace").id, [40, 0, 40]);
  const pos = tree.get(into[0])!.vec3("Position");
  assert.ok(pos[0] === 40 && pos[2] === 40 && pos[1] > 0, "stoi w punkcie upuszczenia, nad podłożem");
  const item = itemCatalog()[0];
  assert.ok(buildItem(item.name).length > 0);
  assert.equal(svc.insertItem!(item.name).length, 1);
  assert.equal(tree.service("StarterPack").children.length, 1);
  const s = SOUND_LIBRARY[0];
  assert.equal(svc.insertSound!(s.id).length, 1);
  assert.equal(tree.service("SoundService").children.length, 1);
  assert.deepEqual(svc.insertModel("Nie/ma"), []);
  dispose();
});

test("zachowania: rodzaj klocka albo skrypt jako dziecko", () => {
  const tree = new InstanceTree();
  const { ctx, dispose } = createContext({ root: null as never, tree, docName: "t", headless: true });
  const svc = createToolboxService(ctx);
  const p = tree.create("Part", tree.service("Workspace"), { props: { Name: "Moneta" } });
  assert.equal(svc.applyBehavior!("kill"), 0, "bez zaznaczenia nic");
  ctx.selection.set([p]);
  assert.equal(svc.applyBehavior!("kill"), 1);
  assert.equal(p.get("Kind"), "kill");
  assert.equal(svc.applyBehavior!("coin"), 1);
  assert.equal(p.children.filter((c) => c.isA("Script")).length, 1);
  dispose();
});
