// Zaawansowane GUI: układ jak w Robloxie, walidacja i dostęp ze skryptów.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundCss, layoutTree, sanitizeTree, type GuiNode } from "./guiTree.ts";
import { guiTemplate } from "./gui.ts";
import { emptyWorld, sanitizeWorld } from "./world.ts";
import { run } from "./sim/simHarness.ts";

const ud = (xs: number, xo: number, ys: number, yo: number) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
const d = (Scale: number, Offset: number) => ({ Scale, Offset });
const node = (id: string, cls: string, props: GuiNode["props"] = {}, parent?: string): GuiNode => ({ id, cls, name: id, props, ...(parent ? { parent } : {}) });
const box = (b: { x: number; y: number; w: number; h: number }) => [b.x, b.y, b.w, b.h];

test("UDim2, AnchorPoint i UIPadding", () => {
  const [a] = layoutTree([
    node("a", "Frame", { AnchorPoint: { X: 0.5, Y: 0.5 }, Position: ud(0.5, 0, 0.5, 10), Size: ud(0.5, 20, 0, 100) }),
    node("p", "UIPadding", { PaddingLeft: d(0, 10), PaddingTop: d(0.1, 0) }, "a"),
    node("b", "Frame", { Size: ud(1, 0, 0.5, 0) }, "a"),
  ], 1000, 600);
  assert.deepEqual(box(a), [240, 260, 520, 100]);
  assert.deepEqual(box(a.children[0]), [10, 10, 510, 45]);
});

test("UIListLayout: kolejność, odstęp, wyrównanie i ukryte elementy", () => {
  const [a] = layoutTree([
    node("a", "Frame", { Size: ud(0, 200, 0, 300) }),
    node("l", "UIListLayout", { Padding: d(0, 5), HorizontalAlignment: "Center", VerticalAlignment: "Bottom", SortOrder: "LayoutOrder" }, "a"),
    node("drugi", "Frame", { Size: ud(0, 100, 0, 40), LayoutOrder: 2 }, "a"),
    node("ukryty", "Frame", { Size: ud(0, 100, 0, 40), Visible: false }, "a"),
    node("pierwszy", "Frame", { Size: ud(0, 50, 0, 20), LayoutOrder: 1 }, "a"),
  ], 800, 600);
  const by = Object.fromEntries(a.children.map((c) => [c.node.id, c]));
  assert.deepEqual(box(by.pierwszy), [75, 235, 50, 20]);
  assert.deepEqual(box(by.drugi), [50, 260, 100, 40]);
});

test("UIGridLayout, UIPageLayout i ScrollingFrame z AutomaticCanvasSize", () => {
  const nodes = [
    node("s", "ScrollingFrame", { Size: ud(0, 220, 0, 100), CanvasSize: ud(0, 0, 0, 0), AutomaticCanvasSize: "Y" }),
    node("g", "UIGridLayout", { CellSize: ud(0, 100, 0, 80), CellPadding: ud(0, 10, 0, 10) }, "s"),
    ...[1, 2, 3, 4, 5].map((i) => node("i" + i, "Frame", {}, "s")),
  ];
  const [s] = layoutTree(nodes, 800, 600);
  assert.deepEqual(box(s.children[2]), [0, 90, 100, 80]);
  assert.deepEqual(s.canvas, [220, 260]);
  const [p] = layoutTree([
    node("p", "Frame", { Size: ud(0, 100, 0, 100) }),
    node("l", "UIPageLayout", { CurrentPage: 1 }, "p"),
    node("a", "Frame", { Size: ud(1, 0, 1, 0) }, "p"),
    node("b", "Frame", { Size: ud(1, 0, 1, 0) }, "p"),
  ], 800, 600);
  assert.deepEqual(p.children.map((c) => c.x), [-100, 0]);
});

test("ograniczenia: proporcje, rozmiar, UIScale, UICorner i AutomaticSize", () => {
  const [a, b] = layoutTree([
    node("a", "Frame", { Size: ud(1, 0, 1, 0), AnchorPoint: { X: 1, Y: 0 }, Position: ud(1, 0, 0, 0) }),
    node("r", "UIAspectRatioConstraint", { AspectRatio: 2 }, "a"),
    node("m", "UISizeConstraint", { MaxSize: { X: 400, Y: 400 } }, "a"),
    node("s", "UIScale", { Scale: 1.5 }, "a"),
    node("c", "UICorner", { CornerRadius: d(0.5, 0) }, "a"),
    node("b", "Frame", { Size: ud(0, 100, 0, 0), AutomaticSize: "Y" }),
    node("x", "Frame", { Position: ud(0, 0, 0, 30), Size: ud(0, 10, 0, 25) }, "b"),
  ], 1000, 600);
  assert.deepEqual(box(a), [600, 0, 400, 400]);
  assert.equal(a.scale, 1.5);
  assert.equal(a.originX, 400);
  assert.equal(a.corner, 200);
  assert.equal(b.h, 55);
});

test("gradient mnoży kolor tła", () => {
  const g = node("g", "UIGradient", { Color: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#000000" }] });
  assert.equal(backgroundCss("#ff0000", 0.5, g), "linear-gradient(90deg, rgba(255,0,0,0.5) 0%, rgba(0,0,0,0.5) 100%)");
});

test("walidacja drzewa: złe klasy, powtórzone id i pętle odpadają", () => {
  const t = sanitizeTree([
    { id: "a", cls: "Frame", name: "A", parent: "b", props: {} },
    { id: "b", cls: "Frame", name: "B", parent: "a", props: { Image: 5 } },
    { id: "b", cls: "Frame", name: "C", props: {} },
    { id: "z", cls: "Script", name: "Z", props: {} },
  ])!;
  assert.deepEqual(t.map((n) => [n.id, n.parent]), [["a", undefined], ["b", "a"]]);
});

test("skrypt widzi zagnieżdżone elementy drzewa, zmienia je i dostaje kliknięcia i wpisany tekst", () => {
  const g = guiTemplate("advanced", "Sklep");
  g.tree!.push({ id: "pole", cls: "TextBox", name: "Kod", parent: g.tree![0].id, props: {} });
  const data = sanitizeWorld({
    ...emptyWorld(),
    guis: [g],
    scripts: [{
      id: "s", name: "s", type: "lua", enabled: true,
      source: `local gui = StarterGui.Sklep
local b = gui.Okno.Przycisk
b.Activated:Connect(function(p) b.Text = "Kupione" b.BackgroundColor3 = Color3.fromRGB(1,2,3) say("klik " .. #gui.Okno:GetChildren()) end)
gui:FindFirstChild("Kod", true).FocusLost:Connect(function(p, text) say("kod " .. text) end)`,
    }],
  });
  const r = run(data);
  r.join("a");
  r.advance(0.1);
  const tree = data.guis![0].tree!;
  const button = tree.find((n) => n.name === "Przycisk")!;
  r.sim.handle("a", "gui", { g: data.guis![0].id, e: button.id });
  r.sim.handle("a", "gui", { g: data.guis![0].id, e: "pole", t: "abc" });
  r.advance(0.1);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.said.slice(-2), ["klik 3", "kod abc"]);
  const msg = r.sent.filter((m) => m.type === "gui").at(-1)!.msg as { props: Record<string, Record<string, unknown>> };
  assert.equal(msg.props[data.guis![0].id + "/" + button.id].Text, "Kupione");
  assert.equal(msg.props[data.guis![0].id + "/" + button.id].BackgroundColor3, "#010203");
  r.done();
});
