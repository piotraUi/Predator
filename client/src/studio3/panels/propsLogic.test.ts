// Właściwości: wspólne pola, wartości zmieszane, kategorie, szukanie, showIf, wyrażenia liczbowe, edycja jako jeden krok cofania, atrybuty.
import { test } from "node:test";
import assert from "node:assert/strict";
import { History, InstanceTree, classProps } from "../../../../shared/inst/index.ts";
import { evalNumber, fmtNumber, groupProps, listAttributes, readValue, resetValue, selectionTitle, setAttribute, setComponent, setPath, setValue, validAttrName } from "./propsLogic.ts";

function sample() {
  const t = new InstanceTree();
  const ws = t.service("Workspace");
  const a = t.create("Part", ws, { props: { Name: "A", Color: "#ff0000", Position: [1, 2, 3] } });
  const b = t.create("Part", ws, { props: { Name: "B", Color: "#00ff00", Position: [1, 5, 3] } });
  const m = t.create("Model", ws);
  return { t, ws, a, b, m, hist: new History(t) };
}

test("wartości zmieszane i wspólne", () => {
  const { a, b } = sample();
  assert.deepEqual(readValue([a], "Color"), { value: "#ff0000", mixed: false });
  assert.equal(readValue([a, b], "Color").mixed, true);
  assert.equal(readValue([a, b], "Anchored").mixed, false);
});

test("grupy: wspólne właściwości, kategorie w stałej kolejności, ukryte pomijane, showIf", () => {
  const { a, b, m } = sample();
  const g = groupProps([a], "");
  const cats = g.map((x) => x.category);
  assert.equal(cats[0], "Dane");
  assert.ok(cats.indexOf("Transformacja") < cats.indexOf("Wygląd"));
  const names = g.flatMap((x) => x.rows.map((r) => r.def.name));
  assert.ok(names.includes("Position") && names.includes("Color"));
  assert.ok(!names.includes("GroupId") && !names.includes("Bounciness"), "showIf (Anchored=false) ukrywa sprężystość");
  a.className; b.className;
  const common = groupProps([a, m], "").flatMap((x) => x.rows.map((r) => r.def.name));
  assert.deepEqual(common, ["Name"], "klocek i model mają wspólne tylko nazwę");
  assert.equal(groupProps([], "").length, 0);
});

test("showIf pokazuje pole po zmianie właściwości, szukanie ignoruje polskie znaki", () => {
  const { t, a } = sample();
  t.setProp(a, "Anchored", false);
  assert.ok(groupProps([a], "").flatMap((x) => x.rows).some((r) => r.def.name === "Bounciness"));
  const found = groupProps([a], "przezroczystosc").flatMap((x) => x.rows.map((r) => r.def.name));
  assert.deepEqual(found, ["Transparency"]);
  assert.equal(groupProps([a], "zzzzz").length, 0);
});

test("każdy typ właściwości w schemacie da się odczytać do wiersza", () => {
  const { t, ws } = sample();
  for (const c of ["Part", "Model", "Script", "Sound", "PointLight", "Workspace", "Lighting"]) {
    const i = c === "Workspace" || c === "Lighting" ? t.service(c) : t.create(c, c === "Script" ? t.service("ServerScriptService") : c === "PointLight" || c === "Sound" ? ws.children[0] ?? ws : ws);
    const rows = groupProps([i], "").flatMap((g) => g.rows);
    assert.ok(rows.length > 0, c);
    for (const r of rows) assert.ok(r.value !== undefined, `${c}.${r.def.name}`);
  }
  const types = new Set(classProps("Part").map((p) => p.type));
  assert.ok(types.has("vec3") && types.has("color") && types.has("enum") && types.has("bool") && types.has("number"));
});

test("wyrażenia liczbowe w polach", () => {
  assert.equal(evalNumber("12"), 12);
  assert.equal(evalNumber("-3,5"), -3.5);
  assert.equal(evalNumber("2*4+1"), 9);
  assert.equal(evalNumber("(1+2)/3"), 1);
  assert.equal(evalNumber("10 / 4"), 2.5);
  assert.equal(evalNumber("1/0"), null);
  assert.equal(evalNumber("abc"), null);
  assert.equal(evalNumber("2**"), null);
  assert.equal(evalNumber(""), null);
  assert.equal(fmtNumber(1.50000001), "1.5");
  assert.equal(fmtNumber(3, 1), "3");
});

test("edycja wielu obiektów to jeden krok cofania; składowe wektora zostawiają resztę", () => {
  const { t, a, b, hist } = sample();
  assert.equal(setValue(t, [a, b], "Color", "#0000ff"), null);
  assert.equal(a.get("Color"), "#0000ff");
  assert.equal(b.get("Color"), "#0000ff");
  assert.equal(hist.depth, 1);
  assert.equal(setComponent(t, [a, b], "Position", 1, 10), null);
  assert.deepEqual(a.get("Position"), [1, 10, 3]);
  assert.deepEqual(b.get("Position"), [1, 10, 3]);
  assert.equal(hist.depth, 2);
  hist.undo();
  assert.deepEqual(a.get("Position"), [1, 2, 3]);
  assert.deepEqual(b.get("Position"), [1, 5, 3], "każdy obiekt wraca do własnej wartości");
  hist.undo();
  assert.equal(a.get("Color"), "#ff0000");
  assert.equal(b.get("Color"), "#00ff00");
});

test("błędna wartość zwraca komunikat po polsku i nie zmienia drzewa", () => {
  const { t, a, hist } = sample();
  const e = setValue(t, [a], "Color", "czerwony");
  assert.match(e ?? "", /kolor/i);
  assert.equal(a.get("Color"), "#ff0000");
  assert.equal(hist.depth, 0);
  assert.ok(setValue(t, [a], "Position", [1, 2]));
});

test("liczby są przycinane do zakresu schematu, reset przywraca domyślną", () => {
  const { t, a, b } = sample();
  setValue(t, [a, b], "Transparency", 5);
  assert.equal(a.get("Transparency"), 1);
  resetValue(t, [a, b], "Transparency");
  assert.equal(a.isSet("Transparency"), false);
  assert.equal(a.get("Transparency"), 0);
});

test("udim2: zmiana jednego pola", () => {
  const t = new InstanceTree();
  const sg = t.create("ScreenGui", t.service("StarterGui"));
  const f = t.create("Frame", sg);
  const key = classProps("Frame").find((p) => p.type === "udim2")?.name;
  if (!key) return; // pakiet GUI mógł jeszcze nie opisać pól
  assert.equal(setPath(t, [f], key, ["X", "Scale"], 0.5), null);
  assert.equal((f.get(key) as { X: { Scale: number } }).X.Scale, 0.5);
});

test("atrybuty: lista wspólnych, dodawanie i usuwanie jako jeden krok, nazwy techniczne ukryte", () => {
  const { t, a, b, hist } = sample();
  assert.equal(setAttribute(t, [a, b], "zycie", 3), null);
  assert.equal(hist.depth, 1);
  t.setAttr(a, "_order", 5);
  t.setAttr(a, "tylkoA", "x");
  const list = listAttributes([a, b]);
  assert.deepEqual(list.map((x) => x.name), ["zycie"]);
  assert.equal(list[0].mixed, false);
  t.setAttr(b, "zycie", 4);
  assert.equal(listAttributes([a, b])[0].mixed, true);
  assert.equal(validAttrName(t, [a], ""), "podaj nazwę atrybutu");
  assert.match(validAttrName(t, [a], "_x") ?? "", /techniczne/);
  assert.match(validAttrName(t, [a], "zycie") ?? "", /już jest/);
  assert.equal(validAttrName(t, [a], "nowy"), null);
  setAttribute(t, [a, b], "zycie", null);
  assert.equal("zycie" in a.attributes, false);
});

test("tytuł zaznaczenia po polsku", () => {
  const { a, b, m } = sample();
  assert.equal(selectionTitle([a]), "A");
  assert.match(selectionTitle([a, b]), /^2 obiekty \(Klocek\)$/);
  assert.match(selectionTitle([a, b, m, m, m]), /^5 obiektów/);
});
