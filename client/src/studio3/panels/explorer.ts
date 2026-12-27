// Eksplorator Studia 3D v2: drzewo wszystkich obiektów (rozwijanie, ikony klas, przeciąganie, zmiana nazwy, szukanie, menu).
import { InstError, allClasses, deleteInstances, duplicateInstances, getClass, groupInstances, isA, propDef, ungroupInstance, type Instance } from "../../../../shared/inst/index.ts";
import { h } from "../../ui/dom.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { classIcon } from "./classIcons.ts";
import { copyToClipboard, cutToClipboard, pasteInto } from "./clipboard.ts";
import { enableDrag, ghostLabel } from "./dragKit.ts";
import { applyDrop, flatten, indexClasses, insertChoices, parseFilter, pathIds, planDrop, rangeIds, type DropPos, type Row } from "./explorerLogic.ts";
import { insertObject, openInsertDialog } from "./insert.ts";
import { showMenu, type MenuItem } from "./menu.ts";

const ROW_H = 22;
const ROW_H_PHONE = 36;
const SCRIPT_CLASSES = ["Script", "LocalScript", "ModuleScript"];
const GUI_CLASSES = ["ScreenGui", "SurfaceGui", "BillboardGui"];

/** podstawowe klasy w podmenu "Wstaw" (reszta w oknie) */
const QUICK = ["Part", "Model", "Folder", "Script", "LocalScript", "ModuleScript", "PointLight", "Sound", "ScreenGui", "Frame", "TextLabel", "TextButton"];

export function createExplorer(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const tree = ctx.tree;
  indexClasses(allClasses().map((c) => c.name));

  const saved = ctx.settings.get<string[] | null>("explorer.expanded", null);
  const expanded = new Set<string>(saved ?? ["Workspace"]);
  let query = "";
  let anchor: string | null = null;
  let renaming: string | null = null;
  let rows: Row[] = [];
  let dirty = true;
  let raf = 0;

  const search = h("input", { type: "search", class: "s3-input ex-search", placeholder: "Szukaj w obiektach…  (klasa:Part)", "aria-label": "Szukaj obiektów" }) as HTMLInputElement;
  const addBtn = h("button", { class: "s3-iconbtn", title: "Wstaw obiekt (Ctrl+I)", onClick: () => openInsertDialog(ctx, ctx.selection.primary) }, "+");
  const collapseBtn = h("button", { class: "s3-iconbtn", title: "Zwiń wszystko", onClick: () => (expanded.clear(), expanded.add("Workspace"), saveExpanded(), refresh()) }, "⊟");
  const head = h("div", { class: "ex-head" }, search, addBtn, collapseBtn);
  const spacer = h("div", { class: "ex-spacer" });
  const view = h("div", { class: "ex-rows" });
  const scroll = h("div", { class: "ex-scroll", tabIndex: 0, role: "tree", "aria-label": "Eksplorator" }, spacer, view);
  host.el.classList.add("ex-panel");
  host.el.append(head, scroll);

  const rowH = () => (ctx.env.phone || ctx.env.touch ? ROW_H_PHONE : ROW_H);
  const saveExpanded = () => ctx.settings.set("explorer.expanded", [...expanded].slice(0, 600));

  // ---------- rysowanie ----------
  const schedule = () => {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(() => ((raf = 0), refresh()));
  };
  function refresh() {
    if (dirty) {
      rows = flatten(tree, { filter: parseFilter(query), expanded });
      dirty = false;
    }
    spacer.style.height = rows.length * rowH() + "px";
    paint();
  }
  function paint() {
    const hgt = rowH();
    const top = scroll.scrollTop;
    const vh = scroll.clientHeight || 400;
    const from = Math.max(0, Math.floor(top / hgt) - 6);
    const to = Math.min(rows.length, Math.ceil((top + vh) / hgt) + 6);
    const frag = document.createDocumentFragment();
    for (let n = from; n < to; n++) frag.append(rowEl(rows[n], n, hgt));
    view.replaceChildren(frag);
    if (!rows.length) view.append(h("div", { class: "s3-placeholder", style: "position:absolute;top:8px;left:0;right:0" }, query ? "Nic nie pasuje" : "Brak obiektów"));
  }

  const lockProp = (i: Instance) => (propDef(i.className, "Locked") ? "Locked" : null);
  const visProp = (i: Instance) => (propDef(i.className, "Visible")?.type === "bool" ? "Visible" : propDef(i.className, "Enabled")?.type === "bool" ? "Enabled" : null);

  function rowEl(r: Row, n: number, hgt: number): HTMLElement {
    const i = r.inst;
    const sel = ctx.selection.has(i.id);
    const label = getClass(i.className).label;
    const lp = lockProp(i), vp = visProp(i);
    const locked = !!lp && i.bool(lp);
    const hidden = !!vp && !i.bool(vp, true);
    const cls = "s3-row ex-row" + (sel ? " on" : "") + (r.match ? "" : " ghosted") + (hidden ? " dim" : "") + (ctx.selection.primary === i ? " primary" : "");
    const actions = h("span", { class: "ex-actions" });
    if (vp) actions.append(h("button", { class: "ex-act" + (hidden ? " active" : ""), "data-act": "vis", title: hidden ? "Pokaż / włącz" : "Ukryj / wyłącz" }, hidden ? "◌" : "◉"));
    if (lp) actions.append(h("button", { class: "ex-act" + (locked ? " active" : ""), "data-act": "lock", title: locked ? "Odblokuj (da się klikać w widoku)" : "Zablokuj (nie da się kliknąć w widoku)" }, locked ? "🔒" : "🔓"));
    if (!isLeafish(i)) actions.append(h("button", { class: "ex-act", "data-act": "add", title: "Wstaw obiekt do środka" }, "+"));
    actions.append(h("button", { class: "ex-act more", "data-act": "more", title: "Menu" }, "⋯"));
    const nameEl: HTMLElement =
      renaming === i.id
        ? (h("input", { class: "ex-rename", value: i.name, maxLength: 80 }) as HTMLInputElement)
        : h("span", { class: "ex-name" }, i.name, i.name === i.className && label !== i.className ? h("small", null, " " + label) : null, query && i.name !== i.className ? h("small", null, " " + i.className) : null);
    const el = h(
      "div",
      { class: cls, style: `top:${n * hgt}px;height:${hgt}px;padding-left:${4 + r.depth * 16}px`, "data-id": i.id, "data-pad": "", role: "treeitem", "aria-selected": String(sel), title: `${label} (${i.className})` },
      h("span", { class: "ex-arrow" + (r.hasKids ? "" : " none") + (r.open ? " open" : ""), "data-act": "toggle" }, r.hasKids ? "▸" : ""),
      h("span", { class: "ex-ic" }, classIcon(i.className, 16)),
      nameEl,
      actions,
    );
    if (renaming === i.id) queueMicrotask(() => startRenameInput(el.querySelector(".ex-rename") as HTMLInputElement, i));
    return el;
  }
  const leafish = new Map<string, boolean>();
  const isLeafish = (i: Instance) => {
    let v = leafish.get(i.className);
    if (v === undefined) {
      v = insertChoices(i.className, allClasses().map((c) => ({ name: c.name, label: c.label, category: c.category }))).size === 0;
      leafish.set(i.className, v);
    }
    return v;
  };

  // ---------- zaznaczanie ----------
  const idOf = (el: Element | null) => el?.closest<HTMLElement>("[data-id]")?.dataset.id;
  function select(i: Instance, e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) {
    if (e.shiftKey && anchor) ctx.selection.set(rangeIds(rows, anchor, i.id));
    else if (e.ctrlKey || e.metaKey) {
      ctx.selection.toggle(i);
      anchor = i.id;
    } else {
      ctx.selection.set([i]);
      anchor = i.id;
    }
  }
  function toggleOpen(i: Instance, force?: boolean) {
    const open = force ?? !expanded.has(i.id);
    if (open) expanded.add(i.id);
    else expanded.delete(i.id);
    saveExpanded();
    schedule();
  }
  function reveal(i: Instance) {
    let changed = false;
    for (const id of pathIds(tree, i)) if (!expanded.has(id)) (expanded.add(id), (changed = true));
    if (changed) {
      saveExpanded();
      rows = flatten(tree, { filter: parseFilter(query), expanded });
      dirty = false;
      spacer.style.height = rows.length * rowH() + "px";
    }
    const n = rows.findIndex((r) => r.inst === i);
    if (n < 0) return;
    const hgt = rowH();
    if (n * hgt < scroll.scrollTop) scroll.scrollTop = n * hgt;
    else if ((n + 1) * hgt > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = (n + 1) * hgt - scroll.clientHeight;
  }

  scroll.addEventListener("click", (e) => {
    const el = e.target as HTMLElement;
    const id = idOf(el);
    const inst = id ? tree.get(id) : undefined;
    if (!inst) return;
    const act = el.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (el.closest(".ex-rename")) return;
    if (act === "toggle") return toggleOpen(inst);
    if (act === "lock" || act === "vis") {
      const prop = act === "lock" ? lockProp(inst) : visProp(inst);
      if (!prop) return;
      const targets = ctx.selection.has(inst.id) ? ctx.selection.instances : [inst];
      const next = act === "lock" ? !inst.bool(prop) : !inst.bool(prop, true);
      tree.batch(act === "lock" ? (next ? "Zablokuj" : "Odblokuj") : next ? "Pokaż" : "Ukryj", () => targets.forEach((t) => propDef(t.className, prop) && tree.trySetProp(t, prop, next)));
      return;
    }
    if (act === "add") return openAddMenu(inst, e.clientX, e.clientY);
    if (act === "more") {
      if (!ctx.selection.has(inst.id)) select(inst, {});
      return openContext(inst, e.clientX, e.clientY);
    }
    select(inst, e);
  });
  scroll.addEventListener("dblclick", (e) => {
    const id = idOf(e.target as Element);
    const inst = id ? tree.get(id) : undefined;
    if (!inst || (e.target as HTMLElement).closest("[data-act]")) return;
    if (SCRIPT_CLASSES.some((c) => isA(inst.className, c))) return ctx.bus.emit("request:script", { id: inst.id });
    if (GUI_CLASSES.some((c) => isA(inst.className, c))) return ctx.bus.emit("request:gui", { id: inst.id });
    if (inst.children.length) toggleOpen(inst);
    else ctx.bus.emit("request:focus", { ids: [inst.id] });
  });
  scroll.addEventListener("contextmenu", (e) => {
    const id = idOf(e.target as Element);
    const inst = id ? tree.get(id) : undefined;
    e.preventDefault();
    if (!inst) return;
    if (!ctx.selection.has(inst.id)) select(inst, {});
    openContext(inst, e.clientX, e.clientY);
  });
  scroll.addEventListener("scroll", () => paint());

  // ---------- klawiatura ----------
  scroll.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const cur = ctx.selection.primary;
    const idx = cur ? rows.findIndex((r) => r.inst === cur) : -1;
    const go = (n: number, ev: KeyboardEvent) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, n))];
      if (!r) return;
      select(r.inst, ev);
      reveal(r.inst);
      schedule();
    };
    if (e.key === "ArrowDown") (e.preventDefault(), go(idx + 1, e));
    else if (e.key === "ArrowUp") (e.preventDefault(), go(idx - 1, e));
    else if (e.key === "Home") (e.preventDefault(), go(0, e));
    else if (e.key === "End") (e.preventDefault(), go(rows.length - 1, e));
    else if (e.key === "ArrowRight" && cur) {
      e.preventDefault();
      if (cur.children.length && !expanded.has(cur.id)) toggleOpen(cur, true);
      else if (cur.children[0]) go(idx + 1, e);
    } else if (e.key === "ArrowLeft" && cur) {
      e.preventDefault();
      if (expanded.has(cur.id)) toggleOpen(cur, false);
      else if (cur.parent && cur.parent !== tree.root) go(rows.findIndex((r) => r.inst === cur.parent), e);
    } else if (e.key === "F2" && cur) (e.preventDefault(), startRename(cur));
    else if (e.key === "Enter" && cur) (e.preventDefault(), cur.children.length ? toggleOpen(cur) : startRename(cur));
    else if (e.key === "ContextMenu" && cur) {
      const r = scroll.querySelector(`[data-id="${CSS.escape(cur.id)}"]`)?.getBoundingClientRect();
      openContext(cur, (r?.left ?? 0) + 40, (r?.bottom ?? 0));
    }
  });

  // ---------- zmiana nazwy ----------
  function startRename(i: Instance) {
    if (getClass(i.className).service) return ctx.notify("Usługi mają stałe nazwy", "info");
    renaming = i.id;
    reveal(i);
    paint();
  }
  function startRenameInput(input: HTMLInputElement | null, i: Instance) {
    if (!input) return;
    input.focus();
    input.select();
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      renaming = null;
      const v = input.value.trim();
      if (commit && v && v !== i.name) {
        const err = tree.trySetProp(i, "Name", v);
        if (err) ctx.notify(err, "error");
      }
      paint();
      scroll.focus();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (e) => e.stopPropagation());
  }

  // ---------- menu ----------
  function openAddMenu(parent: Instance, x: number, y: number) {
    showMenu([...insertItemsFor(parent), { sep: true }, { label: "Więcej…", run: () => openInsertDialog(ctx, parent) }], x, y);
  }
  function insertItemsFor(parent: Instance): MenuItem[] {
    const groups = insertChoices(parent.className, allClasses().map((c) => ({ name: c.name, label: c.label, category: c.category })));
    const names = new Set<string>();
    for (const g of groups.values()) for (const c of g) names.add(c.name);
    return QUICK.filter((c) => names.has(c)).map((c) => ({ label: getClass(c).label, icon: classIcon(c, 16), run: () => void insertObject(ctx, c, { parent }) }));
  }

  function openContext(inst: Instance, x: number, y: number) {
    const sel = ctx.selection.instances;
    const many = sel.length > 1;
    const isService = sel.some((s) => getClass(s.className).service);
    const items: MenuItem[] = [];
    items.push({ label: "Wytnij", shortcut: "Ctrl+X", disabled: isService, run: () => void cutToClipboard(ctx, sel) });
    items.push({ label: "Kopiuj", shortcut: "Ctrl+C", disabled: isService, run: () => void copyToClipboard(ctx, sel) });
    items.push({ label: "Wklej do środka", shortcut: "Ctrl+V", run: () => void pasteInto(ctx, inst) });
    items.push({ label: "Duplikuj", shortcut: "Ctrl+D", disabled: isService, run: () => guard(() => ctx.selection.set(duplicateInstances(tree, sel))) });
    items.push({ label: "Usuń", shortcut: "Delete", disabled: isService, run: () => guard(() => void deleteInstances(tree, sel)) });
    items.push({ sep: true });
    items.push({ label: "Zmień nazwę", shortcut: "F2", disabled: many || isService, run: () => startRename(inst) });
    items.push({ label: "Grupuj w Model", shortcut: "Ctrl+G", disabled: isService, run: () => guard(() => ctx.selection.set([groupInstances(tree, sel)])) });
    items.push({ label: "Rozgrupuj", shortcut: "Ctrl+U", disabled: many || !(isA(inst.className, "Model") || isA(inst.className, "Folder")) || isService, run: () => guard(() => ctx.selection.set(ungroupInstance(tree, inst))) });
    const ins = insertItemsFor(inst);
    if (ins.length) items.push({ label: "Wstaw obiekt", sub: [...ins, { sep: true }, { label: "Więcej…", run: () => openInsertDialog(ctx, inst) }] });
    items.push({ sep: true });
    if (inst.children.length) items.push({ label: "Zaznacz dzieci", run: () => ctx.selection.set([...inst.children]) });
    if (!isService) items.push({ label: "Przybliż widok", shortcut: "F", run: () => ctx.bus.emit("request:focus", { ids: sel.map((s) => s.id) }) });
    if (SCRIPT_CLASSES.some((c) => isA(inst.className, c))) items.push({ label: "Edytuj skrypt", run: () => ctx.bus.emit("request:script", { id: inst.id }) });
    if (GUI_CLASSES.some((c) => isA(inst.className, c))) items.push({ label: "Edytuj GUI na widoku", run: () => ctx.bus.emit("request:gui", { id: inst.id }) });
    items.push({ label: "Pokaż we Właściwościach", run: () => ctx.bus.emit("panel:open", { id: "properties" }) });
    items.push({ label: "Kopiuj ścieżkę", run: () => void navigator.clipboard?.writeText(tree.pathOf(inst)).then(() => ctx.notify("Skopiowano ścieżkę: " + tree.pathOf(inst), "good"), () => {}) });
    if (inst.children.length > 1) {
      items.push({ sep: true });
      items.push({
        label: "Sortuj dzieci wg nazwy",
        disabled: isService,
        run: () =>
          guard(() =>
            tree.batch("Sortuj dzieci", () => {
              [...inst.children]
                .sort((a, b) => a.name.localeCompare(b.name, "pl", { numeric: true }))
                .forEach((c, n) => tree.setParent(c, inst, n));
            }),
          ),
      });
    }
    showMenu(items, x, y);
  }
  function guard(fn: () => void) {
    try {
      fn();
    } catch (e) {
      if (e instanceof InstError) ctx.notify(e.message, "error");
      else throw e;
    }
  }

  // ---------- przeciąganie ----------
  let marked: HTMLElement | null = null;
  const unmark = () => {
    if (marked) marked.classList.remove("drop-before", "drop-after", "drop-inside", "drop-bad");
    marked = null;
  };
  /** pozycja upuszczenia nad wierszem: góra 25% = przed, dół 25% = po, środek = do środka */
  const dropPos = (rowEl: HTMLElement, y: number): DropPos => {
    const r = rowEl.getBoundingClientRect();
    const f = (y - r.top) / r.height;
    return f < 0.25 ? "before" : f > 0.75 ? "after" : "inside";
  };
  const offDrag = enableDrag<Instance[]>(view, {
    pick: (e, t) => {
      if (t.closest("[data-act], .ex-rename")) return null;
      const id = idOf(t);
      const inst = id ? tree.get(id) : undefined;
      if (!inst || getClass(inst.className).service) return null;
      return ctx.selection.has(inst.id) ? ctx.selection.instances : [inst];
    },
    ghost: (items) => ghostLabel(items.length > 1 ? `${items.length} obiektów` : items[0].name, classIcon(items[0].className, 14)),
    over: (items, x, y, el) => {
      unmark();
      const rowEl = el?.closest<HTMLElement>(".ex-row");
      if (!rowEl) {
        // autoprzewijanie przy brzegu
        const r = scroll.getBoundingClientRect();
        if (y < r.top + 24) scroll.scrollTop -= 14;
        else if (y > r.bottom - 24) scroll.scrollTop += 14;
        return;
      }
      const target = tree.get(rowEl.dataset.id!);
      if (!target) return;
      const pos = dropPos(rowEl, y);
      const plan = planDrop(tree, items, target, pos);
      rowEl.classList.add(plan.ok ? "drop-" + pos : "drop-bad");
      rowEl.title = plan.ok ? "" : plan.reason ?? "";
      marked = rowEl;
    },
    drop: (items, x, y, el) => {
      const rowEl = el?.closest<HTMLElement>(".ex-row");
      if (!rowEl) return;
      const target = tree.get(rowEl.dataset.id!);
      if (!target) return;
      const plan = planDrop(tree, items, target, dropPos(rowEl, y));
      if (!plan.ok) return ctx.notify(plan.reason ?? "Tu tego nie wstawisz", "error");
      guard(() => {
        applyDrop(tree, items, plan);
        if (plan.parent && plan.parent !== tree.root) toggleOpen(plan.parent, true);
      });
    },
    end: unmark,
  });

  // ---------- zdarzenia ----------
  search.addEventListener("input", () => {
    query = search.value;
    scroll.scrollTop = 0;
    schedule();
  });
  search.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") ((search.value = ""), (query = ""), schedule());
  });
  const offs = [
    ctx.bus.on("tree:batch", (b) => {
      // przy własnej edycji właściwości, które nie wpływają na wygląd wierszy, nie przebudowujemy
      if (b.changes.every((c) => c.t === "prop" && c.name !== "Name" && c.name !== "Locked" && c.name !== "Visible" && c.name !== "Enabled")) return;
      schedule();
    }),
    ctx.bus.on("selection", () => {
      const p = ctx.selection.primary;
      if (p && !renaming) reveal(p);
      schedule();
    }),
    ctx.bus.on("request:rename", ({ id }) => {
      const i = tree.get(id);
      if (i) {
        ctx.selection.set([i]);
        startRename(i);
      }
    }),
    ctx.bus.on("request:insert", (r) => {
      const parent = r.parentId ? tree.get(r.parentId) : undefined;
      insertObject(ctx, r.className, { parent, props: r.props });
    }),
    ctx.bus.on("env", () => schedule()),
  ];
  host.onResize(() => paint());
  refresh();
  if (ctx.selection.primary) reveal(ctx.selection.primary);

  return {
    dispose: () => {
      offs.forEach((f) => f());
      offDrag();
      if (raf) cancelAnimationFrame(raf);
    },
    onShow: () => schedule(),
    focus: () => scroll.focus(),
  };
}
