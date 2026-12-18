// Zestaw do składania GUI gier wbudowanych: krótkie funkcje zwracają opis (Spec z guiBuild.ts), a makeGui zamienia go na drzewo
// w motywie gry. Wszystko jest w "pikselach wzorca 1280x720" (GuiDef.design = true), więc ekran telefonu i komputera wygląda tak samo.
// Kolory to ROLE motywu (surface, primary, accent, text, muted, success, danger, warn...) - zmiana motywu przekolorowuje całość.
// Strefy Predatora, których nie zasłaniamy: górny pasek (do y 56), czat (lewy górny róg do y ok. 285, bo log rośnie), ranking (prawy górny róg do y 235; karty HUD stawiamy na prawej krawędzi w y 246-500),
// pasek narzędzi i życia (środek, od y 605), joystick (lewy dolny róg od y 470) i skok (prawy dolny róg od y 505).
import type { GuiDef } from "../../gui.ts";
import { specToTree, type Spec } from "../../guiBuild.ts";
import { themeWith, type GuiTheme, type Role } from "../../guiThemes.ts";

/** najmniejszy bok przycisku w pikselach wzorca 1280x720 */
export const MIN_TAP = 68;
export type Pos = [number, number, number, number];
export type Anchor = [number, number];
export { type Spec, type GuiTheme };

export interface Common {
  pos?: Pos;
  size?: Pos;
  anchor?: Anchor;
  z?: number;
  order?: number;
  visible?: boolean;
  /** dodatkowe właściwości węzła (TextSize, Visible...) */
  props?: Record<string, unknown>;
}

/** motyw gry: motyw bazowy z kilkoma kolorami podmienionymi */
export const gameTheme = (base: string, colors: Partial<Record<Role, string>> = {}): GuiTheme => themeWith(base, colors);

const place = (o: Common) => ({
  ...(o.pos ? { pos: o.pos } : {}),
  ...(o.size ? { size: o.size } : {}),
  ...(o.anchor ? { anchor: o.anchor } : {}),
});
const extra = (o: Common): Record<string, unknown> => ({
  ...(o.z !== undefined ? { ZIndex: o.z } : {}),
  ...(o.order !== undefined ? { LayoutOrder: o.order } : {}),
  ...(o.visible === false ? { Visible: false } : {}),
  ...o.props,
});

const mod = (cls: string, props: Record<string, unknown>, name = cls.slice(2)): Spec => ({ cls, name, props });

export type Corner = "sm" | "md" | "lg" | "pill";
export interface BoxOpts extends Common {
  cls?: "Frame" | "ScrollingFrame" | "CanvasGroup";
  /** rola motywu albo #rrggbb */
  bg?: string;
  /** przezroczystość tła 0-1; "panel" = jak przezroczyste panele motywu (szkło) */
  alpha?: number | "panel";
  corner?: Corner;
  /** obwódka: rola, grubość względem motywu (mul) i krycie */
  stroke?: string | [string, number, number?];
  /** wysokość cienia 0-3 */
  shadow?: number;
  /** delikatne przejście koloru (jasna góra, ciemniejszy dół) - tylko w motywach z gradientem */
  gradient?: number;
  blur?: boolean;
  pad?: number | [number, number];
  list?: { dir?: "Vertical" | "Horizontal"; gap?: number; h?: string; v?: string; wrap?: boolean; hflex?: string; vflex?: string };
  grid?: { cell: [number, number]; gap?: number | [number, number]; h?: string; v?: string };
  clip?: boolean;
  aspect?: number;
  limit?: { min?: [number, number]; max?: [number, number] };
  anim?: { show?: string; duration?: number; easing?: string; loop?: string };
}

export function box(name: string, o: BoxOpts = {}, kids: Spec[] = []): Spec {
  const mods: Spec[] = [];
  if (o.corner) mods.push(mod("UICorner", { RadiusRole: o.corner, CornerRadius: { Scale: 0, Offset: 8 } }));
  if (o.stroke) {
    const [role, mul, a] = typeof o.stroke === "string" ? [o.stroke, 1, 1] : [o.stroke[0], o.stroke[1], o.stroke[2] ?? 1];
    mods.push(mod("UIStroke", { Color: "#ffffff", ColorRole: role, ThicknessMul: mul, StrokeAlpha: a, Thickness: 2, ApplyStrokeMode: "Border", Transparency: 1 - a }));
  }
  if (o.shadow) mods.push(mod("UIShadow", { Color: "#000000", ColorRole: "shadow", Elevation: o.shadow, Blur: 16, OffsetY: 6, Transparency: 0.5 }));
  if (o.gradient) mods.push(mod("UIGradient", { Color: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#bbbbbb" }], Rotation: 90, GradRole: o.bg ?? "surface", GradStrength: Math.min(o.gradient, 0.5) }));
  if (o.blur) mods.push(mod("UIBlur", { Radius: 12 }));
  if (o.pad !== undefined) {
    const [x, y] = typeof o.pad === "number" ? [o.pad, o.pad] : o.pad;
    mods.push(mod("UIPadding", { PaddingLeft: { Scale: 0, Offset: x }, PaddingRight: { Scale: 0, Offset: x }, PaddingTop: { Scale: 0, Offset: y }, PaddingBottom: { Scale: 0, Offset: y } }));
  }
  if (o.list) {
    const l = o.list;
    mods.push(mod("UIListLayout", { FillDirection: l.dir ?? "Vertical", Padding: { Scale: 0, Offset: l.gap ?? 8 }, HorizontalAlignment: l.h ?? "Left", VerticalAlignment: l.v ?? "Top", SortOrder: "LayoutOrder", ...(l.wrap ? { Wraps: true } : {}), ...(l.hflex ? { HorizontalFlex: l.hflex } : {}), ...(l.vflex ? { VerticalFlex: l.vflex } : {}) }));
  }
  if (o.grid) {
    const g = o.grid;
    const gap = typeof g.gap === "number" ? [g.gap, g.gap] : (g.gap ?? [8, 8]);
    mods.push(mod("UIGridLayout", { CellSize: { X: { Scale: 0, Offset: g.cell[0] }, Y: { Scale: 0, Offset: g.cell[1] } }, CellPadding: { X: { Scale: 0, Offset: gap[0] }, Y: { Scale: 0, Offset: gap[1] } }, SortOrder: "LayoutOrder", HorizontalAlignment: g.h ?? "Left", VerticalAlignment: g.v ?? "Top" }));
  }
  if (o.aspect) mods.push(mod("UIAspectRatioConstraint", { AspectRatio: o.aspect }));
  if (o.limit) mods.push(mod("UISizeConstraint", { MinSize: { X: o.limit.min?.[0] ?? 0, Y: o.limit.min?.[1] ?? 0 }, MaxSize: { X: o.limit.max?.[0] ?? 9999, Y: o.limit.max?.[1] ?? 9999 } }));
  if (o.anim) mods.push(mod("UIAnimation", { ...(o.anim.show ? { Show: o.anim.show } : {}), ...(o.anim.loop ? { Loop: o.anim.loop } : {}), Duration: o.anim.duration ?? 0.3, Easing: o.anim.easing ?? "Back" }));
  const s: Spec = {
    cls: o.cls ?? "Frame", name, ...(o.bg ? { bg: o.bg } : {}), ...place(o),
    props: {
      BorderSizePixel: 0,
      BackgroundTransparency: o.bg ? (o.alpha === "panel" ? 0 : (o.alpha ?? 0)) : 1,
      ...(o.bg && o.alpha === "panel" ? { PanelAlpha: true } : {}),
      ...(o.clip ? { ClipsDescendants: true } : {}),
      ...(o.cls === "ScrollingFrame" ? { CanvasSize: { X: { Scale: 0, Offset: 0 }, Y: { Scale: 0, Offset: 0 } }, AutomaticCanvasSize: "Y", ScrollBarThickness: 6 } : {}),
      ...extra(o),
    },
    children: [...mods, ...kids],
  };
  if (!o.size && !o.cls) (s as { size?: Pos }).size = [1, 0, 1, 0];
  return s;
}

export interface LabelOpts extends Common {
  px?: number;
  role?: string;
  font?: "heading" | "body";
  align?: "Left" | "Center" | "Right";
  valign?: "Top" | "Center" | "Bottom";
  wrap?: boolean;
  /** cień pod literami (czytelność na scenie 3D) */
  shadow?: boolean;
  /** obwódka liter 0-1 (krycie) */
  outline?: number;
  /** napis zmniejsza się, by zmieścić się w polu */
  fit?: number;
  truncate?: boolean;
  rich?: boolean;
}

export function label(name: string, text: string, o: LabelOpts = {}): Spec {
  const px = o.px ?? 22;
  const kids: Spec[] = o.fit ? [mod("UITextSizeConstraint", { MaxTextSize: px, MinTextSize: o.fit })] : [];
  return {
    cls: "TextLabel", name, text, fg: o.role ?? "text", ...place({ ...o, size: o.size ?? [1, 0, 0, Math.round(px * 1.45)] }),
    props: {
      BackgroundTransparency: 1, TextSize: px, MinTextPx: 11, FontRole: o.font ?? "body", TextXAlignment: o.align ?? "Left", TextYAlignment: o.valign ?? "Center", TextWrapped: o.wrap ?? false,
      ...(o.fit ? { TextScaled: true } : {}), ...(o.shadow ? { TextShadow: true } : {}), ...(o.outline ? { TextStrokeTransparency: 1 - o.outline, TextStrokeColor3: "#000000" } : {}),
      ...(o.truncate ? { TextTruncate: "AtEnd" } : {}), ...(o.rich ? { RichText: true } : {}), ...extra(o),
    },
    children: kids,
  };
}

export function icon(name: string, ic: string, o: Common & { px?: number; role?: string; color?: string } = {}): Spec {
  const px = o.px ?? 28;
  return { cls: "ImageLabel", name, icon: ic, ...place({ ...o, size: o.size ?? [0, px, 0, px] }), props: { BackgroundTransparency: 1, ...(o.color ? { ImageColor3: o.color } : { ImageRole: o.role ?? "text" }), ...extra(o) } };
}

/** pastylka HUD: ikona i wartość (napis nazywa się `name`, bo skrypt ustawia go setGuiText) */
export function chip(name: string, ic: string, text: string, o: Common & { w?: number; h?: number; role?: string; px?: number; label?: string; tone?: "panel" | "accent" | "danger" | "success" | "warn"; align?: "Left" | "Center" | "Right" } = {}): Spec {
  const h = o.h ?? 44;
  const bg = o.tone === "accent" ? "accent" : o.tone === "danger" ? "danger" : o.tone === "success" ? "success" : o.tone === "warn" ? "warn" : "surface";
  const onBg = bg === "surface" ? "text" : "primaryText";
  const ir = bg === "surface" ? (o.role ?? "warn") : "primaryText";
  return box(name + "Tlo", { ...o, size: o.size ?? [0, o.w ?? 168, 0, h], bg, alpha: bg === "surface" ? "panel" : 0, corner: "pill", stroke: bg === "surface" ? ["stroke", 0.8, 0.85] : undefined, shadow: 1, blur: bg === "surface" }, [
    icon(name + "Ikona", ic, { pos: [0, h * 0.32, 0.5, 0], anchor: [0, 0.5], px: Math.round(h * 0.56), role: ir }),
    label(name, text, { pos: [0, h * 1.08, 0, 0], size: [1, -(h * 1.08 + h * 0.35), 1, 0], px: o.px ?? Math.round(h * 0.52), font: "heading", role: onBg, align: o.align ?? "Left", fit: Math.round(h * 0.3) }),
  ]);
}

export interface BtnOpts extends Common {
  variant?: "primary" | "secondary" | "danger" | "success" | "ghost" | "accent";
  icon?: string;
  /** ikona przy lewej krawędzi zamiast przy napisie (gdy skrypt zmienia napis) */
  iconLeft?: boolean;
  px?: number;
  h?: number;
  w?: number;
  /** akcja bez skryptu */
  action?: { type: "close" | "open" | "level" | "place" | "rooms" | "exit"; target?: string };
}

export function btn(name: string, text: string, o: BtnOpts = {}, kids: Spec[] = []): Spec {
  const props: Record<string, unknown> = { ...(o.action ? { Action: o.action } : {}), ...extra(o) };
  return { component: "button", name, text, variant: o.variant ?? "primary", px: o.px ?? 26, ...(o.icon ? { icon: o.icon } : {}), ...(o.iconLeft ? { iconLeft: true } : {}), ...place({ ...o, size: o.size ?? (o.w ? [0, o.w, 0, o.h ?? 64] : [1, 0, 0, o.h ?? 64]) }), props: { TextSize: o.px ?? 26, MinTextPx: 11, ...props }, ...(kids.length ? { children: kids } : {}) };
}

export function iconBtn(name: string, ic: string, o: Common & { variant?: BtnOpts["variant"]; px?: number; tip?: string; action?: BtnOpts["action"] } = {}): Spec {
  const px = o.px ?? 52;
  return { component: "icon-button", name, icon: ic, ...(o.variant ? { variant: o.variant } : {}), size: o.size ?? [0, px, 0, px], ...(o.pos ? { pos: o.pos } : {}), ...(o.anchor ? { anchor: o.anchor } : {}), props: { ...(o.action ? { Action: o.action } : {}), ...(o.tip ? { Tooltip: o.tip } : {}), ...extra(o) } };
}

/** pasek postępu / życia (Behavior Bar: skrypt zmienia Value); napis na pasku = label */
export function bar(name: string, o: Common & { value?: number; max?: number; role?: string; text?: string; h?: number } = {}): Spec {
  return { component: "progress", name, value: o.value ?? 60, max: o.max ?? 100, role: o.role ?? "success", label: o.text ?? "", ...place({ ...o, size: o.size ?? [1, 0, 0, o.h ?? 26] }), props: extra(o) };
}

/** cienka linia */
export const divider = (o: Common = {}): Spec => box("Linia", { ...o, size: o.size ?? [1, 0, 0, 2], bg: "stroke", alpha: 0.55 });

/** małe etykiety nad wartościami (np. "CZAS") */
export const caption = (name: string, text: string, o: LabelOpts = {}): Spec => label(name, text, { px: 15, role: "muted", font: "heading", ...o });

/** przyciemnienie tła za oknem modalnym */
export const dim = (alpha = 0.5): Spec => box("Tlo", { bg: "#000000", alpha: 1 - alpha, props: { Active: true } });

/** okno z paskiem tytułu i przyciskiem zamknięcia; dzieci trafiają do ciała okna (Tresc) */
export function windowSpec(name: string, title: string, o: Common & { closable?: boolean; w?: number; h?: number } = {}, kids: Spec[] = []): Spec {
  const size: Pos = o.size ?? [0, o.w ?? 720, 0, o.h ?? 480];
  return { component: "window", name, title, size, ...(o.pos ? { pos: o.pos } : {}), ...(o.anchor ? { anchor: o.anchor } : {}), ...(o.closable === false ? { closable: false } : {}), props: extra(o), children: kids };
}

/** karta w oknie: lekko jaśniejsza płyta z obwódką */
export const card = (name: string, o: BoxOpts = {}, kids: Spec[] = []): Spec => box(name, { bg: "surface2", corner: "md", stroke: ["stroke", 0.7, 0.55], ...o }, kids);

/** plakietka (NOWE, -20%) */
export function badge(name: string, text: string, o: Common & { role?: string; w?: number } = {}): Spec {
  return { component: "badge", name, text, role: o.role ?? "danger", ...place({ ...o, size: o.size ?? [0, o.w ?? 74, 0, 26] }), props: extra(o) };
}

// ---------- składanie GUI ----------

export interface GuiOpts {
  open?: boolean;
  modal?: boolean;
  order?: number;
  where?: string;
  /** domyślnie true: piksele skalują się z ekranem (wzorzec 1280x720) */
  design?: boolean;
  world?: GuiDef["world"];
}

/** GUI z opisu; id węzłów są stałe (kolejne numery), żeby skrót gry na serwerze zmieniał się tylko razem z jej wyglądem */
export function makeGui(gid: string, name: string, theme: GuiTheme, spec: Spec[], o: GuiOpts = {}): GuiDef {
  const raw = specToTree(spec, { theme });
  const ids = new Map(raw.map((n, i) => [n.id, `${gid}.${i.toString(36)}`]));
  const tree = raw.map((n) => ({ ...n, id: ids.get(n.id)!, ...(n.parent ? { parent: ids.get(n.parent)! } : {}) }));
  // cel dotyku: przycisk o stałym rozmiarze w pikselach ma co najmniej MIN_TAP px (na telefonie to ok. 36 px); NoMinTap wyłącza
  if (o.design !== false)
    for (const n of tree) {
      if ((n.cls !== "TextButton" && n.cls !== "ImageButton") || n.props.NoMinTap === true) continue;
      const s = n.props.Size as { X: { Scale: number; Offset: number }; Y: { Scale: number; Offset: number } } | undefined;
      if (!s) continue;
      const fix = (d: { Scale: number; Offset: number }) => (d.Scale === 0 && d.Offset > 0 && d.Offset < MIN_TAP ? { Scale: 0, Offset: MIN_TAP } : d);
      const fixed = { X: fix(s.X), Y: fix(s.Y) };
      if (fixed.X !== s.X || fixed.Y !== s.Y) n.props = { ...n.props, Size: fixed };
    }
  return {
    id: gid, name, open: o.open === true, elements: [], tree, theme: theme.id, design: o.design !== false,
    ...(o.modal ? { modal: true } : {}), ...(o.order !== undefined ? { order: o.order } : {}), ...(o.where ? { where: o.where } : {}), ...(o.world ? { world: o.world } : {}),
  };
}
