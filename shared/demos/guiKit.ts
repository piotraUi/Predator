// Pomocnik do budowania zaawansowanych GUI (drzewo jak w Robloxie) z kodu gier wbudowanych.
// Wszystko w skali ekranu (Scale), a kształt okien trzymają UIAspectRatioConstraint - wygląda tak samo na telefonie i komputerze.
import type { GuiDef } from "../gui.ts";
import type { GuiNode } from "../guiTree.ts";
import type { LuaValue } from "../scripting/lua.ts";

export type Props = Record<string, LuaValue>;
export const ud = (xs: number, ys: number, xo = 0, yo = 0) => ({ X: { Scale: xs, Offset: xo }, Y: { Scale: ys, Offset: yo } });
export const v2 = (x: number, y: number) => ({ X: x, Y: y });

/** Jedno GUI-drzewo. Każda metoda zwraca id węzła (rodzic dla następnych). */
export class Tree {
  readonly nodes: GuiNode[] = [];
  private n = 0;
  constructor(readonly prefix: string) {}

  add(cls: string, name: string, parent: string | null, props: Props = {}): string {
    const id = `${this.prefix}${++this.n}`;
    this.nodes.push({ id, cls, name, props, ...(parent ? { parent } : {}) });
    return id;
  }

  /** prostokąt: x, y, w, h w skali rodzica (0-1) */
  frame(name: string, parent: string | null, x: number, y: number, w: number, h: number, bg: string, props: Props = {}) {
    return this.add("Frame", name, parent, { Position: ud(x, y), Size: ud(w, h), BackgroundColor3: bg, BorderSizePixel: 0, ...props });
  }

  /** napis dopasowany do pola (TextScaled), max = największy rozmiar w px */
  label(name: string, parent: string | null, x: number, y: number, w: number, h: number, text: string, color: string, props: Props = {}, max = 60) {
    const id = this.add("TextLabel", name, parent, {
      Position: ud(x, y), Size: ud(w, h), BackgroundTransparency: 1, Text: text, TextColor3: color, TextScaled: true, TextWrapped: true, Font: "SourceSansBold", ...props,
    });
    this.add("UITextSizeConstraint", "Max", id, { MaxTextSize: max, MinTextSize: 8 });
    return id;
  }

  button(name: string, parent: string | null, x: number, y: number, w: number, h: number, text: string, bg: string, color: string, props: Props = {}, max = 40) {
    const id = this.add("TextButton", name, parent, {
      Position: ud(x, y), Size: ud(w, h), BackgroundColor3: bg, BorderSizePixel: 0, Text: text, TextColor3: color, TextScaled: true, TextWrapped: true, Font: "SourceSansBold", ...props,
    });
    this.add("UITextSizeConstraint", "Max", id, { MaxTextSize: max, MinTextSize: 8 });
    return id;
  }

  /** zaokrąglenie: r < 1 = część krótszego boku, r >= 1 = piksele */
  corner(parent: string, r: number) {
    this.add("UICorner", "Corner", parent, { CornerRadius: r < 1 ? { Scale: r, Offset: 0 } : { Scale: 0, Offset: r } });
    return parent;
  }

  stroke(parent: string, color: string, thickness = 2, transparency = 0) {
    this.add("UIStroke", "Stroke", parent, { Color: color, Thickness: thickness, Transparency: transparency, ApplyStrokeMode: "Border" });
    return parent;
  }

  /** obwódka liter napisu */
  textStroke(parent: string, color: string, thickness = 1.5, transparency = 0) {
    this.add("UIStroke", "TextStroke", parent, { Color: color, Thickness: thickness, Transparency: transparency });
    return parent;
  }

  /** gradient: [punkt 0-1, kolor][], rotation w stopniach; fades = przezroczystość [punkt, 0-1][] */
  gradient(parent: string, stops: [number, string][], rotation = 0, fades?: [number, number][]) {
    this.add("UIGradient", "Gradient", parent, {
      Color: stops.map(([t, c]) => ({ t, c })),
      Rotation: rotation,
      ...(fades ? { Transparency: fades.map(([t, v]) => ({ t, v })) } : {}),
    });
    return parent;
  }

  aspect(parent: string, ratio: number) {
    this.add("UIAspectRatioConstraint", "Aspect", parent, { AspectRatio: ratio });
    return parent;
  }

  list(parent: string, gap: number, horizontal = false, align = "Center") {
    this.add("UIListLayout", "List", parent, { FillDirection: horizontal ? "Horizontal" : "Vertical", Padding: { Scale: gap, Offset: 0 }, HorizontalAlignment: align, VerticalAlignment: "Center", SortOrder: "LayoutOrder" });
    return parent;
  }

  /** "cień" pod kartą: ciemny prostokąt przesunięty w dół (rysowany przed kartą) */
  shadow(parent: string | null, x: number, y: number, w: number, h: number, r: number, dy = 0.012, alpha = 0.75) {
    const id = this.frame("Cien", parent, x, y + dy, w, h, "#000000", { BackgroundTransparency: alpha });
    this.corner(id, r);
    return id;
  }

  gui(name: string, open: boolean, opts: { modal?: boolean; order?: number } = {}): GuiDef {
    return { id: this.prefix + "gui", name, open, elements: [], tree: this.nodes, ...(opts.modal ? { modal: true } : {}), ...(opts.order !== undefined ? { order: opts.order } : {}) };
  }
}

/** okno na środku ekranu o stałym kształcie (ratio = szerokość / wysokość);
 *  trochę niżej i najwyżej 82% wysokości, żeby nie wchodziło pod górny pasek gry (ok. 56 px) na telefonie */
export function centerWindow(t: Tree, name: string, parent: string | null, w: number, h: number, ratio: number, bg: string, props: Props = {}) {
  const id = t.add("Frame", name, parent, { AnchorPoint: v2(0.5, 0.5), Position: ud(0.5, 0.5, 0, 24), Size: ud(w, Math.min(h, 0.82)), BackgroundColor3: bg, BorderSizePixel: 0, ...props });
  t.aspect(id, ratio);
  return id;
}
