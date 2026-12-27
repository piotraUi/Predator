// Edytor GUI na ekranie (nakładka na widok 3D): płótno z urządzeniem i bezpiecznymi strefami, zaznaczanie, uchwyty, przyciąganie,
// prowadnice, paleta (elementy, składniki, szablony, motywy) z przeciąganiem, podgląd tym samym rysownikiem co w grze.
// Wszystko, co zmienia grę, idzie przez InstanceTree (jedna operacja cofania na gest).
import { InstError, type Instance } from "../../../../shared/inst/index.ts";
import { COMPONENTS } from "../../../../shared/guiComponents.ts";
import { THEMES } from "../../../../shared/guiThemes.ts";
import { lintAll } from "../../../../shared/guiLint.ts";
import { isObject } from "../../../../shared/guiTree.ts";
import { ANCHOR_PRESETS, DEVICES, deviceById, predatorZones, type AlignKind, type Guide, type Handle, type Rect } from "../../../../shared/inst/guiGeom.ts";
import {
  GUI_TEMPLATE_LIST, allLayers, applyThemeToLayer, createEmptyGui, createGuiFromTemplate, insertComponent, isGuiModifier, layerNodes, layerOf,
} from "../../../../shared/inst/guiRuntime.ts";
import { GuiTreeView } from "../../ui/guiTreeView.ts";
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import {
  ELEMENT_PRESETS, alignSelected, applyDrag, convertSelected, dragRects, elementAt, insertElement, insertParent, layerGeometry, layerSize, nudge, setAnchor, setPreset, startDrag,
  type DragSession, type LayerGeometry,
} from "./model.ts";

type Backdrop = "game" | "dark" | "light";
const BACKDROP: Record<Backdrop, string> = {
  game: "linear-gradient(180deg,#7fc4ff 0%,#cfeaff 52%,#78c25a 53%,#4a9a3a 100%)",
  dark: "linear-gradient(160deg,#10131c,#262b3a)",
  light: "linear-gradient(160deg,#f4f6fb,#dfe6f3)",
};
const HANDLE_LIST: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export class GuiEditor {
  readonly el: HTMLElement;
  private layerId: string | undefined;
  private device: string;
  private zoom: number;
  private snap: boolean;
  private grid: number;
  private zones: boolean;
  private safe: boolean;
  private backdrop: Backdrop;
  private preview = false;
  private tab: "elements" | "components" | "templates" | "themes" = "elements";

  // DOM
  private bar = h("div", { class: "s3g-bar" });
  private palette = h("div", { class: "s3g-palette" });
  private stageWrap = h("div", { class: "s3g-stagewrap" });
  private stage = h("div", { class: "s3g-stage" });
  private screen = h("div", { class: "s3g-screen" });
  private layerEl = h("div", { class: "gui-tree" });
  private overlay = h("div", { class: "s3g-overlay" });
  private zonesEl = h("div", { class: "s3g-zones" });
  private guidesEl = h("div", { class: "s3g-guides" });
  private selEl = h("div", { class: "s3g-sels" });
  private marquee = h("div", { class: "s3g-marquee" });
  private inspector = h("div", { class: "s3g-inspector" });
  private status = h("div", { class: "s3g-status" });
  private view!: GuiTreeView;

  private geo: LayerGeometry | undefined;
  private scale = 1;
  private raf = 0;
  private drag: { s: DragSession; sx: number; sy: number; began: boolean; id: number } | undefined;
  private offs: (() => void)[] = [];
  private disposed = false;
  private paletteDirty = true;
  private ghost: HTMLElement | undefined;

  constructor(private ctx: StudioContext, host: HTMLElement) {
    const st = ctx.settings;
    this.device = st.get("gui.device", "pc");
    this.zoom = st.get("gui.zoom", 1);
    this.snap = st.get("gui.snap", true);
    this.grid = st.get("gui.grid", 0);
    this.zones = st.get("gui.zones", false);
    this.safe = st.get("gui.safe", false);
    this.backdrop = st.get<Backdrop>("gui.backdrop", "game");
    this.overlay.append(this.zonesEl, this.guidesEl, this.selEl, this.marquee);
    this.screen.append(this.layerEl);
    this.stage.append(this.screen, this.overlay);
    this.stageWrap.append(this.stage);
    this.el = h("div", { class: "s3g", tabIndex: 0 }, this.bar, h("div", { class: "s3g-main" }, this.palette, this.stageWrap), this.inspector, this.status);
    this.el.style.display = "none";
    host.append(this.el);
    this.newView();
    this.wire();
  }

  get editing() {
    return this.layerId;
  }

  // ---------- otwieranie ----------

  open(layerId: string, selectId?: string) {
    const layer = this.ctx.tree.get(layerId);
    if (!layer || !layer.isA("LayerCollector")) return;
    this.layerId = layerId;
    this.paletteDirty = true;
    this.el.style.display = "";
    if (selectId && this.ctx.tree.has(selectId)) this.ctx.selection.set([selectId]);
    else if (!this.selectedHere().length) this.ctx.selection.set([layerId]);
    this.fullRender();
    this.el.focus({ preventScroll: true });
    this.ctx.bus.emit("status", { text: `Edytor GUI: ${layer.name}` });
  }

  close() {
    this.layerId = undefined;
    this.el.style.display = "none";
    this.endDrag(false);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const o of this.offs.splice(0)) o();
    this.view.dispose();
    this.el.remove();
  }

  private get layer(): Instance | undefined {
    const l = this.layerId ? this.ctx.tree.get(this.layerId) : undefined;
    return l && l.isA("LayerCollector") ? l : undefined;
  }
  private get size() {
    return layerSize(this.ctx.tree, this.layer!, this.device);
  }
  /** zaznaczone elementy tej warstwy (bez samej warstwy), bez potomków zaznaczonych przodków */
  private selectedHere(): Instance[] {
    const l = this.layer;
    if (!l) return [];
    return this.ctx.selection.topLevel().filter((i) => i !== l && this.ctx.tree.isDescendantOf(i, l));
  }
  private selectedObjects(): Instance[] {
    return this.selectedHere().filter((i) => i.isA("GuiObject"));
  }

  // ---------- budowa ----------

  private newView() {
    this.view?.dispose();
    this.layerEl.replaceChildren();
    this.view = new GuiTreeView(this.layerEl, this.preview ? {} : { pick: (n, ev) => this.onPick(n.id, ev) });
  }

  private wire() {
    const { ctx } = this;
    this.offs.push(
      ctx.tree.on(() => this.schedule()),
      ctx.selection.onChange(() => this.schedule()),
      ctx.bus.on("request:gui", ({ id }) => {
        const i = ctx.tree.get(id);
        const layer = i && layerOf(ctx.tree, i);
        if (layer) this.open(layer.id, i === layer ? undefined : i.id);
      }),
    );
    const ro = new ResizeObserver(() => this.schedule());
    ro.observe(this.stageWrap);
    this.offs.push(() => ro.disconnect());
    this.stageWrap.addEventListener("pointerdown", (e) => this.onBackgroundDown(e));
    this.stageWrap.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    this.el.addEventListener("keydown", (e) => this.onKey(e));
  }

  private schedule() {
    if (this.raf || this.disposed || !this.layer) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.fullRender();
    });
  }

  private fullRender() {
    const layer = this.layer;
    if (!layer || this.disposed) return;
    this.renderBar();
    if (this.paletteDirty) {
      this.paletteDirty = false;
      this.renderPalette();
    }
    const size = this.size;
    this.fit(size);
    this.geo = layerGeometry(this.ctx.tree, layer, size);
    this.view.render(layerNodes(layer), size.w, size.h, this.geo.k);
    this.drawZones(size);
    this.drawSelection();
    this.renderInspector();
    this.drawStatus(layer);
  }

  private fit(size: { w: number; h: number }) {
    const r = this.stageWrap.getBoundingClientRect();
    this.scale = Math.max(0.1, Math.min((r.width - 24) / size.w, (r.height - 24) / size.h)) * this.zoom;
    this.stage.style.width = size.w * this.scale + "px";
    this.stage.style.height = size.h * this.scale + "px";
    this.stage.style.background = BACKDROP[this.backdrop];
    this.screen.style.cssText = `position:absolute;left:0;top:0;width:${size.w}px;height:${size.h}px;transform:scale(${this.scale});transform-origin:0 0`;
  }

  private setZoom(z: number) {
    this.zoom = Math.max(0.25, Math.min(4, z));
    this.ctx.settings.set("gui.zoom", this.zoom);
    this.schedule();
  }

  // ---------- pasek narzędzi ----------

  private btn(label: string, title: string, on: boolean, fn: () => void, extra = "") {
    return h("button", { class: "s3-btn s3g-btn" + (on ? " on" : "") + extra, title, onClick: fn }, label);
  }

  private renderBar() {
    const { ctx } = this;
    const layers = allLayers(ctx.tree);
    const sel = h("select", { class: "s3g-sel", title: "Które GUI edytujesz" }, layers.map((l) => {
      const host = l.parent && l.parent.isA("BasePart") ? ` (na: ${l.parent.name})` : "";
      return h("option", { value: l.id, selected: l.id === this.layerId }, `${l.className === "ScreenGui" ? "" : l.className + ": "}${l.name}${host}`);
    }));
    sel.addEventListener("change", () => this.open(sel.value));
    const dev = h("select", { class: "s3g-sel", title: "Ekran urządzenia (podgląd rozmiaru)" }, DEVICES.map((d) => h("option", { value: d.id, selected: d.id === this.device }, d.label)));
    dev.addEventListener("change", () => ((this.device = dev.value), ctx.settings.set("gui.device", this.device), this.schedule()));
    const grid = h("select", { class: "s3g-sel s3g-small", title: "Siatka przyciągania" }, [0, 4, 8, 16, 32].map((g) => h("option", { value: String(g), selected: g === this.grid }, g ? `siatka ${g}` : "bez siatki")));
    grid.addEventListener("change", () => ((this.grid = Number(grid.value)), ctx.settings.set("gui.grid", this.grid)));
    const back = h("select", { class: "s3g-sel s3g-small", title: "Tło pod GUI" }, (["game", "dark", "light"] as const).map((b) => h("option", { value: b, selected: b === this.backdrop }, b === "game" ? "tło: gra" : b === "dark" ? "tło: ciemne" : "tło: jasne")));
    back.addEventListener("change", () => ((this.backdrop = back.value as Backdrop), ctx.settings.set("gui.backdrop", this.backdrop), this.schedule()));
    const dev0 = deviceById(this.device);
    this.bar.replaceChildren(
      this.btn("← Widok 3D", "Zamknij edytor GUI i wróć do świata", false, () => this.close()),
      sel,
      this.btn("+ GUI", "Nowy pusty ekran GUI", false, () => this.newGui()),
      this.btn("+ Na ścianie", "SurfaceGui na zaznaczonym klocku", false, () => this.newOnPart("SurfaceGui")),
      this.btn("+ Nad głową", "BillboardGui nad zaznaczonym klockiem", false, () => this.newOnPart("BillboardGui")),
      h("span", { class: "s3g-sep" }),
      dev,
      this.btn("−", "Pomniejsz", false, () => this.setZoom(this.zoom / 1.2)),
      this.btn(Math.round(this.zoom * 100) + "%", "Dopasuj do okna", false, () => this.setZoom(1)),
      this.btn("+", "Powiększ", false, () => this.setZoom(this.zoom * 1.2)),
      h("span", { class: "s3g-sep" }),
      this.btn("Przyciąganie", "Przyciąganie do krawędzi i środków (Alt przy przeciąganiu wyłącza)", this.snap, () => ((this.snap = !this.snap), ctx.settings.set("gui.snap", this.snap), this.renderBar())),
      grid,
      this.btn("Strefy gry", "Pokazuje, gdzie Predator rysuje własny interfejs (czat, pasek, joystick)", this.zones, () => ((this.zones = !this.zones), ctx.settings.set("gui.zones", this.zones), this.schedule())),
      this.btn("Bezpieczne", `Bezpieczne marginesy urządzenia${dev0.touch ? "" : " (ten ekran nie ma wycięć)"}`, this.safe, () => ((this.safe = !this.safe), ctx.settings.set("gui.safe", this.safe), this.schedule())),
      back,
      this.btn("▶ Podgląd", "Działa jak w grze: najechanie, przełączniki, suwaki, zakładki", this.preview, () => ((this.preview = !this.preview), this.newView(), this.schedule(), this.renderBar())),
    );
  }

  private newGui() {
    const id = createEmptyGui(this.ctx.tree, uniqueLayerName(this.ctx, "Nowe GUI"));
    this.ctx.selection.set([id]);
    this.open(id);
  }

  private newOnPart(cls: "SurfaceGui" | "BillboardGui") {
    const part = this.ctx.selection.instances.find((i) => i.isA("BasePart")) ?? (this.ctx.selection.primary && this.ctx.tree.ancestors(this.ctx.selection.primary).find((a) => a.isA("BasePart")));
    if (!part) return this.ctx.notify("Zaznacz klocek w Eksploratorze, na którym ma być GUI", "error");
    try {
      const g = this.ctx.tree.create(cls, part, { props: { Name: cls === "SurfaceGui" ? "Tablica" : "Tabliczka" } });
      this.open(g.id);
    } catch (e) {
      this.fail(e);
    }
  }

  // ---------- paleta ----------

  private renderPalette() {
    const tabs: [typeof this.tab, string][] = [["elements", "Elementy"], ["components", "Składniki"], ["templates", "Szablony"], ["themes", "Motyw"]];
    const head = h("div", { class: "s3g-tabs" }, tabs.map(([k, l]) => h("button", { class: "s3g-tab" + (k === this.tab ? " on" : ""), onClick: () => ((this.tab = k), this.renderPalette()) }, l)));
    const body = h("div", { class: "s3g-pbody" });
    if (this.tab === "elements") {
      for (const group of ["Elementy", "Układ i wygląd"] as const) {
        body.append(h("div", { class: "s3g-group" }, group));
        for (const p of ELEMENT_PRESETS.filter((x) => x.group === group)) body.append(this.item(p.label, p.hint, "el:" + p.cls));
      }
    } else if (this.tab === "components") {
      let cat = "";
      for (const c of COMPONENTS) {
        if (c.category !== cat) body.append(h("div", { class: "s3g-group" }, (cat = c.category)));
        body.append(this.item(c.name, c.desc, "co:" + c.id));
      }
    } else if (this.tab === "templates") {
      body.append(h("div", { class: "s3g-note" }, "Szablon tworzy nowe GUI w StarterGui, w motywie bieżącego GUI."));
      for (const t of GUI_TEMPLATE_LIST) body.append(this.item(t.name, t.desc, "tp:" + t.id, true));
    } else {
      const layer = this.layer;
      body.append(h("div", { class: "s3g-note" }, "Motyw ustawia kolory, czcionki i rogi elementów, które mają role (BgRole, TextRole...)."));
      for (const t of THEMES) {
        const on = layer?.str("Theme") === t.id;
        const sw = h("span", { class: "s3g-sw" }, [t.colors.bg, t.colors.surface, t.colors.primary, t.colors.accent].map((c) => h("i", { style: `background:${c}` })));
        body.append(h("button", { class: "s3g-item" + (on ? " on" : ""), title: t.desc, onClick: () => this.theme(t.id) }, sw, h("b", null, t.name), h("small", null, t.desc)));
      }
    }
    this.palette.replaceChildren(head, body);
  }

  private item(label: string, hint: string, key: string, clickOnly = false) {
    const el = h("button", { class: "s3g-item", title: hint, "data-key": key }, h("b", null, label), h("small", null, hint));
    el.addEventListener("pointerdown", (e) => this.paletteDown(e, el, key, label, clickOnly));
    return el;
  }

  private paletteDown(e: PointerEvent, el: HTMLElement, key: string, label: string, clickOnly: boolean) {
    if (e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    let dragging = false;
    const move = (m: PointerEvent) => {
      if (clickOnly) return;
      if (!dragging && Math.hypot(m.clientX - sx, m.clientY - sy) > 6) {
        dragging = true;
        this.ghost = h("div", { class: "s3g-ghost" }, label);
        document.body.append(this.ghost);
      }
      if (this.ghost) this.ghost.style.transform = `translate(${m.clientX + 10}px, ${m.clientY + 10}px)`;
    };
    const up = (m: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.ghost?.remove();
      this.ghost = undefined;
      if (!dragging) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) this.place(key, undefined);
        return;
      }
      const r = this.stage.getBoundingClientRect();
      const inside = m.clientX >= r.left && m.clientX <= r.right && m.clientY >= r.top && m.clientY <= r.bottom;
      if (inside) this.place(key, { x: (m.clientX - r.left) / this.scale, y: (m.clientY - r.top) / this.scale });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    void el;
  }

  /** wstawia z palety: w punkcie ekranu (upuszczenie) albo w zaznaczonym kontenerze (kliknięcie) */
  private place(key: string, at: { x: number; y: number } | undefined) {
    const layer = this.layer;
    if (!layer || !this.geo) return;
    const { ctx } = this;
    const [kind, id] = [key.slice(0, 2), key.slice(3)];
    try {
      if (kind === "tp") {
        const gid = createGuiFromTemplate(ctx.tree, id, uniqueLayerName(ctx, GUI_TEMPLATE_LIST.find((t) => t.id === id)?.name ?? "GUI"), layer.str("Theme") || undefined);
        ctx.selection.set([gid]);
        this.open(gid);
        return;
      }
      const under = at ? elementAt(this.geo, at.x, at.y, (p) => !isGuiModifier(p.inst)) : undefined;
      const selected = at ? under?.inst : this.selectedHere()[0];
      let created: Instance | undefined;
      if (kind === "el") {
        const parent = insertParent(ctx.tree, layer, selected, id);
        const pp = this.geo.placed.get(parent.id);
        const local = at && pp ? { x: at.x - pp.abs.x, y: at.y - pp.abs.y } : at;
        created = insertElement(ctx.tree, layer, id, parent, local, pp?.box ? { w: pp.abs.w, h: pp.abs.h } : this.size);
      } else if (kind === "co") {
        const parent = insertParent(ctx.tree, layer, selected, "Frame");
        const ids = insertComponent(ctx.tree, id, parent);
        created = ids[0] ? ctx.tree.get(ids[0]) : undefined;
        if (created && at) {
          const pp = this.geo.placed.get(parent.id);
          const local = pp ? { x: at.x - pp.abs.x, y: at.y - pp.abs.y } : at;
          ctx.tree.batch("Ustaw składnik", () => {
            ctx.tree.setProp(created!, "AnchorPoint", [0.5, 0.5]);
            ctx.tree.setProp(created!, "Position", { X: { Scale: 0, Offset: Math.round(local.x) }, Y: { Scale: 0, Offset: Math.round(local.y) } });
          });
        }
      }
      if (created) ctx.selection.set([created]);
    } catch (e) {
      this.fail(e);
    }
  }

  private theme(id: string) {
    const layer = this.layer;
    if (!layer) return;
    try {
      const n = applyThemeToLayer(this.ctx.tree, layer, id);
      this.paletteDirty = true;
      this.ctx.notify(`Motyw zmieniony (${n} właściwości)`, "good");
    } catch (e) {
      this.fail(e);
    }
  }

  // ---------- zaznaczanie i przeciąganie ----------

  private onPick(id: string, ev: PointerEvent) {
    if (ev.button !== 0 || !this.geo || !this.layer) return;
    const { selection } = this.ctx;
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) selection.toggle(id);
    else if (!selection.has(id)) selection.set([id]);
    this.beginDrag("move", undefined, ev);
  }

  private beginDrag(kind: "move" | "resize", handle: Handle | undefined, ev: PointerEvent) {
    if (!this.geo) return;
    const ids = (kind === "resize" ? [this.ctx.selection.primary?.id ?? ""] : this.selectedObjects().map((i) => i.id)).filter(Boolean);
    const s = startDrag(this.geo, ids, kind, { handle, snap: this.snap, grid: this.grid, threshold: 6 / this.scale });
    if (!s) {
      if (kind === "move") this.ctx.bus.emit("status", { text: "Ten element ustawia układ (lista / siatka) - zmień go przez LayoutOrder albo Rozmiar" });
      return;
    }
    this.drag = { s, sx: ev.clientX, sy: ev.clientY, began: false, id: ev.pointerId };
    ev.preventDefault();
    const move = (m: PointerEvent) => this.onDragMove(m);
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.endDrag(true);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }

  private onDragMove(m: PointerEvent) {
    const d = this.drag;
    if (!d || m.pointerId !== d.id) return;
    const dx = (m.clientX - d.sx) / this.scale, dy = (m.clientY - d.sy) / this.scale;
    if (!d.began) {
      if (Math.hypot(dx, dy) * this.scale < 3) return;
      d.began = true;
      this.ctx.tree.begin(d.s.kind === "move" ? "Przesuń element GUI" : "Zmień rozmiar elementu GUI");
    }
    const { rects, guides } = dragRects(d.s, dx, dy, { shift: m.shiftKey, alt: m.altKey });
    try {
      applyDrag(this.ctx.tree, d.s, rects);
    } catch (e) {
      this.fail(e);
    }
    this.drawGuides(guides);
  }

  private endDrag(finish: boolean) {
    const d = this.drag;
    this.drag = undefined;
    this.guidesEl.replaceChildren();
    if (d?.began && finish) this.ctx.tree.end();
    this.schedule();
  }

  private onBackgroundDown(e: PointerEvent) {
    if (e.button !== 0 || this.preview || !this.layer || !this.geo) return;
    const t = e.target as HTMLElement;
    if (t.closest(".s3g-handle") || t.closest("[data-gui]")) return;
    const r = this.stage.getBoundingClientRect();
    const p = (c: PointerEvent) => ({ x: (c.clientX - r.left) / this.scale, y: (c.clientY - r.top) / this.scale });
    const a = p(e);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!additive) this.ctx.selection.set([this.layer.id]);
    let moved = false;
    const move = (m: PointerEvent) => {
      const b = p(m);
      if (!moved && Math.hypot(b.x - a.x, b.y - a.y) * this.scale < 4) return;
      moved = true;
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      this.marquee.style.cssText = `display:block;left:${box.x * this.scale}px;top:${box.y * this.scale}px;width:${box.w * this.scale}px;height:${box.h * this.scale}px`;
    };
    const up = (m: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      this.marquee.style.display = "none";
      if (!moved || !this.geo) return;
      const b = p(m);
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      const hits = [...this.geo.placed.values()].filter((q) => isObject(q.inst.className) && q.abs.x < box.x + box.w && q.abs.x + q.abs.w > box.x && q.abs.y < box.y + box.h && q.abs.y + q.abs.h > box.y).map((q) => q.id);
      // przy zaznaczaniu ramką wybieramy tylko elementy najwyższego poziomu trafionych (nie ich dzieci)
      const chosen = hits.filter((id) => !hits.some((o) => o !== id && this.ctx.tree.isDescendantOf(this.ctx.tree.get(id)!, this.ctx.tree.get(o)!)));
      this.ctx.selection.set(additive ? [...new Set([...this.ctx.selection.list, ...chosen])] : chosen.length ? chosen : [this.layer!.id]);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select")) return;
    const layer = this.layer;
    if (!layer) return;
    const step = e.shiftKey ? 10 : 1;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const mv = d[e.key];
    if (mv) {
      e.preventDefault();
      e.stopPropagation();
      nudge(this.ctx.tree, layer, this.size, this.selectedObjects().map((i) => i.id), mv[0], mv[1]);
    } else if (e.key === "Escape") {
      if (this.drag) this.endDrag(true);
      else this.ctx.selection.set([layer.id]);
    }
  }

  // ---------- rysowanie nakładek ----------

  private drawSelection() {
    this.selEl.replaceChildren();
    if (this.preview || !this.geo) return;
    const ids = this.selectedObjects().map((i) => i.id);
    const only = ids.length === 1;
    for (const id of ids) {
      const p = this.geo.placed.get(id);
      if (!p) continue;
      const s = this.scale;
      const box = h("div", { class: "s3g-selbox" + (p.layouted ? " layouted" : "") });
      box.style.cssText = `left:${p.abs.x * s}px;top:${p.abs.y * s}px;width:${p.abs.w * s}px;height:${p.abs.h * s}px`;
      box.title = p.inst.name;
      box.append(h("span", { class: "s3g-name" }, `${p.inst.name} · ${Math.round(p.abs.w)}×${Math.round(p.abs.h)}`));
      if (only) {
        for (const hd of HANDLE_LIST) {
          const hel = h("div", { class: "s3g-handle s3g-h-" + hd });
          hel.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            this.beginDrag("resize", hd, e);
          });
          box.append(hel);
        }
      }
      this.selEl.append(box);
    }
  }

  private drawGuides(guides: Guide[]) {
    this.guidesEl.replaceChildren();
    const g0 = this.geo;
    if (!g0) return;
    const first = this.drag?.s.items[0] && this.geo?.placed.get(this.drag.s.items[0].id);
    // prowadnice są w układzie zawartości rodzica; przesuwamy je na ekran o położenie rodzica
    const parent = first ? this.geo?.placed.get(first.parentId) : undefined;
    const ox = parent ? parent.abs.x : 0, oy = parent ? parent.abs.y : 0;
    const s = this.scale;
    for (const g of guides) {
      const el = h("div", { class: "s3g-guide " + g.kind });
      if (g.axis === "x") el.style.cssText = `left:${(g.at + ox) * s}px;top:${(g.from + oy) * s}px;width:1px;height:${(g.to - g.from) * s}px`;
      else el.style.cssText = `top:${(g.at + oy) * s}px;left:${(g.from + ox) * s}px;height:1px;width:${(g.to - g.from) * s}px`;
      this.guidesEl.append(el);
    }
  }

  private drawZones(size: { w: number; h: number }) {
    this.zonesEl.replaceChildren();
    const s = this.scale;
    const zone = (label: string, r: Rect, cls: string) => {
      const el = h("div", { class: "s3g-zone " + cls }, label);
      el.style.cssText = `left:${r.x * s}px;top:${r.y * s}px;width:${r.w * s}px;height:${r.h * s}px`;
      this.zonesEl.append(el);
    };
    const onScreen = !(this.layer?.parent && this.layer.parent.isA("BasePart"));
    if (this.zones && onScreen) for (const z of predatorZones(size.w, size.h)) zone(z.label, z.rect, "game");
    if (this.safe && onScreen) {
      const sf = deviceById(this.device).safe;
      zone("", { x: 0, y: 0, w: size.w, h: sf.top }, "unsafe");
      zone("", { x: 0, y: size.h - sf.bottom, w: size.w, h: sf.bottom }, "unsafe");
      zone("", { x: 0, y: sf.top, w: sf.left, h: size.h - sf.top - sf.bottom }, "unsafe");
      zone("", { x: size.w - sf.right, y: sf.top, w: sf.right, h: size.h - sf.top - sf.bottom }, "unsafe");
    }
  }

  private drawStatus(layer: Instance) {
    const nodes = layerNodes(layer);
    const issues = lintAll(nodes, { design: layer.bool("ScaleOffsets"), modal: layer.bool("Modal") });
    const el = nodes.filter((n) => isObject(n.cls)).length;
    this.status.textContent = `${el} elementów, ${nodes.length} razem` + (issues.length ? ` | uwagi: ${issues.slice(0, 2).join("; ")}${issues.length > 2 ? ` (+${issues.length - 2})` : ""}` : " | układ bez uwag");
    this.status.classList.toggle("warn", issues.length > 0);
  }

  // ---------- panel położenia ----------

  private renderInspector() {
    const sel = this.selectedHere();
    const objs = sel.filter((i) => i.isA("GuiObject"));
    const layer = this.layer;
    const box = h("div", { class: "s3g-ins" });
    if (!layer) return;
    if (!objs.length) {
      const target = sel[0] ?? layer;
      box.append(
        h("b", null, `${target.name} · ${target.className}`),
        h("span", { class: "s3g-hint" }, isGuiModifier(target) ? "Modyfikator - jego właściwości są w oknie Właściwości." : "Zaznacz element, żeby zmienić położenie (skala + piksele)."),
        this.btn("Właściwości", "Otwórz okno Właściwości", false, () => this.ctx.bus.emit("request:properties", { id: target.id })),
      );
      this.inspector.replaceChildren(box);
      return;
    }
    const p = objs[objs.length - 1];
    const udim2 = (name: "Position" | "Size") => {
      const v = p.get(name) as { X: { Scale: number; Offset: number }; Y: { Scale: number; Offset: number } };
      const mk = (axis: "X" | "Y", part: "Scale" | "Offset", step: string) => {
        const input = h("input", { type: "number", class: "s3g-num", step, value: String(Math.round(v[axis][part] * 10000) / 10000), title: `${name} ${axis} ${part === "Scale" ? "(skala: ułamek rodzica)" : "(piksele)"}` });
        input.addEventListener("change", () => {
          const cur = JSON.parse(JSON.stringify(p.get(name))) as typeof v;
          cur[axis][part] = Number(input.value) || 0;
          this.safe_set(p, name, cur);
        });
        return input;
      };
      return h("div", { class: "s3g-row" }, h("span", { class: "s3g-lab" }, name === "Position" ? "Położenie" : "Rozmiar"), h("span", { class: "s3g-axis" }, "X"), mk("X", "Scale", "0.01"), h("span", null, "+"), mk("X", "Offset", "1"), h("span", { class: "s3g-axis" }, "Y"), mk("Y", "Scale", "0.01"), h("span", null, "+"), mk("Y", "Offset", "1"));
    };
    const anchor = (p.get("AnchorPoint") as [number, number]) ?? [0, 0];
    const grid = h("div", { class: "s3g-anchor", title: "Punkt zaczepienia: element zostaje na miejscu, zmienia się punkt odniesienia" });
    for (const ay of [0, 0.5, 1]) for (const ax of [0, 0.5, 1]) {
      grid.append(h("button", { class: "s3g-a" + (anchor[0] === ax && anchor[1] === ay ? " on" : ""), onClick: () => this.run(() => setAnchor(this.ctx.tree, layer, this.size, objs.map((o) => o.id), [ax, ay])) }));
    }
    const presets = h("select", { class: "s3g-sel s3g-small", title: "Przyczep do krawędzi / rogu rodzica albo rozciągnij" }, [h("option", { value: "" }, "Zakotwicz do…"), ...ANCHOR_PRESETS.map((a) => h("option", { value: a.id }, a.label))]);
    presets.addEventListener("change", () => {
      const pr = ANCHOR_PRESETS.find((a) => a.id === presets.value);
      if (pr) this.run(() => setPreset(this.ctx.tree, layer, this.size, objs.map((o) => o.id), pr, 16));
      presets.value = "";
    });
    const align = (kind: AlignKind, label: string, title: string) => this.btn(label, title, false, () => this.run(() => alignSelected(this.ctx.tree, layer, this.size, objs.map((o) => o.id), kind)));
    box.append(
      h("div", { class: "s3g-col" }, h("b", null, `${objs.length > 1 ? objs.length + " elementy: " : ""}${p.name} · ${p.className}`), udim2("Position"), udim2("Size")),
      h("div", { class: "s3g-col" }, h("span", { class: "s3g-lab" }, "Zaczepienie"), grid, presets),
      h("div", { class: "s3g-col" },
        h("span", { class: "s3g-lab" }, "Skala czy piksele"),
        h("div", { class: "s3g-btns" },
          this.btn("px → %", "Zamień piksele na procenty rodzica (element zostaje na miejscu)", false, () => this.run(() => convertSelected(this.ctx.tree, layer, this.size, objs.map((o) => o.id), "scale"))),
          this.btn("% → px", "Zamień procenty rodzica na piksele", false, () => this.run(() => convertSelected(this.ctx.tree, layer, this.size, objs.map((o) => o.id), "offset"))),
        ),
        h("span", { class: "s3g-lab" }, "Wyrównaj"),
        h("div", { class: "s3g-btns" }, align("left", "⇤", "Do lewej"), align("hcenter", "↔", "Środki poziomo"), align("right", "⇥", "Do prawej"), align("top", "⤒", "Do góry"), align("vcenter", "↕", "Środki pionowo"), align("bottom", "⤓", "Do dołu"), align("hdistribute", "⋯", "Rozłóż poziomo"), align("vdistribute", "⋮", "Rozłóż pionowo")),
      ),
      h("div", { class: "s3g-col" }, this.btn("Właściwości", "Wszystkie właściwości w oknie Właściwości", false, () => this.ctx.bus.emit("request:properties", { id: p.id }))),
    );
    this.inspector.replaceChildren(box);
  }

  private safe_set(inst: Instance, name: string, value: unknown) {
    this.run(() => this.ctx.tree.setProp(inst, name, value));
  }
  private run(fn: () => void) {
    try {
      fn();
    } catch (e) {
      this.fail(e);
    }
  }
  private fail(e: unknown) {
    if (e instanceof InstError) this.ctx.notify(e.message, "error");
    else throw e;
  }
}

function uniqueLayerName(ctx: StudioContext, base: string): string {
  const used = new Set(allLayers(ctx.tree).map((l) => l.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}
