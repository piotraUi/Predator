// Powłoka Studia 3D v2 bez przeglądarki: szyna zdarzeń, rejestry, skróty, kontekst (zaznaczenie, cofanie, brudny znacznik, usługi).
import { test } from "node:test";
import assert from "node:assert/strict";
import { InstanceTree } from "../../../shared/inst/index.ts";
import { EventBus } from "./bus.ts";
import { createContext } from "./context.ts";
import { registerCoreActions } from "./coreActions.ts";
import { ActionRegistry, PanelRegistry, Settings, ToolRegistry, comboFromEvent, normalizeCombo } from "./registry.ts";
import { MODULES } from "./modules.ts";

test("szyna zdarzeń: on / once / wyrejestrowanie, błąd w jednej obsłudze nie psuje reszty", () => {
  const bus = new EventBus<{ a: { n: number } }>();
  const got: number[] = [];
  const off = bus.on("a", (p) => got.push(p.n));
  bus.once("a", (p) => got.push(p.n * 10));
  const err = console.error;
  console.error = () => {};
  bus.on("a", () => {
    throw new Error("x");
  });
  bus.on("a", (p) => got.push(p.n + 100));
  bus.emit("a", { n: 1 });
  bus.emit("a", { n: 2 });
  console.error = err;
  off();
  bus.emit("a", { n: 3 });
  assert.deepEqual(got, [1, 10, 101, 2, 102, 103]);
});

test("skróty: normalizacja i dopasowanie", () => {
  assert.equal(normalizeCombo("ctrl+shift+z"), "Ctrl+Shift+Z");
  assert.equal(normalizeCombo("Cmd+Z"), "Ctrl+Z");
  assert.equal(comboFromEvent({ key: "z", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }), "Ctrl+Shift+Z");
  assert.equal(comboFromEvent({ key: "Delete", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }), "Delete");
  const r = new ActionRegistry();
  r.register({ id: "x", label: "X", shortcut: "Ctrl+Y,Ctrl+Shift+Z", run() {} });
  assert.equal(r.byShortcut("Ctrl+Shift+Z")?.id, "x");
  assert.equal(r.byShortcut("ctrl+y")?.id, "x");
  assert.throws(() => r.register({ id: "x", label: "X", run() {} }));
});

test("rejestry paneli i narzędzi", () => {
  const p = new PanelRegistry();
  const off = p.register({ id: "a", title: "A", defaultDock: "left", order: 2, create: () => ({ dispose() {} }) });
  p.register({ id: "b", title: "B", defaultDock: "left", order: 1, create: () => ({ dispose() {} }) });
  assert.deepEqual(p.all().map((x) => x.id), ["b", "a"]);
  off();
  assert.equal(p.get("a"), undefined);
  const t = new ToolRegistry();
  const seen: string[] = [];
  t.onChange((id) => seen.push(id));
  t.register({ id: "select", label: "S" });
  t.register({ id: "move", label: "M" });
  t.set("move");
  t.set("move");
  t.set("nie-ma");
  assert.deepEqual(seen, ["move"]);
});

test("ustawienia: zapisują i wołają zdarzenie", () => {
  const store = new Map<string, string>();
  const events: string[] = [];
  const s = new Settings({ emit: (_n, p) => events.push(p.key) }, { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
  assert.equal(s.get("x", 5), 5);
  s.set("x", 7);
  assert.equal(s.get("x", 5), 7);
  assert.equal(store.get("studio3.x"), "7");
  assert.deepEqual(events, ["x"]);
});

test("kontekst: drzewo -> szyna, zaznaczenie, cofanie, dokument, usługi, polecenia podstawowe", async () => {
  const tree = new InstanceTree();
  const { ctx, dispose } = createContext({ root: null as never, tree, docName: "Test", headless: true });
  registerCoreActions(ctx);
  const batches: string[] = [];
  const selections: string[][] = [];
  ctx.bus.on("tree:batch", (b) => batches.push(b.label));
  ctx.bus.on("selection", (s) => selections.push(s.ids));
  assert.equal(ctx.doc.dirty, false);
  const a = tree.create("Part", tree.service("Workspace"), { props: { Name: "A" } });
  assert.equal(ctx.doc.dirty, true);
  ctx.selection.set([a]);
  assert.deepEqual(selections.at(-1), [a.id]);
  await ctx.run("model.group");
  assert.equal(ctx.selection.primary?.className, "Model");
  await ctx.run("edit.undo");
  assert.equal(a.parent?.className, "Workspace");
  await ctx.run("edit.redo");
  assert.equal(a.parent?.className, "Model");
  assert.equal(ctx.selection.size, 0, "cofnięcie usunęło Model, więc zaznaczenie zniknęło");
  ctx.selection.set([a]);
  await ctx.run("edit.delete");
  assert.equal(tree.get(a.id), undefined);
  assert.equal(ctx.selection.size, 0, "usunięcie czyści zaznaczenie");
  // usługi
  assert.equal(ctx.service("viewport"), undefined);
  assert.throws(() => ctx.need("viewport"));
  const off = ctx.provide("scripts", { open() {}, close() {}, check: () => [] });
  assert.ok(ctx.need("scripts"));
  off();
  assert.equal(ctx.service("scripts"), undefined);
  // wyjście
  ctx.output.log("error", "kaput");
  assert.equal(ctx.output.lines.at(-1)?.text, "kaput");
  assert.ok(batches.length >= 3);
  dispose();
});

test("lista modułów: 6 pakietów, każdy z własnym folderem i unikalnym id", () => {
  assert.deepEqual(MODULES.map((m) => m.owner), [2, 3, 4, 5, 6, 7]);
  assert.equal(new Set(MODULES.map((m) => m.id)).size, MODULES.length);
});
