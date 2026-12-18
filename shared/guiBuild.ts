// Zapis GUI "z ręki" dla AI i skryptów narzędzi: zagnieżdżony opis (dzieci w "children", skróty zamiast długich UDim2 i
// modyfikatorów, gotowe komponenty po nazwie) zamieniany na płaskie drzewo węzłów, oraz odwrotnie (do czytania i poprawiania).
import type { GuiNode } from "./guiTree.ts";
import { MODIFIER_CLASSES, OBJECT_CLASSES, isObject, sanitizeTree } from "./guiTree.ts";
import { applyTheme, themeById, ROLES, type GuiTheme } from "./guiThemes.ts";
import { GuiBuilder, buildComponent, COMPONENTS, type CompOpts } from "./guiComponents.ts";
import type { LuaValue } from "./scripting/lua.ts";

export type Spec = {
  cls?: string;
  component?: string;
  name?: string;
  props?: Record<string, unknown>;
  children?: Spec[];
  [key: string]: unknown;
};

const UDIM2 = new Set(["Position", "Size", "CanvasSize", "CellSize", "CellPadding"]);
const UDIM = new Set(["CornerRadius", "Padding", "PaddingLeft", "PaddingRight", "PaddingTop", "PaddingBottom", "CellPadX"]);
const VEC2 = new Set(["AnchorPoint", "MinSize", "MaxSize"]);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** [xs, xo, ys, yo] -> UDim2, [x, y] -> Vector2, [s, o] albo liczba (piksele) -> UDim */
export function normalizeProps(props: Record<string, unknown>): Record<string, LuaValue> {
  const out: Record<string, LuaValue> = {};
  for (const [k, v] of Object.entries(props)) {
    if (k === "__proto__") continue;
    if (UDIM2.has(k) && Array.isArray(v) && v.length === 4 && v.every(isNum)) out[k] = { X: { Scale: v[0], Offset: v[1] }, Y: { Scale: v[2], Offset: v[3] } };
    else if (UDIM2.has(k) && Array.isArray(v) && v.length === 2 && v.every(isNum)) out[k] = { X: { Scale: v[0], Offset: 0 }, Y: { Scale: v[1], Offset: 0 } };
    else if (VEC2.has(k) && Array.isArray(v) && v.length === 2 && v.every(isNum)) out[k] = { X: v[0], Y: v[1] };
    else if (UDIM.has(k) && Array.isArray(v) && v.length === 2 && v.every(isNum)) out[k] = { Scale: v[0], Offset: v[1] };
    else if (UDIM.has(k) && isNum(v)) out[k] = { Scale: 0, Offset: v };
    else out[k] = v as LuaValue;
  }
  return out;
}

let counter = 0;
const nid = (prefix: string) => `${prefix}${(counter++).toString(36)}`;

function parseJson(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v !== "string" || !v.trim()) return {};
  try {
    const o = JSON.parse(v);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const pick = (o: unknown): Record<string, unknown> => (o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {});

/** skróty na węźle (corner, padding, list, grid, stroke, gradient, aspect, shadow, blur, hover, pressed, anim, sound) -> modyfikatory */
function sugar(s: Spec, mods: { cls: string; name: string; props: Record<string, unknown> }[]) {
  const add = (cls: string, props: Record<string, unknown>) => mods.push({ cls, name: cls.slice(2), props });
  if (s.corner !== undefined) add("UICorner", { CornerRadius: s.corner });
  if (s.padding !== undefined) {
    const p = s.padding;
    const [l, r, t, b] = Array.isArray(p) ? (p.length === 2 ? [p[0], p[0], p[1], p[1]] : p) : [p, p, p, p];
    add("UIPadding", { PaddingLeft: l, PaddingRight: r, PaddingTop: t, PaddingBottom: b });
  }
  if (s.list) {
    const l = pick(s.list);
    add("UIListLayout", { FillDirection: l.dir ?? l.direction ?? "Vertical", Padding: l.gap ?? 8, HorizontalAlignment: l.h ?? "Left", VerticalAlignment: l.v ?? "Top", SortOrder: "LayoutOrder", ...(l.wrap ? { Wraps: true } : {}), ...(l.hflex ? { HorizontalFlex: l.hflex } : {}), ...(l.vflex ? { VerticalFlex: l.vflex } : {}) });
  }
  if (s.grid) {
    const g = pick(s.grid);
    const gap = Array.isArray(g.gap) ? g.gap : [isNum(g.gap) ? g.gap : 8, isNum(g.gap) ? g.gap : 8];
    const cell = Array.isArray(g.cell) ? g.cell : [0, 80, 0, 80];
    add("UIGridLayout", { CellSize: cell, CellPadding: [0, gap[0], 0, gap[1]], SortOrder: "LayoutOrder", HorizontalAlignment: g.h ?? "Left", VerticalAlignment: g.v ?? "Top", ...(g.max ? { FillDirectionMaxCells: g.max } : {}) });
  }
  if (s.stroke) {
    const t = pick(s.stroke);
    add("UIStroke", { Color: t.color ?? "#000000", Thickness: t.thickness ?? 2, Transparency: t.transparency ?? 0, ApplyStrokeMode: t.mode ?? "Border", ...(t.role ? { ColorRole: t.role, ThicknessMul: t.mul ?? 1 } : {}) });
  }
  if (s.gradient) {
    const g = pick(s.gradient);
    const colors = Array.isArray(g.colors) ? g.colors.map((c: unknown) => (Array.isArray(c) ? { t: c[0], c: c[1] } : c)) : [{ t: 0, c: "#ffffff" }, { t: 1, c: "#888888" }];
    add("UIGradient", { Color: colors, Rotation: g.rotation ?? 90, ...(Array.isArray(g.fade) ? { Transparency: g.fade.map((f: unknown) => (Array.isArray(f) ? { t: f[0], v: f[1] } : f)) } : {}) });
  }
  if (s.aspect !== undefined) add("UIAspectRatioConstraint", { AspectRatio: s.aspect });
  if (s.shadow) {
    const sh = s.shadow === true ? {} : pick(s.shadow);
    add("UIShadow", { Color: sh.color ?? "#000000", Blur: sh.blur ?? 16, OffsetX: sh.x ?? 0, OffsetY: sh.y ?? 6, Spread: sh.spread ?? 0, Transparency: sh.transparency ?? 0.6, ...(sh.inset ? { Inset: true } : {}) });
  }
  if (s.blur !== undefined) add("UIBlur", { Radius: s.blur === true ? 12 : s.blur });
  if (s.pattern) add("UIPattern", pick(s.pattern));
  if (s.hover) add("UIState", { State: "Hover", Props: s.hover });
  if (s.pressed) add("UIState", { State: "Pressed", Props: s.pressed });
  if (s.selected) add("UIState", { State: "Selected", Props: s.selected });
  if (s.focus) add("UIState", { State: "Focus", Props: s.focus });
  if (s.anim) {
    const a = pick(s.anim);
    add("UIAnimation", { ...(a.show ? { Show: a.show } : {}), ...(a.loop ? { Loop: a.loop } : {}), ...(a.duration !== undefined ? { Duration: a.duration } : {}), ...(a.easing ? { Easing: a.easing } : {}), ...(a.transition !== undefined ? { Transition: a.transition } : {}) });
  }
  if (s.sound) {
    const so = pick(s.sound);
    add("UISound", { Click: so.click ?? "click", Hover: so.hover ?? "" });
  }
  if (s.flex) add("UIFlexItem", typeof s.flex === "string" ? { FlexMode: s.flex } : pick(s.flex));
}

/** opcje komponentów: na zwykłym węźle nie są właściwościami */
const COMP_KEYS = ["text", "title", "message", "label", "value", "max", "icon", "variant", "kind", "options", "names", "price", "slots", "cols", "items", "role", "closable", "draggable", "px", "iconLeft"];
const SPECIAL = new Set([...COMP_KEYS, "props_json", "hoverProps", "pressedProps", "selectedProps", "focusProps", "cls", "component", "name", "props", "children", "pos", "size", "anchor", "bg", "fg", "text", "image", "icon", "image_attachment", "corner", "padding", "list", "grid", "stroke", "gradient", "aspect", "shadow", "blur", "pattern", "hover", "pressed", "selected", "focus", "anim", "sound", "flex", "page"]);

export interface SpecOptions {
  /** id motywu albo gotowy motyw (themeWith) */
  theme: string | GuiTheme;
  /** (numer załącznika) -> data URL obrazka */
  attachment?: (n: number) => string;
}

/** zagnieżdżony opis -> płaskie węzły (rodzice przed dziećmi) */
export function specToTree(specs: Spec[], o: SpecOptions): GuiNode[] {
  const theme = typeof o.theme === "string" ? themeById(o.theme) : o.theme;
  const out: GuiNode[] = [];
  const prefix = "n" + Date.now().toString(36).slice(-3) + Math.random().toString(36).slice(2, 4);
  const role = (v: unknown, keyColor: string, keyRole: string, into: Record<string, LuaValue>) => {
    if (typeof v !== "string") return;
    if ((ROLES as readonly string[]).includes(v)) {
      into[keyColor] = theme.colors[v as keyof typeof theme.colors];
      into[keyRole] = v;
    } else into[keyColor] = v;
  };

  const emit = (s: Spec, parent: string | undefined, depth: number): void => {
    if (!s || typeof s !== "object" || depth > 12 || out.length > 1600) return;
    if (typeof s.component === "string" && COMPONENTS.some((c) => c.id === s.component)) {
      const co: CompOpts = {};
      for (const k of COMP_KEYS) if (s[k] !== undefined) (co as Record<string, unknown>)[k] = s[k];
      if (typeof s.name === "string") co.name = s.name;
      const nodes = buildComponent(s.component, o.theme, co);
      if (!nodes.length) return;
      const root = nodes[0];
      const props = normalizeProps({ ...pick(s.props), ...parseJson(s.props_json) });
      if (Array.isArray(s.pos)) props.Position = normalizeProps({ Position: s.pos }).Position;
      if (Array.isArray(s.size)) props.Size = normalizeProps({ Size: s.size }).Size;
      if (Array.isArray(s.anchor)) props.AnchorPoint = { X: Number(s.anchor[0]), Y: Number(s.anchor[1]) };
      Object.assign(root.props, props);
      if (s.name) root.name = String(s.name);
      // przepisujemy id tak, żeby nie powtarzały się między komponentami
      const map = new Map<string, string>();
      for (const n of nodes) map.set(n.id, nid(prefix));
      for (const n of nodes) {
        const copy: GuiNode = { ...n, id: map.get(n.id)! };
        if (n.parent) copy.parent = map.get(n.parent);
        else if (parent) copy.parent = parent;
        else delete copy.parent;
        out.push(copy);
      }
      const rootId = map.get(root.id)!;
      const find = (name: string) => {
        const hit = nodes.find((n) => n.name === name && n.parent);
        return hit ? map.get(hit.id) : undefined;
      };
      const kids = Array.isArray(s.children) ? s.children : [];
      kids.forEach((c, i) => {
        const slot = s.component === "window" ? find("Tresc") : s.component === "tabs" ? find("Strona" + (typeof c.page === "number" ? c.page : i + 1)) : rootId;
        emit(c, slot ?? rootId, depth + 1);
      });
      return;
    }
    const cls = typeof s.cls === "string" ? s.cls : "Frame";
    const props = normalizeProps({ ...pick(s.props), ...parseJson(s.props_json) });
    for (const [key, state] of [["hoverProps", "hover"], ["pressedProps", "pressed"], ["selectedProps", "selected"], ["focusProps", "focus"]] as const) {
      const sp = pick(parseJson(s.props_json)[key]);
      if (Object.keys(sp).length) s[state] = sp;
      delete props[key];
    }
    if (!(OBJECT_CLASSES as readonly string[]).includes(cls) && !(MODIFIER_CLASSES as readonly string[]).includes(cls)) return;
    if (Array.isArray(s.pos)) props.Position = normalizeProps({ Position: s.pos }).Position;
    if (Array.isArray(s.size)) props.Size = normalizeProps({ Size: s.size }).Size;
    if (Array.isArray(s.anchor)) props.AnchorPoint = { X: Number(s.anchor[0]), Y: Number(s.anchor[1]) };
    role(s.bg, "BackgroundColor3", "BgRole", props);
    role(s.fg, "TextColor3", "TextRole", props);
    if (typeof s.text === "string") props.Text = s.text;
    if (typeof s.icon === "string") props.Image = "icon:" + s.icon;
    if (typeof s.image === "string") props.Image = s.image;
    if (typeof s.image_attachment === "number" && o.attachment) props.Image = o.attachment(s.image_attachment);
    if (typeof s.page === "number") props.Page = s.page;
    // pozostałe klucze to bezpośrednie właściwości (Visible, ZIndex, TextSize...)
    for (const [k, v] of Object.entries(s)) if (!SPECIAL.has(k) && v !== undefined && typeof v !== "function") props[k] = v as LuaValue;
    if (isObject(cls) && props.BorderSizePixel === undefined) props.BorderSizePixel = 0;
    if (cls === "TextLabel" && props.BackgroundColor3 === undefined) props.BackgroundTransparency = props.BackgroundTransparency ?? 1;
    const id = nid(prefix);
    out.push({ id, cls, name: String(s.name ?? cls).slice(0, 60), props, ...(parent ? { parent } : {}) });
    if (isObject(cls)) {
      const mods: { cls: string; name: string; props: Record<string, unknown> }[] = [];
      sugar(s, mods);
      for (const m of mods) out.push({ id: nid(prefix), cls: m.cls, name: m.name, props: normalizeProps(m.props), parent: id });
    }
    for (const c of Array.isArray(s.children) ? s.children : []) emit(c, id, depth + 1);
  };
  for (const s of specs) emit(s, undefined, 0);
  return applyTheme(sanitizeTree(out) ?? [], theme);
}

/** płaskie drzewo -> zagnieżdżony opis (do czytania przez AI); obrazki zastąpione napisem */
export function treeToSpec(nodes: GuiNode[]): Spec[] {
  const kids = new Map<string, GuiNode[]>();
  for (const n of nodes) {
    const key = n.parent ?? "";
    (kids.get(key) ?? kids.set(key, []).get(key)!).push(n);
  }
  const conv = (n: GuiNode): Spec => {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.props)) props[k] = typeof v === "string" && v.startsWith("data:image") ? "(image)" : v;
    const children = (kids.get(n.id) ?? []).map(conv);
    return { cls: n.cls, name: n.name, props, ...(children.length ? { children } : {}) };
  };
  return (kids.get("") ?? []).map(conv);
}

/** krótkie podsumowanie drzewa (liczba elementów, nazwy przycisków i pól) do listy GUI */
export function treeSummary(nodes: GuiNode[]) {
  const objs = nodes.filter((n) => isObject(n.cls));
  return {
    objects: objs.length,
    modifiers: nodes.length - objs.length,
    buttons: objs.filter((n) => n.cls === "TextButton" || n.cls === "ImageButton").map((n) => n.name),
    inputs: objs.filter((n) => n.cls === "TextBox" || n.props.Behavior).map((n) => `${n.name} (${String(n.props.Behavior ?? n.cls)})`),
  };
}

export { GuiBuilder };
