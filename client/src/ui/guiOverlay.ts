// GUI gry na ekranie gracza (2D i 3D) - ta sama warstwa rysuje też podgląd w edytorze GUI w Studio.
// Pozycje w procentach, a wielkość napisów rośnie razem z ekranem (wzorzec: 1280x720).
import { applyGuiProps, type GuiDef, type GuiEl, type GuiProps } from "../../../shared/gui.ts";
import type { GuiNode } from "../../../shared/guiTree.ts";
import { applyStyles } from "../../../shared/guiStyle.ts";
import type { EditorGuiHost, UiNode } from "../../../shared/scripting/objects.ts";
import { GuiRuntime } from "../../../shared/gui.ts";
import { GuiTreeView } from "./guiTreeView.ts";
import { h } from "./dom.ts";
import { UiTreeView } from "./uiTree.ts";

const hexA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

const GUI_FONTS = { cartoon: "'Comic Sans MS', 'Comic Neue', cursive", fantasy: "Georgia, 'Times New Roman', serif", impact: "Impact, 'Arial Black', sans-serif", mono: "ui-monospace, Consolas, monospace" };

/** pozycja i rozmiar w jednej osi: pos/size w % ekranu, px = piksele wzorca na 1% */
function place(st: CSSStyleDeclaration, posProp: "left" | "top", sizeProp: "width" | "height", pos: number, size: number, px: number) {
  // tła i paski na całą szerokość / wysokość dalej wypełniają ekran
  if (size >= 95) {
    st[posProp] = pos + "%";
    st[sizeProp] = size + "%";
    return;
  }
  const real = `calc(var(--gs, 1px) * ${size * px})`;
  st[sizeProp] = real;
  if (pos <= 2) st[posProp] = pos + "%";
  else if (pos + size >= 98) st[posProp] = `calc(${pos + size}% - ${real.slice(5, -1)})`;
  else st[posProp] = `calc(${pos + size / 2}% - var(--gs, 1px) * ${(size * px) / 2})`;
}

/** jeden element GUI jako HTML (gra i edytor) */
export function renderGuiEl(el: GuiEl, text?: string, editor = false): HTMLElement {
  const tag = el.type === "button" && !editor ? "button" : "div";
  const node = h(tag, { class: `gui-el gui-${el.type}` });
  const st = node.style;
  if (editor) {
    st.left = el.x + "%";
    st.top = el.y + "%";
    st.width = el.w + "%";
    st.height = el.h + "%";
  } else {
    // w grze ekran rzadko ma 16:9 (telefony są szersze): element zachowuje kształt ze wzorca 1280x720,
    // a miejsce liczy się od krawędzi, do której przylega, albo od środka
    place(st, "left", "width", el.x, el.w, 12.8);
    place(st, "top", "height", el.y, el.h, 7.2);
  }
  // przycisk z obrazkiem (np. grafika z gry) - bez domyślnego tła
  const imgButton = el.type === "button" && !!el.image;
  if (el.bg) st.background = hexA(el.bg, el.bgOpacity ?? 1);
  else if (el.type === "button" && !imgButton) st.background = hexA("#3a86ff", el.bgOpacity ?? 1);
  if (imgButton) node.classList.add("gui-imgbtn");
  if (el.radius) st.borderRadius = `calc(var(--gs, 1px) * ${el.radius})`;
  if (el.border) st.border = `calc(var(--gs, 1px) * ${el.borderWidth ?? 3}) solid ${el.border}`;
  if (el.bg && el.bg2) st.background = `linear-gradient(180deg, ${hexA(el.bg, el.bgOpacity ?? 1)}, ${hexA(el.bg2, el.bgOpacity ?? 1)})`;
  if (el.font) st.fontFamily = GUI_FONTS[el.font];
  st.color = el.color ?? "#ffffff";
  // ciemny napis (np. czarny jak w GDevelopie) - bez cienia
  if (el.color && luminance(el.color) < 0.55) st.textShadow = "none";
  // na małym telefonie napis nie robi się nieczytelny
  st.fontSize = `max(${editor ? 0 : 10}px, calc(var(--gs, 1px) * ${el.fontSize ?? 24}))`;
  if (el.bold) st.fontWeight = "800";
  st.justifyContent = el.align === "left" ? "flex-start" : el.align === "right" ? "flex-end" : "center";
  st.textAlign = el.align ?? "center";
  if ((el.type === "image" || el.type === "button") && el.image) {
    const img = h("img", { src: el.image, alt: el.name, draggable: false });
    if (el.pixel) img.style.imageRendering = "pixelated";
    if (el.flip) img.style.transform = "scaleX(-1)";
    node.append(img);
  }
  const t = text ?? el.text;
  if (t && el.type !== "image") node.append(h("span", null, t));
  return node;
}

/** skala GUI: 1 "piksel" wzorca 1280x720 na tym ekranie */
export function guiScale(w: number, h: number) {
  return Math.max(0.2, Math.min(w / 1280, h / 720));
}

/**
 * Warstwa GUI w grze. Serwer mówi, które GUI są otwarte i jakie napisy ustawiły skrypty;
 * kliknięcie przycisku idzie do serwera (akcja + onGuiClick).
 */
export class GuiOverlay {
  readonly el = h("div", { class: "gui-layer" });
  private open = new Set<string>();
  private text: Record<string, string> = {};
  private where = "";
  private props: Record<string, GuiProps> = {};
  private ro: ResizeObserver;
  /** GUI tworzone przez skrypty serwera (Instance.new) */
  private scriptUi: UiTreeView;

  /** zaawansowane GUI: warstwa i widok każdego otwartego GUI */
  private trees = new Map<string, { layer: HTMLElement; view: GuiTreeView; modal: boolean }>();
  /** zmiany zrobione lokalnie przez skrypty gracza (nie widzi ich serwer ani inni) */
  private local: GuiRuntime;
  private localOpen = new Map<string, boolean>();
  private localProps: Record<string, GuiProps> = {};
  private frame = 0;
  /** skrypty gracza słuchają kliknięć w elementy GUI z edytora */
  onLocalClick: ((gui: string, el: string, text?: string) => void) | null = null;

  constructor(
    parent: HTMLElement,
    private guis: GuiDef[],
    private onClick: (gui: string, el: string, text?: string) => void,
  ) {
    this.local = new GuiRuntime(guis, () => {});
    parent.append(this.el);
    this.scriptUi = new UiTreeView(parent, (id, event, text) => this.onClick("@ui", JSON.stringify([id, event, text ?? ""])));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    this.resize();
  }

  private resize() {
    const r = this.el.getBoundingClientRect();
    this.el.style.setProperty("--gs", guiScale(r.width || innerWidth, r.height || innerHeight) + "px");
    if (this.trees.size) this.schedule();
  }

  private schedule() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** dostęp skryptów gracza do GUI z edytora: zmiany widać tylko na tym urządzeniu */
  localHost(): EditorGuiHost {
    const base = this.local.editorHost();
    return {
      find: base.find,
      children: base.children,
      get: (gui, el, _player, prop) => {
        if (el === null) return prop === "Enabled" ? this.isOpen(gui) : base.get(gui, el, null, prop);
        return this.localProps[gui + "/" + el]?.[prop] ?? this.props[gui + "/" + el]?.[prop] ?? base.get(gui, el, null, prop);
      },
      set: (gui, el, _player, prop, value) => {
        if (el === null) this.localOpen.set(gui, value === true);
        else this.localProps[gui + "/" + el] = { ...this.localProps[gui + "/" + el], [prop]: value };
        this.schedule();
      },
    };
  }

  private isOpen(id: string) {
    return this.localOpen.get(id) ?? this.open.has(id);
  }

  private click(gui: string, el: string, text?: string) {
    this.onLocalClick?.(gui, el, text);
    this.onClick(gui, el, text);
  }

  /** poziom 2D / miejsce 3D, w którym jest gracz (GUI z "where" tylko tam) */
  setWhere(where: string) {
    if (where === this.where) return;
    this.where = where;
    this.render();
  }

  setState(m: { open?: string[]; text?: Record<string, string>; ui?: UiNode[]; props?: Record<string, GuiProps> }) {
    // to, co serwer właśnie zmienił, wygrywa z lokalną zmianą
    const next = m.props ?? {};
    for (const [key, p] of Object.entries(next))
      for (const [prop, value] of Object.entries(p))
        if (JSON.stringify(this.props[key]?.[prop]) !== JSON.stringify(value)) delete this.localProps[key]?.[prop];
    for (const g of this.guis) if (this.open.has(g.id) !== !!m.open?.includes(g.id)) this.localOpen.delete(g.id);
    this.props = next;
    if (m.ui) this.scriptUi.update(m.ui);
    this.open = new Set(m.open ?? []);
    this.text = m.text ?? {};
    this.render();
  }

  /** czy jest otwarte okno przyciemniające grę (np. menu) */
  get modal() {
    // zaawansowane GUI (drzewo) z "modal" też zatrzymuje postać (własne tło rysuje samo drzewo)
    return this.visible().some((g) => g.modal) || this.openTrees(false).some((t) => t.gui.modal);
  }

  /**
   * Gdzie pad chodzi po przyciskach: okno przyciemniające (menu, sklep), a gdy all = true
   * (miejsce / poziom tylko na GUI) - każde otwarte GUI z przyciskami.
   */
  padRoot(all = false): HTMLElement | null {
    // stare warstwy .gui-root i drzewa (.gui-tree): modalne (okno przyciemniające grę) ma pierwszeństwo
    const modalTree = [...this.trees.values()].reverse().find((t) => t.modal && t.layer.querySelector("button, [data-pad]"));
    if (modalTree) return modalTree.layer;
    const roots = [...this.el.querySelectorAll<HTMLElement>(".gui-root, .gui-tree")].filter((r) => r.querySelector("button, [data-pad]"));
    return roots.reverse().find((r) => r.classList.contains("gui-modal")) ?? (all ? (roots.length > 1 ? this.el : (roots[0] ?? null)) : null);
  }

  private visible() {
    return this.guis
      .filter((g) => !g.tree && !g.world && this.isOpen(g.id) && (!g.where || g.where === this.where))
      .map((g) => ({ ...g, elements: g.elements.flatMap((e) => applyGuiProps(e, this.props[g.id + "/" + e.id]) ?? []) }));
  }

  /** otwarte zaawansowane GUI (ekranowe i w świecie) z nałożonymi zmianami skryptów */
  openTrees(world: boolean): { gui: GuiDef; nodes: GuiNode[] }[] {
    return this.guis
      .filter((g) => g.tree && !!g.world === world && this.isOpen(g.id) && (!g.where || g.where === this.where))
      .map((gui) => ({
        gui,
        nodes: applyStyles(gui.tree!, gui.styles).map((n) => {
          const key = gui.id + "/" + n.id;
          const a = this.props[key], b = this.localProps[key];
          return a || b ? { ...n, props: { ...n.props, ...a, ...b } } : n;
        }),
      }));
  }

  treeEvents(gui: GuiDef) {
    return {
      click: (n: GuiNode) => this.click(gui.id, n.id),
      focusLost: (n: GuiNode, text: string) => this.click(gui.id, n.id, text),
      /** przełącznik, suwak, lista, zakładki: wartość idzie do serwera (Value + zdarzenie Changed) */
      value: (n: GuiNode, value: string) => this.click(gui.id, n.id, "\u0001" + value),
      hover: (n: GuiNode, kind: "enter" | "leave") => this.onClick(gui.id, n.id, "\u0002" + kind),
    };
  }

  private renderTrees() {
    const list = this.openTrees(false).sort((a, b) => (a.gui.order ?? 0) - (b.gui.order ?? 0));
    const ids = new Set(list.map((t) => t.gui.id));
    for (const [id, t] of this.trees)
      if (!ids.has(id)) {
        t.view.dispose();
        t.layer.remove();
        this.trees.delete(id);
      }
    const r = this.el.getBoundingClientRect();
    for (const { gui, nodes } of list) {
      let t = this.trees.get(gui.id);
      if (!t) {
        const layer = h("div", { class: "gui-tree" });
        this.trees.set(gui.id, (t = { layer, view: new GuiTreeView(layer, this.treeEvents(gui)), modal: !!gui.modal }));
      }
      t.modal = !!gui.modal;
      t.layer.classList.toggle("gui-tree-modal", !!gui.modal);
      this.el.append(t.layer);
      t.layer.style.zIndex = String(Math.max(0, (gui.order ?? 0) + 1000));
      const w = r.width || innerWidth, ht = r.height || innerHeight;
      t.view.render(nodes, w, ht, gui.design ? guiScale(w, ht) : 1);
    }
  }

  private render() {
    const list = this.visible();
    for (const old of this.el.querySelectorAll(":scope > .gui-root")) old.remove();
    this.el.append(
      ...list.map((g) => {
        const layer = h("div", { class: "gui-root" + (g.modal ? " gui-modal" : "") });
        for (const e of g.elements) {
          const node = renderGuiEl(e, this.text[g.id + "/" + e.id]);
          if (e.type === "button")
            node.addEventListener("click", (ev) => {
              ev.stopPropagation();
              this.click(g.id, e.id);
            });
          layer.append(node);
        }
        return layer;
      }),
    );
    this.el.classList.toggle("has-modal", list.some((g) => g.modal));
    this.renderTrees();
  }

  dispose() {
    this.ro.disconnect();
    cancelAnimationFrame(this.frame);
    this.scriptUi.dispose();
    this.el.remove();
  }
}
