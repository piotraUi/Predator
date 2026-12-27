// Toolbox Studia 3D v2: wszystkie gotowe modele, przedmioty, dźwięki, zachowania i klasy jako obiekty do wstawienia.
// Kliknięcie wstawia przed kamerą, przeciągnięcie upuszcza na widok (punkt na podłożu) albo na obiekt w Eksploratorze (jako jego dziecko).
import { InstError, allClasses, canParent, getClass, isInsertable, type Instance, type NodeJSON } from "../../../../shared/inst/index.ts";
import { h } from "../../ui/dom.ts";
import { modelThumb } from "../../studio/glyphs.ts";
import type { StudioContext } from "../context.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import type { ToolboxService, V3 } from "../services.ts";
import { classIcon, iconColorOf } from "./classIcons.ts";
import { enableDrag, ghostLabel } from "./dragKit.ts";
import { fold } from "./explorerLogic.ts";
import { insertObject } from "./insert.ts";
import { showMenu } from "./menu.ts";
import { BEHAVIORS, MODEL_CATEGORIES, SOUND_LIBRARY, buildItem, buildModel, findModel, itemCatalog, modelKey, planBehavior, searchModels, soundProps, spotForModel, takenNames } from "./toolboxCatalog.ts";

declare module "../services.ts" {
  interface ToolboxService {
    /** wstawia model pod wskazany obiekt (Model, Folder, Workspace...); brak rodzica = Workspace */
    insertModelUnder?(modelKey: string, parentId?: string, at?: V3): string[];
    /** wstawia przedmiot (narzędzie) z Toolboksu; zwraca id obiektów */
    insertItem?(name: string, starter?: boolean): string[];
    /** wstawia dźwięk z biblioteki */
    insertSound?(id: string, parentId?: string): string[];
    /** stosuje zachowanie do zaznaczonych klocków */
    applyBehavior?(id: string): number;
    /** klucze wszystkich modeli ("Kategoria/id") */
    modelKeys?(): string[];
  }
}

type Tab = "models" | "items" | "sounds" | "behaviors" | "classes";
const TABS: [Tab, string, string][] = [
  ["models", "Modele", "Gotowe domy, drzewa, pojazdy, przeszkody…"],
  ["items", "Przedmioty", "Bronie, jedzenie, apteczki - narzędzia gracza"],
  ["sounds", "Dźwięki", "Muzyka i efekty z biblioteki"],
  ["behaviors", "Zachowania", "Gotowe skrypty dla zaznaczonego klocka"],
  ["classes", "Obiekty", "Wszystkie klasy obiektów (jak w oknie Wstaw)"],
];

interface DragPayload {
  kind: "model" | "item" | "sound" | "class";
  key: string;
  label: string;
  cls?: string;
}

const camSpot = (ctx: StudioContext) => {
  try {
    const t = ctx.service("viewport")?.getCamera().target;
    if (t) return { x: Math.round(t[0]), z: Math.round(t[2]) };
  } catch {
    /* widok niegotowy */
  }
  return { x: 0, z: 0 };
};

/** Usługa toolbox: używają jej panel, przeciąganie na widok, asystent AI i skrypty. */
export function createToolboxService(ctx: StudioContext): ToolboxService {
  const tree = ctx.tree;
  const parentFor = (id?: string): Instance => {
    const p = id ? tree.get(id) : undefined;
    return p && p !== tree.root ? p : tree.service("Workspace");
  };
  const paste = (nodes: NodeJSON[], parent: Instance): Instance[] => nodes.map((n) => tree.paste(n, parent));
  const guard = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof InstError) ctx.notify(e.message, "error");
      else throw e;
      return fallback;
    }
  };
  const insertModelUnder = (key: string, parentId?: string, at?: V3): string[] => {
    const m = findModel(key);
    if (!m) {
      ctx.notify(`Nie ma modelu „${key}”`, "error");
      return [];
    }
    return guard(() => {
      let parent = parentFor(parentId);
      // do Workspace, jeśli wskazany obiekt nie przyjmie klocków (np. Script)
      if (!canParent(parent.className, "Part")) parent = tree.service("Workspace");
      const made: Instance[] = [];
      tree.batch(`Wstaw: ${m.name}`, () => {
        const frag = buildModel(m, spotForModel(tree, m, camSpot(ctx), at), takenNames(parent));
        made.push(...paste(frag.world, parent));
        if (frag.scripts.length) paste(frag.scripts, tree.service("ServerScriptService"));
      });
      ctx.selection.set(made);
      ctx.bus.emit("request:focus", { ids: made.map((i) => i.id) });
      ctx.bus.emit("status", { text: `Wstawiono: ${m.name}` });
      return made.map((i) => i.id);
    }, [] as string[]);
  };
  const svc: ToolboxService = {
    insertModel: (key, at) => insertModelUnder(key, undefined, at),
    insertModelUnder,
    modelKeys: () => searchModels("").map(modelKey),
    insertItem(name, starter = true) {
      const nodes = buildItem(name, starter);
      if (!nodes.length) return [];
      return guard(() => {
        const made: Instance[] = [];
        tree.batch(`Wstaw: ${name}`, () => made.push(...paste(nodes, tree.service(starter ? "StarterPack" : "ServerStorage"))));
        ctx.selection.set(made);
        ctx.bus.emit("status", { text: `Dodano przedmiot: ${name} (${starter ? "gracz ma go od startu" : "w magazynie serwera"})` });
        return made.map((i) => i.id);
      }, [] as string[]);
    },
    insertSound(id, parentId) {
      const s = SOUND_LIBRARY.find((x) => x.id === id);
      if (!s) return [];
      const parent = parentId ? tree.get(parentId) : undefined;
      const made = insertObject(ctx, "Sound", { parent: parent && canParent(parent.className, "Sound") ? parent : tree.service("SoundService"), props: soundProps(s) });
      return made ? [made.id] : [];
    },
    applyBehavior(id) {
      const b = BEHAVIORS.find((x) => x.id === id);
      if (!b) return 0;
      const parts = ctx.selection.instances.filter((i) => i.isA("BasePart"));
      if (!parts.length) {
        ctx.notify("Zaznacz najpierw klocek, któremu chcesz dać to zachowanie", "info");
        return 0;
      }
      let n = 0;
      guard(() => {
        tree.batch(`Zachowanie: ${b.label}`, () => {
          const done = new Set<string>();
          for (const p of parts) {
            const plan = planBehavior(b, p.name);
            if (plan.kind && p.className === "Part") (tree.setProp(p, "Kind", plan.kind), n++);
            else if (plan.script && !done.has(p.name)) {
              done.add(p.name);
              tree.create("Script", p, { props: { Name: plan.script.name, Source: plan.script.source } });
              n++;
            } else if (plan.spawn) ctx.notify("Punkt startu: wstaw „Miejsce startu” (SpawnLocation) z zakładki Obiekty", "info");
          }
        });
      }, undefined);
      if (n) ctx.bus.emit("status", { text: `Zachowanie „${b.label}” dla ${n} obiektów` });
      return n;
    },
  };
  return svc;
}

export function createToolbox(host: PanelHost, svc: ToolboxService): PanelInstance {
  const ctx = host.ctx;
  const tree = ctx.tree;
  let tab: Tab = ctx.settings.get<Tab>("toolbox.tab", "models");
  let cat = ctx.settings.get<string>("toolbox.cat", "");
  let query = "";
  let thumbJob = 0;

  host.el.classList.add("tb-panel");
  const search = h("input", { type: "search", class: "s3-input", placeholder: "Szukaj w Toolboksie…", "aria-label": "Szukaj w Toolboksie" }) as HTMLInputElement;
  const tabsEl = h("div", { class: "tb-tabs", role: "tablist" });
  const chips = h("div", { class: "tb-chips" });
  const grid = h("div", { class: "tb-grid" });
  const scroll = h("div", { class: "tb-scroll" }, grid);
  host.el.append(h("div", { class: "tb-head" }, search), tabsEl, chips, scroll);

  const insertDone = () => {
    // na telefonie schowaj arkusz, żeby było widać wstawiony obiekt
    if (ctx.env.phone) {
      ctx.settings.set("phoneTab", "");
      ctx.bus.emit("layout", { phone: true });
    }
  };

  const tile = (o: { key: string; title: string; name: string; sub?: string; art: Node; kind: DragPayload["kind"] | "behavior"; cls?: string }): HTMLElement =>
    h("button", { class: "tb-tile", title: o.title, "data-key": o.key, "data-kind": o.kind, "data-cls": o.cls ?? "" }, h("span", { class: "tb-art" }, o.art), h("span", { class: "tb-name" }, o.name), o.sub ? h("span", { class: "tb-sub" }, o.sub) : null);

  function drawTabs() {
    tabsEl.replaceChildren(
      ...TABS.map(([id, label, tip]) =>
        h("button", { class: "tb-tab" + (id === tab ? " on" : ""), role: "tab", "aria-selected": String(id === tab), title: tip, onClick: () => ((tab = id), ctx.settings.set("toolbox.tab", id), draw()) }, label),
      ),
    );
  }

  function draw() {
    thumbJob++;
    drawTabs();
    chips.replaceChildren();
    grid.replaceChildren();
    const q = fold(query.trim());
    if (tab === "models") {
      chips.append(chip("Wszystkie", "", cat), ...MODEL_CATEGORIES.map((c) => chip(c, c, cat)));
      const list = searchModels(query, cat || undefined);
      const job = thumbJob;
      const tiles = list.map((m) => {
        const art = h("span", { class: "tb-thumb" }, h("span", { class: "tb-emoji" }, m.icon));
        const el = tile({ key: modelKey(m), title: `${m.name} - ${m.cat}\nKliknij, żeby wstawić; przeciągnij na widok`, name: m.name, sub: m.cat, art, kind: "model" });
        (el as HTMLElement & { _art?: HTMLElement; _m?: typeof m })._art = art;
        (el as HTMLElement & { _m?: typeof m })._m = m;
        return el;
      });
      grid.append(...tiles);
      // miniaturki liczone partiami, żeby 100+ modeli nie blokowało otwarcia panelu
      let at = 0;
      const step = () => {
        if (job !== thumbJob) return;
        const end = Math.min(tiles.length, at + 6);
        for (; at < end; at++) {
          const t = tiles[at] as HTMLElement & { _art?: HTMLElement; _m?: { parts: () => Partial<import("../../../../shared/types.ts").Part>[] } };
          try {
            t._art!.replaceChildren(modelThumb(t._m!.parts()));
          } catch {
            /* zostaje emoji */
          }
        }
        if (at < tiles.length) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      if (!list.length) grid.append(h("div", { class: "s3-placeholder tb-empty" }, "Nic nie znaleziono"));
    } else if (tab === "items") {
      const list = itemCatalog().filter((i) => !q || fold(i.name + " " + i.desc).includes(q));
      grid.append(...list.map((i) => tile({ key: i.name, title: `${i.name} - ${i.desc}\nTrafia do StarterPack (gracz ma od startu)`, name: i.name, sub: i.desc, art: h("span", { class: "tb-emoji big" }, i.icon), kind: "item" })));
      if (!list.length) grid.append(h("div", { class: "s3-placeholder tb-empty" }, "Nic nie znaleziono"));
    } else if (tab === "sounds") {
      const list = SOUND_LIBRARY.filter((s) => !q || fold(s.name + " " + s.mood).includes(q));
      grid.append(
        ...list.map((s) => {
          const el = tile({ key: s.id, title: `${s.name} - ${s.mood}${s.source === "link" ? "\nPobiera się z internetu przy odtwarzaniu" : ""}`, name: s.name, sub: s.mood, art: classIcon("Sound", 30), kind: "sound" });
          return el;
        }),
      );
      if (!list.length) grid.append(h("div", { class: "s3-placeholder tb-empty" }, "Nic nie znaleziono"));
    } else if (tab === "behaviors") {
      const list = BEHAVIORS.filter((b) => !q || fold(b.label + " " + b.desc).includes(q));
      const sel = ctx.selection.instances.filter((i) => i.isA("BasePart"));
      grid.append(
        h("div", { class: "tb-note" }, sel.length ? `Dla: ${sel.length === 1 ? sel[0].name : sel.length + " klocków"}. Kliknij zachowanie.` : "Zaznacz klocek w Eksploratorze lub na widoku, potem kliknij zachowanie."),
        ...list.map((b) => tile({ key: b.id, title: b.desc, name: b.label, sub: b.desc, art: h("span", { class: "tb-emoji big" }, b.icon), kind: "behavior" })),
      );
      if (!list.length) grid.append(h("div", { class: "s3-placeholder tb-empty" }, "Nic nie znaleziono"));
    } else {
      const groups = new Map<string, { name: string; label: string }[]>();
      for (const c of allClasses()) {
        if (!isInsertable(c.name)) continue;
        if (q && !fold(c.label + " " + c.name + " " + (c.description ?? "")).includes(q)) continue;
        (groups.get(c.category) ?? groups.set(c.category, []).get(c.category)!).push({ name: c.name, label: c.label });
      }
      for (const [g, list] of groups) {
        grid.append(h("div", { class: "tb-cat" }, g));
        list.sort((a, b) => a.label.localeCompare(b.label, "pl"));
        grid.append(...list.map((c) => tile({ key: c.name, title: (getClass(c.name).description ?? c.label) + ` (${c.name})`, name: c.label, sub: c.label === c.name ? undefined : c.name, art: h("span", { class: "tb-clsic", style: `--c:${iconColorOf(c.name)}` }, classIcon(c.name, 30)), kind: "class", cls: c.name })));
      }
      if (!groups.size) grid.append(h("div", { class: "s3-placeholder tb-empty" }, "Nic nie znaleziono"));
    }
  }

  function chip(label: string, value: string, cur: string) {
    return h("button", { class: "tb-chip" + (cur === value ? " on" : ""), onClick: () => ((cat = value), ctx.settings.set("toolbox.cat", value), draw()) }, label);
  }

  // ---------- kliknięcie wstawia ----------
  function insert(kind: string, key: string, parentId?: string, at?: V3) {
    if (kind === "model") svc.insertModelUnder?.(key, parentId, at);
    else if (kind === "item") svc.insertItem?.(key);
    else if (kind === "sound") svc.insertSound?.(key, parentId);
    else if (kind === "behavior") svc.applyBehavior?.(key);
    else if (kind === "class") {
      const parent = parentId ? tree.get(parentId) : undefined;
      insertObject(ctx, key, { parent: parent ?? undefined, at });
    }
  }
  grid.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tb-tile");
    if (!t) return;
    insert(t.dataset.kind!, t.dataset.key!);
    insertDone();
  });
  grid.addEventListener("contextmenu", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tb-tile");
    if (!t || t.dataset.kind === "behavior") return;
    e.preventDefault();
    const sel = ctx.selection.primary;
    showMenu(
      [
        { label: "Wstaw przed kamerą", run: () => insert(t.dataset.kind!, t.dataset.key!) },
        { label: sel ? `Wstaw do: ${sel.name}` : "Wstaw do zaznaczonego", disabled: !sel, run: () => sel && insert(t.dataset.kind!, t.dataset.key!, sel.id) },
      ],
      e.clientX,
      e.clientY,
    );
  });

  // ---------- przeciąganie na widok / Eksplorator ----------
  const centerEl = () => host.ctx.root.querySelector<HTMLElement>(".s3-center");
  const viewEl = () => host.ctx.root.querySelector<HTMLElement>(".s3-center > .s3-panel") ?? centerEl();
  let mark: HTMLElement | null = null;
  const unmark = () => {
    mark?.classList.remove("drop-inside", "drop-target");
    mark = null;
  };
  const offDrag = enableDrag<DragPayload>(grid, {
    pick: (_e, t) => {
      const el = t.closest<HTMLElement>(".tb-tile");
      if (!el || el.dataset.kind === "behavior") return null;
      return { kind: el.dataset.kind as DragPayload["kind"], key: el.dataset.key!, label: el.querySelector(".tb-name")?.textContent ?? "", cls: el.dataset.cls || undefined };
    },
    ghost: (p) => ghostLabel(p.label, p.kind === "class" && p.cls ? classIcon(p.cls, 14) : undefined),
    over: (_p, x, y, el) => {
      unmark();
      const row = el?.closest<HTMLElement>(".ex-row");
      if (row) {
        row.classList.add("drop-inside");
        mark = row;
        return;
      }
      const c = centerEl();
      if (c && el && c.contains(el)) {
        c.classList.add("drop-target");
        mark = c;
      }
    },
    drop: (p, x, y, el) => {
      const row = el?.closest<HTMLElement>(".ex-row");
      if (row?.dataset.id) {
        insert(p.kind, p.key, row.dataset.id);
        return;
      }
      const c = centerEl();
      if (c && el && c.contains(el)) {
        const r = (viewEl() ?? c).getBoundingClientRect();
        let at: V3 | undefined;
        try {
          at = ctx.service("viewport")?.groundPoint(x - r.left, y - r.top);
        } catch {
          at = undefined;
        }
        insert(p.kind, p.key, undefined, at);
      } else if (el && el.closest(".tb-panel") === null && !el.closest(".s3-dock, .s3-sheet")) {
        insert(p.kind, p.key);
      }
    },
    end: unmark,
  });

  // ---------- podgląd modelu (najechanie myszą) ----------
  let tip: HTMLElement | null = null;
  let tipTimer: ReturnType<typeof setTimeout> | undefined;
  const hideTip = () => {
    clearTimeout(tipTimer);
    tip?.remove();
    tip = null;
  };
  grid.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tb-tile");
    if (!t || t.dataset.kind !== "model") return hideTip();
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      const m = findModel(t.dataset.key!);
      if (!m) return;
      hideTip();
      const parts = m.parts();
      tip = h("div", { class: "tb-preview" }, h("div", { class: "tb-preview-art" }, modelThumb(parts)), h("b", null, m.name), h("small", null, `${m.cat} · ${parts.length} ${parts.length === 1 ? "klocek" : "klocków"}`));
      document.body.append(tip);
      const r = t.getBoundingClientRect();
      const pw = tip.offsetWidth;
      tip.style.left = Math.min(innerWidth - pw - 6, r.right + 6) + "px";
      tip.style.top = Math.max(6, Math.min(innerHeight - tip.offsetHeight - 6, r.top)) + "px";
    }, 350);
  });
  grid.addEventListener("pointerleave", hideTip);
  grid.addEventListener("pointerdown", hideTip);

  search.addEventListener("input", () => {
    query = search.value;
    draw();
  });
  search.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") ((search.value = ""), (query = ""), draw());
  });
  const offSel = ctx.bus.on("selection", () => {
    if (tab === "behaviors") draw();
  });
  draw();
  return {
    dispose: () => {
      offDrag();
      offSel();
      hideTip();
      thumbJob++;
    },
    focus: () => search.focus(),
  };
}
