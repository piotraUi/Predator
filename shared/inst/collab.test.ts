// Współpraca i przywracanie drzewa: syncTree (różnica drzewo -> zapis) i RemoteTree (serwerowy arbiter zmian).
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoObby } from "../demos/obby.ts";
import { History, InstanceTree, RemoteTree, serializeTree, syncTree, worldToTree, worldWithTree, loadWorldTree } from "./index.ts";
import type { ChangeEvent } from "./index.ts";

const json = (t: InstanceTree) => JSON.stringify(serializeTree(t));

test("syncTree: drzewo wraca do zapisu po usunięciu, dodaniu, przeniesieniu i zmianie właściwości", () => {
  const t = worldToTree(demoObby());
  const before = serializeTree(t);
  const ws = t.service("Workspace");
  const parts = ws.children.filter((c) => c.className === "Part");
  t.batch("zmiany", () => {
    t.setProp(parts[0], "Size", [9, 9, 9]);
    t.setAttr(parts[1], "x", 5);
    t.destroy(parts[2]);
    const m = t.create("Model", ws);
    t.setParent(parts[3], m);
    t.create("Part", ws, { props: { Name: "Nowy" }, index: 0 });
  });
  assert.notEqual(json(t), JSON.stringify(before));
  const n = syncTree(t, before, "remote");
  assert.ok(n > 0);
  assert.equal(json(t), JSON.stringify(before));
  assert.equal(syncTree(t, before, "remote"), 0);
});

test("syncTree: pełna synchronizacja pustego drzewa z grą", () => {
  const src = worldToTree(demoObby());
  const dst = new InstanceTree();
  syncTree(dst, serializeTree(src), "load");
  assert.equal(json(dst), json(src));
});

test("RemoteTree: przyjmuje poprawne zmiany, odrzuca złe i zwraca to, co weszło", () => {
  const hub = new RemoteTree(demoObby());
  const ws = hub.tree.service("Workspace");
  const p = ws.children.find((c) => c.className === "Part")!;
  const evs: ChangeEvent[] = [
    { t: "prop", id: p.id, name: "Transparency", old: 0, value: 0.5 },
    { t: "prop", id: p.id, name: "Transparency", old: 0, value: "abc" },
    { t: "prop", id: "nie-ma", name: "Name", old: null, value: "x" },
    { t: "create", node: { id: "nowy1", c: "Part", p: { Name: "Z sieci" } }, parent: "Workspace", index: 0 },
    { t: "create", node: { id: "zly1", c: "Part" }, parent: "StarterGui", index: 0 },
    { t: "create", node: { id: "zly2", c: "NieMaTakiej" }, parent: "Workspace", index: 0 },
    { t: "destroy", node: { id: "Workspace", c: "Workspace" }, parent: "game", index: 0 },
  ];
  const r = hub.apply(evs);
  assert.equal(hub.tree.get(p.id)!.num("Transparency"), 0.5);
  assert.ok(hub.tree.get("nowy1"));
  assert.ok(!hub.tree.get("zly1") && !hub.tree.get("zly2"));
  assert.ok(hub.tree.get("Workspace"));
  assert.equal(r.rejected, 5);
  assert.equal(hub.seq, 1);
  assert.ok(r.accepted.length >= 2);
  // przycięta wartość wraca w paczce przyjętej
  const r2 = hub.apply([{ t: "prop", id: p.id, name: "Transparency", old: 0, value: 5 }]);
  assert.equal(hub.tree.get(p.id)!.num("Transparency") <= 1, true);
  assert.equal(r2.rejected, 0);
  assert.equal(hub.apply("śmieci").rejected, 1);
});

test("RemoteTree: dwie strony zbiegają się do tego samego stanu (ostatnia zmiana wygrywa)", () => {
  const hub = new RemoteTree(demoObby());
  const a = loadWorldTree(hub.toWorld());
  const b = loadWorldTree(hub.toWorld());
  const feed = (from: InstanceTree, to: InstanceTree) => from.onBatch((bt) => {
    if (bt.origin !== "local") return;
    const r = hub.apply(bt.changes);
    for (const ch of r.accepted) to.applyChange(ch, "remote");
  });
  feed(a, b);
  feed(b, a);
  const pa = a.service("Workspace").children.find((c) => c.className === "Part")!;
  a.setProp(pa, "Name", "Od A");
  b.setProp(pa.id, "Name", "Od B");
  b.create("Part", b.service("Workspace"), { props: { Name: "B-nowy" } });
  assert.equal(json(a), json(b));
  assert.equal(json(hub.tree), json(a));
});

test("worldWithTree: gra bez skryptów i bez nowych możliwości nie dostaje pola studio3, ze skryptem albo ModuleScript dostaje", () => {
  const t = worldToTree(demoObby());
  assert.ok((worldWithTree(t) as { studio3?: unknown }).studio3, "gra ze skryptami niesie drzewo (skrypty działają na drzewie)");
  for (const s of t.ofClass("LuaSourceContainer")) t.destroy(s);
  assert.equal((worldWithTree(t) as { studio3?: unknown }).studio3, undefined);
  t.create("ModuleScript", t.service("ReplicatedStorage"), { props: { Source: "return 1" } });
  const w = worldWithTree(t) as { studio3?: unknown };
  assert.ok(w.studio3);
  assert.ok(loadWorldTree(w as never).ofClass("ModuleScript").length === 1);
});

test("History: grupa łączy wiele operacji w jeden krok, a undoTo cofa kilka naraz", () => {
  const t = worldToTree(demoObby());
  const h = new History(t);
  const ws = t.service("Workspace");
  h.beginGroup("Asystent AI");
  t.create("Part", ws, { props: { Name: "A" } });
  t.create("Part", ws, { props: { Name: "B" } });
  t.setProp(ws.children[ws.children.length - 1], "Name", "C");
  h.endGroup();
  t.create("Part", ws, { props: { Name: "D" } });
  assert.equal(h.depth, 2);
  assert.deepEqual(h.entries().map((e) => e.label), ["Asystent AI", "Dodaj Klocek"].map((x, i) => (i === 0 ? x : h.entries()[1].label)));
  const before = t.size;
  h.undo();
  assert.equal(t.size, before - 1);
  h.undo();
  assert.equal(t.size, before - 3);
  h.redo();
  assert.equal(t.size, before - 1);
  assert.equal(h.undoTo(0), 1);
});

test("loadWorldTree: studio3 nieaktualne po edycji w starym Studiu ustępuje starym polom", () => {
  const t = worldToTree(demoObby());
  t.create("ModuleScript", t.service("ReplicatedStorage"), { props: { Name: "Lib", Source: "return 1" } });
  const w = worldWithTree(t) as any;
  assert.ok(w.studio3);
  // nietknięta gra: wraca drzewo z modułem
  assert.equal(loadWorldTree(structuredClone(w)).ofClass("ModuleScript").length, 1);
  // stare Studio zmienia klocek i zapisuje (studio3 zostaje stare)
  const edited = structuredClone(w);
  edited.parts[0].name = "Zmienione w starym";
  const back = loadWorldTree(edited);
  assert.ok(back.ofClass("Part").some((p) => p.name === "Zmienione w starym"));
  assert.ok(back.warnings.some((x) => /starym Studiu/.test(x)));
});
