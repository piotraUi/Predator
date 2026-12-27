// Testy logiki edytora skryptów (bez DOM): kolorowanie, składnia, autouzupełnianie, Wyjście, zakładki.
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree } from "../../../../shared/inst/index.ts";
import { tokenize, highlightHtml } from "./highlight.ts";
import { checkSource } from "./check.ts";
import { completeAt, resolveType } from "./complete.ts";
import { countByLevel, filterLines, lineTarget, ALL_LEVELS } from "./outputModel.ts";
import { ScriptTabs, indentAfterEnter, lineOf, lineStart, toggleComment } from "./editorModel.ts";
import type { OutputLine } from "../context.ts";

const kinds = (s: string) => tokenize(s).filter((t) => t.kind !== "space").map((t) => t.kind + ":" + s.slice(t.from, t.to));

test("kolorowanie: słowa kluczowe, napisy, liczby, komentarze, długie napisy", () => {
  assert.deepEqual(kinds('local x = 12 -- hej\nprint("a\\"b", [[dl\nugi]])'), ["keyword:local", "ident:x", "op:=", "number:12", "comment:-- hej", "builtin:print", "op:(", 'string:"a\\"b"', "op:,", "string:[[dl\nugi]]", "op:)"]);
  assert.deepEqual(kinds("--[[a\nb]] x"), ["comment:--[[a\nb]]", "ident:x"]);
  assert.equal(highlightHtml("a<b"), "a&lt;b\n");
  assert.ok(highlightHtml("if x then end").includes('<span class="lx-keyword">if</span>'));
  // tokeny pokrywają cały tekst bez dziur
  const src = "local t = {1, 2.5e3, 0xFF}\nfor i=1,#t do t[i] = 'x' end -- koniec";
  assert.equal(tokenize(src).map((t) => src.slice(t.from, t.to)).join(""), src);
});

test("składnia: błąd z numerem linii, Luau przechodzi", () => {
  assert.deepEqual(checkSource("print(1)"), []);
  assert.deepEqual(checkSource("   "), []);
  const p = checkSource("local x = 1\nif x then\nprint(")[0];
  assert.equal(p.line, 3);
  assert.deepEqual(checkSource("local x: number = 5\nlocal function f(a: string): number return 1 end"), []);
});

function sampleTree() {
  const tree = new InstanceTree();
  const ws = tree.service("Workspace");
  const model = tree.create("Model", ws, { props: { Name: "Dom" } });
  tree.create("Part", model, { props: { Name: "Drzwi" } });
  const sc = tree.create("Script", ws, { props: { Name: "Glowny" } });
  tree.create("ModuleScript", tree.service("ReplicatedStorage"), { props: { Name: "Narzedzia" } });
  return { tree, model, sc };
}
const labels = (src: string, tree?: InstanceTree, scriptId?: string) => {
  const r = completeAt(src, src.length, { tree, scriptId });
  return r.items.map((i) => i.label);
};

test("autouzupełnianie: globalne, metody po dwukropku, właściwości po kropce", () => {
  const { tree, sc } = sampleTree();
  assert.ok(labels("loc", tree).includes("local"));
  assert.ok(labels("Inst", tree).includes("Instance"));
  const ws = labels("workspace:", tree);
  assert.ok(ws.includes("FindFirstChild") && ws.includes("Raycast"), ws.slice(0, 5).join());
  assert.ok(!ws.includes("Name"), "po dwukropku tylko metody");
  const dot = labels("workspace.", tree);
  assert.ok(dot.includes("Dom") && dot.includes("Gravity"), "dzieci z drzewa i właściwości");
  assert.ok(labels("script.", tree, sc.id).includes("Parent"));
});

test("autouzupełnianie: typy zmiennych (Instance.new, GetService, FindFirstChild, ścieżki)", () => {
  const { tree } = sampleTree();
  const part = labels('local p = Instance.new("Part")\np.', tree);
  assert.ok(part.includes("Anchored") && part.includes("Touched"), part.slice(0, 8).join());
  const door = labels('local d = workspace.Dom.Drzwi\nd.', tree);
  assert.ok(door.includes("Size") && door.includes("Position"));
  const found = labels('local d = workspace:FindFirstChild("Dom")\nd.', tree);
  assert.ok(found.includes("Drzwi"), "znaleziony Model ma dzieci z drzewa");
  assert.equal(resolveType('game:GetService("Workspace")', new Map(), { tree })?.cls, "Workspace");
  assert.ok(labels('local rs = game:GetService("ReplicatedStorage")\nrs.', tree).includes("Narzedzia"));
  // nieznane wyrażenie = brak podpowiedzi, bez wyjątku
  assert.deepEqual(labels("nieznana.", tree), []);
});

test("autouzupełnianie: w napisach (klasy, usługi, nazwy obiektów, moduły), Enum", () => {
  const { tree } = sampleTree();
  assert.ok(labels('Instance.new("Pa', tree).includes("Part"));
  assert.ok(labels('game:GetService("Work', tree).includes("Workspace"));
  assert.ok(labels('workspace:FindFirstChild("Dri', tree).includes("Drzwi"), "rozmyte dopasowanie");
  assert.ok(labels('require(game.ReplicatedStorage:WaitForChild("Na', tree).includes("Narzedzia"));
  assert.ok(labels("Enum.", tree).length > 3);
  assert.ok(labels("Enum.EasingStyle.", tree).includes("Quad"));
  const r = completeAt('x = Instance.new("Pa', 20, { tree });
  assert.equal(r.from, 18, "zamiana tylko wpisanego słowa wewnątrz cudzysłowu");
});

test("Wyjście: filtr poziomów i tekstu, liczniki, skok do skryptu po błędzie Lua", () => {
  const { tree, sc } = sampleTree();
  const L = (level: OutputLine["level"], text: string, extra: Partial<OutputLine> = {}): OutputLine => ({ level, text, time: 0, ...extra });
  const lines = [L("info", "Start"), L("script", "witaj"), L("warn", "uwaga"), L("error", "Glowny:7: zepsute"), L("error", "inny błąd", { source: sc.id, line: 3 })];
  assert.deepEqual(countByLevel(lines), { info: 1, script: 1, warn: 1, error: 2 });
  assert.equal(filterLines(lines, { levels: new Set(ALL_LEVELS), text: "" }).length, 5);
  assert.equal(filterLines(lines, { levels: new Set(["error"]), text: "" }).length, 2);
  assert.equal(filterLines(lines, { levels: new Set(ALL_LEVELS), text: "WITAJ" }).length, 1);
  assert.deepEqual(lineTarget(tree, lines[3]), { id: sc.id, line: 7 });
  assert.deepEqual(lineTarget(tree, lines[4]), { id: sc.id, line: 3 });
  assert.equal(lineTarget(tree, lines[0]), null);
});

test("zakładki: otwieranie tylko skryptów, zamykanie przesuwa aktywną, czyszczenie usuniętych, zapis stanu", () => {
  const { tree, model, sc } = sampleTree();
  const mod = tree.ofClass("ModuleScript")[0];
  const tabs = new ScriptTabs(tree);
  let fired = 0;
  tabs.onChange(() => fired++);
  assert.equal(tabs.openScript(model.id), false, "Model to nie skrypt");
  assert.equal(tabs.openScript(sc.id, 4), true);
  assert.equal(tabs.pendingLine, 4);
  tabs.openScript(mod.id);
  tabs.openScript(sc.id);
  assert.deepEqual(tabs.open, [sc.id, mod.id]);
  assert.equal(tabs.active, sc.id);
  const saved = tabs.save();
  tabs.close(sc.id);
  assert.equal(tabs.active, mod.id);
  tree.destroy(mod);
  tabs.prune();
  assert.equal(tabs.active, null);
  assert.ok(fired >= 4);
  const t2 = new ScriptTabs(tree);
  t2.restore(saved);
  assert.deepEqual(t2.open, [sc.id], "usunięty skrypt nie wraca");
});

test("edycja: linie, wcięcie po Enter, komentowanie", () => {
  const s = "a\nbb\nccc";
  assert.equal(lineStart(s, 2), 2);
  assert.equal(lineStart(s, 99), s.length);
  assert.equal(lineOf(s, 5), 3);
  assert.equal(indentAfterEnter("  if x then", 11), "    ");
  assert.equal(indentAfterEnter("  x = 1", 7), "  ");
  assert.equal(indentAfterEnter("function f()", 12), "  ");
  const c = toggleComment("a\nb", 0, 3);
  assert.equal(c.text, "-- a\n-- b");
  assert.equal(toggleComment(c.text, 0, c.text.length).text, "a\nb");
});

test("pasek poleceń: linia Lua działa na drzewie, wynik wyrażenia trafia do Wyjścia, błąd jest zgłoszony", async () => {
  (globalThis as unknown as { window: unknown }).window = globalThis;
  const { StudioConsole } = await import("./console.ts");
  const { tree } = sampleTree();
  const out: string[] = [];
  const c = new StudioConsole(tree, (lv, t) => out.push(lv + ":" + t));
  try {
    assert.equal(c.run('Instance.new("Part").Parent = workspace'), true, out.join("|"));
    assert.equal(tree.service("Workspace").children.filter((x) => x.className === "Part").length, 1);
    assert.equal(c.run("#workspace:GetChildren()"), true);
    assert.deepEqual(out.at(-1), "script:3");
    assert.equal(c.run("workspace.Nie.Ma.Tego.x = 1"), false);
    assert.ok(out.at(-1)!.startsWith("error:"));
  } finally {
    c.dispose();
  }
});
