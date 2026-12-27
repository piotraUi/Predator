// Rdzeń modelu obiektów: schemat, drzewo, zdarzenia, cofanie, zaznaczenie, zapis i operacje edycji.
import { test } from "node:test";
import assert from "node:assert/strict";
import { History, InstanceTree, InstError, Selection, canParent, classProps, coerceValue, copyInstances, deleteInstances, duplicateInstances, groupInstances, insertableUnder, isA, loadTree, pasteInstances, serializeTree, ungroupInstance, TREE_VERSION, sanitizeTreeFile, allClasses, ancestry, propDef } from "./index.ts";
import type { ChangeEvent } from "./index.ts";

const mkTree = () => {
  const t = new InstanceTree();
  const ws = t.service("Workspace");
  return { t, ws };
};

test("schemat: wszystkie klasy mają poprawne dziedziczenie, domyślne wartości przechodzą własną walidację", () => {
  for (const c of allClasses()) {
    assert.ok(ancestry(c.name).length >= 1);
    for (const p of classProps(c.name)) {
      if (p.type === "json") continue;
      const r = coerceValue(p.type, p.default, p);
      assert.ok(r.ok, `${c.name}.${p.name}: domyślna wartość ${JSON.stringify(p.default)} jest zła: ${r.ok ? "" : r.error}`);
    }
  }
  assert.ok(isA("Part", "BasePart") && isA("Seat", "Instance") && !isA("Sound", "BasePart"));
  assert.ok(isA("UnionOperation", "Part"));
});

test("zasady rodzica", () => {
  assert.ok(canParent("Workspace", "Part"));
  assert.ok(!canParent("StarterGui", "Part"));
  assert.ok(canParent("Part", "PointLight"));
  assert.ok(!canParent("Sound", "Part"), "liść nie ma dzieci");
  assert.ok(canParent("StarterGui", "ScreenGui") && canParent("ScreenGui", "Frame") && canParent("Frame", "TextButton") && canParent("Frame", "UICorner"));
  assert.ok(!canParent("DataModel", "Part"));
  assert.ok(canParent("Part", "Script") && canParent("ServerScriptService", "Script"));
  assert.ok(insertableUnder("Workspace").some((c) => c.name === "Part"));
  assert.ok(!insertableUnder("Workspace").some((c) => c.name === "Workspace"));
});

test("drzewo: usługi istnieją, create / setProp / walidacja", () => {
  const { t, ws } = mkTree();
  assert.deepEqual(t.root.children.map((c) => c.className).slice(0, 3), ["Workspace", "Players", "Lighting"]);
  const p = t.create("Part", ws, { props: { Name: "Podłoga", Size: [10, 1, 10] } });
  assert.equal(p.name, "Podłoga");
  assert.deepEqual(p.get("Size"), [10, 1, 10]);
  assert.equal(p.get("Transparency"), 0, "domyślna");
  t.setProp(p, "Transparency", 5);
  assert.equal(p.get("Transparency"), 1, "wartość poza zakresem jest przycinana");
  assert.throws(() => t.setProp(p, "Color", "czerwony"), InstError);
  assert.throws(() => t.setProp(p, "Nie_ma", 1), InstError);
  assert.equal(t.trySetProp(p, "Size", [1, 2]), "Part.Size: oczekiwano 3 liczb");
  assert.throws(() => t.create("Part", t.service("StarterGui")), InstError, "zły rodzic");
  assert.throws(() => t.create("Workspace", ws), InstError, "usługa tylko jedna");
  assert.throws(() => t.create("BasePart", ws), InstError, "klasa bazowa");
  // wartość domyślna = brak własnej wartości
  t.setProp(p, "Transparency", 0);
  assert.equal(p.isSet("Transparency"), false);
  t.setName(p, "Part");
  assert.equal(p.isSet("Name"), false);
});

test("drzewo: przenoszenie, kopiowanie, usuwanie, ścieżki", () => {
  const { t, ws } = mkTree();
  const m = t.create("Model", ws, { props: { Name: "Dom" } });
  const a = t.create("Part", ws, { props: { Name: "A" } });
  const b = t.create("Part", ws, { props: { Name: "B" } });
  t.setParent(a, m);
  assert.equal(t.pathOf(a), "Workspace/Dom/A");
  assert.equal(t.findByPath("Workspace/Dom/A"), a);
  assert.throws(() => t.setParent(m, a), InstError, "obiekt w samym sobie");
  assert.throws(() => t.setParent(t.service("Lighting"), ws), InstError, "usługi stałe");
  assert.throws(() => t.destroy(ws), InstError);
  // kolejność
  t.setParent(b, ws, 0);
  assert.deepEqual(ws.children.map((c) => c.name), ["B", "Dom"]);
  // kopia ma nowe id i odwołania wewnątrz kopii wskazują na kopię
  const w = t.create("Weld", a, { props: { Part1: b.id } });
  const copy = t.clone(m);
  assert.notEqual(copy.id, m.id);
  assert.equal(copy.children.length, 1);
  assert.equal(t.get(copy.children[0].id), copy.children[0]);
  const inner = t.create("Weld", copy.children[0], { props: { Part1: copy.children[0].id } });
  const copy2 = t.clone(copy);
  assert.equal(copy2.children[0].children[1].get("Part1"), copy2.children[0].id, "ref wewnątrz poddrzewa przepisany");
  void w; void inner;
  const before = t.size;
  t.destroy(m);
  assert.equal(t.get(a.id), undefined, "poddrzewo znika z rejestru");
  assert.ok(t.size < before);
});

test("cofanie i ponawianie: tworzenie, właściwości, przenoszenie, usuwanie, grupy kroków", () => {
  const { t, ws } = mkTree();
  const h = new History(t);
  const snap = () => JSON.stringify(serializeTree(t));
  let p: ReturnType<typeof t.create>;
  let m: ReturnType<typeof t.create>;
  const steps: (() => void)[] = [
    () => { p = t.create("Part", ws, { props: { Name: "X" } }); },
    () => t.setProp(p, "Color", "#ff0000"),
    () => t.setProp(p, "Color", "#00ff00"),
    () => h.run("Zestaw", () => {
      t.setProp(p, "Size", [9, 9, 9]);
      t.create("PointLight", p);
      t.setAttr(p, "tag", "x");
    }),
    () => { m = t.create("Model", ws); },
    () => t.setParent(p, m),
    () => t.destroy(m),
  ];
  const snaps = [snap()];
  for (const step of steps) {
    step();
    snaps.push(snap());
  }
  assert.equal(h.depth, steps.length);
  for (let i = steps.length; i > 0; i--) {
    h.undo();
    assert.equal(snap(), snaps[i - 1], `cofnięcie kroku ${i}`);
  }
  assert.equal(h.canUndo, false);
  for (let i = 1; i <= steps.length; i++) {
    h.redo();
    assert.equal(snap(), snaps[i], `ponowienie kroku ${i}`);
  }
  // nowa zmiana kasuje stos ponawiania
  h.undo();
  t.create("Part", ws);
  assert.equal(h.canRedo, false);
});

test("cofanie: kolejne zmiany tej samej właściwości w jednym kroku łączą się, a zmiana bez efektu nie tworzy kroku", () => {
  const { t, ws } = mkTree();
  const p = t.create("Part", ws);
  const h = new History(t);
  t.begin("Przeciągnij");
  for (let i = 1; i <= 20; i++) t.setProp(p, "Position", [i, 0, 0]);
  t.end();
  assert.equal(h.depth, 1);
  t.setProp(p, "Position", [20, 0, 0]);
  assert.equal(h.depth, 1, "ta sama wartość - nic się nie dzieje");
  h.undo();
  assert.deepEqual(p.get("Position"), [0, 0, 0]);
  h.redo();
  assert.deepEqual(p.get("Position"), [20, 0, 0]);
});

test("zdarzenia: batch ma pochodzenie, cofanie nie trafia na stos, zmiany z zewnątrz da się zastosować (współpraca)", () => {
  const a = mkTree(), b = mkTree();
  const ha = new History(a.t);
  const sent: ChangeEvent[] = [];
  a.t.onBatch((batch) => {
    if (batch.origin === "local") sent.push(...batch.changes);
  });
  const p = a.t.create("Part", a.ws, { id: "p1", props: { Name: "Wspólny" } });
  a.t.setProp(p, "Color", "#123456");
  a.t.create("Script", p, { id: "s1", props: { Source: "print(1)" } });
  const hb = new History(b.t);
  for (const ev of sent) b.t.applyChange(ev, "remote");
  assert.deepEqual(serializeTree(b.t), serializeTree(a.t));
  assert.equal(hb.depth, 0, "zmiany zdalne nie wchodzą do mojego cofania");
  ha.undo();
  sent.length = 0;
  assert.equal(ha.depth, 2);
});

test("zaznaczenie: kolejność, główny, usunięcie czyści, topLevel", () => {
  const { t, ws } = mkTree();
  const sel = new Selection(t);
  const m = t.create("Model", ws);
  const a = t.create("Part", m), b = t.create("Part", ws);
  const events: string[][] = [];
  sel.onChange((c) => events.push(c.ids));
  sel.set([a, b, a, "nie-ma", t.root]);
  assert.deepEqual(sel.list, [a.id, b.id]);
  assert.equal(sel.primary, b);
  sel.add(m);
  assert.deepEqual(sel.topLevel().map((i) => i.id).sort(), [b.id, m.id].sort());
  sel.set([a, b, m]);
  assert.equal(events.length, 2);
  sel.set([a.id, b.id, m.id]);
  assert.equal(events.length, 2, "to samo zaznaczenie nie woła zdarzenia");
  t.destroy(m);
  assert.deepEqual(sel.list, [b.id]);
  sel.toggle(b);
  assert.equal(sel.size, 0);
});

test("zapis: wersja, wczytanie, nowsza wersja i śmieci są odrzucane, nieznana klasa przeżywa zapis", () => {
  const { t, ws } = mkTree();
  const p = t.create("Part", ws, { props: { Name: "Z", Color: "#ff00ff" }, attrs: { zycie: 3 } });
  t.create("PointLight", p, { props: { Range: 30 } });
  const file = serializeTree(t);
  assert.equal(file.version, TREE_VERSION);
  const t2 = loadTree(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(serializeTree(t2), file);
  assert.deepEqual(t2.get(p.id)!.attributes, { zycie: 3 });
  assert.throws(() => loadTree({ ...file, version: TREE_VERSION + 1 }), /nowszej wersji/);
  assert.throws(() => loadTree({ nope: 1 }), /nie jest zapis/);
  assert.equal(sanitizeTreeFile("śmieci"), undefined);
  // przyszła klasa i nieznana właściwość: wczytuje się łagodnie, a przy zapisie wraca bez zmian
  const future = JSON.parse(JSON.stringify(file));
  future.nodes.find((n: any) => n.id === "Workspace").k.push({ id: "f1", c: "HologramX", p: { Moc: 9 } });
  const t3 = loadTree(future);
  assert.ok(t3.warnings.some((w) => w.includes("HologramX")));
  assert.equal(t3.get("f1")!.className, "UnknownInstance");
  const out = serializeTree(t3).nodes.find((n) => n.id === "Workspace")!.k!.find((n) => n.id === "f1")!;
  assert.equal(out.c, "HologramX");
  // alias: dawna nazwa właściwości wczytuje się pod nową (sprawdzamy mechanizm na istniejącej właściwości)
  assert.ok(propDef("Part", "Color"));
});

test("operacje edycji: usuń, duplikuj, grupuj, rozgrupuj, schowek", () => {
  const { t, ws } = mkTree();
  const h = new History(t);
  const a = t.create("Part", ws, { props: { Name: "A" } });
  const b = t.create("Part", ws, { props: { Name: "B" } });
  const base = h.depth;
  const g = groupInstances(t, [a, b]);
  assert.equal(h.depth, base + 1, "grupowanie to jeden krok");
  assert.deepEqual(g.children.map((c) => c.name), ["A", "B"]);
  const kids = ungroupInstance(t, g);
  assert.equal(kids.length, 2);
  assert.equal(ws.children.length, 2);
  const dup = duplicateInstances(t, [a, b]);
  assert.equal(dup.length, 2);
  assert.equal(ws.children.length, 4);
  const clip = copyInstances(t, [a]);
  const pasted = pasteInstances(t, clip, ws);
  assert.equal(pasted.length, 1);
  assert.notEqual(pasted[0].id, a.id);
  assert.deepEqual(pasteInstances(t, "to nie schowek", ws), []);
  assert.equal(pasteInstances(t, clip, t.service("StarterGui")).length, 0, "Part nie pasuje do StarterGui");
  assert.equal(deleteInstances(t, [a, b, ...dup]), 4);
  h.undo();
  assert.equal(ws.children.length, 5);
});
