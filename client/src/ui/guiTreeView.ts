// Rysowanie zaawansowanego GUI (drzewo jak w Robloxie) w DOM: układ liczy shared/guiTree.ts,
// tu są tylko style. Elementy zostają w DOM między aktualizacjami (pole tekstowe i przewijanie się nie gubią).
import { backgroundCss, hexColor, isButton, layoutTree, num, type Box, type GuiNode, type Measure, type UDim } from "../../../shared/guiTree.ts";
import { h } from "./dom.ts";

export interface TreeViewEvents {
  click?(node: GuiNode): void;
  focusLost?(node: GuiNode, text: string): void;
  /** edytor: wciśnięcie na elemencie (zamiast kliknięć gry) */
  pick?(node: GuiNode, ev: PointerEvent): void;
}

const SAFE_IMAGE = /^(data:image\/(png|jpeg|gif|webp|svg\+xml);base64,|\/game-assets\/[A-Za-z0-9_./-]+$)/;

const FONTS: [RegExp, string][] = [
  [/Code|Mono|Inconsolata/i, "ui-monospace, Consolas, monospace"],
  [/Cartoon|Comic|FredokaOne|Bubblegum|PatrickHand|Indie/i, "'Comic Sans MS', 'Comic Neue', cursive"],
  [/Antique|Garamond|Merriweather|Bodoni|Legacy|Fantasy|Grenze/i, "Georgia, 'Times New Roman', serif"],
  [/Arcade|PressStart|Bangers|Luckiest|Michroma|SciFi|Creepster|Permanent|Oswald/i, "Impact, 'Arial Black', sans-serif"],
];

/** czcionka elementu: font-family i grubość */
function font(p: GuiNode["props"]) {
  const name = String(p.Font ?? "SourceSans");
  const family = FONTS.find(([re]) => re.test(name))?.[1] ?? "'Source Sans 3', 'Source Sans Pro', 'Segoe UI', system-ui, sans-serif";
  const weight = p.Bold === true || /Bold|Black|Heavy|FredokaOne|LuckiestGuy|Bangers|Arcade|GothamSemibold/i.test(name) ? (/Black|Heavy/i.test(name) ? 900 : 700) : /Medium/i.test(name) ? 500 : 400;
  return { family, weight, style: p.Italic === true ? "italic" : "normal" };
}

let ctx2d: CanvasRenderingContext2D | null = null;
/** rozmiar tekstu w pikselach (z zawijaniem, gdy maxWidth jest skończone) */
function textSize(text: string, size: number, p: GuiNode["props"], maxWidth: number): [number, number] {
  ctx2d ??= document.createElement("canvas").getContext("2d")!;
  const f = font(p);
  ctx2d.font = `${f.style} ${f.weight} ${size}px ${f.family}`;
  let width = 0;
  let lines = 0;
  for (const raw of text.split("\n")) {
    let line = "";
    for (const word of raw.split(" ")) {
      const next = line ? line + " " + word : word;
      if (line && ctx2d.measureText(next).width > maxWidth) {
        width = Math.max(width, ctx2d.measureText(line).width);
        lines++;
        line = word;
      } else line = next;
    }
    width = Math.max(width, ctx2d.measureText(line).width);
    lines++;
  }
  return [width, lines * size * 1.1];
}

/** TextScaled: największy rozmiar, przy którym napis mieści się w polu */
function fitText(text: string, w: number, h: number, p: GuiNode["props"], min: number, max: number) {
  let lo = min, hi = Math.max(min, Math.min(max, Math.floor(h)));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const [tw, th] = textSize(text, mid, p, p.TextWrapped === false ? Infinity : w);
    if (tw <= w + 0.5 && th <= h + 0.5) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface View {
  el: HTMLElement;
  node: GuiNode;
  key: string;
  /** warstwy wewnątrz: obrazek, tekst, dzieci */
  img?: HTMLElement;
  text?: HTMLElement | HTMLInputElement;
  kids: HTMLElement;
  sizer?: HTMLElement;
  hover: boolean;
  pressed: boolean;
  box?: Box;
}

export class GuiTreeView {
  private views = new Map<string, View>();
  private nodes: GuiNode[] = [];
  private w = 0;
  private h = 0;
  private k = 1;

  constructor(
    readonly root: HTMLElement,
    private events: TreeViewEvents = {},
  ) {}

  /** nowa treść albo nowy rozmiar ekranu */
  render(nodes: GuiNode[], width: number, height: number, k = 1) {
    this.nodes = nodes;
    this.w = width;
    this.h = height;
    this.k = k;
    const measure: Measure = (n, maxWidth) => textSize(String(n.props.Text ?? ""), num(n.props.TextSize, 14) * k, n.props, maxWidth);
    const boxes = layoutTree(nodes, width, height, { k, measure });
    const used = new Set<string>();
    const walk = (list: Box[], parent: HTMLElement) => {
      for (const box of list) {
        const id = box.node.id;
        used.add(id);
        let v = this.views.get(id);
        if (!v || v.node.cls !== box.node.cls) {
          v?.el.remove();
          this.views.set(id, (v = this.make(box.node)));
        }
        v.node = box.node;
        v.box = box;
        if (v.el.parentElement !== parent) parent.append(v.el);
        this.style(v, box);
        walk(box.children, v.kids);
      }
    };
    walk(boxes, this.root);
    for (const [id, v] of this.views)
      if (!used.has(id)) {
        v.el.remove();
        this.views.delete(id);
      }
  }

  element(id: string) {
    return this.views.get(id)?.el;
  }

  private rerender() {
    this.render(this.nodes, this.w, this.h, this.k);
  }

  private make(n: GuiNode): View {
    const el = h("div", { "data-gui": n.id });
    const kids = h("div", null);
    const v: View = { el, node: n, key: "", kids, hover: false, pressed: false };
    if (this.events.pick) {
      el.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.events.pick!(v.node, e);
      });
    } else if (isButton(n.cls)) {
      el.setAttribute("role", "button");
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (v.node.props.Active !== false && v.node.props.Interactable !== false) this.events.click?.(v.node);
      });
      const state = (hover: boolean, pressed: boolean) => {
        v.hover = hover;
        v.pressed = pressed;
        v.key = "";
        if (v.box) this.style(v, v.box);
      };
      el.addEventListener("pointerenter", () => state(true, false));
      el.addEventListener("pointerleave", () => state(false, false));
      el.addEventListener("pointerdown", () => state(true, true));
      el.addEventListener("pointerup", () => state(v.hover, false));
    }
    return v;
  }

  private style(v: View, box: Box) {
    const { node, mods } = box;
    const p = node.props;
    const k = this.k;
    const key = JSON.stringify([box.x, box.y, box.w, box.h, box.visible, box.z, box.scale, box.corner, box.canvas, p, box.strokes.map((s) => s.props), mods.UIGradient?.props, mods.UITextSizeConstraint?.props, v.hover, v.pressed]);
    if (v.key === key) return;
    v.key = key;
    const st = v.el.style;
    st.cssText = `position:absolute;box-sizing:border-box;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;z-index:${Math.round(box.z)}`;
    if (!box.visible) return void (st.display = "none");
    const transform: string[] = [];
    if (box.scale !== 1) {
      st.transformOrigin = `${box.originX}px ${box.originY}px`;
      transform.push(`scale(${box.scale})`);
    }
    if (num(p.Rotation)) transform.push(`rotate(${num(p.Rotation)}deg)`);
    if (transform.length) st.transform = transform.join(" ");
    if (box.corner) st.borderRadius = box.corner + "px";
    if (node.cls === "CanvasGroup") st.opacity = String(1 - Math.min(1, Math.max(0, num(p.GroupTransparency))));

    const gradient = mods.UIGradient;
    const button = isButton(node.cls);
    st.pointerEvents = this.events.pick || button || node.cls === "TextBox" || node.cls === "ScrollingFrame" || p.Active === true ? "auto" : "none";
    if (button) st.cursor = "pointer";
    // przyciski same przyciemniają się pod kursorem (AutoButtonColor)
    if (button && p.AutoButtonColor !== false && (v.hover || v.pressed)) st.filter = `brightness(${v.pressed ? 0.7 : 0.85})`;
    const background = backgroundCss(hexColor(p.BackgroundColor3, "#a3a2a5"), num(p.BackgroundTransparency), gradient);
    st.background = background;

    // UIStroke: obwódka elementu, a na napisach (domyślnie) obwódka liter
    const isText = node.cls === "TextLabel" || node.cls === "TextButton" || node.cls === "TextBox";
    const shadows: string[] = [];
    let textStroke: { color: string; px: number; alpha: number } | null = null;
    for (const s of box.strokes) {
      const color = hexColor(s.props.Color, "#000000");
      const alpha = 1 - num(s.props.Transparency);
      const px = num(s.props.Thickness, 1) * k;
      if (isText && s.props.ApplyStrokeMode !== "Border") textStroke = { color, px, alpha };
      else shadows.push(`0 0 0 ${px}px ${backgroundCss(color, 1 - alpha)}`);
    }
    if (num(p.BorderSizePixel) > 0 && !box.corner) shadows.push(`0 0 0 ${num(p.BorderSizePixel) * k}px ${backgroundCss(hexColor(p.BorderColor3, "#1b2a35"), num(p.BackgroundTransparency))}`);
    if (shadows.length) st.boxShadow = shadows.join(", ");
    if (!textStroke && isText && num(p.TextStrokeTransparency, 1) < 1) textStroke = { color: hexColor(p.TextStrokeColor3, "#000000"), px: k, alpha: 1 - num(p.TextStrokeTransparency, 1) };

    const scrolling = node.cls === "ScrollingFrame";
    const clips = p.ClipsDescendants === true || scrolling || node.cls === "CanvasGroup";

    if (node.cls === "ImageLabel" || node.cls === "ImageButton" || node.cls === "ViewportFrame") this.image(v, box);
    else if (v.img) (v.img.remove(), (v.img = undefined));
    if (isText) this.text(v, box, textStroke);

    // warstwa dzieci (ostatnia, żeby była nad tłem i napisem)
    const kids = v.kids.style;
    kids.cssText = "position:absolute;inset:0;pointer-events:none;isolation:isolate";
    if (scrolling) {
      const barW = p.ScrollingEnabled === false ? 0 : num(p.ScrollBarThickness, 12) * k;
      kids.overflow = p.ScrollingEnabled === false ? "hidden" : "auto";
      kids.pointerEvents = "auto";
      kids.scrollbarWidth = barW === 0 ? "none" : barW < 8 ? "thin" : "auto";
      v.sizer ??= v.kids.appendChild(h("div", null));
      v.sizer.style.cssText = `position:absolute;left:0;top:0;width:${box.canvas![0]}px;height:${box.canvas![1]}px;pointer-events:none`;
    } else if (clips) {
      kids.overflow = "hidden";
      if (box.corner) kids.borderRadius = box.corner + "px";
    }
    if (v.kids.parentElement !== v.el) v.el.append(v.kids);
  }

  private image(v: View, box: Box) {
    const p = box.node.props;
    let src = String(p.Image ?? "");
    if (v.hover && p.HoverImage) src = String(p.HoverImage);
    if (v.pressed && p.PressedImage) src = String(p.PressedImage);
    if (!src && box.node.cls !== "ViewportFrame") {
      v.img?.remove();
      v.img = undefined;
      return;
    }
    if (!v.img) v.el.prepend((v.img = h("div", null)));
    const img = v.img;
    const alpha = 1 - num(p.ImageTransparency);
    let css = `position:absolute;inset:0;pointer-events:none;opacity:${alpha};overflow:hidden;border-radius:${box.corner}px`;
    img.textContent = "";
    if (SAFE_IMAGE.test(src)) {
      const type = String(p.ScaleType ?? "Stretch");
      const url = `url("${src}")`;
      const size = type === "Fit" ? "contain" : type === "Crop" ? "cover" : type === "Tile" ? tile(p.TileSize, box, this.k) : "100% 100%";
      css += `;background:${url} center / ${size} ${type === "Tile" ? "repeat" : "no-repeat"}`;
      const tint = hexColor(p.ImageColor3, "#ffffff");
      if (tint !== "#ffffff") css += `;background-color:${tint};background-blend-mode:multiply;mask:${url} center / ${size} no-repeat`;
    } else {
      // brakujący plik: widoczne pole zastępcze z numerem zasobu
      const id = /\d{3,}/.exec(src)?.[0] ?? "";
      css += ";background:repeating-conic-gradient(rgba(150,90,190,.55) 0 25%,rgba(70,40,100,.55) 0 50%) 0 0 / 16px 16px;display:flex;align-items:center;justify-content:center;color:#fff;font:10px monospace;text-align:center;word-break:break-all";
      img.textContent = box.w > 40 && box.h > 14 ? id : "";
    }
    img.style.cssText = css;
  }

  private text(v: View, box: Box, stroke: { color: string; px: number; alpha: number } | null) {
    const { node, mods } = box;
    const p = node.props;
    const k = this.k;
    const input = node.cls === "TextBox";
    if (!v.text) {
      v.text = input ? h(p.MultiLine === true ? "textarea" : "input", null) : h("div", null);
      v.el.append(v.text);
      if (input) {
        const field = v.text as HTMLInputElement;
        field.maxLength = 200;
        // klawisze w polu nie sterują postacią
        field.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter" && p.MultiLine !== true) field.blur();
        });
        field.addEventListener("blur", () => this.events.focusLost?.(v.node, field.value));
      }
    }
    // padding elementu przesuwa także jego własny napis
    const pad = mods.UIPadding?.props ?? {};
    const side = (d: unknown, base: number) => num((d as UDim | undefined)?.Scale) * base + num((d as UDim | undefined)?.Offset) * k;
    const [pl, pr, pt, pb] = [side(pad.PaddingLeft, box.w), side(pad.PaddingRight, box.w), side(pad.PaddingTop, box.h), side(pad.PaddingBottom, box.h)];
    const w = Math.max(0, box.w - pl - pr);
    const ht = Math.max(0, box.h - pt - pb);
    const raw = String(p.Text ?? "");
    const text = p.RichText === true ? raw.replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "") : raw;
    const lim = mods.UITextSizeConstraint?.props;
    const size =
      p.TextScaled === true
        ? fitText(text || String(p.PlaceholderText ?? "") || " ", w, ht, p, num(lim?.MinTextSize, 1), num(lim?.MaxTextSize, 100) * k)
        : num(p.TextSize, 14) * k;
    const f = font(p);
    const color = backgroundCss(hexColor(p.TextColor3, "#1b2a35"), num(p.TextTransparency));
    const x = p.TextXAlignment === "Left" ? "left" : p.TextXAlignment === "Right" ? "right" : "center";
    const y = p.TextYAlignment === "Top" ? "flex-start" : p.TextYAlignment === "Bottom" ? "flex-end" : "center";
    let css = `position:absolute;left:${pl}px;top:${pt}px;width:${w}px;height:${ht}px;margin:0;padding:0;border:0;outline:0;background:none;color:${color};font:${f.style} ${f.weight} ${size}px/1.1 ${f.family};text-align:${x}`;
    if (stroke && stroke.alpha > 0) {
      const c = backgroundCss(stroke.color, 1 - stroke.alpha);
      const d = Math.max(0.5, stroke.px);
      css += `;text-shadow:${[[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => `${a * d}px ${b * d}px 0 ${c}`).join(",")}`;
    }
    if (input) {
      const field = v.text as HTMLInputElement;
      field.style.cssText = css + `;pointer-events:${p.TextEditable === false || this.events.pick ? "none" : "auto"};resize:none`;
      field.placeholder = String(p.PlaceholderText ?? "");
      field.readOnly = p.TextEditable === false;
      if (document.activeElement !== field) field.value = raw;
    } else {
      css += `;display:flex;flex-direction:column;justify-content:${y};pointer-events:none;overflow:visible;white-space:${p.TextWrapped === true || p.TextScaled === true ? "pre-wrap" : "pre"}`;
      v.text.style.cssText = css;
      // napis szerszy niż pole ma zostać wyrównany jak w polu
      v.text.style.alignItems = x === "left" ? "flex-start" : x === "right" ? "flex-end" : "center";
      v.text.textContent = "";
      v.text.append(h("div", { style: "max-width:100%" }, text));
    }
  }

  /** ponowne przeliczenie (np. po załadowaniu czcionek) */
  refresh() {
    for (const v of this.views.values()) v.key = "";
    this.rerender();
  }
}

function tile(size: unknown, box: Box, k: number) {
  const s = (size ?? {}) as { X?: UDim; Y?: UDim };
  const side = (d: UDim | undefined, base: number) => (d ? num(d.Scale) * base + num(d.Offset) * k : base);
  return `${side(s.X, box.w)}px ${side(s.Y, box.h)}px`;
}
