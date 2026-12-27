// Panel Właściwości Studia 3D v2: edytory wszystkich typów ze schematu, kategorie, szukanie, wiele obiektów naraz, atrybuty.
import { cloneValue, getClass, type Instance, type JsonValue } from "../../../../shared/inst/index.ts";
import { h } from "../../ui/dom.ts";
import type { PanelHost, PanelInstance } from "../registry.ts";
import { classIcon } from "./classIcons.ts";
import { makeEditor, openRefPicker, type Editor, type EditorEnv } from "./propEditors.ts";
import { ATTR_DEFAULTS, categoryTitle, groupProps, kindOf, listAttributes, resetValue, selectionTitle, setAttribute, setComponent, setPath, setValue, validAttrName, type AttrKind, type PropRow } from "./propsLogic.ts";
import { popup } from "./menu.ts";

const SCRIPT = ["Script", "LocalScript", "ModuleScript"];
const GUI = ["ScreenGui", "SurfaceGui", "BillboardGui"];

export function createProperties(host: PanelHost): PanelInstance {
  const ctx = host.ctx;
  const tree = ctx.tree;
  let items: Instance[] = [];
  let search = "";
  let raf = 0;
  let liveDepth = 0;
  const collapsed = new Set<string>(ctx.settings.get<string[]>("props.collapsed", []));
  const rowsByProp = new Map<string, { row: PropRow; editor: Editor; el: HTMLElement; reset: HTMLElement }>();
  let pendingFocus: string | null = null;

  host.el.classList.add("pr-panel");
  const searchEl = h("input", { type: "search", class: "s3-input pr-search", placeholder: "Szukaj właściwości…", "aria-label": "Szukaj właściwości" }) as HTMLInputElement;
  const head = h("div", { class: "pr-head" });
  const body = h("div", { class: "pr-body" });
  host.el.append(head, h("div", { class: "pr-searchbar" }, searchEl), body);

  const endLive = () => {
    while (liveDepth > 0) {
      liveDepth--;
      tree.end();
    }
  };

  // ---------- budowa ----------
  function envFor(row: PropRow, errEl: HTMLElement): EditorEnv {
    const name = row.def.name;
    const label = row.def.label ?? name;
    const showErr = (msg: string | null) => {
      errEl.textContent = msg ?? "";
      errEl.classList.toggle("hidden", !msg);
    };
    return {
      def: row.def,
      tree,
      items: () => items,
      commit: (v) => showErr(setValue(tree, items, name, cloneValue(v), `Zmień: ${label}`)),
      commitPart: (path, n) => {
        const t = row.def.type;
        showErr(t === "vec2" || t === "vec3" ? setComponent(tree, items, name, path[0] as number, n, `Zmień: ${label}`) : setPath(tree, items, name, path.map(String), n));
      },
      begin: () => {
        if (liveDepth === 0) {
          tree.begin(`Zmień: ${label}`);
          liveDepth = 1;
        }
      },
      end: () => endLive(),
      error: showErr,
      reveal: (id) => {
        const t = tree.get(id);
        if (t) ctx.selection.set([t]);
      },
      pickRef: (done, def) => openRefPicker(tree, items, done, `Wybierz: ${def.label ?? def.name}`),
      touch: ctx.env.touch,
    };
  }

  function propRow(row: PropRow): HTMLElement {
    const def = row.def;
    const err = h("div", { class: "pe-err hidden" });
    const editor = makeEditor(envFor(row, err));
    const reset = h(
      "button",
      { class: "pe-reset", title: "Przywróć wartość domyślną", "aria-label": "Przywróć domyślną", onClick: () => (resetValue(tree, items, def.name), err.classList.add("hidden")) },
      "↺",
    );
    const label = h("div", { class: "pe-label", title: (def.description ? def.description + "\n" : "") + def.name + " · " + def.type }, def.label ?? def.name, def.readonly ? h("small", null, " (tylko odczyt)") : null);
    // przeciągnięcie za etykietę zmienia liczbę (jak w programach graficznych)
    if ((def.type === "number" || def.type === "int") && !def.readonly && items.length) attachScrub(label, def.name, def.type === "int", def.step ?? (def.max !== undefined && def.min !== undefined && def.max - def.min <= 2 ? 0.01 : 0.1), def.min, def.max, def.label ?? def.name);
    const el = h("div", { class: "pe-row", "data-prop": def.name }, label, h("div", { class: "pe-main" }, editor.el, reset), err);
    editor.update(row.value, row.mixed);
    el.classList.toggle("changed", row.changed);
    rowsByProp.set(def.name, { row, editor, el, reset });
    return el;
  }

  function attachScrub(label: HTMLElement, name: string, int: boolean, step: number, min: number | undefined, max: number | undefined, title: string) {
    label.classList.add("scrub");
    label.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const startX = e.clientX;
      const base = items.map((i) => i.num(name));
      let moved = false;
      const move = (m: PointerEvent) => {
        const dx = m.clientX - startX;
        if (!moved && Math.abs(dx) < 3) return;
        if (!moved) {
          moved = true;
          tree.begin(`Zmień: ${title}`);
          liveDepth = 1;
          document.body.classList.add("s3-scrubbing");
        }
        const d = dx * step * (m.shiftKey ? 10 : m.altKey ? 0.1 : 1);
        items.forEach((i, k) => {
          let v = base[k] + d;
          if (min !== undefined) v = Math.max(min, v);
          if (max !== undefined) v = Math.min(max, v);
          v = int ? Math.round(v) : Math.round(v * 1000) / 1000;
          tree.trySetProp(i, name, v);
        });
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        document.body.classList.remove("s3-scrubbing");
        if (moved) endLive();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    });
  }

  function build() {
    raf = 0;
    endLive();
    rowsByProp.clear();
    items = ctx.selection.instances;
    head.replaceChildren();
    body.replaceChildren();
    if (!items.length) {
      body.append(h("div", { class: "s3-placeholder" }, "Zaznacz obiekt w Eksploratorze albo w widoku"));
      return;
    }
    const first = items[0];
    const sameClass = items.every((i) => i.className === first.className);
    const def = getClass(first.className);
    head.append(
      h("span", { class: "pr-ic" }, classIcon(first.className, 20)),
      h("div", { class: "pr-title" }, h("b", null, selectionTitle(items)), h("small", null, sameClass ? `${def.label} (${first.className})` : "różne klasy - tylko wspólne właściwości")),
    );
    const quick: HTMLElement[] = [];
    if (items.length === 1 && SCRIPT.some((c) => first.isA(c))) quick.push(h("button", { class: "btn small", onClick: () => ctx.bus.emit("request:script", { id: first.id }) }, "Edytuj skrypt"));
    if (items.length === 1 && GUI.some((c) => first.isA(c))) quick.push(h("button", { class: "btn small", onClick: () => ctx.bus.emit("request:gui", { id: first.id }) }, "Edytuj GUI"));
    if (def.description && items.length === 1) head.append(h("div", { class: "pr-desc" }, def.description));
    if (quick.length) head.append(h("div", { class: "pr-quick" }, quick));

    const groups = groupProps(items, search);
    const lockName = items.length === 1 && def.service;
    for (const g of groups) {
      const closed = !search && collapsed.has(g.category);
      const sec = h("div", { class: "pr-sec" + (closed ? " closed" : "") });
      sec.append(
        h(
          "button",
          {
            class: "pr-sec-head",
            "aria-expanded": String(!closed),
            onClick: () => {
              if (collapsed.has(g.category)) collapsed.delete(g.category);
              else collapsed.add(g.category);
              ctx.settings.set("props.collapsed", [...collapsed]);
              sec.classList.toggle("closed", collapsed.has(g.category));
            },
          },
          h("span", { class: "pr-caret" }, "▾"),
          categoryTitle(g.category),
          h("small", null, ` ${g.rows.length}`),
        ),
      );
      const rows = h("div", { class: "pr-rows" });
      for (const r of g.rows) {
        const rr = lockName && r.def.name === "Name" ? { ...r, def: { ...r.def, readonly: true } } : r;
        rows.append(propRow(rr));
      }
      sec.append(rows);
      body.append(sec);
    }
    if (!groups.length) body.append(h("div", { class: "s3-placeholder" }, search ? "Nic nie pasuje do szukania" : "Ten obiekt nie ma właściwości do edycji"));
    if (!search || /atryb/i.test(search)) body.append(attributesSection());
    if (pendingFocus) {
      const r = rowsByProp.get(pendingFocus);
      pendingFocus = null;
      if (r) focusRow(r);
    }
  }

  function focusRow(r: { el: HTMLElement; editor: Editor }) {
    r.el.closest(".pr-sec")?.classList.remove("closed");
    r.el.scrollIntoView({ block: "center", behavior: "smooth" });
    r.el.classList.add("flash");
    setTimeout(() => r.el.classList.remove("flash"), 1200);
    r.editor.focus();
  }

  // ---------- atrybuty ----------
  function attributesSection(): HTMLElement {
    const closed = collapsed.has("@attrs");
    const sec = h("div", { class: "pr-sec" + (closed ? " closed" : "") });
    const attrs = listAttributes(items);
    sec.append(
      h(
        "div",
        { class: "pr-sec-head attr-head" },
        h(
          "button",
          {
            class: "pr-sec-toggle",
            "aria-expanded": String(!closed),
            onClick: () => {
              if (collapsed.has("@attrs")) collapsed.delete("@attrs");
              else collapsed.add("@attrs");
              ctx.settings.set("props.collapsed", [...collapsed]);
              sec.classList.toggle("closed", collapsed.has("@attrs"));
            },
          },
          h("span", { class: "pr-caret" }, "▾"),
          "Atrybuty",
          h("small", null, ` ${attrs.length}`),
        ),
        h("button", { class: "s3-iconbtn", title: "Dodaj atrybut (własne dane, jak SetAttribute)", onClick: () => addAttributeDialog() }, "+"),
      ),
    );
    const rows = h("div", { class: "pr-rows" });
    if (!attrs.length) rows.append(h("div", { class: "pr-empty" }, "Brak atrybutów. Atrybuty to własne dane obiektu, które odczytasz w skryptach."));
    for (const a of attrs) {
      const kind = kindOf(a.value);
      const err = h("div", { class: "pe-err hidden" });
      const fake: PropRow = {
        def: { name: "@" + a.name, type: kind === "bool" ? "bool" : kind === "number" ? "number" : kind === "color" ? "color" : kind === "vec3" ? "vec3" : kind === "json" ? "json" : "string", default: a.value, category: "Atrybuty", label: a.name },
        value: a.value,
        mixed: a.mixed,
        changed: true,
        readonly: false,
      };
      const base = envFor(fake, err);
      const ed = makeEditor({
        ...base,
        commit: (v) => {
          const e = setAttribute(tree, items, a.name, cloneValue(v));
          err.textContent = e ?? "";
          err.classList.toggle("hidden", !e);
        },
        commitPart: (path, n) => {
          const cur = (items[0].attributes[a.name] ?? [0, 0, 0]) as JsonValue[];
          const next = [...cur];
          next[path[0] as number] = n;
          setAttribute(tree, items, a.name, next);
        },
        begin: () => {},
        end: () => {},
      });
      ed.update(a.value, a.mixed);
      rows.append(
        h(
          "div",
          { class: "pe-row attr", "data-attr": a.name },
          h("div", { class: "pe-label", title: `${a.name} · atrybut (${kind})` }, a.name),
          h("div", { class: "pe-main" }, ed.el, h("button", { class: "pe-reset show", title: "Usuń atrybut", onClick: () => setAttribute(tree, items, a.name, null) }, "✕")),
          err,
        ),
      );
    }
    sec.append(rows);
    return sec;
  }

  function addAttributeDialog() {
    const name = h("input", { type: "text", class: "s3-input", placeholder: "nazwa, np. zycie", maxLength: 60 }) as HTMLInputElement;
    const kind = h("select", { class: "s3-input" }, [["number", "Liczba"], ["string", "Tekst"], ["bool", "Prawda / fałsz"], ["color", "Kolor"], ["vec3", "Wektor (x, y, z)"]].map(([v, l]) => h("option", { value: v }, l))) as HTMLSelectElement;
    const err = h("div", { class: "pe-err hidden" });
    const ok = () => {
      const msg = validAttrName(tree, items, name.value.trim());
      if (msg) {
        err.textContent = msg[0].toUpperCase() + msg.slice(1);
        err.classList.remove("hidden");
        return;
      }
      const e = setAttribute(tree, items, name.value.trim(), ATTR_DEFAULTS[kind.value as Exclude<AttrKind, "json">]);
      if (e) {
        err.textContent = e;
        err.classList.remove("hidden");
        return;
      }
      win.close();
    };
    name.addEventListener("keydown", (e) => (e.stopPropagation(), e.key === "Enter" && ok()));
    const win = popup("Nowy atrybut", h("div", { class: "s3-form" }, h("label", null, "Nazwa", name), h("label", null, "Rodzaj", kind), err, h("div", { class: "s3-form-actions" }, h("button", { class: "btn primary", onClick: ok }, "Dodaj"))), { width: 340 });
    name.focus();
  }

  // ---------- odświeżanie ----------
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(build);
  };
  /** po zmianie wartości odświeżamy tylko pola (chyba że zmiana wpływa na układ: showIf, klasa, atrybuty) */
  function onBatch(changes: { t: string; id?: string; name?: string; node?: unknown; parent?: string }[]) {
    if (!items.length) return;
    const ids = new Set(items.map((i) => i.id));
    let layout = false;
    let touched = false;
    const triggers = new Set<string>();
    for (const r of rowsByProp.values()) if (r.row.def.showIf) triggers.add(r.row.def.showIf.prop);
    for (const c of changes) {
      if (c.t === "prop" && c.id && ids.has(c.id)) {
        touched = true;
        if (c.name === "Name") layout = true;
        if (triggers.has(c.name ?? "")) layout = true;
      } else if (c.t === "attr" && c.id && ids.has(c.id)) layout = true;
      else if (c.t === "destroy" || c.t === "create") continue;
    }
    // showIf mógł zacząć pokazywać nowe pola, których teraz nie ma na liście
    if (touched && !layout) {
      const fresh = groupProps(items, search);
      const have = [...rowsByProp.keys()].sort().join("|");
      const want = fresh.flatMap((g) => g.rows.map((r) => r.def.name)).sort().join("|");
      if (have !== want) layout = true;
      else {
        for (const g of fresh)
          for (const r of g.rows) {
            const cur = rowsByProp.get(r.def.name);
            if (!cur || cur.editor.busy()) continue;
            cur.row = r;
            cur.editor.update(r.value, r.mixed);
            cur.el.classList.toggle("changed", r.changed);
          }
      }
    }
    if (layout) {
      // nie niszcz pola, w którym ktoś właśnie pisze
      if ([...rowsByProp.values()].some((r) => r.editor.busy()) && !changes.some((c) => c.t === "attr")) {
        const act = document.activeElement as HTMLElement | null;
        act?.blur?.();
      }
      schedule();
    }
  }

  searchEl.addEventListener("input", () => {
    search = searchEl.value;
    schedule();
  });
  searchEl.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") ((searchEl.value = ""), (search = ""), schedule());
  });

  // po opuszczeniu pola pokazujemy wartość tak, jak ją zapisano w drzewie (np. wynik wyrażenia 2*3)
  body.addEventListener("focusout", () => {
    setTimeout(() => {
      if (!items.length || raf) return;
      for (const g of groupProps(items, search))
        for (const r of g.rows) {
          const cur = rowsByProp.get(r.def.name);
          if (!cur || cur.editor.busy()) continue;
          cur.row = r;
          cur.editor.update(r.value, r.mixed);
          cur.el.classList.toggle("changed", r.changed);
        }
    }, 0);
  });

  const offs = [
    ctx.bus.on("selection", () => schedule()),
    ctx.bus.on("tree:batch", (b) => {
      if (b.origin === "load") return schedule();
      // usunięty zaznaczony obiekt załatwia zdarzenie selection
      onBatch(b.changes as never);
    }),
    ctx.bus.on("request:properties", ({ id, prop }) => {
      const t = tree.get(id);
      if (!t) return;
      if (!(ctx.selection.size === 1 && ctx.selection.primary === t)) ctx.selection.set([t]);
      ctx.bus.emit("panel:open", { id: "properties" });
      if (prop) {
        pendingFocus = prop;
        if (raf) return; // build zaraz się wykona
        const r = rowsByProp.get(prop);
        if (r) (pendingFocus = null), focusRow(r);
        else schedule();
      }
    }),
  ];
  build();

  return {
    dispose: () => {
      endLive();
      offs.forEach((f) => f());
      if (raf) cancelAnimationFrame(raf);
    },
    onShow: () => schedule(),
    focus: () => searchEl.focus(),
  };
}
