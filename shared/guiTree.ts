// Zaawansowane GUI: drzewo elementów z właściwościami jak w Robloxie (UDim2 = skala + piksele, AnchorPoint,
// ZIndex, układy list / siatki / stron, ograniczenia, UIScale, UICorner, UIStroke, UIGradient, UIPadding).
// Tu jest tylko czysta logika (walidacja i układ); rysowanie robi client/src/ui/guiTreeView.ts.
import { cleanLuaValue, type LuaValue } from "./scripting/lua.ts";

export const OBJECT_CLASSES = ["Frame", "TextLabel", "TextButton", "TextBox", "ImageLabel", "ImageButton", "ScrollingFrame", "CanvasGroup", "ViewportFrame"] as const;
/**
 * Modyfikatory (dzieci elementów): wygląd, układ i zachowanie.
 *  Roblox: UICorner, UIStroke, UIGradient, UIPadding, UIScale, UIListLayout, UIGridLayout, UIPageLayout, UITableLayout,
 *          UIFlexItem, UIAspectRatioConstraint, UISizeConstraint, UITextSizeConstraint
 *  Predator: UIShadow (cień / poświata), UIBlur (rozmycie tła za elementem), UIPattern (wzór tła), UIState (wygląd po najechaniu /
 *          wciśnięciu / zaznaczeniu), UIAnimation (wejście i pętla), UISound (dźwięki kliknięcia i najechania)
 */
export const MODIFIER_CLASSES = [
  "UICorner", "UIStroke", "UIGradient", "UIPadding", "UIScale", "UIListLayout", "UIGridLayout", "UIPageLayout", "UITableLayout", "UIFlexItem",
  "UIAspectRatioConstraint", "UISizeConstraint", "UITextSizeConstraint", "UIShadow", "UIBlur", "UIPattern", "UIState", "UIAnimation", "UISound",
] as const;
export const TREE_CLASSES: readonly string[] = [...OBJECT_CLASSES, ...MODIFIER_CLASSES];

export interface GuiNode {
  id: string;
  cls: string;
  name: string;
  /** id rodzica; brak = bezpośrednio na ekranie */
  parent?: string;
  props: Record<string, LuaValue>;
}

export const MAX_TREE_NODES = 1500;
export const MAX_TREE_TEXT = 2000;
const MAX_IMAGE = 400_000;
/** właściwości z obrazkiem (długie data URL) */
export const IMAGE_PROPS = ["Image", "HoverImage", "PressedImage"];

export const isButton = (cls: string) => cls === "TextButton" || cls === "ImageButton";
export const isObject = (cls: string) => (OBJECT_CLASSES as readonly string[]).includes(cls);

export function cleanProp(name: string, v: unknown): LuaValue {
  return cleanLuaValue(v, IMAGE_PROPS.includes(name) ? MAX_IMAGE : MAX_TREE_TEXT);
}

export function sanitizeTree(raw: unknown): GuiNode[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: GuiNode[] = [];
  const ids = new Set<string>();
  for (const r of raw.slice(0, MAX_TREE_NODES)) {
    const n = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const cls = String(n.cls ?? "");
    const id = typeof n.id === "string" ? n.id.slice(0, 40) : "";
    if (!TREE_CLASSES.includes(cls) || !id || ids.has(id)) continue;
    const props: Record<string, LuaValue> = {};
    for (const [k, v] of Object.entries((n.props && typeof n.props === "object" ? n.props : {}) as object).slice(0, 100)) {
      if (k !== "__proto__") props[k.slice(0, 40)] = cleanProp(k, v);
    }
    out.push({ id, cls, name: (typeof n.name === "string" ? n.name : cls).slice(0, 60), props, ...(typeof n.parent === "string" ? { parent: n.parent.slice(0, 40) } : {}) });
    ids.add(id);
  }
  // rodzic musi istnieć i być wcześniej na liście (to wyklucza pętle)
  const seen = new Set<string>();
  for (const n of out) {
    if (n.parent && !seen.has(n.parent)) delete n.parent;
    seen.add(n.id);
  }
  return out;
}

// ---------- czytanie właściwości ----------

export interface UDim { Scale?: number; Offset?: number }
export const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const dim = (v: unknown, base: number, k: number) => {
  const d = (v ?? {}) as UDim;
  return num(d.Scale) * base + num(d.Offset) * k;
};
const dim2 = (v: unknown, w: number, h: number, k: number): [number, number] => {
  const d = (v ?? {}) as { X?: UDim; Y?: UDim };
  return [dim(d.X, w, k), dim(d.Y, h, k)];
};
const vec = (v: unknown, d = 0): [number, number] => {
  const p = (v ?? {}) as { X?: number; Y?: number };
  return [num(p.X, d), num(p.Y, d)];
};

export interface Box {
  node: GuiNode;
  /** położenie względem lewego górnego rogu rodzica (bez przewinięcia i bez UIScale) */
  x: number; y: number; w: number; h: number;
  visible: boolean;
  z: number;
  /** UIScale i punkt (w pikselach elementu), wokół którego skaluje */
  scale: number;
  originX: number; originY: number;
  corner: number;
  /** ScrollingFrame: rozmiar przewijanej zawartości */
  canvas?: [number, number];
  mods: Partial<Record<string, GuiNode>>;
  strokes: GuiNode[];
  /** UIGradient wewnątrz UIStroke (obwódka z gradientem), równolegle do strokes */
  strokeGradients: (GuiNode | undefined)[];
  /** UIShadow / UIState: może być kilka na jednym elemencie */
  shadows: GuiNode[];
  states: GuiNode[];
  children: Box[];
}

/** mierzy tekst (szerokość, wysokość) - potrzebne tylko dla AutomaticSize */
export type Measure = (node: GuiNode, maxWidth: number) => [number, number];

export interface LayoutOptions {
  /** ile pikseli ekranu to jeden "piksel" z Offset (1 = jak w Robloxie) */
  k?: number;
  measure?: Measure;
}

const alignAt = (align: unknown, free: number) => (align === "Center" ? free / 2 : align === "Right" || align === "Bottom" ? free : 0);

/** układ całego drzewa na ekranie w x h; zwraca korzenie z dziećmi */
export function layoutTree(nodes: GuiNode[], width: number, height: number, o: LayoutOptions = {}): Box[] {
  const k = o.k ?? 1;
  const kids = new Map<string, GuiNode[]>();
  for (const n of nodes) {
    const key = n.parent ?? "";
    const list = kids.get(key);
    if (list) list.push(n);
    else kids.set(key, [n]);
  }

  const modsOf = (n: GuiNode) => {
    const mods: Box["mods"] = {};
    const strokes: GuiNode[] = [];
    const shadows: GuiNode[] = [];
    const states: GuiNode[] = [];
    for (const c of kids.get(n.id) ?? []) {
      if (isObject(c.cls) || c.props.Enabled === false) continue;
      if (c.cls === "UIStroke") strokes.push(c);
      else if (c.cls === "UIShadow") shadows.push(c);
      else if (c.cls === "UIState") states.push(c);
      else mods[c.cls] = c;
    }
    const strokeGradients = strokes.map((s) => (kids.get(s.id) ?? []).find((g) => g.cls === "UIGradient" && g.props.Enabled !== false));
    return { mods, strokes, strokeGradients, shadows, states };
  };

  /** rozmiar z Size i ograniczeń; available = obszar rodzica */
  function sizeOf(n: GuiNode, mods: Box["mods"], aw: number, ah: number, forced?: [number, number]): [number, number] {
    let [w, h] = forced ?? dim2(n.props.Size, aw, ah, k);
    const aspect = mods.UIAspectRatioConstraint;
    if (aspect) {
      const r = Math.max(0.001, num(aspect.props.AspectRatio, 1));
      if (aspect.props.AspectType === "ScaleWithParentSize") {
        if (aspect.props.DominantAxis === "Height") w = h * r;
        else h = w / r;
      } else if (w / Math.max(h, 1e-6) > r) w = h * r;
      else h = w / r;
    }
    const lim = mods.UISizeConstraint;
    if (lim) {
      const [minW, minH] = vec(lim.props.MinSize);
      const [maxW, maxH] = vec(lim.props.MaxSize, Infinity);
      w = Math.min(maxW * k, Math.max(minW * k, w));
      h = Math.min(maxH * k, Math.max(minH * k, h));
    }
    // ujemny rozmiar (zdarza się w Robloxie) = prostokąt rozciągnięty w drugą stronę, patrz place()
    return [Math.abs(w), Math.abs(h)];
  }

  function makeBox(n: GuiNode, aw: number, ah: number, forced?: [number, number]): Box {
    const { mods, strokes, strokeGradients, shadows, states } = modsOf(n);
    const [w, h] = sizeOf(n, mods, aw, ah, forced);
    const corner = mods.UICorner ? Math.min(dim(mods.UICorner.props.CornerRadius, Math.min(w, h), k), Math.min(w, h) / 2) : 0;
    const box: Box = {
      node: n, x: 0, y: 0, w, h, mods, strokes, strokeGradients, shadows, states, corner, children: [],
      visible: n.props.Visible !== false,
      z: num(n.props.ZIndex, 1),
      scale: mods.UIScale ? Math.max(0, num(mods.UIScale.props.Scale, 1)) : 1,
      originX: 0, originY: 0,
    };
    fill(box);
    const [ax, ay] = vec(n.props.AnchorPoint);
    box.originX = ax * box.w;
    box.originY = ay * box.h;
    return box;
  }

  /** dzieci elementu: padding, układy i pozycje */
  function fill(box: Box) {
    const n = box.node;
    const objects = (kids.get(n.id) ?? []).filter((c) => isObject(c.cls));
    const scrolling = n.cls === "ScrollingFrame";
    const auto = String(n.props.AutomaticSize ?? "None");
    // zawartość ScrollingFrame ma skalę względem canvasu (jak w Robloxie), a gdy canvas 0 - okna
    const [cw, ch] = scrolling ? dim2(n.props.CanvasSize ?? { X: {}, Y: { Scale: 2 } }, box.w, box.h, k) : [0, 0];
    const areaW = scrolling ? Math.max(cw, box.w) : box.w;
    const areaH = scrolling ? Math.max(ch, box.h) : box.h;
    box.children = place(objects, box.mods, areaW, areaH);
    behave(box);
    const pad = padding(box.mods.UIPadding, areaW, areaH);
    let right = 0, bottom = 0;
    for (const c of box.children) {
      if (!c.visible) continue;
      right = Math.max(right, c.x + c.w);
      bottom = Math.max(bottom, c.y + c.h);
    }
    right += pad.r;
    bottom += pad.b;
    if (auto !== "None" && !scrolling) {
      if (o.measure && (n.cls === "TextLabel" || n.cls === "TextButton" || n.cls === "TextBox")) {
        const [tw, th] = o.measure(n, n.props.TextWrapped === true ? box.w : Infinity);
        right = Math.max(right, tw + pad.l + pad.r);
        bottom = Math.max(bottom, th + pad.t + pad.b);
      }
      if (auto.includes("X")) box.w = Math.max(box.w, right);
      if (auto.includes("Y")) box.h = Math.max(box.h, bottom);
    }
    if (scrolling) {
      const grow = String(n.props.AutomaticCanvasSize ?? "None");
      box.canvas = [grow.includes("X") ? Math.max(cw, right) : Math.max(cw, box.w), grow.includes("Y") ? Math.max(ch, bottom) : Math.max(ch, box.h)];
    }
  }

  /** gotowe zachowania: pasek (Bar), suwak (Slider), przełącznik (Toggle), zakładki (Tabs) - wygląd wynika z Value */
  function behave(box: Box) {
    // etykieta z Behavior "ShowValue" pokazuje Value sąsiedniego suwaka / paska
    for (const c of box.children) {
      if (c.node.props.Behavior !== "ShowValue") continue;
      const src = box.children.find((x) => x.node.props.Behavior === "Slider" || x.node.props.Behavior === "Bar");
      if (src) c.node = { ...c.node, props: { ...c.node.props, Text: String(Math.round(num(src.node.props.Value) * 100) / 100) } };
    }
    const p = box.node.props;
    const kind = p.Behavior;
    if (kind === "Bar" || kind === "Slider") {
      const min = num(p.Min, 0), max = num(p.Max, 1);
      const frac = Math.min(1, Math.max(0, (num(p.Value, min) - min) / Math.max(1e-9, max - min)));
      const vertical = p.Vertical === true;
      for (const c of box.children) {
        if (c.node.name === "Fill") {
          if (vertical) {
            const full = box.h - 2 * c.y;
            c.h = Math.max(0, frac * full);
            c.y = box.h - c.h - (box.h - full) / 2;
          } else c.w = Math.max(0, frac * (box.w - 2 * c.x));
        } else if (c.node.name === "Knob") {
          if (vertical) c.y = (1 - frac) * (box.h - c.h);
          else c.x = frac * (box.w - c.w);
        }
      }
    } else if (kind === "Toggle" && p.Value === true) {
      for (const c of box.children) if (c.node.name === "Knob") c.x = box.w - c.w - c.x;
    } else if (kind === "Tabs") {
      const sel = Math.round(num(p.Value, 1));
      const walk = (list: Box[]) => {
        for (const c of list) {
          if (c.node.props.Page !== undefined) c.visible = c.visible && Math.round(num(c.node.props.Page)) === sel;
          if (c.node.props.TabIndex !== undefined) c.node = { ...c.node, props: { ...c.node.props, Selected: Math.round(num(c.node.props.TabIndex)) === sel } };
          walk(c.children);
        }
      };
      walk(box.children);
    }
  }

  function padding(p: GuiNode | undefined, w: number, h: number) {
    return {
      l: dim(p?.props.PaddingLeft, w, k), r: dim(p?.props.PaddingRight, w, k),
      t: dim(p?.props.PaddingTop, h, k), b: dim(p?.props.PaddingBottom, h, k),
    };
  }

  function ordered(list: GuiNode[], layout: GuiNode) {
    const byName = layout.props.SortOrder === "Name";
    return list
      .map((n, i) => [n, i] as const)
      .sort(([a, i], [b, j]) => (byName ? a.name.localeCompare(b.name) : num(a.props.LayoutOrder) - num(b.props.LayoutOrder)) || i - j)
      .map(([n]) => n);
  }

  function place(objects: GuiNode[], mods: Box["mods"], areaW: number, areaH: number): Box[] {
    const pad = padding(mods.UIPadding, areaW, areaH);
    const w = Math.max(0, areaW - pad.l - pad.r);
    const h = Math.max(0, areaH - pad.t - pad.b);
    const list = mods.UIListLayout;
    const grid = mods.UIGridLayout;
    const page = mods.UIPageLayout;
    const table = mods.UITableLayout;
    if (list) {
      const horizontal = list.props.FillDirection === "Horizontal";
      let gap = dim(list.props.Padding, horizontal ? w : h, k);
      let boxes = ordered(objects, list).map((n) => makeBox(n, w, h));
      const main = (b: Box) => (horizontal ? b.w : b.h);
      const cross = (b: Box) => (horizontal ? b.h : b.w);
      const limit = horizontal ? w : h;
      // flex (jak UIFlexItem w Robloxie): elementy rosną / kurczą się, a reszta miejsca idzie w odstępy
      const wraps = list.props.Wraps === true;
      const flex = String((horizontal ? list.props.HorizontalFlex : list.props.VerticalFlex) ?? "None");
      let lead = 0;
      if (!wraps) {
        const mode = (b: Box) => String(b.mods.UIFlexItem?.props.FlexMode ?? "None");
        const ratio = (b: Box, key: string) => Math.max(0, num(b.mods.UIFlexItem?.props[key], 1));
        const visible = () => boxes.filter((b) => b.visible);
        const free = () => limit - visible().reduce((a, b) => a + main(b), 0) - gap * Math.max(0, visible().length - 1);
        const resize = (b: Box, m: number) => {
          const i = boxes.indexOf(b);
          boxes[i] = makeBox(b.node, w, h, horizontal ? [Math.max(0, m), b.h] : [b.w, Math.max(0, m)]);
        };
        const left = free();
        const growers = visible().filter((b) => ["Grow", "Fill", "Custom"].includes(mode(b)));
        if (left > 0.5 && growers.length) {
          const total = growers.reduce((a, b) => a + ratio(b, "GrowRatio"), 0) || 1;
          for (const b of growers) resize(b, main(b) + (left * ratio(b, "GrowRatio")) / total);
        } else if (left < -0.5) {
          const shrinkers = visible().filter((b) => ["Shrink", "Fill", "Custom"].includes(mode(b)));
          const total = shrinkers.reduce((a, b) => a + ratio(b, "ShrinkRatio") * main(b), 0) || 1;
          for (const b of shrinkers) resize(b, main(b) + (left * ratio(b, "ShrinkRatio") * main(b)) / total);
        }
        const rest = free();
        const n = visible().length;
        if (rest > 0.5 && n && !growers.length) {
          if (flex === "SpaceBetween" && n > 1) gap += rest / (n - 1);
          else if (flex === "SpaceAround") (gap += rest / n), (lead = rest / n / 2);
          else if (flex === "SpaceEvenly") (gap += rest / (n + 1)), (lead = rest / (n + 1));
        }
      }
      const shown = boxes.filter((b) => b.visible);
      const lines: Box[][] = [[]];
      let used = 0;
      for (const b of shown) {
        const line = lines[lines.length - 1];
        if (wraps && line.length && used + gap + main(b) > limit + 0.5) {
          lines.push([b]);
          used = main(b);
        } else {
          used += (line.length ? gap : 0) + main(b);
          line.push(b);
        }
      }
      const thickness = lines.map((l) => Math.max(0, ...l.map(cross)));
      const crossTotal = thickness.reduce((a, b) => a + b, 0) + gap * (lines.length - 1);
      const crossFree = (horizontal ? h : w) - crossTotal;
      let crossAt = lines.length > 1 ? alignAt(horizontal ? list.props.VerticalAlignment : list.props.HorizontalAlignment, crossFree) : 0;
      lines.forEach((line, i) => {
        const total = line.reduce((a, b) => a + main(b), 0) + gap * Math.max(0, line.length - 1);
        let at = lead + alignAt(horizontal ? list.props.HorizontalAlignment : list.props.VerticalAlignment, limit - total - lead);
        for (const b of line) {
          const space = lines.length > 1 ? thickness[i] : horizontal ? h : w;
          const own = String(b.mods.UIFlexItem?.props.ItemLineAlignment ?? "Automatic");
          const c = crossAt + alignAt(own === "Start" ? "Left" : own === "End" ? "Right" : own === "Center" ? "Center" : horizontal ? list.props.VerticalAlignment : list.props.HorizontalAlignment, space - cross(b));
          b.x = pad.l + (horizontal ? at : c);
          b.y = pad.t + (horizontal ? c : at);
          at += main(b) + gap;
        }
        crossAt += thickness[i] + gap;
      });
      return boxes;
    }
    if (table) {
      // UITableLayout: dzieci to wiersze, a ich dzieci - komórki; kolumny mają wspólną szerokość
      const gx = dim2(table.props.Padding ?? { X: {}, Y: {} }, w, h, k);
      const rows = ordered(objects, table).map((n) => makeBox(n, w, h, [w, dim2(n.props.Size, w, h, k)[1]]));
      const shown = rows.filter((r) => r.visible);
      const cols: number[] = [];
      for (const r of shown) r.children.filter((c) => c.visible).forEach((c, i) => (cols[i] = Math.max(cols[i] ?? 0, c.w)));
      const sum = cols.reduce((a, b) => a + b, 0) + gx[0] * Math.max(0, cols.length - 1);
      if (table.props.FillEmptySpaceColumns === true && cols.length && sum < w) {
        const add = (w - sum) / cols.length;
        cols.forEach((_, i) => (cols[i] += add));
      }
      let y = pad.t;
      for (const r of shown) {
        let x = 0;
        r.children.filter((c) => c.visible).forEach((c, i) => {
          c.x = x;
          c.y = (r.h - c.h) / 2;
          x += (cols[i] ?? c.w) + gx[0];
        });
        r.x = pad.l;
        r.y = y;
        y += r.h + gx[1];
      }
      return rows;
    }
    if (grid) {
      const [cw, ch] = dim2(grid.props.CellSize ?? { X: { Offset: 100 }, Y: { Offset: 100 } }, w, h, k);
      const [gx, gy] = dim2(grid.props.CellPadding ?? { X: { Offset: 5 }, Y: { Offset: 5 } }, w, h, k);
      const horizontal = grid.props.FillDirection !== "Vertical";
      const boxes = ordered(objects, grid).map((n) => makeBox(n, w, h, [cw, ch]));
      const shown = boxes.filter((b) => b.visible);
      const cell = boxes[0] ? [boxes[0].w, boxes[0].h] : [cw, ch];
      const fits = Math.max(1, Math.floor(((horizontal ? w + gx : h + gy) + 0.5) / Math.max(1, horizontal ? cell[0] + gx : cell[1] + gy)));
      const max = num(grid.props.FillDirectionMaxCells);
      const per = max > 0 ? Math.min(max, fits) : fits;
      const across = Math.min(per, shown.length);
      const lines = Math.ceil(shown.length / per);
      const cols = horizontal ? across : lines;
      const rows = horizontal ? lines : across;
      const ox = alignAt(grid.props.HorizontalAlignment, w - (cols * cell[0] + (cols - 1) * gx));
      const oy = alignAt(grid.props.VerticalAlignment, h - (rows * cell[1] + (rows - 1) * gy));
      shown.forEach((b, i) => {
        const col = horizontal ? i % per : Math.floor(i / per);
        const row = horizontal ? Math.floor(i / per) : i % per;
        b.x = pad.l + ox + col * (cell[0] + gx);
        b.y = pad.t + oy + row * (cell[1] + gy);
      });
      return boxes;
    }
    if (page) {
      const horizontal = page.props.FillDirection !== "Vertical";
      const gap = dim(page.props.Padding, horizontal ? w : h, k);
      const boxes = ordered(objects, page).map((n) => makeBox(n, w, h));
      const shown = boxes.filter((b) => b.visible);
      const current = Math.min(Math.max(0, Math.round(num(page.props.CurrentPage))), Math.max(0, shown.length - 1));
      shown.forEach((b, i) => {
        const shift = (i - current) * ((horizontal ? w : h) + gap);
        b.x = pad.l + (w - b.w) / 2 + (horizontal ? shift : 0);
        b.y = pad.t + (h - b.h) / 2 + (horizontal ? 0 : shift);
      });
      return boxes;
    }
    return objects.map((n) => {
      const b = makeBox(n, w, h);
      const [px, py] = dim2(n.props.Position, w, h, k);
      const [ax, ay] = vec(n.props.AnchorPoint);
      const [rw, rh] = dim2(n.props.Size, w, h, k);
      b.x = pad.l + px - ax * b.w - (rw < 0 ? b.w : 0);
      b.y = pad.t + py - ay * b.h - (rh < 0 ? b.h : 0);
      return b;
    });
  }

  return place(nodes.filter((n) => !n.parent && isObject(n.cls)), {}, width, height);
}

// ---------- kolory i gradienty ----------

export interface Stop { t: number; c?: string; v?: number }
const HEX = /^#[0-9a-f]{6}$/i;
export const hexColor = (v: unknown, def: string) => (typeof v === "string" && HEX.test(v) ? v : def);
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** wartość ciągu (ColorSequence / NumberSequence) w punkcie t */
function sample(stops: Stop[], t: number, get: (s: Stop) => number[]) {
  const at = stops.findIndex((s) => s.t >= t);
  if (at <= 0) return get(stops[at < 0 ? stops.length - 1 : 0]);
  const a = stops[at - 1], b = stops[at];
  const f = (t - a.t) / Math.max(1e-6, b.t - a.t);
  const pa = get(a), pb = get(b);
  return pa.map((x, i) => x + (pb[i] - x) * f);
}

const stopsOf = (v: unknown): Stop[] | null => (Array.isArray(v) && v.length ? (v as unknown as Stop[]).filter((s) => s && typeof s.t === "number").sort((a, b) => a.t - b.t) : null);

/** tło elementu jako CSS: kolor mnożony przez gradient (UIGradient), z przezroczystością */
export function backgroundCss(color: string, transparency: number, gradient?: GuiNode): string {
  const base = rgbOf(color);
  const alpha = 1 - Math.min(1, Math.max(0, transparency));
  const rgba = (c: number[], a: number) => `rgba(${c.map((x) => Math.round(x)).join(",")},${Math.round(a * 1000) / 1000})`;
  const colors = stopsOf(gradient?.props.Color);
  const fades = stopsOf(gradient?.props.Transparency);
  if (!gradient || (!colors && !fades)) return rgba(base, alpha);
  const times = [...new Set([0, 1, ...(colors ?? []).map((s) => s.t), ...(fades ?? []).map((s) => s.t)])].sort((a, b) => a - b);
  const stops = times.map((t) => {
    const c = colors ? sample(colors, t, (s) => rgbOf(hexColor(s.c, "#ffffff"))) : [255, 255, 255];
    const f = fades ? sample(fades, t, (s) => [num(s.v)])[0] : 0;
    return `${rgba(base.map((x, i) => (x * c[i]) / 255), alpha * (1 - f))} ${Math.round(t * 1000) / 10}%`;
  });
  // Rotation 0 = od lewej do prawej (CSS 90deg)
  return `linear-gradient(${90 + num(gradient.props.Rotation)}deg, ${stops.join(", ")})`;
}
