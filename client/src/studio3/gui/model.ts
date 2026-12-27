// Logika edytora GUI bez DOM (testowana w model.test.ts): układ elementów warstwy na ekranie, wstawianie elementów,
// przesuwanie i zmiana rozmiaru przez Position / Size, przyciąganie, wyrównanie.
import { InstError, type Instance, type InstanceTree } from "../../../../shared/inst/index.ts";
import { layoutTree, type Box } from "../../../../shared/guiTree.ts";
import { themeById } from "../../../../shared/guiThemes.ts";
import type { UDim2 } from "../../../../shared/inst/value.ts";
import { layerNodes, layerOf, isGuiObject, isGuiModifier, themeOfLayer } from "../../../../shared/inst/guiRuntime.ts";
import {
  alignRects, applyAnchorPreset, changeAnchor, convertMode, designScale, deviceById, propsFromRect, rectOf, resizeRect, snapRect,
  type AlignKind, type AnchorPreset, type DimMode, type Guide, type Handle, type Rect, type Size2,
} from "../../../../shared/inst/guiGeom.ts";

export interface Placed {
  id: string;
  inst: Instance;
  /** prostokąt na ekranie (do rysowania uchwytów) */
  abs: Rect;
  /** prostokąt w układzie zawartości rodzica (po odjęciu UIPadding) - w tych jednostkach liczymy Position i Size */
  local: Rect;
  /** rozmiar zawartości rodzica (podstawa dla Scale) */
  parentSize: Size2;
  parentId: string;
  /** rodzic ustawia element sam (UIListLayout, UIGridLayout...) - nie przesuwamy go myszą */
  layouted: boolean;
  box: Box;
}

export interface LayerGeometry {
  size: Size2;
  k: number;
  placed: Map<string, Placed>;
  /** kolejność rysowania: od spodu do wierzchu (jak w DOM) */
  order: string[];
}

const LAYOUTS = ["UIListLayout", "UIGridLayout", "UIPageLayout", "UITableLayout"];

/** rozmiar płótna warstwy: ekran urządzenia albo ściana klocka / tabliczka */
export function layerSize(tree: InstanceTree, layer: Instance, deviceId: string): Size2 {
  const host = layer.parent && layer.parent.isA("BasePart") ? layer.parent : undefined;
  if (host && layer.className === "BillboardGui") {
    const s = layer.get("Size") as unknown as UDim2;
    return { w: Math.max(40, s.X.Offset || s.X.Scale * 200), h: Math.max(20, s.Y.Offset || s.Y.Scale * 50) };
  }
  if (host && layer.className === "SurfaceGui") {
    const [sx, sy, sz] = host.vec3("Size");
    const face = layer.str("Face", "front");
    const ppu = layer.num("PixelsPerUnit", 50);
    const [a, b] = face === "left" || face === "right" ? [sz, sy] : face === "top" || face === "bottom" ? [sx, sz] : [sx, sy];
    return { w: Math.max(40, Math.min(2000, Math.round(a * ppu))), h: Math.max(40, Math.min(2000, Math.round(b * ppu))) };
  }
  void tree;
  const d = deviceById(deviceId);
  return { w: d.w, h: d.h };
}

/** współczynnik pikseli Offset (ScaleOffsets = piksele rosną z ekranem) */
export const layerK = (layer: Instance, size: Size2) => (layer.bool("ScaleOffsets") && !(layer.parent && layer.parent.isA("BasePart")) ? designScale(size.w, size.h) : 1);

const dimPx = (d: { Scale?: number; Offset?: number } | undefined, base: number, k: number) => (d?.Scale ?? 0) * base + (d?.Offset ?? 0) * k;

/** układ wszystkich elementów warstwy; ten sam, którego używa gra (layoutTree) */
export function layerGeometry(tree: InstanceTree, layer: Instance, size: Size2): LayerGeometry {
  const k = layerK(layer, size);
  const boxes = layoutTree(layerNodes(layer), size.w, size.h, { k });
  const placed = new Map<string, Placed>();
  const order: string[] = [];
  const walk = (list: Box[], ox: number, oy: number, parent: Instance, parentSize: Size2, layouted: boolean, pad: { l: number; t: number }) => {
    for (const b of list) {
      const inst = tree.get(b.node.id);
      if (!inst) continue;
      const mod = (cls: string) => b.mods[cls];
      const pp = mod("UIPadding");
      const pl = dimPx(pp?.props.PaddingLeft as never, b.w, k), pr = dimPx(pp?.props.PaddingRight as never, b.w, k);
      const pt = dimPx(pp?.props.PaddingTop as never, b.h, k), pb = dimPx(pp?.props.PaddingBottom as never, b.h, k);
      const abs: Rect = { x: ox + b.x, y: oy + b.y, w: b.w, h: b.h };
      placed.set(inst.id, { id: inst.id, inst, abs, local: { x: b.x - pad.l, y: b.y - pad.t, w: b.w, h: b.h }, parentSize, parentId: parent.id, layouted, box: b });
      order.push(inst.id);
      const kidsLayout = LAYOUTS.some((c) => mod(c));
      walk(b.children, abs.x, abs.y, inst, { w: Math.max(0, b.w - pl - pr), h: Math.max(0, b.h - pt - pb) }, kidsLayout, { l: pl, t: pt });
    }
  };
  walk(boxes, 0, 0, layer, size, false, { l: 0, t: 0 });
  return { size, k, placed, order };
}

/** najgłębszy element, którego prostokąt zawiera punkt (do upuszczania z palety) */
export function elementAt(geo: LayerGeometry, x: number, y: number, accept: (p: Placed) => boolean = () => true): Placed | undefined {
  for (let i = geo.order.length - 1; i >= 0; i--) {
    const p = geo.placed.get(geo.order[i])!;
    if (!p.box.visible) continue;
    if (x >= p.abs.x && y >= p.abs.y && x <= p.abs.x + p.abs.w && y <= p.abs.y + p.abs.h && accept(p)) return p;
  }
  return undefined;
}

// ---------- zapis położenia ----------

const ud2 = (v: unknown): UDim2 | undefined => (v && typeof v === "object" ? (v as UDim2) : undefined);

/** zapisuje prostokąt (w układzie zawartości rodzica) do Position i Size; zwraca czy coś się zmieniło */
export function writeRect(tree: InstanceTree, p: Placed, r: Rect, mode: DimMode = "keep", geoK = 1): boolean {
  const anchor = (p.inst.get("AnchorPoint") as [number, number]) ?? [0, 0];
  const next = propsFromRect(r, anchor, p.parentSize, geoK, mode, { pos: ud2(p.inst.get("Position")), size: ud2(p.inst.get("Size")) });
  let changed = false;
  if (JSON.stringify(next.Position) !== JSON.stringify(p.inst.get("Position"))) (tree.setProp(p.inst, "Position", next.Position), (changed = true));
  if (JSON.stringify(next.Size) !== JSON.stringify(p.inst.get("Size"))) (tree.setProp(p.inst, "Size", next.Size), (changed = true));
  return changed;
}

export interface DragSession {
  kind: "move" | "resize";
  handle?: Handle;
  items: { id: string; start: Rect }[];
  geo: LayerGeometry;
  snap: boolean;
  grid: number;
  /** próg przyciągania w pikselach ekranu (przeliczany na jednostki rodzica) */
  threshold: number;
  guides: Guide[];
}

/** rozpoczyna przeciąganie: zbiera początkowe prostokąty (bez elementów, które układ ustawia sam) */
export function startDrag(geo: LayerGeometry, ids: readonly string[], kind: "move" | "resize", o: { handle?: Handle; snap: boolean; grid: number; threshold?: number }): DragSession | undefined {
  const items = ids
    .map((id) => geo.placed.get(id))
    .filter((p): p is Placed => !!p && (kind === "resize" || !p.layouted))
    .map((p) => ({ id: p.id, start: { ...p.local } }));
  if (!items.length) return undefined;
  return { kind, handle: o.handle, items, geo, snap: o.snap, grid: o.grid, threshold: o.threshold ?? 6, guides: [] };
}

/** nowe prostokąty po przesunięciu o (dx, dy) w pikselach ekranu (już podzielone przez zoom); zwraca też prowadnice */
export function dragRects(s: DragSession, dx: number, dy: number, o: { shift?: boolean; alt?: boolean } = {}): { rects: Map<string, Rect>; guides: Guide[] } {
  const rects = new Map<string, Rect>();
  const first = s.geo.placed.get(s.items[0].id)!;
  const siblings: Rect[] = [];
  for (const p of s.geo.placed.values()) if (p.parentId === first.parentId && !s.items.some((i) => i.id === p.id) && p.box.visible) siblings.push(p.local);
  let guides: Guide[] = [];
  if (s.kind === "move") {
    let ddx = dx, ddy = dy;
    if (o.shift) Math.abs(dx) > Math.abs(dy) ? (ddy = 0) : (ddx = 0); // ruch tylko w jednej osi
    const u = s.items.map((i) => i.start);
    const box = { x: Math.min(...u.map((r) => r.x)), y: Math.min(...u.map((r) => r.y)), w: 0, h: 0 };
    box.w = Math.max(...u.map((r) => r.x + r.w)) - box.x;
    box.h = Math.max(...u.map((r) => r.y + r.h)) - box.y;
    const moved = { ...box, x: box.x + ddx, y: box.y + ddy };
    if (s.snap && !o.alt) {
      const r = snapRect(moved, siblings, first.parentSize, { threshold: s.threshold, grid: s.grid });
      ddx += r.dx;
      ddy += r.dy;
      guides = r.guides;
    }
    for (const i of s.items) rects.set(i.id, { ...i.start, x: i.start.x + ddx, y: i.start.y + ddy });
  } else {
    const it = s.items[0];
    let r = resizeRect(it.start, s.handle!, dx, dy, { aspect: o.shift ? it.start.w / Math.max(1, it.start.h) : undefined, center: o.alt, min: 4 });
    if (s.snap && !o.alt && !o.shift) {
      const h = s.handle!;
      const edgesX: ("l" | "r")[] = h.includes("w") ? ["l"] : h.includes("e") ? ["r"] : [];
      const edgesY: ("t" | "b")[] = h.includes("n") ? ["t"] : h.includes("s") ? ["b"] : [];
      const sn = snapRect(r, siblings, first.parentSize, { threshold: s.threshold, grid: s.grid, edgesX, edgesY });
      r = resizeRect(it.start, h, dx + sn.dx, dy + sn.dy, { min: 4 });
      guides = sn.guides;
    }
    rects.set(it.id, r);
  }
  for (const [id, r] of rects) rects.set(id, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
  s.guides = guides;
  return { rects, guides };
}

/** zapisuje wynik przeciągania do drzewa (wołać między tree.begin / tree.end) */
export function applyDrag(tree: InstanceTree, s: DragSession, rects: Map<string, Rect>, mode: DimMode = "keep"): void {
  for (const [id, r] of rects) {
    const p = s.geo.placed.get(id);
    if (p) writeRect(tree, p, r, mode, s.geo.k);
  }
}

/** przesuwa zaznaczone o (dx, dy) w pikselach elementu (klawisze strzałek) */
export function nudge(tree: InstanceTree, layer: Instance, size: Size2, ids: readonly string[], dx: number, dy: number): number {
  const geo = layerGeometry(tree, layer, size);
  let n = 0;
  tree.batch("Przesuń", () => {
    for (const id of ids) {
      const p = geo.placed.get(id);
      if (!p || p.layouted) continue;
      if (writeRect(tree, p, { ...p.local, x: p.local.x + dx, y: p.local.y + dy }, "keep", geo.k)) n++;
    }
  });
  return n;
}

/** wyrównanie zaznaczonych (względem siebie) */
export function alignSelected(tree: InstanceTree, layer: Instance, size: Size2, ids: readonly string[], kind: AlignKind): void {
  const geo = layerGeometry(tree, layer, size);
  const items = ids.map((id) => geo.placed.get(id)).filter((p): p is Placed => !!p && !p.layouted);
  if (items.length < 2) return;
  const out = alignRects(items.map((p) => p.local), kind);
  tree.batch("Wyrównaj", () => items.forEach((p, i) => writeRect(tree, p, out[i], "keep", geo.k)));
}

/** zamienia piksele na procenty rodzica albo odwrotnie bez ruszania elementu na ekranie */
export function convertSelected(tree: InstanceTree, layer: Instance, size: Size2, ids: readonly string[], mode: DimMode): void {
  const geo = layerGeometry(tree, layer, size);
  tree.batch(mode === "scale" ? "Piksele na procenty" : "Procenty na piksele", () => {
    for (const id of ids) {
      const p = geo.placed.get(id);
      if (!p) continue;
      const anchor = (p.inst.get("AnchorPoint") as [number, number]) ?? [0, 0];
      const r = convertMode(ud2(p.inst.get("Position")), ud2(p.inst.get("Size")), anchor, p.parentSize, geo.k, mode);
      tree.setProp(p.inst, "Position", r.Position);
      tree.setProp(p.inst, "Size", r.Size);
    }
  });
}

/** zmienia punkt zaczepienia (AnchorPoint), element zostaje na swoim miejscu */
export function setAnchor(tree: InstanceTree, layer: Instance, size: Size2, ids: readonly string[], anchor: [number, number]): void {
  const geo = layerGeometry(tree, layer, size);
  tree.batch("Punkt zaczepienia", () => {
    for (const id of ids) {
      const p = geo.placed.get(id);
      if (!p) continue;
      const from = (p.inst.get("AnchorPoint") as [number, number]) ?? [0, 0];
      const r = changeAnchor(ud2(p.inst.get("Position")), ud2(p.inst.get("Size")), from, anchor, p.parentSize, geo.k);
      tree.setProp(p.inst, "AnchorPoint", r.AnchorPoint);
      tree.setProp(p.inst, "Position", r.Position);
    }
  });
}

/** przyczepia do krawędzi / rogu / środka rodzica albo rozciąga; margines w pikselach */
export function setPreset(tree: InstanceTree, layer: Instance, size: Size2, ids: readonly string[], preset: AnchorPreset, margin: number): void {
  const geo = layerGeometry(tree, layer, size);
  tree.batch("Zakotwicz: " + preset.label, () => {
    for (const id of ids) {
      const p = geo.placed.get(id);
      if (!p) continue;
      const r = applyAnchorPreset(preset, ud2(p.inst.get("Size")), p.parentSize, geo.k, margin);
      tree.setProp(p.inst, "AnchorPoint", r.AnchorPoint);
      tree.setProp(p.inst, "Position", r.Position);
      tree.setProp(p.inst, "Size", r.Size);
    }
  });
}

// ---------- wstawianie elementów ----------

const px = (x: number, y: number): UDim2 => ({ X: { Scale: 0, Offset: x }, Y: { Scale: 0, Offset: y } });
const centre: UDim2 = { X: { Scale: 0.5, Offset: 0 }, Y: { Scale: 0.5, Offset: 0 } };

/** elementy do wstawienia z palety: klasa + opis + gotowe właściwości (kolory z motywu GUI) */
export interface ElementPreset {
  cls: string;
  label: string;
  hint: string;
  group: "Elementy" | "Układ i wygląd";
  props: (theme: ReturnType<typeof themeById>) => Record<string, unknown>;
}

const box = (extra: Record<string, unknown> = {}) => ({ AnchorPoint: [0.5, 0.5], Position: centre, ...extra });
export const ELEMENT_PRESETS: ElementPreset[] = [
  { cls: "Frame", label: "Panel", hint: "Frame - prostokątny panel", group: "Elementy", props: (t) => box({ Size: px(240, 140), BackgroundColor3: t.colors.surface, BgRole: "surface" }) },
  { cls: "TextLabel", label: "Napis", hint: "TextLabel - tekst", group: "Elementy", props: (t) => box({ Size: px(200, 40), Text: "Napis", TextSize: 24, BackgroundTransparency: 1, TextColor3: t.colors.text, TextRole: "text" }) },
  { cls: "TextButton", label: "Przycisk", hint: "TextButton - przycisk z napisem", group: "Elementy", props: (t) => box({ Size: px(180, 52), Text: "Przycisk", TextSize: 22, BackgroundColor3: t.colors.primary, BgRole: "primary", TextColor3: t.colors.primaryText, TextRole: "primaryText" }) },
  { cls: "TextBox", label: "Pole tekstowe", hint: "TextBox - wpisywanie tekstu", group: "Elementy", props: (t) => box({ Size: px(220, 44), Text: "", PlaceholderText: "Wpisz…", TextSize: 20, BackgroundColor3: t.colors.surface2, BgRole: "surface2", TextColor3: t.colors.text, TextRole: "text" }) },
  { cls: "ImageLabel", label: "Obrazek", hint: "ImageLabel - obraz albo ikona", group: "Elementy", props: () => box({ Size: px(64, 64), Image: "icon:star", BackgroundTransparency: 1 }) },
  { cls: "ImageButton", label: "Przycisk-obraz", hint: "ImageButton - klikalny obraz", group: "Elementy", props: (t) => box({ Size: px(64, 64), Image: "icon:gear", BackgroundColor3: t.colors.surface2, BgRole: "surface2", AutoButtonColor: true }) },
  { cls: "ScrollingFrame", label: "Przewijany panel", hint: "ScrollingFrame - lista z przewijaniem", group: "Elementy", props: (t) => box({ Size: px(260, 200), BackgroundColor3: t.colors.surface, BgRole: "surface", CanvasSize: { X: { Scale: 0, Offset: 0 }, Y: { Scale: 0, Offset: 0 } }, AutomaticCanvasSize: "Y" }) },
  { cls: "CanvasGroup", label: "Grupa (CanvasGroup)", hint: "CanvasGroup - grupa z wspólną przezroczystością", group: "Elementy", props: () => box({ Size: px(240, 140), BackgroundTransparency: 1 }) },
  { cls: "ViewportFrame", label: "Okno 3D", hint: "ViewportFrame", group: "Elementy", props: () => box({ Size: px(200, 200) }) },
  { cls: "UICorner", label: "Zaokrąglenie", hint: "UICorner", group: "Układ i wygląd", props: () => ({ CornerRadius: { Scale: 0, Offset: 12 } }) },
  { cls: "UIStroke", label: "Obwódka", hint: "UIStroke", group: "Układ i wygląd", props: (t) => ({ Thickness: 2, Color: t.colors.stroke }) },
  { cls: "UIGradient", label: "Gradient", hint: "UIGradient - mnoży kolor tła", group: "Układ i wygląd", props: () => ({ Color: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#b5b5b5" }], Rotation: 90 }) },
  { cls: "UIShadow", label: "Cień", hint: "UIShadow", group: "Układ i wygląd", props: () => ({ Blur: 18, OffsetY: 6, Transparency: 0.6 }) },
  { cls: "UIPadding", label: "Odstępy", hint: "UIPadding", group: "Układ i wygląd", props: () => ({ PaddingLeft: { Scale: 0, Offset: 8 }, PaddingRight: { Scale: 0, Offset: 8 }, PaddingTop: { Scale: 0, Offset: 8 }, PaddingBottom: { Scale: 0, Offset: 8 } }) },
  { cls: "UIListLayout", label: "Lista", hint: "UIListLayout - dzieci w rzędzie / kolumnie", group: "Układ i wygląd", props: () => ({ Padding: { Scale: 0, Offset: 8 }, HorizontalAlignment: "Center" }) },
  { cls: "UIGridLayout", label: "Siatka", hint: "UIGridLayout", group: "Układ i wygląd", props: () => ({ CellSize: px(72, 72), CellPadding: px(8, 8) }) },
  { cls: "UIAspectRatioConstraint", label: "Proporcje", hint: "UIAspectRatioConstraint", group: "Układ i wygląd", props: () => ({ AspectRatio: 1 }) },
  { cls: "UISizeConstraint", label: "Granice rozmiaru", hint: "UISizeConstraint", group: "Układ i wygląd", props: () => ({ MinSize: [120, 80], MaxSize: [800, 600] }) },
  { cls: "UIScale", label: "Skala", hint: "UIScale", group: "Układ i wygląd", props: () => ({ Scale: 1 }) },
  { cls: "UIState", label: "Stan (najechanie)", hint: "UIState - wygląd po najechaniu", group: "Układ i wygląd", props: () => ({ State: "Hover", Props: { Brightness: 1.12, Scale: 1.03 } }) },
];
export const presetOf = (cls: string) => ELEMENT_PRESETS.find((p) => p.cls === cls);

/** gdzie wstawić nowy element: zaznaczony kontener (element bez dzieci-liści) albo warstwa */
export function insertParent(tree: InstanceTree, layer: Instance, selected: Instance | undefined, cls: string): Instance {
  const isMod = cls.startsWith("UI");
  let at = selected && (selected === layer || tree.isDescendantOf(selected, layer)) ? selected : layer;
  if (!isMod) {
    // zwykły element: do zaznaczonego elementu GUI (kontenera) albo do jego rodzica, gdy zaznaczono modyfikator
    if (isGuiModifier(at)) at = at.parent ?? layer;
  } else if (!isGuiObject(at) && at !== layer) at = at.parent ?? layer;
  return at;
}

/** wstawia element z palety; zwraca nowy obiekt. `at` = środek w pikselach rodzica (upuszczenie z palety) */
export function insertElement(tree: InstanceTree, layer: Instance, cls: string, parent: Instance, at?: { x: number; y: number }, parentSize?: Size2): Instance {
  const preset = presetOf(cls);
  const theme = themeById(themeOfLayer(layer));
  const props = { ...(preset ? preset.props(theme) : {}) } as Record<string, unknown>;
  if (at && parentSize && props.Position && !cls.startsWith("UI")) {
    props.AnchorPoint = [0.5, 0.5];
    props.Position = { X: { Scale: 0, Offset: Math.round(at.x) }, Y: { Scale: 0, Offset: Math.round(at.y) } };
  }
  let inst!: Instance;
  tree.batch("Wstaw " + (preset?.label ?? cls), () => {
    inst = tree.create(cls, parent, { props });
    if (!cls.startsWith("UI")) tree.setName(inst, uniqueName(tree, parent, preset?.label ?? cls));
  });
  return inst;
}

function uniqueName(tree: InstanceTree, parent: Instance, base: string): string {
  const used = new Set(parent.children.map((c) => c.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i++;
  void tree;
  return `${base} ${i}`;
}

export { InstError, layerOf };
