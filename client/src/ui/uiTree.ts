// Rysowanie GUI tworzonego przez skrypty (Instance.new). Elementy zostają w DOM między
// aktualizacjami, więc pole tekstowe nie traci kursora, a lista nie wraca na górę.
import type { UiNode } from "../../../shared/scripting/objects.ts";
import { MODIFIER_CLASSES, TREE_CLASSES, type GuiNode } from "../../../shared/guiTree.ts";
import { GuiTreeView } from "./guiTreeView.ts";
import { guiScale } from "./guiOverlay.ts";
import { h } from "./dom.ts";

type Dim = { Scale?: number; Offset?: number };
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const px = (v: number) => `calc(var(--gs, 1px) * ${v})`;
const dim = (d: unknown) => {
  const v = (d ?? {}) as Dim;
  return `calc(${num(v.Scale) * 100}% + var(--gs, 1px) * ${num(v.Offset)})`;
};
const COLOR = /^#[0-9a-f]{6}$/i;
const IMAGE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/;

export class UiTreeView {
  readonly el = h("div", { class: "script-ui" });
  private els = new Map<number, HTMLElement>();
  private seen = new Map<number, string>();
  private ro: ResizeObserver;
  /** ScreenGui z nowymi klasami (UICorner, UIGridLayout...) rysuje silnik układu jak w Robloxie */
  private rich = new Map<number, { layer: HTMLElement; view: GuiTreeView }>();
  private last: UiNode[] = [];

  constructor(
    parent: HTMLElement,
    private onEvent: (id: number, event: "Activated" | "FocusLost" | "Changed", text?: string) => void,
  ) {
    this.el.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:6";
    parent.append(this.el);
    this.ro = new ResizeObserver(() => {
      const r = this.el.getBoundingClientRect();
      this.el.style.setProperty("--gs", guiScale(r.width || innerWidth, r.height || innerHeight) + "px");
      if (this.rich.size) this.update(this.last);
    });
    this.ro.observe(this.el);
  }

  /** wydziela ScreenGui korzystające z układu zaawansowanego i rysuje je; zwraca resztę */
  private updateRich(all: UiNode[]): UiNode[] {
    this.last = all;
    const byId = new Map(all.map((n) => [n.id, n]));
    const rootOf = (n: UiNode) => {
      let at = n;
      for (let up = byId.get(at.parent); up; up = byId.get(at.parent)) at = up;
      return at.id;
    };
    const simple = ["UIListLayout"];
    const roots = new Set(all.filter((n) => !simple.includes(n.cls) && ((MODIFIER_CLASSES as readonly string[]).includes(n.cls) || n.cls === "CanvasGroup")).map(rootOf));
    for (const [id, r] of this.rich)
      if (!roots.has(id)) {
        r.layer.remove();
        this.rich.delete(id);
      }
    const rect = this.el.getBoundingClientRect();
    const w = rect.width || innerWidth, ht = rect.height || innerHeight;
    for (const id of roots) {
      let r = this.rich.get(id);
      if (!r) {
        const layer = h("div", { class: "gui-tree" });
        this.el.append(layer);
        const event = (kind: "Activated" | "FocusLost") => (n: GuiNode, text?: string) => this.onEvent(Number(n.id), kind, text);
        this.rich.set(id, (r = { layer, view: new GuiTreeView(layer, { click: event("Activated"), focusLost: event("FocusLost"), value: (n, value) => this.onEvent(Number(n.id), "Changed", value) }) }));
      }
      const root = byId.get(id)!;
      const nodes = all
        .filter((n) => rootOf(n) === id && TREE_CLASSES.includes(n.cls))
        .map((n): GuiNode => ({ id: String(n.id), cls: n.cls, name: String(n.props.Name ?? n.cls), props: n.props, ...(n.parent > 0 && byId.get(n.parent)?.cls !== "ScreenGui" ? { parent: String(n.parent) } : {}) }));
      r.layer.style.display = root.props.Enabled === false ? "none" : "";
      r.view.render(nodes, w, ht, guiScale(w, ht));
    }
    return all.filter((n) => !roots.has(rootOf(n)));
  }

  update(all: UiNode[]) {
    const nodes = this.updateRich(all);
    const ids = new Set(nodes.map((n) => n.id));
    for (const [id, el] of this.els)
      if (!ids.has(id)) {
        el.remove();
        this.els.delete(id);
        this.seen.delete(id);
      }
    for (const n of nodes) if (n.cls !== "UIListLayout" && !this.els.has(n.id)) this.els.set(n.id, this.make(n));
    const layouts = new Map(nodes.filter((n) => n.cls === "UIListLayout").map((n) => [n.parent, n]));
    for (const n of nodes) {
      const el = this.els.get(n.id);
      if (!el) continue;
      const parent = this.els.get(n.parent) ?? this.el;
      if (el.parentElement !== parent) parent.append(el);
      const layout = layouts.get(n.id);
      const inList = layouts.has(n.parent);
      const key = JSON.stringify([n.props, layout?.props, inList]);
      if (this.seen.get(n.id) === key) continue;
      this.seen.set(n.id, key);
      this.style(el, n, layout, inList);
    }
  }

  private make(n: UiNode): HTMLElement {
    if (n.cls === "TextBox") {
      const input = h("input", { type: "text", maxlength: "200" }) as HTMLInputElement;
      // klawisze w polu nie sterują postacią
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") input.blur();
      });
      input.addEventListener("blur", () => this.onEvent(n.id, "FocusLost", input.value));
      return input;
    }
    const button = n.cls === "TextButton" || n.cls === "ImageButton";
    const el = h(button ? "button" : "div", null);
    if (button)
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onEvent(n.id, "Activated");
      });
    return el;
  }

  private style(el: HTMLElement, n: UiNode, layout: UiNode | undefined, inList: boolean) {
    const p = n.props;
    const st = el.style;
    st.cssText = "box-sizing:border-box;margin:0;padding:0;border:0;font-family:inherit";
    if (p.Visible === false || p.Enabled === false) return void (st.display = "none");
    if (n.cls === "ScreenGui") return void (st.cssText += ";position:absolute;inset:0;pointer-events:none");
    const size = (p.Size ?? { X: { Offset: 200 }, Y: { Offset: 50 } }) as { X?: Dim; Y?: Dim };
    st.width = dim(size.X);
    st.height = dim(size.Y);
    if (inList) {
      st.position = "relative";
      st.flex = "0 0 auto";
      st.order = String(num(p.LayoutOrder));
    } else {
      const pos = (p.Position ?? {}) as { X?: Dim; Y?: Dim };
      st.position = "absolute";
      st.left = dim(pos.X);
      st.top = dim(pos.Y);
      const a = (p.AnchorPoint ?? {}) as { X?: number; Y?: number };
      if (a.X || a.Y) st.transform = `translate(${-num(a.X) * 100}%, ${-num(a.Y) * 100}%)`;
    }
    st.zIndex = String(num(p.ZIndex, 1));
    const color = (v: unknown, d: string) => (typeof v === "string" && COLOR.test(v) ? v : d);
    const alpha = Math.round((1 - Math.min(1, Math.max(0, num(p.BackgroundTransparency)))) * 255);
    st.background = color(p.BackgroundColor3, n.cls === "TextButton" ? "#3a6ea5" : "#2b2d31") + alpha.toString(16).padStart(2, "0");
    st.color = color(p.TextColor3, "#ffffff");
    st.fontSize = `max(10px, ${px(num(p.TextSize, 24))})`;
    if (p.Bold === true) st.fontWeight = "700";
    if (typeof p.CornerRadius === "number") st.borderRadius = px(p.CornerRadius);
    if (typeof p.BorderColor3 === "string") st.border = `${px(num(p.BorderSizePixel, 2))} solid ${color(p.BorderColor3, "#000000")}`;
    if (typeof p.Rotation === "number") st.transform += ` rotate(${p.Rotation}deg)`;
    st.pointerEvents = "auto";
    if (n.cls === "TextBox") {
      const input = el as HTMLInputElement;
      input.placeholder = typeof p.PlaceholderText === "string" ? p.PlaceholderText : "";
      if (typeof p.Text === "string" && document.activeElement !== input) input.value = p.Text;
      st.padding = `0 ${px(8)}`;
      return;
    }
    st.overflow = n.cls === "ScrollingFrame" ? "auto" : "visible";
    st.display = "flex";
    if (layout) {
      const horizontal = layout.props.FillDirection === "Horizontal";
      st.flexDirection = horizontal ? "row" : "column";
      st.gap = px(num((layout.props.Padding as Dim | undefined)?.Offset));
    } else {
      st.alignItems = "center";
      st.justifyContent = p.TextXAlignment === "Left" ? "flex-start" : p.TextXAlignment === "Right" ? "flex-end" : "center";
    }
    // własna treść (tekst / obrazek) jest przed dziećmi z drzewa
    el.querySelector(":scope > [data-own]")?.remove();
    const image = typeof p.Image === "string" && IMAGE.test(p.Image) ? p.Image : "";
    if (image) el.prepend(h("img", { src: image, "data-own": "1", draggable: false, style: "max-width:100%;max-height:100%;object-fit:contain" }));
    else if (typeof p.Text === "string" || typeof p.Text === "number") el.prepend(h("span", { "data-own": "1", style: "white-space:pre-wrap" }, String(p.Text)));
  }

  dispose() {
    this.ro.disconnect();
    this.el.remove();
  }
}
