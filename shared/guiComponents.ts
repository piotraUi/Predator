// Gotowe komponenty GUI: okno, przyciski, przełącznik, suwak, paski, zakładki, ekwipunek, karta sklepu, dialog, powiadomienie,
// podpowiedź, pasek skrótów, pasek życia... Każdy to zwykłe drzewo węzłów (GuiNode) z rolami motywu (guiThemes.ts), więc
// po wstawieniu można go dowolnie zmieniać, a zmiana motywu przekolorowuje całość.
import type { GuiNode } from "./guiTree.ts";
import { applyTheme, themeById, type GuiTheme } from "./guiThemes.ts";
import type { LuaValue } from "./scripting/lua.ts";
import { textWidth } from "./guiLint.ts";

type Props = Record<string, LuaValue>;
export type UD2 = { X: { Scale: number; Offset: number }; Y: { Scale: number; Offset: number } };
export const ud = (xs: number, xo: number, ys: number, yo: number): UD2 => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
const v2 = (x: number, y: number) => ({ X: x, Y: y });
const px = (n: number) => ({ Scale: 0, Offset: n });

export interface PlaceOpts {
  position?: UD2;
  size?: UD2;
  anchor?: { X: number; Y: number };
  /** nazwa korzenia komponentu (dla skryptów) */
  name?: string;
  layoutOrder?: number;
}

export type Variant = "primary" | "secondary" | "danger" | "success" | "ghost" | "accent";
const VARIANT: Record<Variant, { bg: string; text: string }> = {
  primary: { bg: "primary", text: "primaryText" },
  secondary: { bg: "surface2", text: "text" },
  danger: { bg: "danger", text: "primaryText" },
  success: { bg: "success", text: "primaryText" },
  accent: { bg: "accent", text: "primaryText" },
  ghost: { bg: "surface", text: "text" },
};

let uid = 0;
const stamp = () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);

/** Buduje poddrzewa w jednym GUI; motyw wpływa na wygląd przycisków i paneli już przy tworzeniu */
export class GuiBuilder {
  readonly nodes: GuiNode[] = [];
  private prefix: string;
  constructor(public theme: GuiTheme = themeById("glass"), prefix?: string) {
    this.prefix = prefix ?? `c${stamp()}_`;
  }

  add(cls: string, name: string, parent: string | null, props: Props = {}): string {
    const id = `${this.prefix}${++uid}`;
    this.nodes.push({ id, cls, name, props, ...(parent ? { parent } : {}) });
    return id;
  }

  /** zwykły element: pozycja i rozmiar w UDim2 */
  frame(name: string, parent: string | null, o: { pos?: UD2; size?: UD2; anchor?: { X: number; Y: number }; bg?: string; alpha?: number; props?: Props; cls?: string } = {}) {
    return this.add(o.cls ?? "Frame", name, parent, {
      Position: o.pos ?? ud(0, 0, 0, 0), Size: o.size ?? ud(1, 0, 1, 0), BackgroundTransparency: o.bg ? (o.alpha ?? 0) : 1, BorderSizePixel: 0,
      ...(o.bg ? { BackgroundColor3: this.theme.colors[o.bg as keyof GuiTheme["colors"]] ?? o.bg, BgRole: o.bg } : {}),
      ...(o.anchor ? { AnchorPoint: o.anchor } : {}), ...o.props,
    });
  }

  private place(props: Props, o: PlaceOpts) {
    if (o.position) props.Position = o.position;
    if (o.size) props.Size = o.size;
    if (o.anchor) props.AnchorPoint = o.anchor;
    if (o.layoutOrder !== undefined) props.LayoutOrder = o.layoutOrder;
    return props;
  }

  corner(parent: string, role: "none" | "sm" | "md" | "lg" | "pill" = "md") {
    const r = role === "pill" ? { Scale: 0.5, Offset: 0 } : px(role === "none" ? 0 : this.theme.radius[role === "sm" ? 0 : role === "md" ? 1 : 2]);
    this.add("UICorner", "Corner", parent, { CornerRadius: r, RadiusRole: role });
  }

  stroke(parent: string, role = "stroke", mul = 1, alpha = 1, extra: Props = {}) {
    const t = this.theme;
    return this.add("UIStroke", "Stroke", parent, {
      Color: t.colors[role as keyof GuiTheme["colors"]] ?? role, ColorRole: role, ApplyStrokeMode: "Border", Thickness: Math.max(0, t.stroke * mul), ThicknessMul: mul,
      Transparency: 1 - alpha * (t.id === "glass" ? 0.18 : 1), StrokeAlpha: alpha, ...extra,
    });
  }

  shadow(parent: string, elevation = 1, role = "shadow") {
    const t = this.theme;
    const glow = t.shadow.glow;
    const col = glow ? t.colors[role === "shadow" ? "primary" : (role as keyof GuiTheme["colors"])] : t.colors.shadow;
    this.add("UIShadow", "Shadow", parent, {
      Color: col, ColorRole: glow && role === "shadow" ? "primary" : role, Elevation: elevation, Blur: Math.round(t.shadow.blur * (0.6 + elevation * 0.4)), OffsetX: 0,
      OffsetY: Math.round(t.shadow.y * elevation), Transparency: 1 - Math.min(1, t.shadow.alpha * (glow ? 1 : 0.8)), Enabled: elevation > 0,
    });
  }

  gradient(parent: string, role: string, strength = 1) {
    const dark = Math.round(255 * (1 - 0.32 * strength)).toString(16).padStart(2, "0");
    this.add("UIGradient", "Gradient", parent, { Color: [{ t: 0, c: "#ffffff" }, { t: 1, c: `#${dark}${dark}${dark}` }], Rotation: 90, GradRole: role, GradStrength: strength, Enabled: this.theme.gradient });
  }

  blur(parent: string) {
    if (this.theme.blur > 0) this.add("UIBlur", "Blur", parent, { Radius: this.theme.blur });
  }

  padding(parent: string, all: number, y = all) {
    this.add("UIPadding", "Padding", parent, { PaddingLeft: px(all), PaddingRight: px(all), PaddingTop: px(y), PaddingBottom: px(y) });
  }

  list(parent: string, o: { dir?: "Vertical" | "Horizontal"; gap?: number; h?: string; v?: string; wrap?: boolean; hflex?: string; vflex?: string } = {}) {
    return this.add("UIListLayout", "List", parent, {
      FillDirection: o.dir ?? "Vertical", Padding: px(o.gap ?? 8), HorizontalAlignment: o.h ?? "Left", VerticalAlignment: o.v ?? "Top", SortOrder: "LayoutOrder",
      ...(o.wrap ? { Wraps: true } : {}), ...(o.hflex ? { HorizontalFlex: o.hflex } : {}), ...(o.vflex ? { VerticalFlex: o.vflex } : {}),
    });
  }

  states(parent: string, hover: Props, pressed: Props, extra: Props = {}) {
    if (Object.keys(hover).length) this.add("UIState", "Hover", parent, { State: "Hover", Props: hover });
    if (Object.keys(pressed).length) this.add("UIState", "Pressed", parent, { State: "Pressed", Props: pressed });
    for (const [k, p] of Object.entries(extra)) this.add("UIState", k, parent, { State: k, Props: p as Props });
    this.add("UIAnimation", "Transition", parent, { Transition: 0.14, Easing: "Quad" });
  }

  sound(parent: string, click = "click", hover = "") {
    this.add("UISound", "Sound", parent, { Click: click, Hover: hover });
  }

  text(name: string, parent: string | null, text: string, o: { pos?: UD2; size?: UD2; role?: string; px?: number; font?: "heading" | "body"; align?: string; valign?: string; wrapped?: boolean; scaled?: boolean; props?: Props } = {}) {
    const t = this.theme;
    return this.add("TextLabel", name, parent, {
      Position: o.pos ?? ud(0, 0, 0, 0), Size: o.size ?? ud(1, 0, 0, Math.round((o.px ?? 18) * 1.4)), BackgroundTransparency: 1, Text: text,
      TextColor3: t.colors[(o.role ?? "text") as keyof GuiTheme["colors"]], TextRole: o.role ?? "text", TextSize: o.px ?? 18, Font: o.font === "heading" ? t.heading : t.body, FontRole: o.font ?? "body",
      TextXAlignment: o.align ?? "Left", TextYAlignment: o.valign ?? "Center", TextWrapped: o.wrapped ?? false, MinTextPx: 11, ...(o.scaled ? { TextScaled: true } : {}), ...o.props,
    });
  }

  icon(name: string, parent: string | null, icon: string, o: { pos?: UD2; size?: UD2; role?: string; anchor?: { X: number; Y: number } } = {}) {
    const t = this.theme;
    return this.add("ImageLabel", name, parent, {
      Position: o.pos ?? ud(0, 0, 0, 0), Size: o.size ?? ud(0, 24, 0, 24), BackgroundTransparency: 1, Image: "icon:" + icon, ImageColor3: t.colors[(o.role ?? "text") as keyof GuiTheme["colors"]], ImageRole: o.role ?? "text",
      ...(o.anchor ? { AnchorPoint: o.anchor } : {}),
    });
  }

  // ---------- komponenty ----------

  /** okno z paskiem tytułu; zwraca { id, body } - do body wstawia się zawartość */
  window(title: string, o: PlaceOpts & { closable?: boolean; draggable?: boolean; max?: [number, number]; min?: [number, number] } = {}) {
    const t = this.theme;
    const size = o.size ?? ud(0.5, 0, 0.62, 0);
    const root = this.add("Frame", o.name ?? "Okno", null, this.place({
      Position: ud(0.5, 0, 0.5, 0), AnchorPoint: v2(0.5, 0.5), Size: size, BackgroundColor3: t.colors.surface, BgRole: "surface", PanelAlpha: true, BackgroundTransparency: t.panelAlpha, BorderSizePixel: 0, Component: "Window",
    }, o));
    this.corner(root, "lg");
    this.stroke(root, "stroke", 1, t.id === "glass" ? 0.9 : 1);
    this.shadow(root, 3);
    this.blur(root);
    this.gradient(root, "surface", 0.5);
    this.add("UISizeConstraint", "Limit", root, { MinSize: v2(o.min?.[0] ?? 300, o.min?.[1] ?? 220), MaxSize: v2(o.max?.[0] ?? 820, o.max?.[1] ?? 640) });
    this.add("UIAnimation", "Pokaz", root, { Show: "Pop", Duration: 0.28, Easing: "Back" });
    const head = this.add("Frame", "Pasek", root, { Size: ud(1, 0, 0, 56), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BackgroundTransparency: t.id === "glass" ? 0.4 : 0, BorderSizePixel: 0, ...(o.draggable !== false ? { Behavior: "Drag", DragTarget: "parent" } : {}) });
    this.add("UICorner", "Corner", head, { CornerRadius: px(t.radius[2]), RadiusRole: "lg" });
    // dolne rogi paska są proste: zakrywa je pasek-pokrywka
    this.add("Frame", "Pokrywka", head, { Position: ud(0, 0, 1, -t.radius[2]), Size: ud(1, 0, 0, t.radius[2]), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BackgroundTransparency: t.id === "glass" ? 0.4 : 0, BorderSizePixel: 0 });
    this.text("Tytul", head, title, { pos: ud(0, 20, 0, 0), size: ud(1, o.closable === false ? -40 : -84, 1, 0), px: 24, font: "heading", props: { TextTruncate: "AtEnd" } });
    if (o.closable !== false) {
      const x = this.iconButton("Zamknij", head, "close", { variant: "danger", size: 36, position: ud(1, -12, 0.5, 0), anchor: v2(1, 0.5) });
      const n = this.nodes.find((q) => q.id === x)!;
      n.props.Action = { type: "close" };
    }
    const body = this.add("Frame", "Tresc", root, { Position: ud(0, 0, 0, 56), Size: ud(1, 0, 1, -56), BackgroundTransparency: 1, BorderSizePixel: 0, ClipsDescendants: true });
    this.padding(body, 20, 16);
    return { id: root, body };
  }

  button(text: string, parent: string | null, o: PlaceOpts & { variant?: Variant; icon?: string; px?: number; height?: number; iconLeft?: boolean } = {}) {
    const t = this.theme;
    const v = VARIANT[o.variant ?? "primary"];
    const ghost = o.variant === "ghost";
    const outline = t.button === "outline";
    const bgRole = outline && !ghost ? "surface2" : v.bg;
    const textRole = outline && !ghost ? (o.variant === "secondary" || !o.variant ? "primary" : v.bg) : v.text;
    const id = this.add("TextButton", o.name ?? text.slice(0, 24), parent, this.place({
      Size: ud(0, 180, 0, o.height ?? 48), Position: ud(0, 0, 0, 0), BackgroundColor3: t.colors[bgRole as keyof GuiTheme["colors"]], BgRole: bgRole, BorderSizePixel: 0, Text: text,
      TextColor3: t.colors[textRole as keyof GuiTheme["colors"]], TextRole: textRole, TextSize: o.px ?? 20, MinTextPx: 11, Font: t.heading, FontRole: "heading", AutoButtonColor: false, Component: "Button", Variant: o.variant ?? "primary",
    }, o));
    const look = t.button;
    this.corner(id, look === "pixel" ? "none" : "md");
    if (look === "chunky" || look === "pixel") {
      this.add("UIStroke", "Stroke", id, { Color: t.colors.shadow, ColorRole: bgRole, ShadeOf: bgRole, Shade: -0.55, ApplyStrokeMode: "Border", Thickness: look === "pixel" ? t.stroke : Math.max(2, t.stroke - 1), ThicknessMul: look === "pixel" ? 1 : 0.8 });
      this.shadow(id, 1);
      if (look === "chunky") this.gradient(id, bgRole, 0.55);
    } else if (look === "neon" || look === "outline") {
      this.add("UIStroke", "Stroke", id, { Color: t.colors[textRole as keyof GuiTheme["colors"]], ColorRole: textRole, ApplyStrokeMode: "Border", Thickness: t.stroke, ThicknessMul: 1 });
      if (look === "neon") this.shadow(id, 1, textRole);
    } else if (look === "glass") {
      this.add("UIStroke", "Stroke", id, { Color: "#ffffff", ColorRole: "text", ApplyStrokeMode: "Border", Thickness: 1, Transparency: 0.82 });
      this.add("UIGradient", "Gradient", id, { Color: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#c8c8c8" }], Rotation: 90, GradRole: bgRole, GradStrength: 1, Enabled: true });
    } else if (!ghost) this.shadow(id, 1);
    this.states(id, { Brightness: 1.12, Scale: 1.03 }, { Brightness: 0.88, Scale: 0.97, OffsetY: 2 });
    this.sound(id, "click", "hover");
    this.add("UITextSizeConstraint", "Max", id, { MaxTextSize: 40, MinTextSize: 8 });
    if (o.icon) {
      // tekst jest przesunięty o pół (ikona + odstęp), ikona stoi tuż przed jego lewą krawędzią
      const px = o.px ?? 20;
      const ic = Math.round(px * 1.15), gap = Math.round(px * 0.4);
      if (o.iconLeft) {
        // napis zmienia się w grze (skrypt): ikona stoi przy lewej krawędzi, napis zaczyna się za nią
        const lead = 20;
        this.add("UIPadding", "Padding", id, { PaddingLeft: { Scale: 0, Offset: lead + ic + gap } });
        this.nodes.find((n) => n.id === id)!.props.TextXAlignment = "Left";
        this.icon("Ikona", id, o.icon, { pos: ud(0, -(ic / 2 + gap), 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0, ic, 0, ic), role: textRole });
        return id;
      }
      const half = textWidth(text, px, t.heading) / 2;
      this.add("UIPadding", "Padding", id, { PaddingLeft: { Scale: 0, Offset: ic + gap } });
      this.icon("Ikona", id, o.icon, { pos: ud(0.5, -half - gap * 0.5 - (ic + gap) / 2, 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0, ic, 0, ic), role: textRole });
    }
    return id;
  }

  iconButton(name: string, parent: string | null, icon: string, o: Omit<PlaceOpts, "size"> & { variant?: Variant; size?: number } = {}) {
    const t = this.theme;
    const v = VARIANT[o.variant ?? "secondary"];
    const s = o.size ?? 44;
    const id = this.add("ImageButton", name, parent, this.place({
      Size: ud(0, s, 0, s), BackgroundColor3: t.colors[v.bg as keyof GuiTheme["colors"]], BgRole: v.bg, BorderSizePixel: 0, Image: "", AutoButtonColor: false, Component: "IconButton",
    }, { ...o, size: undefined }));
    this.corner(id, "md");
    if (t.button === "chunky" || t.button === "pixel") this.add("UIStroke", "Stroke", id, { Color: t.colors.shadow, ShadeOf: v.bg, Shade: -0.55, ColorRole: v.bg, ApplyStrokeMode: "Border", Thickness: Math.max(2, t.stroke - 1), ThicknessMul: 0.8 });
    this.icon("Ikona", id, icon, { pos: ud(0.5, 0, 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0.55, 0, 0.55, 0), role: v.text });
    this.states(id, { Brightness: 1.15, Scale: 1.06 }, { Brightness: 0.85, Scale: 0.94 });
    this.sound(id, "click", "hover");
    return id;
  }

  toggle(label: string, parent: string | null, o: PlaceOpts & { value?: boolean } = {}) {
    const t = this.theme;
    const row = this.add("Frame", o.name ?? label, parent, this.place({ Size: ud(1, 0, 0, 44), BackgroundTransparency: 1, BorderSizePixel: 0, Component: "ToggleRow" }, o));
    this.text("Etykieta", row, label, { size: ud(1, -76, 1, 0), px: 20 });
    const track = this.add("Frame", "Przelacznik", row, {
      Position: ud(1, 0, 0.5, 0), AnchorPoint: v2(1, 0.5), Size: ud(0, 60, 0, 32), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Active: true, Behavior: "Toggle", Value: o.value === true, Component: "Toggle",
    });
    this.corner(track, "pill");
    this.add("UIStroke", "Stroke", track, { Color: t.colors.stroke, ColorRole: "stroke", ApplyStrokeMode: "Border", Thickness: 1, Transparency: 0.4 });
    this.add("UIState", "Wlaczony", track, { State: "Selected", Props: { BackgroundColor3: t.colors.success } });
    this.add("UIAnimation", "Przejscie", track, { Transition: 0.2, Easing: "Back" });
    this.sound(track, "toggle");
    const knob = this.add("Frame", "Knob", track, { Position: ud(0, 4, 0.5, 0), AnchorPoint: v2(0, 0.5), Size: ud(0, 24, 0, 24), BackgroundColor3: "#ffffff", BorderSizePixel: 0 });
    this.corner(knob, "pill");
    this.add("UIAnimation", "Przejscie", knob, { Transition: 0.2, Easing: "Back" });
    this.shadow(knob, 1);
    return row;
  }

  slider(label: string, parent: string | null, o: PlaceOpts & { min?: number; max?: number; value?: number; step?: number } = {}) {
    const t = this.theme;
    const row = this.add("Frame", o.name ?? label, parent, this.place({ Size: ud(1, 0, 0, 56), BackgroundTransparency: 1, BorderSizePixel: 0, Component: "SliderRow" }, o));
    this.text("Etykieta", row, label, { size: ud(1, -60, 0, 24), px: 18 });
    this.text("Wartosc", row, String(o.value ?? 50), { pos: ud(1, -60, 0, 0), size: ud(0, 60, 0, 24), px: 18, align: "Right", role: "muted", props: { Behavior: "ShowValue" } });
    const track = this.add("Frame", "Suwak", row, {
      Position: ud(0, 0, 0, 36), Size: ud(1, 0, 0, 10), BackgroundColor3: t.colors.text, BgRole: "text", BackgroundTransparency: 0.82, BorderSizePixel: 0, Active: true, Behavior: "Slider", Min: o.min ?? 0, Max: o.max ?? 100, Step: o.step ?? 1, Value: o.value ?? 50, Component: "Slider",
    });
    this.corner(track, "pill");
    const fill = this.add("Frame", "Fill", track, { Size: ud(0, 0, 1, 0), BackgroundColor3: t.colors.primary, BgRole: "primary", BorderSizePixel: 0 });
    this.corner(fill, "pill");
    this.gradient(fill, "primary", 0.6);
    const knob = this.add("Frame", "Knob", track, { Position: ud(0, 0, 0.5, 0), AnchorPoint: v2(0, 0.5), Size: ud(0, 24, 0, 24), BackgroundColor3: "#ffffff", BorderSizePixel: 0 });
    this.corner(knob, "pill");
    this.add("UIStroke", "Stroke", knob, { Color: t.colors.primary, ColorRole: "primary", ApplyStrokeMode: "Border", Thickness: 3 });
    this.shadow(knob, 1);
    return row;
  }

  progressBar(parent: string | null, o: PlaceOpts & { value?: number; max?: number; role?: string; label?: string; icon?: string; height?: number } = {}) {
    const t = this.theme;
    const role = o.role ?? "success";
    const h = o.height ?? 26;
    const bar = this.add("Frame", o.name ?? "Pasek", parent, this.place({
      Size: ud(1, 0, 0, h), BackgroundColor3: t.colors.text, BgRole: "text", BackgroundTransparency: 0.82, BorderSizePixel: 0, Behavior: "Bar", Min: 0, Max: o.max ?? 100, Value: o.value ?? 60, Component: "ProgressBar",
    }, o));
    this.corner(bar, "pill");
    this.add("UIStroke", "Stroke", bar, { Color: t.colors.stroke, ColorRole: "stroke", ApplyStrokeMode: "Border", Thickness: Math.max(1, t.stroke - 1), ThicknessMul: 0.7, Transparency: 0.3 });
    const fill = this.add("Frame", "Fill", bar, { Position: ud(0, 2, 0, 2), Size: ud(1, -4, 1, -4), BackgroundColor3: t.colors[role as keyof GuiTheme["colors"]], BgRole: role, BorderSizePixel: 0 });
    this.corner(fill, "pill");
    this.gradient(fill, role, 0.7);
    this.add("UIAnimation", "Przejscie", fill, { Transition: 0.35, Easing: "Quad" });
    if (o.label !== undefined) this.text("Napis", bar, o.label, { size: ud(1, 0, 1, 0), px: Math.max(12, h - 12), align: "Center", font: "heading", role: "primaryText", props: { ZIndex: 3, TextStrokeTransparency: 0.6 } });
    return bar;
  }

  healthBar(parent: string | null, o: PlaceOpts & { value?: number; max?: number; role?: string; icon?: string } = {}) {
    const t = this.theme;
    const root = this.add("Frame", o.name ?? "Zdrowie", parent, this.place({ Size: ud(0, 260, 0, 40), BackgroundTransparency: 1, BorderSizePixel: 0, Component: "HealthBar" }, o));
    const ic = this.add("Frame", "Ikona", root, { Size: ud(0, 40, 0, 40), BackgroundColor3: t.colors.danger, BgRole: "danger", BorderSizePixel: 0 });
    this.corner(ic, "pill");
    this.stroke(ic, "stroke", 0.8);
    this.icon("Serce", ic, o.icon ?? "heart", { pos: ud(0.5, 0, 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0.6, 0, 0.6, 0), role: "primaryText" });
    this.progressBar(root, { name: "Pasek", position: ud(0, 30, 0.5, 0), anchor: v2(0, 0.5), size: ud(1, -30, 0, 28), value: o.value ?? 75, max: o.max ?? 100, role: o.role ?? "danger", label: `${o.value ?? 75}/${o.max ?? 100}`, height: 28 });
    return root;
  }

  counter(text: string, icon: string, parent: string | null, o: PlaceOpts & { role?: string } = {}) {
    const t = this.theme;
    const id = this.add("Frame", o.name ?? "Licznik", parent, this.place({ Size: ud(0, 150, 0, 40), BackgroundColor3: t.colors.surface, BgRole: "surface", PanelAlpha: true, BackgroundTransparency: Math.max(0.1, t.panelAlpha), BorderSizePixel: 0, Component: "Counter" }, o));
    this.corner(id, "pill");
    this.stroke(id, "stroke", 0.8);
    this.shadow(id, 1);
    this.blur(id);
    this.icon("Ikona", id, icon, { pos: ud(0, 12, 0.5, 0), anchor: v2(0, 0.5), size: ud(0, 24, 0, 24), role: o.role ?? "warn" });
    this.text("Wartosc", id, text, { pos: ud(0, 44, 0, 0), size: ud(1, -56, 1, 0), px: 24, font: "heading", props: { TextXAlignment: "Left" } });
    return id;
  }

  badge(text: string, parent: string | null, o: PlaceOpts & { role?: string } = {}) {
    const t = this.theme;
    const role = o.role ?? "accent";
    const id = this.add("TextLabel", o.name ?? "Etykieta", parent, this.place({
      Size: ud(0, 70, 0, 24), BackgroundColor3: t.colors[role as keyof GuiTheme["colors"]], BgRole: role, BorderSizePixel: 0, Text: text, TextSize: 14, TextColor3: t.colors.primaryText, TextRole: "primaryText", Font: t.heading, FontRole: "heading", Component: "Badge",
    }, o));
    this.corner(id, "pill");
    return id;
  }

  divider(parent: string | null, o: PlaceOpts = {}) {
    return this.add("Frame", o.name ?? "Linia", parent, this.place({ Size: ud(1, 0, 0, 2), BackgroundColor3: this.theme.colors.stroke, BgRole: "stroke", BackgroundTransparency: 0.6, BorderSizePixel: 0 }, o));
  }

  textInput(placeholder: string, parent: string | null, o: PlaceOpts = {}) {
    const t = this.theme;
    const id = this.add("TextBox", o.name ?? "Pole", parent, this.place({
      Size: ud(1, 0, 0, 46), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Text: "", PlaceholderText: placeholder, TextColor3: t.colors.text, TextRole: "text", TextSize: 20, Font: t.body, FontRole: "body", TextXAlignment: "Left", ClearTextOnFocus: false, Component: "TextInput",
    }, o));
    this.corner(id, "md");
    this.padding(id, 14, 0);
    this.add("UIStroke", "Stroke", id, { Color: t.colors.stroke, ColorRole: "stroke", ApplyStrokeMode: "Border", Thickness: Math.max(1, t.stroke - 1), ThicknessMul: 0.7, Transparency: 0.3 });
    this.add("UIState", "Fokus", id, { State: "Focus", Props: { StrokeColor: t.colors.primary, Brightness: 1.1 } });
    this.add("UIAnimation", "Przejscie", id, { Transition: 0.15, Easing: "Quad" });
    return id;
  }

  dropdown(options: string[], parent: string | null, o: PlaceOpts & { value?: string } = {}) {
    const t = this.theme;
    const id = this.add("TextButton", o.name ?? "Lista", parent, this.place({
      Size: ud(1, 0, 0, 46), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Text: o.value ?? options[0] ?? "", TextColor3: t.colors.text, TextRole: "text", TextSize: 20, Font: t.body, FontRole: "body",
      TextXAlignment: "Left", AutoButtonColor: false, Behavior: "Dropdown", Options: options.join("|"), Value: o.value ?? options[0] ?? "", Component: "Dropdown",
    }, o));
    this.corner(id, "md");
    this.padding(id, 14, 0);
    this.stroke(id, "stroke", 0.7, 0.7);
    this.icon("Strzalka", id, "chevron-down", { pos: ud(1, 0, 0.5, 0), anchor: v2(1, 0.5), size: ud(0, 20, 0, 20), role: "muted" });
    this.states(id, { Brightness: 1.1 }, { Brightness: 0.9 });
    this.sound(id, "click", "");
    return id;
  }

  /** zakładki: pasek przycisków i strony; zwraca { id, pages } (pages[i] to ramka strony) */
  tabs(names: string[], parent: string | null, o: PlaceOpts = {}) {
    const t = this.theme;
    const root = this.add("Frame", o.name ?? "Zakladki", parent, this.place({ Size: ud(1, 0, 1, 0), BackgroundTransparency: 1, BorderSizePixel: 0, Behavior: "Tabs", Value: 1, Component: "Tabs" }, o));
    const bar = this.add("Frame", "PasekZakladek", root, { Size: ud(1, 0, 0, 46), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0 });
    this.corner(bar, "md");
    this.padding(bar, 4);
    this.list(bar, { dir: "Horizontal", gap: 4, hflex: "Fill" });
    names.forEach((n, i) => {
      const b = this.add("TextButton", "Zakladka" + (i + 1), bar, {
        Size: ud(0, 90, 1, 0), BackgroundTransparency: 1, BackgroundColor3: t.colors.primary, BgRole: "primary", BorderSizePixel: 0, Text: n, TextColor3: t.colors.muted, TextRole: "muted", TextSize: 18, Font: t.heading, FontRole: "heading", TabIndex: i + 1, AutoButtonColor: false,
      });
      this.add("UIFlexItem", "Flex", b, { FlexMode: "Fill" });
      this.corner(b, "sm");
      this.add("UIState", "Wybrana", b, { State: "Selected", Props: { BackgroundTransparency: 0, BackgroundColor3: t.colors.primary, TextColor3: t.colors.primaryText } });
      this.add("UIState", "Hover", b, { State: "Hover", Props: { Brightness: 1.15 } });
      this.add("UIAnimation", "Przejscie", b, { Transition: 0.15, Easing: "Quad" });
      this.sound(b, "click", "");
    });
    const pages = names.map((_, i) => this.add("Frame", "Strona" + (i + 1), root, { Position: ud(0, 0, 0, 58), Size: ud(1, 0, 1, -58), BackgroundTransparency: 1, BorderSizePixel: 0, Page: i + 1 }));
    return { id: root, pages };
  }

  /** siatka slotów (ekwipunek); items = ikona + liczba */
  inventory(parent: string | null, o: PlaceOpts & { cols?: number; slots?: number; cell?: number; items?: { icon?: string; count?: number; role?: string }[] } = {}) {
    const t = this.theme;
    const cell = o.cell ?? 72;
    const root = this.add("ScrollingFrame", o.name ?? "Ekwipunek", parent, this.place({
      Size: ud(1, 0, 1, 0), BackgroundTransparency: 1, BorderSizePixel: 0, CanvasSize: ud(0, 0, 0, 0), AutomaticCanvasSize: "Y", ScrollBarThickness: 6, Component: "Inventory",
    }, o));
    this.add("UIGridLayout", "Siatka", root, { CellSize: ud(0, cell, 0, cell), CellPadding: ud(0, 10, 0, 10), SortOrder: "LayoutOrder", HorizontalAlignment: "Center" });
    this.padding(root, 6);
    const slots = o.slots ?? 12;
    for (let i = 0; i < slots; i++) {
      const it = o.items?.[i];
      const s = this.add("TextButton", "Slot" + (i + 1), root, { BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Text: "", AutoButtonColor: false, LayoutOrder: i, SlotIndex: i + 1 });
      this.corner(s, "md");
      this.stroke(s, "stroke", 0.6, 0.5);
      this.states(s, { Brightness: 1.15, Scale: 1.05 }, { Brightness: 0.85, Scale: 0.95 }, { Selected: { StrokeColor: t.colors.primary, Brightness: 1.2 } });
      if (it?.icon) this.icon("Ikona", s, it.icon, { pos: ud(0.5, 0, 0.45, 0), anchor: v2(0.5, 0.5), size: ud(0.55, 0, 0.55, 0), role: it.role ?? "text" });
      if (it?.count && it.count > 1) this.text("Liczba", s, String(it.count), { pos: ud(1, -6, 1, -4), size: ud(0, 34, 0, 20), px: 15, align: "Right", font: "heading", props: { AnchorPoint: v2(1, 1) } });
    }
    return root;
  }

  /** karta produktu w sklepie */
  shopCard(title: string, price: string, parent: string | null, o: PlaceOpts & { icon?: string; buttonText?: string; note?: string; role?: string } = {}) {
    const t = this.theme;
    const card = this.add("Frame", o.name ?? title, parent, this.place({
      Size: ud(0, 190, 0, 250), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Component: "ShopCard",
    }, o));
    this.corner(card, "lg");
    this.stroke(card, "stroke", 0.8, 0.8);
    this.shadow(card, 1);
    const art = this.add("Frame", "Miniatura", card, { Position: ud(0.5, 0, 0, 14), AnchorPoint: v2(0.5, 0), Size: ud(1, -28, 0, 100), BackgroundColor3: t.colors.surface, BgRole: "surface", BorderSizePixel: 0 });
    this.corner(art, "md");
    this.icon("Ikona", art, o.icon ?? "gem", { pos: ud(0.5, 0, 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0, 56, 0, 56), role: o.role ?? "accent" });
    this.text("Nazwa", card, title, { pos: ud(0, 14, 0, 122), size: ud(1, -28, 0, 26), px: 20, font: "heading", props: { TextTruncate: "AtEnd" } });
    this.text("Opis", card, o.note ?? "", { pos: ud(0, 14, 0, 148), size: ud(1, -28, 0, 20), px: 14, role: "muted" });
    const buyName = "Kup" + (o.name ?? title).replace(/\s+/g, "");
    this.button(price, card, { name: buyName, position: ud(0.5, 0, 1, -14), anchor: v2(0.5, 1), size: ud(1, -28, 0, 44), variant: "success", px: 20 });
    if (o.buttonText) (this.nodes.find((n) => n.parent === card && n.name === buyName)!.props.Text = o.buttonText);
    return card;
  }

  /** hotbar: rząd slotów z numerami */
  hotbar(parent: string | null, o: PlaceOpts & { slots?: number; cell?: number; items?: (string | undefined)[] } = {}) {
    const t = this.theme;
    const cell = o.cell ?? 56;
    const n = o.slots ?? 6;
    const root = this.add("Frame", o.name ?? "Hotbar", parent, this.place({
      Position: ud(0.5, 0, 1, -16), AnchorPoint: v2(0.5, 1), Size: ud(0, n * (cell + 8) + 8, 0, cell + 16), BackgroundColor3: t.colors.surface, BgRole: "surface", PanelAlpha: true, BackgroundTransparency: Math.max(0.15, t.panelAlpha), BorderSizePixel: 0, Component: "Hotbar",
    }, o));
    this.corner(root, "lg");
    this.stroke(root, "stroke", 0.8, 0.8);
    this.shadow(root, 2);
    this.blur(root);
    this.list(root, { dir: "Horizontal", gap: 8, h: "Center", v: "Center" });
    for (let i = 0; i < n; i++) {
      const s = this.add("TextButton", "Slot" + (i + 1), root, { Size: ud(0, cell, 0, cell), BackgroundColor3: t.colors.surface2, BgRole: "surface2", BorderSizePixel: 0, Text: "", AutoButtonColor: false, LayoutOrder: i, SlotIndex: i + 1 });
      this.corner(s, "md");
      this.stroke(s, "stroke", 0.7, 0.6);
      this.states(s, { Brightness: 1.15 }, { Brightness: 0.85, Scale: 0.95 }, { Selected: { StrokeColor: t.colors.primary, Scale: 1.08, Brightness: 1.2 } });
      this.text("Numer", s, String(i + 1), { pos: ud(0, 6, 0, 3), size: ud(0, 16, 0, 16), px: 13, role: "muted", font: "heading" });
      const icon = o.items?.[i];
      if (icon) this.icon("Ikona", s, icon, { pos: ud(0.5, 0, 0.5, 4), anchor: v2(0.5, 0.5), size: ud(0.6, 0, 0.6, 0) });
    }
    return root;
  }

  /** powiadomienie u góry ekranu, znika samo */
  toast(text: string, parent: string | null, o: PlaceOpts & { kind?: "info" | "success" | "danger" | "warn"; seconds?: number } = {}) {
    const t = this.theme;
    const kind = o.kind ?? "info";
    const role = kind === "info" ? "primary" : kind;
    const icon = kind === "success" ? "check" : kind === "danger" ? "warning" : kind === "warn" ? "warning" : "info";
    const id = this.add("Frame", o.name ?? "Powiadomienie", parent, this.place({
      Position: ud(0.5, 0, 0, 84), AnchorPoint: v2(0.5, 0), Size: ud(0, 340, 0, 56), BackgroundColor3: t.colors.surface, BgRole: "surface", PanelAlpha: true, BackgroundTransparency: Math.max(0.08, t.panelAlpha), BorderSizePixel: 0,
      Component: "Toast", AutoHide: o.seconds ?? 4,
    }, o));
    this.corner(id, "lg");
    this.stroke(id, role, 1, 0.9);
    this.shadow(id, 2);
    this.blur(id);
    this.add("UIAnimation", "Pokaz", id, { Show: "SlideDown", Duration: 0.35, Easing: "Back" });
    const dot = this.add("Frame", "Ikona", id, { Position: ud(0, 12, 0.5, 0), AnchorPoint: v2(0, 0.5), Size: ud(0, 32, 0, 32), BackgroundColor3: t.colors[role as keyof GuiTheme["colors"]], BgRole: role, BorderSizePixel: 0 });
    this.corner(dot, "pill");
    this.icon("Znak", dot, icon, { pos: ud(0.5, 0, 0.5, 0), anchor: v2(0.5, 0.5), size: ud(0.62, 0, 0.62, 0), role: "primaryText" });
    this.text("Tekst", id, text, { pos: ud(0, 56, 0, 0), size: ud(1, -68, 1, 0), px: 18, wrapped: true });
    return id;
  }

  /** dymek z podpowiedzią (statyczny; na dowolnym elemencie wystarczy właściwość Tooltip) */
  tooltip(text: string, parent: string | null, o: PlaceOpts = {}) {
    const t = this.theme;
    const id = this.add("TextLabel", o.name ?? "Podpowiedz", parent, this.place({
      Size: ud(0, 200, 0, 38), BackgroundColor3: t.colors.text, BgRole: "text", BorderSizePixel: 0, Text: text, TextColor3: t.colors.bg, TextRole: "bg", TextSize: 16, Font: t.body, FontRole: "body", Component: "Tooltip",
    }, o));
    this.corner(id, "sm");
    this.padding(id, 10, 4);
    this.shadow(id, 1);
    return id;
  }

  /** okno dialogowe z przyciemnionym tłem; buttons: [tekst, wariant, akcja] */
  dialog(title: string, message: string, buttons: { text: string; variant?: Variant; action?: "close" | "none" }[], o: { name?: string } = {}) {
    const t = this.theme;
    const dim = this.add("Frame", o.name ?? "Dialog", null, { Size: ud(1, 0, 1, 0), BackgroundColor3: "#000000", BackgroundTransparency: 0.45, BorderSizePixel: 0, Active: true, ZIndex: 10, Component: "Dialog" });
    const w = this.window(title, { closable: false, draggable: false, size: ud(0.42, 0, 0.4, 0), min: [320, 220], max: [520, 360], name: "Okno" });
    this.nodes.find((n) => n.id === w.id)!.parent = dim;
    this.text("Tresc", w.body, message, { size: ud(1, 0, 1, -64), px: 20, wrapped: true, valign: "Top" });
    const row = this.add("Frame", "Przyciski", w.body, { Position: ud(0, 0, 1, 0), AnchorPoint: v2(0, 1), Size: ud(1, 0, 0, 48), BackgroundTransparency: 1, BorderSizePixel: 0 });
    this.list(row, { dir: "Horizontal", gap: 12, h: "Right", v: "Center" });
    buttons.forEach((b, i) => {
      const id = this.button(b.text, row, { variant: b.variant ?? (i === buttons.length - 1 ? "primary" : "secondary"), size: ud(0, 140, 0, 46), layoutOrder: i });
      if (b.action !== "none") this.nodes.find((n) => n.id === id)!.props.Action = { type: "close" };
    });
    void t;
    return dim;
  }

  /** ekran menu: tytuł i kolumna przycisków */
  menu(title: string, buttons: string[], o: { subtitle?: string } = {}) {
    const root = this.add("Frame", "Menu", null, { Size: ud(1, 0, 1, 0), BackgroundTransparency: 1, BorderSizePixel: 0, Component: "Menu" });
    const col = this.add("Frame", "Kolumna", root, { Position: ud(0.5, 0, 0.5, 0), AnchorPoint: v2(0.5, 0.5), Size: ud(0, 360, 0.94, 0), BackgroundTransparency: 1, BorderSizePixel: 0 });
    this.add("UISizeConstraint", "Limit", col, { MinSize: v2(220, 200), MaxSize: v2(420, 560) });
    this.list(col, { gap: 14, h: "Center", v: "Center" });
    this.text("Tytul", col, title, { size: ud(1, 0, 0, 90), px: 64, font: "heading", align: "Center", scaled: true, props: { LayoutOrder: 0, TextStrokeTransparency: 0.55 } });
    this.add("UITextSizeConstraint", "Max", this.nodes[this.nodes.length - 1].id, { MaxTextSize: 64, MinTextSize: 20 });
    if (o.subtitle) this.text("Podtytul", col, o.subtitle, { size: ud(1, 0, 0, 30), px: 20, role: "text", align: "Center", props: { LayoutOrder: 1, TextShadow: true } });
    buttons.forEach((b, i) => this.button(b, col, { size: ud(1, 0, 0, 56), variant: i === 0 ? "primary" : "secondary", layoutOrder: 2 + i, px: 24 }));
    return root;
  }
}

// ---------- rejestr dla edytora i AI ----------

/** opcje komponentu z edytora, skryptu albo AI (wszystkie niepotrzebne można pominąć) */
export interface CompOpts {
  text?: string;
  title?: string;
  message?: string;
  label?: string;
  value?: number | string | boolean;
  max?: number;
  icon?: string;
  variant?: Variant;
  kind?: "info" | "success" | "danger" | "warn";
  options?: string[];
  names?: string[];
  price?: string;
  slots?: number;
  cols?: number;
  items?: { icon?: string; count?: number; role?: string }[];
  role?: string;
  /** rozmiar napisu (przyciski) */
  px?: number;
  /** przycisk z ikoną przy lewej krawędzi (napis zmienia skrypt) */
  iconLeft?: boolean;
  name?: string;
  position?: UD2;
  size?: UD2;
  anchor?: { X: number; Y: number };
  /** okno: bez przycisku zamknięcia / bez przeciągania */
  closable?: boolean;
  draggable?: boolean;
}

export interface ComponentDef {
  id: string;
  name: string;
  category: "Okna" | "Przyciski" | "Pola" | "Paski" | "Gra" | "Układ";
  desc: string;
  build(b: GuiBuilder, o: CompOpts): string;
}

const at = (o: CompOpts): PlaceOpts => ({ name: o.name, position: o.position, size: o.size, anchor: o.anchor });
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export const COMPONENTS: ComponentDef[] = [
  { id: "window", name: "Okno z tytułem", category: "Okna", desc: "panel z paskiem, zamknięciem i przeciąganiem (zawartość: dziecko Tresc)", build: (b, o) => b.window(o.title ?? o.text ?? "Okno", { ...at(o), position: undefined, closable: o.closable, draggable: o.draggable }).id },
  { id: "dialog", name: "Dialog tak / nie", category: "Okna", desc: "pytanie z przyciemnionym tłem i dwoma przyciskami", build: (b, o) => b.dialog(o.title ?? "Na pewno?", o.message ?? "Tej zmiany nie da się cofnąć.", [{ text: o.options?.[0] ?? "Anuluj", variant: "secondary" }, { text: o.options?.[1] ?? "Potwierdź", variant: "primary" }], { name: o.name }) },
  { id: "menu", name: "Menu główne", category: "Okna", desc: "tytuł gry i kolumna przycisków", build: (b, o) => b.menu(o.title ?? "Moja gra", o.options ?? ["Graj", "Sklep", "Ustawienia"], { subtitle: o.message ?? "wybierz, co dalej" }) },
  { id: "toast", name: "Powiadomienie", category: "Okna", desc: "dymek u góry, znika po kilku sekundach (AutoHide)", build: (b, o) => b.toast(o.text ?? "Zdobyłeś nagrodę!", null, { ...at(o), kind: o.kind ?? "success" }) },
  { id: "button", name: "Przycisk", category: "Przyciski", desc: "przycisk motywu z efektami najechania i wciśnięcia (variant: primary, secondary, danger, success, accent, ghost)", build: (b, o) => b.button(o.text ?? "Graj", null, { ...at(o), variant: o.variant ?? "primary", icon: o.icon, px: o.px, iconLeft: o.iconLeft }) },
  { id: "button-secondary", name: "Przycisk drugorzędny", category: "Przyciski", desc: "spokojniejszy przycisk obok głównego", build: (b, o) => b.button(o.text ?? "Anuluj", null, { ...at(o), variant: "secondary" }) },
  { id: "button-danger", name: "Przycisk ostrzegawczy", category: "Przyciski", desc: "czerwony przycisk (usuń, wyjdź)", build: (b, o) => b.button(o.text ?? "Usuń", null, { ...at(o), variant: "danger", icon: o.icon ?? "trash" }) },
  { id: "icon-button", name: "Przycisk z ikoną", category: "Przyciski", desc: "kwadratowy przycisk z ikoną", build: (b, o) => b.iconButton(o.name ?? "Ikona", null, o.icon ?? "gear", { ...at(o), size: undefined, variant: o.variant }) },
  { id: "toggle", name: "Przełącznik", category: "Pola", desc: "włącz / wyłącz z etykietą (Value = true / false, zdarzenie Changed)", build: (b, o) => b.toggle(o.label ?? o.text ?? "Dźwięk", null, { ...at(o), value: o.value !== false }) },
  { id: "slider", name: "Suwak", category: "Pola", desc: "wartość od Min do Max (Value, zdarzenie Changed)", build: (b, o) => b.slider(o.label ?? o.text ?? "Głośność", null, { ...at(o), value: num(o.value, 60), max: o.max }) },
  { id: "input", name: "Pole tekstowe", category: "Pola", desc: "wpisywanie tekstu (zdarzenie FocusLost)", build: (b, o) => b.textInput(o.text ?? "Wpisz nazwę…", null, at(o)) },
  { id: "dropdown", name: "Lista wyboru", category: "Pola", desc: "rozwijana lista opcji (Options = \"a|b|c\", Value, zdarzenie Changed)", build: (b, o) => b.dropdown(o.options ?? ["Łatwy", "Średni", "Trudny"], null, { ...at(o), value: typeof o.value === "string" ? o.value : undefined }) },
  { id: "tabs", name: "Zakładki", category: "Pola", desc: "pasek zakładek i strony (Strona1, Strona2...; Value = numer zakładki)", build: (b, o) => b.tabs(o.names ?? ["Broń", "Zbroja", "Różne"], null, at(o)).id },
  { id: "progress", name: "Pasek postępu", category: "Paski", desc: "wypełnienie wg Value / Max", build: (b, o) => b.progressBar(null, { ...at(o), value: num(o.value, 60), max: o.max, label: o.label ?? `${num(o.value, 60)}%`, role: o.role ?? "primary" }) },
  { id: "health", name: "Pasek życia", category: "Paski", desc: "serce i pasek z liczbą", build: (b, o) => b.healthBar(null, { ...at(o), value: num(o.value, 75), max: o.max, icon: o.icon, role: o.role }) },
  { id: "counter", name: "Licznik z ikoną", category: "Gra", desc: "monety, punkty, klejnoty (pastylka)", build: (b, o) => b.counter(o.text ?? "1 250", o.icon ?? "coin", null, { ...at(o), role: o.role }) },
  { id: "hotbar", name: "Pasek skrótów", category: "Gra", desc: "rząd slotów z numerami", build: (b, o) => b.hotbar(null, { ...at(o), position: o.position, slots: o.slots, items: o.items?.map((i) => i.icon) ?? ["sword", "shield", "potion", undefined, undefined, undefined] }) },
  { id: "inventory", name: "Ekwipunek", category: "Gra", desc: "przewijana siatka slotów", build: (b, o) => b.inventory(null, { ...at(o), size: o.size ?? ud(0, 420, 0, 260), slots: o.slots, items: o.items ?? [{ icon: "sword" }, { icon: "potion", count: 3 }, { icon: "gem", count: 12, role: "accent" }, { icon: "key" }] }) },
  { id: "shop-card", name: "Karta sklepu", category: "Gra", desc: "miniatura, nazwa, opis i przycisk kupna", build: (b, o) => b.shopCard(o.title ?? o.text ?? "Miecz", o.price ?? "120", null, { ...at(o), icon: o.icon ?? "sword", note: o.message ?? "+10 obrażeń", buttonText: o.label }) },
  { id: "tooltip", name: "Podpowiedź", category: "Gra", desc: "dymek z tekstem (na dowolnym elemencie wystarczy właściwość Tooltip)", build: (b, o) => b.tooltip(o.text ?? "Kliknij, aby kupić", null, at(o)) },
  { id: "badge", name: "Plakietka", category: "Gra", desc: "mała pastylka (NOWE, -20%)", build: (b, o) => b.badge(o.text ?? "NOWE", null, { ...at(o), role: o.role ?? "danger" }) },
  { id: "divider", name: "Linia", category: "Układ", desc: "cienka linia oddzielająca", build: (b, o) => b.divider(null, at(o)) },
];

export const componentById = (id: string) => COMPONENTS.find((c) => c.id === id);

/** węzły komponentu w danym motywie (korzeń bez rodzica); position / anchor nadpisują miejsce korzenia */
export function buildComponent(id: string, themeId: string | GuiTheme, o: CompOpts = {}): GuiNode[] {
  const def = componentById(id);
  if (!def) return [];
  const theme = typeof themeId === "string" ? themeById(themeId) : themeId;
  const b = new GuiBuilder(theme);
  const root = def.build(b, o);
  const rootNode = b.nodes.find((n) => n.id === root);
  if (rootNode) {
    if (o.position && !rootNode.props.Position) rootNode.props.Position = o.position;
    if (o.anchor) rootNode.props.AnchorPoint = o.anchor;
  }
  return applyTheme(b.nodes, theme);
}
