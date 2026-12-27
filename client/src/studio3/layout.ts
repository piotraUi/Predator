// Układ okien Studia 3D v2: wstążka z zakładkami, doki (do dwóch grup w dokach: Eksplorator nad Właściwościami), widok pośrodku,
// pasek poleceń i stan; na telefonie widok na cały ekran i dolny arkusz z zakładkami. Układ zapamiętuje się w ustawieniach ("layout").
// Właściciel: pakiet 3. Czysta logika stanu: layoutState.ts (testy), model wstążki: panels/ribbonModel.ts.
import { h } from "../ui/dom.ts";
import { icon, type IconName } from "../ui/icons.ts";
import type { StudioContext } from "./context.ts";
import type { PanelDef, PanelInstance } from "./registry.ts";
import { enableDrag, ghostLabel } from "./panels/dragKit.ts";
import { ICON_IDS, svgIcon } from "./panels/classIcons.ts";
import { showMenu } from "./panels/menu.ts";
import { ACTION_ICON, buildRibbon } from "./panels/ribbonModel.ts";
import { SIDES, activeOf, closePanel, defaultLayout, movePanel, normalizeLayout, setActive, setSize, setSplit, sideOf, sizeLimits, type DockGroup, type LayoutState, type PanelInfo, type Side } from "./layoutState.ts";

export { defaultLayout, normalizeLayout, type LayoutState } from "./layoutState.ts";

declare module "./bus.ts" {
  interface StudioEvents {
    /** polecenie wpisane w pasku poleceń (Enter) - wykonuje je właściciel skryptów (pakiet 5) */
    "command:run": { text: string };
  }
}

const PHONE_TABS: [NonNullable<PanelDef["phone"]>, string][] = [["scene", "Scena"], ["properties", "Właściwości"], ["tools", "Narzędzia"], ["output", "Wyjście"]];
const SIDE_LABEL: Record<Side, string> = { left: "po lewej", right: "po prawej", bottom: "na dole" };

export interface MountedLayout {
  open(panelId: string): void;
  toggle(panelId: string): void;
  close(panelId: string): void;
  isOpen(panelId: string): boolean;
  resetLayout(): void;
  readonly state: LayoutState;
  dispose(): void;
}

const infoOf = (ctx: StudioContext): PanelInfo[] => ctx.panels.all().map((p) => ({ id: p.id, defaultDock: p.defaultDock, order: p.order, hiddenByDefault: p.hiddenByDefault }));

export function mountLayout(ctx: StudioContext, host: HTMLElement, opts: { extras?: HTMLElement[] } = {}): MountedLayout {
  let state: LayoutState = normalizeLayout(ctx.settings.get<unknown>("layout", null), infoOf(ctx), innerWidth);
  const instances = new Map<string, { inst: PanelInstance; body: HTMLElement; resize: ((w: number, hh: number) => void)[] }>();
  const disposers: (() => void)[] = [];
  const lastVisible = new Map<string, boolean>();

  const ribbon = h("div", { class: "s3-ribbon" });
  const left = h("div", { class: "s3-dock left" });
  const right = h("div", { class: "s3-dock right" });
  const bottom = h("div", { class: "s3-dock bottom" });
  const center = h("div", { class: "s3-center" });
  const sheet = h("div", { class: "s3-sheet" });
  const cmdInput = h("input", { class: "s3-cmd-in", type: "text", placeholder: "Pasek poleceń: wpisz polecenie i naciśnij Enter", "aria-label": "Pasek poleceń", spellcheck: false, autocomplete: "off" }) as HTMLInputElement;
  const cmdRun = h("button", { class: "s3-cmd-run", title: "Uruchom polecenie (Enter)" }, "Uruchom");
  const cmdbar = h("div", { class: "s3-cmdbar" }, h("span", { class: "s3-cmd-prompt" }, "›"), cmdInput, cmdRun);
  const statusText = h("span", { class: "s3-status-text" });
  const statusSel = h("span", { class: "s3-status-sel" });
  const statusDirty = h("span", { class: "s3-status-dirty" });
  const statusBar = h("div", { class: "s3-status" }, statusText, h("span", { class: "grow" }), statusSel, statusDirty);
  const placeBar = h("div", { class: "s3-placebar" }, h("span", { class: "s3-place-tab" }, "Mapa"));
  center.append(placeBar);
  const main = h("div", { class: "s3-main" }, left, center, right);
  const root = h("div", { class: "s3" }, ribbon, main, bottom, cmdbar, sheet, statusBar);
  host.append(root);
  const docks: Record<Side, HTMLElement> = { left, right, bottom };
  for (const side of SIDES) docks[side].dataset.side = side;

  const save = () => ctx.settings.set("layout", state);
  const commit = (next: LayoutState, rebuild = true) => {
    state = next;
    save();
    if (rebuild) build();
    else sync();
  };

  // ---------- panele ----------
  function bodyOf(id: string): HTMLElement | null {
    const def = ctx.panels.get(id);
    if (!def) return null;
    let rec = instances.get(id);
    if (!rec) {
      const body = h("div", { class: "s3-panel", "data-panel": id });
      const resize: ((w: number, hh: number) => void)[] = [];
      let inst: PanelInstance;
      try {
        inst = def.create({
          el: body,
          ctx,
          visible: () => body.offsetParent !== null,
          onResize: (fn) => void resize.push(fn),
          setTitle: (t) => body.setAttribute("data-title", t),
        });
      } catch (e) {
        console.error(`[studio3] panel „${id}” nie wystartował:`, e);
        ctx.output.log("error", `Panel „${def.title}” nie wystartował: ${(e as Error).message}`);
        body.append(h("div", { class: "s3-placeholder" }, `Panel „${def.title}” nie działa`));
        inst = { dispose() {} };
      }
      rec = { inst, body, resize };
      instances.set(id, rec);
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver((e) => {
          const r = e[0]?.contentRect;
          if (r && r.width > 0) for (const fn of rec!.resize) fn(r.width, r.height);
        });
        ro.observe(body);
        disposers.push(() => ro.disconnect());
      }
    }
    return rec.body;
  }
  const titleOf = (id: string) => ctx.panels.get(id)?.title ?? id;

  // ---------- budowa doków (po zmianie struktury) ----------
  let sig = "";
  function build() {
    const phone = ctx.env.phone;
    const s = JSON.stringify([SIDES.map((sd) => state.docks[sd].map((g) => g.tabs)), phone, ctx.panels.all().map((p) => p.id)]);
    const same = s === sig;
    sig = s;
    root.classList.toggle("phone", phone);
    renderRibbon();
    if (!same) {
      if (phone) {
        for (const d of Object.values(docks)) d.replaceChildren();
      } else {
        for (const side of SIDES) buildDock(side);
      }
      buildCenter();
      buildSheet();
    }
    sync();
  }

  function buildCenter() {
    for (const d of ctx.panels.all().filter((p) => p.defaultDock === "center")) {
      const b = bodyOf(d.id);
      if (b && b.parentElement !== center) center.append(b);
    }
  }

  function buildDock(side: Side) {
    const el = docks[side];
    const groups = state.docks[side].map((g) => ({ ...g, tabs: g.tabs.filter((id) => ctx.panels.get(id)) })).filter((g) => g.tabs.length);
    el.replaceChildren();
    el.dataset.side = side;
    if (!groups.length) return;
    const grip = h("div", { class: "s3-grip " + side, title: "Przeciągnij, żeby zmienić rozmiar", "data-pad": "" });
    attachGrip(grip, side);
    el.append(grip);
    const gwrap = h("div", { class: "s3-groups" });
    groups.forEach((g, gi) => {
      if (gi > 0) {
        const split = h("div", { class: "s3-split", title: "Przeciągnij, żeby zmienić podział" });
        attachSplit(split, side, gwrap);
        gwrap.append(split);
      }
      const active = activeOf(g)!;
      const tabs = h("div", { class: "s3-tabs", role: "tablist" });
      for (const id of g.tabs) {
        tabs.append(
          h("button", { class: "s3-tab" + (id === active ? " on" : ""), role: "tab", "data-panel": id, "data-side": side, "data-gi": String(gi), title: "Przeciągnij na inny dok, żeby przenieść; prawy przycisk = menu", onClick: () => commit(setActive(state, id), false), onContextmenu: (e: MouseEvent) => (e.preventDefault(), tabMenu(id, e.clientX, e.clientY)) }, titleOf(id)),
        );
      }
      tabs.append(h("button", { class: "s3-tab grow-left", title: "Zamknij panel (wraca z menu Widok)", "aria-label": "Zamknij panel", onClick: () => commit(closePanel(state, active)) }, "✕"));
      tabs.append(h("button", { class: "s3-tab", title: "Zwiń / rozwiń dok", "aria-label": "Zwiń lub rozwiń dok", onClick: () => commit({ ...state, collapsed: { ...state.collapsed, [side]: !state.collapsed[side] } }, false) }, side === "bottom" ? "▾" : side === "left" ? "◂" : "▸"));
      const bodies = h("div", { class: "s3-bodies" });
      for (const id of g.tabs) {
        const b = bodyOf(id);
        if (b) bodies.append(b);
      }
      gwrap.append(h("div", { class: "s3-group", "data-side": side, "data-gi": String(gi) }, tabs, bodies));
    });
    el.append(gwrap);
  }

  function tabMenu(id: string, x: number, y: number) {
    const cur = sideOf(state, id);
    showMenu(
      [
        ...SIDES.filter((s) => s !== cur).map((s) => ({ label: `Przenieś ${SIDE_LABEL[s]}`, run: () => commit(movePanel(state, id, s)) })),
        { label: "Osobna grupa w tym doku", disabled: !cur || state.docks[cur].length >= 2 || state.docks[cur].flatMap((g) => g.tabs).length < 2, run: () => cur && commit(movePanel(state, id, cur, "new")) },
        { sep: true },
        { label: "Zamknij panel", run: () => commit(closePanel(state, id)) },
      ],
      x,
      y,
    );
  }

  // ---------- przeciąganie zakładek między dokami ----------
  const dragOffs: (() => void)[] = [];
  function attachTabDrag(el: HTMLElement) {
    dragOffs.push(
      enableDrag<string>(el, {
        pick: (_e, t) => t.closest<HTMLElement>(".s3-tab[data-panel]")?.dataset.panel ?? null,
        ghost: (id) => ghostLabel(titleOf(id)),
        over: (_id, x, y, target) => {
          clearDrop();
          const z = zoneAt(target, x, y);
          if (z) z.el.classList.add("drop-here");
        },
        drop: (id, x, y, target) => {
          const z = zoneAt(target, x, y);
          if (!z) return;
          commit(movePanel(state, id, z.side, z.group, z.before));
        },
        end: clearDrop,
        holdMs: 300,
      }),
    );
  }
  for (const side of SIDES) attachTabDrag(docks[side]);
  function clearDrop() {
    root.querySelectorAll(".drop-here").forEach((e) => e.classList.remove("drop-here"));
  }
  function zoneAt(target: Element | null, x: number, y: number): { el: HTMLElement; side: Side; group?: number | "new"; before?: string } | null {
    if (!target) return null;
    const tab = target.closest<HTMLElement>(".s3-tab[data-panel]");
    if (tab) return { el: tab, side: tab.dataset.side as Side, group: Number(tab.dataset.gi), before: tab.dataset.panel };
    const grp = target.closest<HTMLElement>(".s3-group");
    if (grp) {
      const side = grp.dataset.side as Side;
      const r = grp.getBoundingClientRect();
      const nearEdge = side === "bottom" ? x > r.right - r.width * 0.25 : y > r.bottom - r.height * 0.25;
      if (nearEdge && state.docks[side].length < 2) return { el: grp, side, group: "new" };
      return { el: grp, side, group: Number(grp.dataset.gi) };
    }
    const dock = target.closest<HTMLElement>(".s3-dock");
    if (dock && dock.dataset.side) return { el: dock, side: dock.dataset.side as Side, group: state.docks[dock.dataset.side as Side].length ? undefined : "new" };
    // strefy przy krawędziach okna, gdy dok jest pusty i schowany
    const ph = target.closest<HTMLElement>(".s3-dropzone");
    if (ph) return { el: ph, side: ph.dataset.side as Side, group: "new" };
    return null;
  }

  // ---------- rozmiary ----------
  function attachGrip(grip: HTMLElement, side: Side) {
    grip.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const start = side === "bottom" ? e.clientY : e.clientX;
      const base = state.size[side];
      const el = docks[side];
      const move = (m: PointerEvent) => {
        const d = (side === "bottom" ? m.clientY : m.clientX) - start;
        const next = setSize(state, side, base + (side === "left" ? d : -d));
        state = next;
        applySize(side, el);
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        save();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
    });
    grip.addEventListener("dblclick", () => commit(setSize(state, side, side === "left" ? 270 : side === "right" ? 310 : 200), false));
  }
  function attachSplit(split: HTMLElement, side: Side, wrap: HTMLElement) {
    split.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      const horizontal = side === "bottom";
      const move = (m: PointerEvent) => {
        const f = horizontal ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height;
        state = setSplit(state, side, f);
        applySplit(side);
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        save();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
    });
  }
  function applySize(side: Side, el: HTMLElement) {
    const collapsed = !!state.collapsed[side];
    // rozmiar nie przekroczy części ekranu: widok 3D zawsze ma najwięcej miejsca (min. ok. 60% szerokości)
    const cap = side === "bottom" ? Math.round(innerHeight * 0.2) : Math.round(innerWidth * (side === "left" ? 0.17 : 0.2));
    const px = Math.min(state.size[side], Math.max(side === "bottom" ? 70 : 150, cap));
    if (side === "bottom") el.style.height = collapsed ? "" : px + "px";
    else el.style.width = collapsed ? "" : px + "px";
  }
  function applySplit(side: Side) {
    const groups = docks[side].querySelectorAll<HTMLElement>(".s3-group");
    if (groups.length === 2) {
      const f = state.split[side];
      groups[0].style.flex = `${f} 1 0`;
      groups[1].style.flex = `${1 - f} 1 0`;
    } else groups.forEach((g) => (g.style.flex = "1 1 0"));
  }

  // ---------- lekka synchronizacja (aktywne zakładki, zwijanie, rozmiary) ----------
  function sync() {
    const phone = ctx.env.phone;
    if (!phone) {
      for (const side of SIDES) {
        const el = docks[side];
        const groups = state.docks[side].filter((g) => g.tabs.some((id) => ctx.panels.get(id)));
        el.classList.toggle("empty", groups.length === 0);
        const collapsed = !!state.collapsed[side];
        el.classList.toggle("collapsed", collapsed);
        applySize(side, el);
        applySplit(side);
        el.querySelectorAll<HTMLElement>(".s3-group").forEach((gEl, gi) => {
          const g = groups[gi] as DockGroup | undefined;
          if (!g) return;
          const active = activeOf(g);
          gEl.querySelectorAll<HTMLElement>(".s3-tab[data-panel]").forEach((t) => {
            const on = t.dataset.panel === active;
            t.classList.toggle("on", on);
            t.setAttribute("aria-selected", String(on));
          });
          gEl.querySelectorAll<HTMLElement>(".s3-panel").forEach((b) => b.classList.toggle("hidden", b.dataset.panel !== active || collapsed));
        });
      }
      sheet.classList.add("empty");
    } else for (const side of SIDES) docks[side].classList.add("empty");
    syncSheet();
    status();
    announceVisibility();
  }

  // ---------- telefon: dolny arkusz ----------
  function buildSheet() {
    sheet.replaceChildren();
    if (!ctx.env.phone) return;
    const groups = PHONE_TABS.map(([k, label]) => ({ k, label, panels: ctx.panels.all().filter((p) => p.phone === k) })).filter((g) => g.panels.length);
    const handle = h("div", { class: "s3-sheet-handle", title: "Przeciągnij, żeby zmienić wysokość", "data-pad": "" }, h("span", null));
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const base = state.sheet ?? 0.42;
      let moved = false;
      const move = (m: PointerEvent) => {
        moved = true;
        const f = Math.min(0.85, Math.max(0.2, base + (startY - m.clientY) / innerHeight));
        state = { ...state, sheet: f };
        syncSheet();
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        if (!moved) commit({ ...state, sheet: (state.sheet ?? 0.42) > 0.6 ? 0.42 : 0.8 }, false);
        else save();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
    });
    const tabs = h("div", { class: "s3-tabs", role: "tablist" });
    for (const g of groups) {
      tabs.append(
        h("button", { class: "s3-tab", role: "tab", "data-phone": g.k, onClick: () => ((ctx.settings.set("phoneTab", ctx.settings.get<string>("phoneTab", "") === g.k ? "" : g.k)), syncSheet(), announceVisibility()) }, g.label),
      );
    }
    tabs.append(h("button", { class: "s3-tab grow-left", "aria-label": "Schowaj panele", title: "Schowaj panele", onClick: () => (ctx.settings.set("phoneTab", ""), syncSheet(), announceVisibility()) }, "▾"));
    const bodies = h("div", { class: "s3-bodies" });
    for (const g of groups) for (const p of g.panels) bodyOf(p.id) && bodies.append(bodyOf(p.id)!);
    sheet.append(handle, tabs, bodies);
  }
  function syncSheet() {
    if (!ctx.env.phone) return;
    const cur = ctx.settings.get<string>("phoneTab", "");
    sheet.classList.toggle("empty", !cur);
    sheet.style.height = cur ? Math.round((state.sheet ?? 0.42) * 100) + "vh" : "";
    sheet.querySelectorAll<HTMLElement>(".s3-tab[data-phone]").forEach((t) => {
      t.classList.toggle("on", t.dataset.phone === cur);
      t.setAttribute("aria-selected", String(t.dataset.phone === cur));
    });
    sheet.querySelectorAll<HTMLElement>(".s3-panel").forEach((b) => {
      const def = ctx.panels.get(b.dataset.panel!);
      b.classList.toggle("hidden", def?.phone !== cur);
    });
  }

  // ---------- wstążka ----------
  function renderRibbon() {
    ribbon.replaceChildren();
    const tabs = buildRibbon(ctx.actions.all());
    if (!tabs.length) return;
    const cur = tabs.find((t) => t.name === state.ribbonTab) ?? tabs.find((t) => t.name === "Główna") ?? tabs[0];
    const collapsed = !!state.ribbonCollapsed;
    const quick = (id: string, ic: IconName) => {
      const a = ctx.actions.get(id);
      if (!a) return null;
      const b = h("button", { class: "s3-quick", title: `${a.label}${a.shortcut ? " (" + a.shortcut.split(",")[0] + ")" : ""}`, "aria-label": a.label, onClick: () => void ctx.run(id) }, icon(ic, 18));
      b.disabled = a.enabled ? !a.enabled(ctx) : false;
      return b;
    };
    ribbon.append(
      h(
        "div",
        { class: "s3-ribbon-tabs", role: "tablist" },
        ...tabs.map((t) => h("button", { class: "s3-tab" + (t.name === cur.name ? " on" : ""), role: "tab", "aria-selected": String(t.name === cur.name), onClick: () => ((state = { ...state, ribbonTab: t.name, ribbonCollapsed: false }), save(), renderRibbon()) }, t.name)),
        h("span", { class: "grow" }),
        quick("edit.undo", "undo"),
        quick("edit.redo", "redo"),
        ...(opts.extras ?? []),
        h("button", { class: "s3-quick", title: collapsed ? "Pokaż wstążkę" : "Zwiń wstążkę", "aria-label": "Zwiń lub rozwiń wstążkę", onClick: () => ((state = { ...state, ribbonCollapsed: !collapsed }), save(), renderRibbon()) }, icon(collapsed ? "chevronDown" : "chevronUp", 16)),
      ),
    );
    if (collapsed) return;
    const row = h("div", { class: "s3-ribbon-body" });
    for (const sec of cur.sections) {
      row.append(
        h(
          "div",
          { class: "s3-section" },
          h(
            "div",
            { class: "s3-buttons" },
            sec.items.map((it) => {
              const a = ctx.actions.get(it.id)!;
              const ic = (a.icon ?? ACTION_ICON[a.id]) as IconName | undefined;
              const on = a.checked?.(ctx) ?? false;
              const b = h(
                "button",
                { class: "s3-btn " + it.size + (on ? " on" : ""), title: a.label + (a.shortcut ? ` (${a.shortcut.split(",")[0]})` : ""), "aria-pressed": a.checked ? String(on) : null, onClick: () => void ctx.run(a.id) },
                h("span", { class: "s3-btn-ic" }, ic && safeIcon(ic) ? icon(ic, it.size === "large" ? 22 : 16) : ic && ICON_IDS.includes(ic) ? svgIcon(ic, it.size === "large" ? 22 : 16) : h("span", { class: "s3-btn-letter" }, a.label.slice(0, 1))),
                h("span", { class: "s3-btn-label" }, a.label),
              );
              b.disabled = a.enabled ? !a.enabled(ctx) : false;
              return b;
            }),
          ),
          h("div", { class: "s3-section-name" }, sec.name),
        ),
      );
    }
    ribbon.append(row);
  }
  const safeIcon = (name: string): boolean => {
    try {
      return icon(name as IconName, 8).querySelector("path")?.getAttribute("d") !== "undefined";
    } catch {
      return false;
    }
  };

  // ---------- pasek stanu i poleceń ----------
  function status() {
    statusSel.textContent = ctx.selection.size ? `Zaznaczono: ${ctx.selection.size}` : "";
    statusDirty.textContent = ctx.doc.dirty ? "• niezapisane zmiany" : "";
  }
  const cmdHistory: string[] = [];
  let cmdAt = -1;
  const runCmd = () => {
    const text = cmdInput.value.trim();
    if (!text) return;
    {
      cmdHistory.unshift(text);
      cmdAt = -1;
      cmdInput.value = "";
      ctx.output.log("info", "› " + text);
      ctx.bus.emit("command:run", { text });
      ctx.bus.emit("panel:open", { id: "output" });
    }
  };
  cmdRun.addEventListener("click", runCmd);
  cmdInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") runCmd();
    else if (e.key === "ArrowUp" && cmdHistory.length) {
      cmdAt = Math.min(cmdHistory.length - 1, cmdAt + 1);
      cmdInput.value = cmdHistory[cmdAt];
    } else if (e.key === "ArrowDown") {
      cmdAt = Math.max(-1, cmdAt - 1);
      cmdInput.value = cmdAt >= 0 ? cmdHistory[cmdAt] : "";
    } else if (e.key === "Escape") cmdInput.blur();
  });

  // ---------- widoczność paneli ----------
  function announceVisibility() {
    for (const [id, rec] of instances) {
      const vis = rec.body.offsetParent !== null && !rec.body.classList.contains("hidden");
      if (lastVisible.get(id) === vis) continue;
      lastVisible.set(id, vis);
      ctx.bus.emit("panel:visible", { id, visible: vis });
      try {
        if (vis) rec.inst.onShow?.();
        else rec.inst.onHide?.();
      } catch (e) {
        console.error("[studio3] onShow/onHide:", e);
      }
    }
  }

  // ---------- polecenia widoku (przełączanie paneli, pomoce, układ) ----------
  const offActions: (() => void)[] = [];
  const reg = (def: Parameters<typeof ctx.actions.register>[0]) => {
    if (!ctx.actions.get(def.id)) offActions.push(ctx.actions.register(def));
  };
  for (const p of ctx.panels.all()) {
    if (p.defaultDock === "center") continue;
    reg({ id: `view.panel.${p.id}`, label: p.title, icon: p.icon, ribbon: { tab: "Widok", section: "Panele", order: p.order ?? 50 }, checked: () => api.isOpen(p.id), run: () => api.toggle(p.id) });
  }
  reg({ id: "view.layout-reset", label: "Układ domyślny", ribbon: { tab: "Widok", section: "Układ", order: 1 }, run: () => api.resetLayout() });
  for (const [key, label] of [["grid", "Siatka"], ["bounds", "Ramki"], ["lights", "Światła"], ["names", "Nazwy"]] as const) {
    const defOn = key === "grid";
    reg({
      id: `view.overlay.${key}`,
      label,
      ribbon: { tab: "Widok", section: "Pomoce", order: 10 },
      enabled: (c) => !!c.service("viewport")?.setOverlay,
      checked: (c) => c.settings.get<boolean>("overlay." + key, defOn),
      run: (c) => {
        const on = !c.settings.get<boolean>("overlay." + key, defOn);
        c.settings.set("overlay." + key, on);
        c.service("viewport")?.setOverlay(key, on);
        renderRibbon();
      },
    });
  }
  // zapamiętane pomoce przy starcie (widok mógł jeszcze nie istnieć - wtedy zrobi to zdarzenie "service")
  const applyOverlays = () => {
    const vp = ctx.service("viewport");
    if (!vp?.setOverlay) return;
    for (const key of ["grid", "bounds", "lights", "names"] as const) {
      const v = ctx.settings.get<boolean | null>("overlay." + key, null);
      if (v !== null) vp.setOverlay(key, v);
    }
  };

  disposers.push(
    ctx.panels.onChange(() => build()),
    ctx.actions.onChange(() => renderRibbon()),
    ctx.bus.on("history", () => renderRibbon()),
    ctx.bus.on("selection", () => (renderRibbon(), status())),
    ctx.bus.on("tool", () => renderRibbon()),
    ctx.bus.on("layout", () => build()),
    ctx.bus.on("env", () => build()),
    ctx.bus.on("status", (s) => (statusText.textContent = s.text)),
    ctx.bus.on("doc", () => status()),
    ctx.bus.on("panel:open", (p) => api.open(p.id)),
    ctx.bus.on("service", (s) => s.key === "viewport" && applyOverlays()),
  );

  // upuszczanie modeli z Toolboksu jest w panelu Toolbox; tu tylko podświetlenie widoku
  const api: MountedLayout = {
    get state() {
      return state;
    },
    isOpen: (id) => (ctx.env.phone ? ctx.settings.get<string>("phoneTab", "") === ctx.panels.get(id)?.phone && !!ctx.panels.get(id)?.phone : sideOf(state, id) !== null || ctx.panels.get(id)?.defaultDock === "center"),
    open(id) {
      const def = ctx.panels.get(id);
      if (!def) return;
      if (ctx.env.phone) {
        if (def.phone) ctx.settings.set("phoneTab", def.phone);
        return build();
      }
      if (def.defaultDock === "center") return;
      if (!sideOf(state, id)) {
        const side = def.defaultDock === "left" || def.defaultDock === "right" || def.defaultDock === "bottom" ? def.defaultDock : "right";
        commit(movePanel(state, id, side, id === "properties" && side === "right" ? (state.docks.right.length < 2 ? "new" : 1) : undefined));
      } else commit(setActive(state, id), false);
    },
    close: (id) => commit(closePanel(state, id)),
    toggle(id) {
      if (ctx.env.phone) return api.isOpen(id) ? (ctx.settings.set("phoneTab", ""), build()) : api.open(id);
      if (sideOf(state, id)) api.close(id);
      else api.open(id);
    },
    resetLayout() {
      commit(defaultLayout(infoOf(ctx)));
      ctx.notify("Przywrócono domyślny układ okien", "good");
    },
    dispose() {
      for (const d of disposers.splice(0)) d();
      for (const d of dragOffs.splice(0)) d();
      for (const o of offActions.splice(0)) o();
      for (const r of instances.values()) {
        try {
          r.inst.dispose();
        } catch (e) {
          console.error("[studio3] błąd przy zamykaniu panelu:", e);
        }
      }
      root.remove();
    },
  };
  build();
  applyOverlays();
  return api;
}
