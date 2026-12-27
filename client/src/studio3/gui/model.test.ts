// Testy logiki edytora GUI (bez DOM): układ, przeciąganie, uchwyty, przyciąganie, tryby Scale / Offset, wstawianie.
import { test } from "node:test";
import assert from "node:assert/strict";
import { InstanceTree } from "../../../../shared/inst/index.ts";
import { layerNodes } from "../../../../shared/inst/guiRuntime.ts";
import { ANCHOR_PRESETS } from "../../../../shared/inst/guiGeom.ts";
import {
  ELEMENT_PRESETS, alignSelected, applyDrag, convertSelected, dragRects, elementAt, insertElement, insertParent, layerGeometry, layerSize, nudge, setAnchor, setPreset, startDrag,
} from "./model.ts";

const SIZE = { w: 1000, h: 500 };

function scene() {
  const t = new InstanceTree();
  const g = t.create("ScreenGui", t.service("StarterGui"), { props: { Name: "HUD" } });
  const panel = t.create("Frame", g, { props: { Name: "Panel", Position: { X: { Scale: 0.5, Offset: 0 }, Y: { Scale: 0.5, Offset: 0 } }, AnchorPoint: [0.5, 0.5], Size: { X: { Scale: 0, Offset: 400 }, Y: { Scale: 0, Offset: 200 } } } });
  const btn = t.create("TextButton", panel, { props: { Name: "OK", Position: { X: { Scale: 0, Offset: 20 }, Y: { Scale: 0, Offset: 30 } }, Size: { X: { Scale: 0.5, Offset: 0 }, Y: { Scale: 0, Offset: 50 } } } });
  const side = t.create("Frame", g, { props: { Name: "Obok", Position: { X: { Scale: 0, Offset: 10 }, Y: { Scale: 0, Offset: 10 } }, Size: { X: { Scale: 0, Offset: 100 }, Y: { Scale: 0, Offset: 100 } } } });
  return { t, g, panel, btn, side };
}

test("układ: prostokąty na ekranie zgadzają się z gry", () => {
  const { t, g, panel, btn } = scene();
  const geo = layerGeometry(t, g, SIZE);
  assert.deepEqual(geo.placed.get(panel.id)!.abs, { x: 300, y: 150, w: 400, h: 200 });
  assert.deepEqual(geo.placed.get(btn.id)!.abs, { x: 320, y: 180, w: 200, h: 50 });
  assert.deepEqual(geo.placed.get(btn.id)!.local, { x: 20, y: 30, w: 200, h: 50 });
  assert.deepEqual(geo.placed.get(btn.id)!.parentSize, { w: 400, h: 200 });
  assert.equal(elementAt(geo, 330, 190)!.id, btn.id);
  assert.equal(elementAt(geo, 310, 160)!.id, panel.id);
  assert.equal(elementAt(geo, 900, 400), undefined);
});

test("przesuwanie: Scale zostaje, zmienia się Offset; przyciąganie do rodzeństwa", () => {
  const { t, g, btn, side } = scene();
  const geo = layerGeometry(t, g, SIZE);
  const s = startDrag(geo, [btn.id], "move", { snap: false, grid: 0 })!;
  const { rects } = dragRects(s, 30, 15);
  t.begin("Przesuń");
  applyDrag(t, s, rects);
  t.end();
  const pos = btn.get("Position") as any;
  assert.equal(pos.X.Scale, 0);
  assert.equal(pos.X.Offset, 50);
  assert.equal(pos.Y.Offset, 45);
  // jeden krok cofania
  assert.equal(t.get(btn.id)!.get("Position") !== undefined, true);
  // przyciąganie do krawędzi sąsiada (lewa krawędź panelu "Obok" ma x=10 w innym rodzicu - tu rodzeństwa nie ma, więc tylko rodzic)
  const geo2 = layerGeometry(t, g, SIZE);
  const s2 = startDrag(geo2, [side.id], "move", { snap: true, grid: 0 })!;
  const r2 = dragRects(s2, -7, -4); // blisko lewego-górnego rogu rodzica
  const rr = r2.rects.get(side.id)!;
  assert.equal(rr.x, 0);
  assert.equal(rr.y, 0);
  assert.ok(r2.guides.length === 2);
  // Alt wyłącza przyciąganie
  const r3 = dragRects(s2, -7, -4, { alt: true });
  assert.equal(r3.rects.get(side.id)!.x, 3);
});

test("uchwyty zmieniają Size i Position; proporcje na Shift", () => {
  const { t, g, side } = scene();
  const geo = layerGeometry(t, g, SIZE);
  const s = startDrag(geo, [side.id], "resize", { handle: "se", snap: false, grid: 0 })!;
  const { rects } = dragRects(s, 50, 20);
  applyDrag(t, s, rects);
  const size = side.get("Size") as any;
  assert.equal(size.X.Offset, 150);
  assert.equal(size.Y.Offset, 120);
  const s2 = startDrag(layerGeometry(t, g, SIZE), [side.id], "resize", { handle: "se", snap: false, grid: 0 })!;
  const r = dragRects(s2, 30, 0, { shift: true }).rects.get(side.id)!;
  assert.ok(Math.abs(r.w / r.h - 150 / 120) < 1e-6);
});

test("piksele <-> procenty rodzica bez ruszania elementu", () => {
  const { t, g, btn } = scene();
  const before = layerGeometry(t, g, SIZE).placed.get(btn.id)!.abs;
  convertSelected(t, g, SIZE, [btn.id], "scale");
  const pos = btn.get("Position") as any, size = btn.get("Size") as any;
  assert.equal(pos.X.Offset, 0);
  assert.ok(Math.abs(pos.X.Scale - 0.05) < 1e-4);
  assert.equal(size.Y.Offset, 0);
  const mid = layerGeometry(t, g, SIZE).placed.get(btn.id)!.abs;
  assert.ok(Math.abs(mid.x - before.x) < 0.5 && Math.abs(mid.h - before.h) < 0.5);
  convertSelected(t, g, SIZE, [btn.id], "offset");
  assert.equal((btn.get("Size") as any).Y.Scale, 0);
  const after = layerGeometry(t, g, SIZE).placed.get(btn.id)!.abs;
  assert.ok(Math.abs(after.w - before.w) < 0.5);
});

test("punkt zaczepienia i zakotwiczenie w rogu", () => {
  const { t, g, side } = scene();
  const before = layerGeometry(t, g, SIZE).placed.get(side.id)!.abs;
  setAnchor(t, g, SIZE, [side.id], [0.5, 0.5]);
  assert.deepEqual(side.get("AnchorPoint"), [0.5, 0.5]);
  assert.deepEqual(layerGeometry(t, g, SIZE).placed.get(side.id)!.abs, before);
  setPreset(t, g, SIZE, [side.id], ANCHOR_PRESETS.find((p) => p.id === "br")!, 16);
  const a = layerGeometry(t, g, SIZE).placed.get(side.id)!.abs;
  assert.deepEqual({ r: a.x + a.w, b: a.y + a.h }, { r: 984, b: 484 });
});

test("klawisze strzałek i wyrównanie to po jednej operacji cofania", () => {
  const { t, g, side, panel } = scene();
  let ops = 0;
  t.onBatch(() => ops++);
  nudge(t, g, SIZE, [side.id], 1, 0);
  assert.equal(ops, 1);
  assert.equal((side.get("Position") as any).X.Offset, 11);
  alignSelected(t, g, SIZE, [side.id, panel.id], "left");
  assert.equal(ops, 2);
  const geo = layerGeometry(t, g, SIZE);
  assert.equal(geo.placed.get(side.id)!.abs.x, geo.placed.get(panel.id)!.abs.x);
});

test("elementy w układzie listy nie dają się przesuwać myszą", () => {
  const t = new InstanceTree();
  const g = t.create("ScreenGui", t.service("StarterGui"));
  const list = t.create("Frame", g, { props: { Size: { X: { Scale: 0, Offset: 200 }, Y: { Scale: 0, Offset: 300 } } } });
  t.create("UIListLayout", list);
  const a = t.create("Frame", list, { props: { Size: { X: { Scale: 1, Offset: 0 }, Y: { Scale: 0, Offset: 40 } } } });
  const b = t.create("Frame", list, { props: { Size: { X: { Scale: 1, Offset: 0 }, Y: { Scale: 0, Offset: 40 } } } });
  const geo = layerGeometry(t, g, SIZE);
  assert.equal(geo.placed.get(a.id)!.layouted, true);
  assert.equal(geo.placed.get(b.id)!.abs.y, 40 + 0);
  assert.equal(startDrag(geo, [a.id], "move", { snap: true, grid: 0 }), undefined);
  assert.ok(startDrag(geo, [a.id], "resize", { handle: "s", snap: true, grid: 0 }));
});

test("wszystkie elementy palety da się wstawić i mają poprawne właściwości", () => {
  const { t, g, panel } = scene();
  for (const p of ELEMENT_PRESETS) {
    const parent = insertParent(t, g, p.cls.startsWith("UI") ? panel : undefined, p.cls);
    const inst = insertElement(t, g, p.cls, parent);
    assert.equal(inst.className, p.cls);
    assert.deepEqual(t.warnings, []);
  }
  assert.ok(layerNodes(g).length > ELEMENT_PRESETS.length);
  // upuszczenie w punkcie: środek elementu trafia w to miejsce
  const f = insertElement(t, g, "Frame", g, { x: 300, y: 120 }, SIZE);
  const r = layerGeometry(t, g, SIZE).placed.get(f.id)!.abs;
  assert.equal(r.x + r.w / 2, 300);
  assert.equal(r.y + r.h / 2, 120);
  assert.notEqual(f.name, "Frame");
});

test("rozmiar płótna: telefon, ekran i ściana klocka", () => {
  const t = new InstanceTree();
  const g = t.create("ScreenGui", t.service("StarterGui"));
  assert.deepEqual(layerSize(t, g, "phone-p"), { w: 390, h: 844 });
  const part = t.create("Part", t.service("Workspace"), { props: { Size: [8, 4, 1] } });
  const s = t.create("SurfaceGui", part, { props: { PixelsPerUnit: 100 } });
  assert.deepEqual(layerSize(t, s, "pc"), { w: 800, h: 400 });
  const b = t.create("BillboardGui", part, { props: { Size: { X: { Scale: 0, Offset: 240 }, Y: { Scale: 0, Offset: 60 } } } });
  assert.deepEqual(layerSize(t, b, "pc"), { w: 240, h: 60 });
});
