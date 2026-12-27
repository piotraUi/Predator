// Testy GUI jako obiektów (pakiet 4): schematy, most właściwości, składniki i szablony, matematyka edytora.
import { test } from "node:test";
import assert from "node:assert/strict";
import { InstanceTree, InstError } from "./instance.ts";
import { canParent, classProps, getClass, isA, propDef } from "./schema.ts";
import { loadTree, serializeTree } from "./serialize.ts";
import { OBJECT_CLASSES, MODIFIER_CLASSES, type GuiNode } from "../guiTree.ts";
import { THEMES } from "../guiThemes.ts";
import { COMPONENTS, buildComponent } from "../guiComponents.ts";
import { GUI_TEMPLATES, guiFromTemplate } from "../guiTemplates.ts";
import { decodeGuiProps, encodeGuiProps, guiNodesOf, guiNodesToJson } from "./guiMap.ts";
import { applyThemeToLayer, createGuiFromTemplate, getGuiProp, insertComponent, layerDef, layerNodes, setGuiProp } from "./guiRuntime.ts";
import {
  ANCHOR_PRESETS, alignRects, applyAnchorPreset, changeAnchor, convertMode, deviceById, DEVICES, propsFromRect, rectOf, resizeRect, snapRect, unionRect,
  type Rect,
} from "./guiGeom.ts";
import { layoutTree } from "../guiTree.ts";
import { treeToWorld, worldToTree } from "./migrate.ts";
import type { WorldData } from "../types.ts";

const fresh = () => new InstanceTree();

test("wszystkie klasy GUI starego formatu mają pełny schemat", () => {
  for (const cls of [...OBJECT_CLASSES, ...MODIFIER_CLASSES]) {
    assert.ok(classProps(cls).length > 0, cls);
    assert.equal(getClass(cls).category, "GUI");
  }
  for (const cls of OBJECT_CLASSES) {
    for (const p of ["Position", "Size", "AnchorPoint", "BackgroundColor3", "ZIndex", "Visible"]) assert.ok(propDef(cls, p), `${cls}.${p}`);
  }
  assert.equal(propDef("Position" in {} ? "Frame" : "Frame", "Position")!.type, "udim2");
  assert.equal(propDef("TextButton", "Text")!.type, "text");
  assert.equal(propDef("ImageLabel", "Image")!.type, "asset");
  assert.equal(propDef("UICorner", "CornerRadius")!.type, "udim");
  assert.equal(propDef("UISizeConstraint", "MinSize")!.type, "vec2");
  // GuiObject i GuiModifier nie są już zwykłym JSON-em: pole ma typ
  assert.notEqual(propDef("TextLabel", "TextSize")!.type, "json");
});

test("zasady rodziców: ScreenGui w StarterGui, SurfaceGui na klocku, UIGradient w UIStroke", () => {
  assert.ok(canParent("StarterGui", "ScreenGui"));
  assert.ok(!canParent("Workspace", "ScreenGui"));
  assert.ok(canParent("Part", "SurfaceGui"));
  assert.ok(canParent("Part", "BillboardGui"));
  assert.ok(canParent("ScreenGui", "Frame"));
  assert.ok(canParent("Frame", "TextButton"));
  assert.ok(canParent("TextButton", "UICorner"));
  assert.ok(canParent("UIStroke", "UIGradient"));
  assert.ok(!canParent("UICorner", "Frame"));
  assert.ok(!canParent("Workspace", "Frame"));
  assert.ok(canParent("Players", "PlayerGui"));
  assert.ok(canParent("PlayerGui", "ScreenGui"));
  assert.ok(isA("ImageButton", "GuiObject"));
});

test("typowane właściwości: kolor, wektor, UDim2 i zakresy są sprawdzane", () => {
  const t = fresh();
  const g = t.create("ScreenGui", t.service("StarterGui"));
  const f = t.create("Frame", g);
  t.setProp(f, "BackgroundColor3", "#FF0000");
  assert.equal(f.get("BackgroundColor3"), "#ff0000");
  assert.throws(() => t.setProp(f, "BackgroundColor3", "czerwony"), InstError);
  t.setProp(f, "AnchorPoint", [0.5, 0.5]);
  assert.deepEqual(f.get("AnchorPoint"), [0.5, 0.5]);
  assert.throws(() => t.setProp(f, "AnchorPoint", [1]), InstError);
  t.setProp(f, "Size", { X: { Scale: 1, Offset: -20 }, Y: { Scale: 0, Offset: 40 } });
  assert.equal(f.num("BackgroundTransparency"), 0);
  t.setProp(f, "BackgroundTransparency", 3);
  assert.equal(f.num("BackgroundTransparency"), 1);
  assert.throws(() => t.setProp(f, "AutomaticSize", "Z"), InstError);
  assert.throws(() => t.create("UICorner", t.service("Workspace")), InstError);
  const l = t.create("TextLabel", f, { props: { Text: "Cześć", TextSize: 30 } });
  assert.equal(l.str("Text"), "Cześć");
});

test("most właściwości: AnchorPoint i inne wartości przechodzą bez strat", () => {
  const props = {
    AnchorPoint: { X: 0.5, Y: 1 }, Position: { X: { Scale: 1, Offset: -16 }, Y: { Scale: 0, Offset: 4 } }, BackgroundColor3: "#3DDC84",
    ZIndex: 2.5, Behavior: "Wymyślone", BackgroundTransparency: 0, Visible: true, Dziwne: { a: [1, 2] }, Value: 0, TextSize: 24,
  };
  const enc = encodeGuiProps("Frame", props);
  assert.deepEqual(enc.p.AnchorPoint, [0.5, 1]);
  assert.equal(enc.p.TextSize, 24);
  // niewyrażalne w typie: wielkość liter koloru, zakres, nieznana opcja
  assert.deepEqual(Object.keys(enc.gx!.raw!).sort(), ["Behavior", "BackgroundColor3", "ZIndex"].sort());
  // jawnie domyślne
  assert.deepEqual([...enc.gx!.set!].sort(), ["BackgroundTransparency", "Value", "Visible"].sort());
  const t = fresh();
  const g = t.create("ScreenGui", t.service("StarterGui"));
  const node = guiNodesToJson([{ id: "x", cls: "Frame", name: "Ramka", props: props as never }], () => ({ id: "x" }))[0];
  const f = t.importNode(node, g);
  assert.deepEqual(decodeGuiProps(f), props);
  assert.equal(f.name, "Ramka");
});

test("składniki i szablony: każdy motyw daje węzły, które wracają z drzewa bez zmian", () => {
  let n = 0;
  const check = (nodes: GuiNode[], label: string) => {
    const t = fresh();
    const g = t.create("ScreenGui", t.service("StarterGui"));
    for (const j of guiNodesToJson(nodes, (id) => ({ id }))) t.importNode(j, g);
    assert.deepEqual(t.warnings, [], label);
    const back = guiNodesOf(g);
    assert.equal(back.length, nodes.length, label);
    const byId = new Map(back.map((b) => [b.id, b]));
    for (const orig0 of nodes) { const orig = JSON.parse(JSON.stringify(orig0)); assert.deepEqual(byId.get(orig.id), orig, `${label} / ${orig.name}`); }
    // po zapisie i odczycie drzewa też
    const again = loadTree(JSON.parse(JSON.stringify(serializeTree(t))));
    assert.deepEqual(serializeTree(again), serializeTree(t));
    n += nodes.length;
  };
  for (const th of THEMES) {
    for (const c of COMPONENTS) check(buildComponent(c.id, th.id, { options: ["a", "b"], names: ["x", "y"], items: [{ icon: "sword" }] }), `${c.id}/${th.id}`);
    for (const tp of GUI_TEMPLATES) check(guiFromTemplate(tp.id, "x", th.id).tree ?? [], `${tp.id}/${th.id}`);
  }
  assert.ok(n > 1000);
});

test("insertComponent i createGuiFromTemplate budują obiekty; layerDef daje to, co czyta gra", () => {
  const t = fresh();
  const id = createGuiFromTemplate(t, "menu", "Menu startowe", "neon");
  const g = t.get(id)!;
  assert.equal(g.name, "Menu startowe");
  assert.equal(g.str("Theme"), "neon");
  assert.ok([...t.descendants(g)].length > 3);
  const ids = insertComponent(t, "button", g, { text: "Kup" });
  assert.equal(ids.length, 1);
  const btn = t.get(ids[0])!;
  assert.equal(btn.className, "TextButton");
  assert.equal(btn.str("Text"), "Kup");
  const def = layerDef(g)!;
  assert.equal(def.theme, "neon");
  assert.ok(def.tree!.some((n) => n.id === btn.id && n.props.Text === "Kup"));
  // gra czyta to samo przez treeToWorld
  const w = treeToWorld(t);
  assert.equal(w.guis!.length, 1);
  assert.equal(w.guis![0].tree!.length, def.tree!.length);
  // jedna operacja cofania na wstawienie składnika
  assert.ok(layerNodes(g).length === def.tree!.length);
});

test("zmiana motywu przestawia kolory ról w jednej operacji", () => {
  const t = fresh();
  const g = t.get(createGuiFromTemplate(t, "window", "Okno", "clean"))!;
  const before = JSON.stringify(layerNodes(g));
  const ops: number[] = [];
  t.onBatch(() => ops.push(1));
  const changed = applyThemeToLayer(t, g, "neon");
  assert.ok(changed > 0);
  assert.equal(ops.length, 1);
  assert.equal(g.str("Theme"), "neon");
  assert.notEqual(JSON.stringify(layerNodes(g)), before);
});

test("setGuiProp / getGuiProp: postać stara, zapis typowany", () => {
  const t = fresh();
  const g = t.create("ScreenGui", t.service("StarterGui"));
  const f = t.create("Frame", g);
  setGuiProp(t, f, "AnchorPoint", { X: 1, Y: 0 });
  assert.deepEqual(f.get("AnchorPoint"), [1, 0]);
  assert.deepEqual(getGuiProp(f, "AnchorPoint"), { X: 1, Y: 0 });
  setGuiProp(t, f, "BackgroundColor3", "#ABCDEF"); // wielkie litery: zostaje jak było
  assert.equal(getGuiProp(f, "BackgroundColor3"), "#ABCDEF");
  setGuiProp(t, f, "BackgroundColor3", "#abcdef");
  assert.equal(f.get("BackgroundColor3"), "#abcdef");
  assert.equal(f.attributes._gx, undefined);
});

test("GUI na klocku: SurfaceGui i BillboardGui wracają jako GuiDef.world", () => {
  const w: WorldData = {
    parts: [{ id: "p1", x: 0, y: 1, z: 0, sx: 4, sy: 3, sz: 0.5, color: "#ffffff" } as never],
    scripts: [], tools: [], characters: [], animations: [], skyColor: "#8ec8ff", gravity: 196.2, pvp: true,
    guis: [
      { id: "s1", name: "Tablica", open: true, elements: [], tree: [{ id: "s1.0", cls: "TextLabel", name: "T", props: { Text: "Hej" } }], world: { type: "surface", part: "p1", face: "Back", ppu: 80 } },
      { id: "b1", name: "Nick", open: true, elements: [], tree: [], world: { type: "billboard", part: "p1", size: { sw: 0, ow: 120, sh: 0, oh: 30 }, up: 2, alwaysOnTop: true } },
    ],
  } as never;
  const t = worldToTree(w);
  const s = t.get("s1")!, b = t.get("b1")!;
  assert.equal(s.className, "SurfaceGui");
  assert.equal(s.parent!.id, "p1");
  assert.equal(s.str("Face"), "back");
  assert.equal(b.className, "BillboardGui");
  assert.equal(b.parent!.id, "p1");
  const back = treeToWorld(t);
  const g1 = back.guis!.find((g) => g.id === "s1")!, g2 = back.guis!.find((g) => g.id === "b1")!;
  assert.deepEqual(g1.world, { type: "surface", part: "p1", face: "Back", ppu: 80 });
  assert.deepEqual(g2.world, { type: "billboard", part: "p1", size: { sw: 0, ow: 120, sh: 0, oh: 30 }, up: 2, alwaysOnTop: true });
  assert.equal(g1.tree![0].props.Text, "Hej");
});

// ---------- geometria edytora ----------

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("rectOf i propsFromRect to odwrotności (skala, piksele i tryb zachowania)", () => {
  const parent = { w: 800, h: 400 };
  const pos = { X: { Scale: 0.5, Offset: 10 }, Y: { Scale: 0, Offset: 20 } };
  const size = { X: { Scale: 0.25, Offset: 0 }, Y: { Scale: 0, Offset: 100 } };
  const r = rectOf(pos, size, [0.5, 0], parent, 1);
  assert.deepEqual(r, { x: 310, y: 20, w: 200, h: 100 });
  const keep = propsFromRect(r, [0.5, 0], parent, 1, "keep", { pos, size });
  assert.deepEqual(keep.Position, pos);
  assert.deepEqual(keep.Size, size);
  const px = propsFromRect(r, [0.5, 0], parent, 1, "offset");
  assert.deepEqual(px.Position, { X: { Scale: 0, Offset: 410 }, Y: { Scale: 0, Offset: 20 } });
  const sc = propsFromRect(r, [0.5, 0], parent, 1, "scale");
  assert.deepEqual(sc.Size, { X: { Scale: 0.25, Offset: 0 }, Y: { Scale: 0.25, Offset: 0 } });
  // ScaleOffsets: k = 2 -> piksele Offset są dwa razy większe na ekranie
  const r2 = rectOf({ X: { Scale: 0, Offset: 10 }, Y: { Scale: 0, Offset: 10 } }, { X: { Scale: 0, Offset: 50 }, Y: { Scale: 0, Offset: 50 } }, [0, 0], parent, 2);
  assert.deepEqual(r2, { x: 20, y: 20, w: 100, h: 100 });
  const back = propsFromRect(r2, [0, 0], parent, 2, "offset");
  assert.deepEqual(back.Size.X, { Scale: 0, Offset: 50 });
});

test("rectOf zgadza się z układem gry (layoutTree)", () => {
  const nodes: GuiNode[] = [{ id: "a", cls: "Frame", name: "a", props: { Position: { X: { Scale: 0.5, Offset: 0 }, Y: { Scale: 1, Offset: -10 } }, Size: { X: { Scale: 0.3, Offset: 20 }, Y: { Scale: 0, Offset: 60 } }, AnchorPoint: { X: 0.5, Y: 1 } } }];
  const [box] = layoutTree(nodes, 1000, 500, { k: 1 });
  const r = rectOf(nodes[0].props.Position as never, nodes[0].props.Size as never, [0.5, 1], { w: 1000, h: 500 }, 1);
  near(box.x, r.x); near(box.y, r.y); near(box.w, r.w); near(box.h, r.h);
});

test("zmiana punktu zaczepienia i trybu nie przesuwa elementu", () => {
  const parent = { w: 1000, h: 600 };
  const pos = { X: { Scale: 0, Offset: 100 }, Y: { Scale: 0, Offset: 50 } };
  const size = { X: { Scale: 0, Offset: 200 }, Y: { Scale: 0, Offset: 80 } };
  const before = rectOf(pos, size, [0, 0], parent, 1);
  const a = changeAnchor(pos, size, [0, 0], [0.5, 0.5], parent, 1);
  assert.deepEqual(rectOf(a.Position, size, a.AnchorPoint, parent, 1), before);
  const m = convertMode(pos, size, [0, 0], parent, 1, "scale");
  const after = rectOf(m.Position, m.Size, [0, 0], parent, 1);
  near(after.x, before.x, 0.2); near(after.w, before.w, 0.2);
});

test("zakotwiczenia: róg, środek i rozciągnięcie", () => {
  const parent = { w: 800, h: 400 };
  const br = applyAnchorPreset(ANCHOR_PRESETS.find((p) => p.id === "br")!, { X: { Scale: 0, Offset: 100 }, Y: { Scale: 0, Offset: 40 } }, parent, 1, 16);
  assert.deepEqual(br.Position, { X: { Scale: 1, Offset: -16 }, Y: { Scale: 1, Offset: -16 } });
  assert.deepEqual(br.AnchorPoint, [1, 1]);
  const fill = applyAnchorPreset(ANCHOR_PRESETS.find((p) => p.id === "sxy")!, undefined, parent, 1, 10);
  const r = rectOf(fill.Position, fill.Size, fill.AnchorPoint, parent, 1);
  assert.deepEqual(r, { x: 10, y: 10, w: 780, h: 380 });
});

test("uchwyty: rozmiar, proporcje, od środka i minimum", () => {
  const r: Rect = { x: 100, y: 100, w: 200, h: 100 };
  assert.deepEqual(resizeRect(r, "se", 20, 10), { x: 100, y: 100, w: 220, h: 110 });
  assert.deepEqual(resizeRect(r, "nw", 20, 10), { x: 120, y: 110, w: 180, h: 90 });
  assert.deepEqual(resizeRect(r, "e", 50, 99), { x: 100, y: 100, w: 250, h: 100 });
  const keep = resizeRect(r, "se", 40, 0, { aspect: 2 });
  near(keep.w / keep.h, 2);
  const c = resizeRect(r, "e", 20, 0, { center: true });
  assert.deepEqual(c, { x: 80, y: 100, w: 240, h: 100 });
  const tiny = resizeRect(r, "w", 500, 0, { min: 8 });
  assert.equal(tiny.w, 8);
  near(tiny.x + tiny.w, 300);
});

test("przyciąganie: do rodzeństwa, środka rodzica i siatki, z prowadnicami", () => {
  const parent = { w: 800, h: 600 };
  const sib: Rect[] = [{ x: 300, y: 50, w: 100, h: 100 }];
  const r: Rect = { x: 297, y: 200, w: 60, h: 40 };
  const s = snapRect(r, sib, parent, { threshold: 6 });
  assert.equal(s.dx, 3); // lewa krawędź do 300
  assert.ok(s.guides.some((g) => g.axis === "x" && g.at === 300));
  const far = snapRect({ x: 500, y: 300, w: 50, h: 50 }, sib, parent, { threshold: 4 });
  assert.equal(far.dx, 0);
  // środek rodzica
  const mid = snapRect({ x: 372, y: 100, w: 60, h: 40 }, [], parent, { threshold: 5 });
  assert.equal(mid.dx, -2);
  assert.ok(mid.guides.some((g) => g.kind === "parent"));
  // siatka
  const grid = snapRect({ x: 11, y: 27, w: 50, h: 50 }, [], parent, { threshold: 8, grid: 10 });
  assert.equal(grid.dx, -1);
  assert.equal(grid.dy, -2);
  // przy zmianie rozmiaru tylko ruszane krawędzie
  const edge = snapRect({ x: 100, y: 100, w: 197, h: 50 }, sib, parent, { threshold: 5, edgesX: ["r"], edgesY: [] });
  assert.equal(edge.dx, 3);
  assert.equal(edge.dy, 0);
});

test("wyrównanie i rozkładanie zaznaczonych", () => {
  const rs: Rect[] = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 50, y: 20, w: 20, h: 10 }, { x: 200, y: 5, w: 10, h: 30 }];
  assert.deepEqual(alignRects(rs, "left").map((r) => r.x), [0, 0, 0]);
  assert.deepEqual(alignRects(rs, "right").map((r) => r.x), [200, 190, 200]);
  assert.deepEqual(alignRects(rs, "hcenter").map((r) => r.x), [100, 95, 100]);
  const d = alignRects(rs, "hdistribute");
  assert.equal(d[1].x - (d[0].x + d[0].w), d[2].x - (d[1].x + d[1].w));
  assert.deepEqual(unionRect(rs), { x: 0, y: 0, w: 210, h: 35 });
});

test("urządzenia: telefony mają bezpieczne marginesy, PC nie", () => {
  assert.equal(DEVICES.length >= 6, true);
  assert.equal(deviceById("phone-p").safe.top > 0, true);
  assert.equal(deviceById("phone-l").safe.left > 0, true);
  assert.equal(deviceById("pc").safe.left, 0);
  assert.equal(deviceById("nie-ma").id, "pc");
});
