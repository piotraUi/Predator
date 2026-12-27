// Matematyka edytora GUI (czysta, bez DOM): przeliczanie prostokąta na ekranie <-> Position / Size (skala + piksele),
// uchwyty zmiany rozmiaru, przyciąganie z prowadnicami, punkty zaczepienia i ekrany urządzeń z bezpiecznymi strefami.
import type { UDim, UDim2 } from "./value.ts";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Size2 { w: number; h: number }

const round = (v: number, d: number) => {
  const m = 10 ** d;
  const r = Math.round(v * m) / m;
  return Object.is(r, -0) ? 0 : r;
};

// ---------- ekrany urządzeń ----------

export interface DeviceDef {
  id: string;
  label: string;
  w: number;
  h: number;
  /** bezpieczne marginesy (wycięcie, zaokrąglone rogi, pasek systemowy) w pikselach ekranu */
  safe: { top: number; right: number; bottom: number; left: number };
  touch: boolean;
}

export const DEVICES: readonly DeviceDef[] = [
  { id: "pc", label: "Komputer 1280×720", w: 1280, h: 720, safe: { top: 0, right: 0, bottom: 0, left: 0 }, touch: false },
  { id: "pc-hd", label: "Szeroki 1920×1080", w: 1920, h: 1080, safe: { top: 0, right: 0, bottom: 0, left: 0 }, touch: false },
  { id: "tablet", label: "Tablet poziomo 1024×768", w: 1024, h: 768, safe: { top: 0, right: 0, bottom: 20, left: 0 }, touch: true },
  { id: "tablet-p", label: "Tablet pionowo 768×1024", w: 768, h: 1024, safe: { top: 24, right: 0, bottom: 20, left: 0 }, touch: true },
  { id: "phone-l", label: "Telefon poziomo 844×390", w: 844, h: 390, safe: { top: 0, right: 44, bottom: 21, left: 44 }, touch: true },
  { id: "phone-p", label: "Telefon pionowo 390×844", w: 390, h: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 }, touch: true },
  { id: "phone-s", label: "Mały telefon 640×360", w: 640, h: 360, safe: { top: 0, right: 24, bottom: 12, left: 24 }, touch: true },
];
export const deviceById = (id: string): DeviceDef => DEVICES.find((d) => d.id === id) ?? DEVICES[0];

/** strefy, które Predator zajmuje własnym interfejsem (pasek gry, czat, tabela wyników, skróty, drążek) */
export function predatorZones(w: number, h: number): { label: string; rect: Rect }[] {
  const zones = [
    { label: "pasek gry", rect: { x: 0, y: 0, w, h: 56 } },
    { label: "czat", rect: { x: 0, y: 56, w: w * 0.34, h: h * 0.18 } },
    { label: "tabela", rect: { x: w * 0.78, y: 56, w: w * 0.22, h: h * 0.24 } },
    { label: "skróty i życie", rect: { x: w * 0.25, y: h * 0.84, w: w * 0.5, h: h * 0.16 } },
  ];
  if (w < 900) {
    zones.push({ label: "drążek", rect: { x: 0, y: h * 0.65, w: w * 0.25, h: h * 0.35 } }, { label: "skok", rect: { x: w * 0.8, y: h * 0.65, w: w * 0.2, h: h * 0.35 } });
  }
  return zones;
}

/** ile pikseli ekranu to jeden "piksel" Offset, gdy GUI ma ScaleOffsets (wzorzec 1280x720, tak samo jak guiScale w client/src/ui/guiOverlay.ts) */
export function designScale(w: number, h: number): number {
  return Math.max(0.2, Math.min(w / 1280, h / 720));
}

// ---------- UDim2 <-> prostokąt ----------

export type DimMode = "keep" | "offset" | "scale";

const dimPx = (d: UDim | undefined, base: number, k: number) => (d?.Scale ?? 0) * base + (d?.Offset ?? 0) * k;

/** Position + Size + AnchorPoint -> prostokąt w pikselach rodzica (bez układów i UIScale) */
export function rectOf(pos: UDim2 | undefined, size: UDim2 | undefined, anchor: [number, number] | undefined, parent: Size2, k = 1): Rect {
  const w = Math.abs(dimPx(size?.X, parent.w, k));
  const h = Math.abs(dimPx(size?.Y, parent.h, k));
  const [ax, ay] = anchor ?? [0, 0];
  return { x: dimPx(pos?.X, parent.w, k) - ax * w, y: dimPx(pos?.Y, parent.h, k) - ay * h, w, h };
}

/** wartość w pikselach -> UDim wg trybu; `prev` to dotychczasowy UDim (tryb "keep" zostawia jego Scale) */
export function dimFromPx(px: number, base: number, k: number, mode: DimMode, prev?: UDim): UDim {
  if (mode === "scale") return { Scale: round(base ? px / base : 0, 4), Offset: 0 };
  if (mode === "offset") return { Scale: 0, Offset: round(px / k, 2) };
  const s = prev?.Scale ?? 0;
  return { Scale: s, Offset: round((px - s * base) / k, 2) };
}

/** prostokąt -> Position + Size (AnchorPoint zostaje), z zachowaniem skali albo wymuszonym trybem */
export function propsFromRect(r: Rect, anchor: [number, number], parent: Size2, k: number, mode: DimMode, prev?: { pos?: UDim2; size?: UDim2 }): { Position: UDim2; Size: UDim2 } {
  const ax = r.x + anchor[0] * r.w;
  const ay = r.y + anchor[1] * r.h;
  return {
    Position: { X: dimFromPx(ax, parent.w, k, mode, prev?.pos?.X), Y: dimFromPx(ay, parent.h, k, mode, prev?.pos?.Y) },
    Size: { X: dimFromPx(r.w, parent.w, k, mode, prev?.size?.X), Y: dimFromPx(r.h, parent.h, k, mode, prev?.size?.Y) },
  };
}

/** zamienia tryb elementu (piksele <-> procenty rodzica) bez ruszania go na ekranie */
export function convertMode(pos: UDim2 | undefined, size: UDim2 | undefined, anchor: [number, number], parent: Size2, k: number, mode: DimMode): { Position: UDim2; Size: UDim2 } {
  return propsFromRect(rectOf(pos, size, anchor, parent, k), anchor, parent, k, mode, { pos, size });
}

/** zmienia AnchorPoint tak, żeby element został w tym samym miejscu */
export function changeAnchor(pos: UDim2 | undefined, size: UDim2 | undefined, from: [number, number], to: [number, number], parent: Size2, k: number): { Position: UDim2; AnchorPoint: [number, number] } {
  const r = rectOf(pos, size, from, parent, k);
  const p = propsFromRect(r, to, parent, k, "keep", { pos, size });
  return { Position: p.Position, AnchorPoint: to };
}

/** gotowe zakotwiczenia: 9 punktów + rozciągnięcia (jak w edytorach UI) */
export interface AnchorPreset {
  id: string;
  label: string;
  /** punkt zaczepienia i punkt w rodzicu (0..1) */
  anchor: [number, number];
  /** rozciągnięcie: "x", "y", "xy" - rozmiar w skali 1 na tej osi */
  stretch?: "x" | "y" | "xy";
}
export const ANCHOR_PRESETS: readonly AnchorPreset[] = [
  { id: "tl", label: "Lewy górny", anchor: [0, 0] },
  { id: "tc", label: "Góra, środek", anchor: [0.5, 0] },
  { id: "tr", label: "Prawy górny", anchor: [1, 0] },
  { id: "ml", label: "Lewy, środek", anchor: [0, 0.5] },
  { id: "mc", label: "Środek", anchor: [0.5, 0.5] },
  { id: "mr", label: "Prawy, środek", anchor: [1, 0.5] },
  { id: "bl", label: "Lewy dolny", anchor: [0, 1] },
  { id: "bc", label: "Dół, środek", anchor: [0.5, 1] },
  { id: "br", label: "Prawy dolny", anchor: [1, 1] },
  { id: "sx", label: "Na całą szerokość", anchor: [0.5, 0.5], stretch: "x" },
  { id: "sy", label: "Na całą wysokość", anchor: [0.5, 0.5], stretch: "y" },
  { id: "sxy", label: "Na cały rodzic", anchor: [0.5, 0.5], stretch: "xy" },
];

/** przyczepia element do punktu rodzica z zachowaniem jego odstępu od krawędzi (margines w pikselach) */
export function applyAnchorPreset(preset: AnchorPreset, size: UDim2 | undefined, parent: Size2, k: number, margin = 0): { Position: UDim2; Size: UDim2; AnchorPoint: [number, number] } {
  const [ax, ay] = preset.anchor;
  const sz: UDim2 = {
    X: preset.stretch === "x" || preset.stretch === "xy" ? { Scale: 1, Offset: -2 * margin } : size?.X ?? { Scale: 0, Offset: 100 },
    Y: preset.stretch === "y" || preset.stretch === "xy" ? { Scale: 1, Offset: -2 * margin } : size?.Y ?? { Scale: 0, Offset: 100 },
  };
  // przy punkcie 0 margines w prawo, przy 1 w lewo, przy 0.5 bez przesunięcia
  const off = (a: number) => (a === 0 ? margin : a === 1 ? -margin : 0);
  void parent;
  void k;
  return {
    AnchorPoint: [ax, ay],
    Size: sz,
    Position: { X: { Scale: ax, Offset: off(ax) }, Y: { Scale: ay, Offset: off(ay) } },
  };
}

// ---------- uchwyty ----------

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export const HANDLES: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export interface ResizeOpts {
  /** zachowaj proporcje (szerokość / wysokość) */
  aspect?: number;
  /** skaluj od środka */
  center?: boolean;
  /** najmniejszy rozmiar w pikselach */
  min?: number;
}

/** nowy prostokąt po przeciągnięciu uchwytu o (dx, dy) */
export function resizeRect(r: Rect, handle: Handle, dx: number, dy: number, o: ResizeOpts = {}): Rect {
  const min = o.min ?? 1;
  let { x, y, w, h } = r;
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  const mul = o.center ? 2 : 1;
  if (east) w += dx * mul;
  if (west) w -= dx * mul;
  if (south) h += dy * mul;
  if (north) h -= dy * mul;
  if (o.aspect && o.aspect > 0) {
    const horizontal = east || west;
    const vertical = north || south;
    if (horizontal && !vertical) h = w / o.aspect;
    else if (vertical && !horizontal) w = h * o.aspect;
    else if (Math.abs(w - r.w) / Math.max(1, r.w) >= Math.abs(h - r.h) / Math.max(1, r.h)) h = w / o.aspect;
    else w = h * o.aspect;
  }
  w = Math.max(min, w);
  h = Math.max(min, h);
  if (o.center) {
    x = r.x + (r.w - w) / 2;
    y = r.y + (r.h - h) / 2;
  } else {
    // krawędzie, których nie ruszamy, zostają na miejscu (także po przycięciu do min)
    x = west ? r.x + r.w - w : r.x;
    y = north ? r.y + r.h - h : r.y;
    if (!west && !east) x = r.x + (r.w - w) / 2;
    if (!north && !south) y = r.y + (r.h - h) / 2;
  }
  return { x, y, w, h };
}

// ---------- przyciąganie i prowadnice ----------

export interface Guide {
  axis: "x" | "y";
  /** położenie linii (px rodzica) */
  at: number;
  /** zakres linii na drugiej osi */
  from: number;
  to: number;
  kind: "edge" | "center" | "parent" | "grid";
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

export interface SnapOpts {
  /** odległość przyciągania w pikselach (w jednostkach rodzica) */
  threshold: number;
  /** siatka (0 = brak) */
  grid?: number;
  /** które krawędzie biorą udział: przy zmianie rozmiaru tylko ruszane */
  edgesX?: ("l" | "c" | "r")[];
  edgesY?: ("t" | "m" | "b")[];
}

interface Line { at: number; kind: Guide["kind"]; from: number; to: number }

function bestDelta(values: number[], lines: Line[], thr: number): { delta: number; line: Line; value: number } | null {
  let best: { delta: number; line: Line; value: number } | null = null;
  for (const v of values)
    for (const l of lines) {
      const d = l.at - v;
      if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.delta) - 1e-9)) best = { delta: d, line: l, value: v };
    }
  return best;
}

/** przyciąga prostokąt do krawędzi i środków rodzeństwa, krawędzi i środka rodzica oraz siatki */
export function snapRect(r: Rect, siblings: readonly Rect[], parent: Size2, o: SnapOpts): SnapResult {
  const thr = o.threshold;
  const xs: Line[] = [];
  const ys: Line[] = [];
  const spanY = (s: Rect) => [Math.min(s.y, r.y), Math.max(s.y + s.h, r.y + r.h)];
  const spanX = (s: Rect) => [Math.min(s.x, r.x), Math.max(s.x + s.w, r.x + r.w)];
  for (const s of siblings) {
    const [fy, ty] = spanY(s);
    const [fx, tx] = spanX(s);
    for (const at of [s.x, s.x + s.w]) xs.push({ at, kind: "edge", from: fy, to: ty });
    xs.push({ at: s.x + s.w / 2, kind: "center", from: fy, to: ty });
    for (const at of [s.y, s.y + s.h]) ys.push({ at, kind: "edge", from: fx, to: tx });
    ys.push({ at: s.y + s.h / 2, kind: "center", from: fx, to: tx });
  }
  for (const at of [0, parent.w / 2, parent.w]) xs.push({ at, kind: "parent", from: 0, to: parent.h });
  for (const at of [0, parent.h / 2, parent.h]) ys.push({ at, kind: "parent", from: 0, to: parent.w });
  if (o.grid && o.grid > 0) {
    // najbliższe linie siatki dla każdej z krawędzi (dopisujemy tylko te w zasięgu)
    for (const v of [r.x, r.x + r.w / 2, r.x + r.w]) xs.push({ at: Math.round(v / o.grid) * o.grid, kind: "grid", from: 0, to: parent.h });
    for (const v of [r.y, r.y + r.h / 2, r.y + r.h]) ys.push({ at: Math.round(v / o.grid) * o.grid, kind: "grid", from: 0, to: parent.w });
  }
  const ex = o.edgesX ?? ["l", "c", "r"];
  const ey = o.edgesY ?? ["t", "m", "b"];
  const valsX = ex.map((e) => (e === "l" ? r.x : e === "c" ? r.x + r.w / 2 : r.x + r.w));
  const valsY = ey.map((e) => (e === "t" ? r.y : e === "m" ? r.y + r.h / 2 : r.y + r.h));
  const bx = bestDelta(valsX, xs, thr);
  const by = bestDelta(valsY, ys, thr);
  const dx = bx?.delta ?? 0;
  const dy = by?.delta ?? 0;
  const guides: Guide[] = [];
  const moved = { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
  if (bx) guides.push({ axis: "x", at: bx.line.at, from: Math.min(bx.line.from, moved.y), to: Math.max(bx.line.to, moved.y + moved.h), kind: bx.line.kind });
  if (by) guides.push({ axis: "y", at: by.line.at, from: Math.min(by.line.from, moved.x), to: Math.max(by.line.to, moved.x + moved.w), kind: by.line.kind });
  return { dx, dy, guides };
}

/** wspólne obramowanie wielu prostokątów */
export function unionRect(rs: readonly Rect[]): Rect | undefined {
  if (!rs.length) return undefined;
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export type AlignKind = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "hdistribute" | "vdistribute";

/** wyrównanie zaznaczonych prostokątów do ich wspólnego obramowania (albo rozłożenie równo); zwraca nowe położenia w tej samej kolejności */
export function alignRects(rs: readonly Rect[], kind: AlignKind): Rect[] {
  const u = unionRect(rs);
  if (!u) return [];
  if (kind === "hdistribute" || kind === "vdistribute") {
    const h = kind === "hdistribute";
    const order = rs.map((r, i) => i).sort((a, b) => (h ? rs[a].x - rs[b].x : rs[a].y - rs[b].y));
    const total = order.reduce((s, i) => s + (h ? rs[i].w : rs[i].h), 0);
    const gap = order.length > 1 ? ((h ? u.w : u.h) - total) / (order.length - 1) : 0;
    const out = rs.map((r) => ({ ...r }));
    let at = h ? u.x : u.y;
    for (const i of order) {
      if (h) out[i].x = at;
      else out[i].y = at;
      at += (h ? rs[i].w : rs[i].h) + gap;
    }
    return out;
  }
  return rs.map((r) => {
    switch (kind) {
      case "left": return { ...r, x: u.x };
      case "hcenter": return { ...r, x: u.x + (u.w - r.w) / 2 };
      case "right": return { ...r, x: u.x + u.w - r.w };
      case "top": return { ...r, y: u.y };
      case "vcenter": return { ...r, y: u.y + (u.h - r.h) / 2 };
      default: return { ...r, y: u.y + u.h - r.h };
    }
  });
}

/** czy punkt leży w prostokącie */
export const hit = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;
