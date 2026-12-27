// Pasek narzędzi na widoku: narzędzia, przestrzeń (świat / lokalnie), przyciąganie i menu „Widok” (siatka, ramki, zakładki kamery).
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import { SETTINGS, type ViewportServiceEx } from "./types.ts";

const TOOL_ICONS: Record<string, string> = { select: "↖", move: "✥", rotate: "⟳", scale: "⤢" };

export function createToolbar(ctx: StudioContext, view: ViewportServiceEx) {
  const el = h("div", { class: "s3v-bar" });
  let menu: HTMLElement | null = null;
  const closeMenu = () => {
    menu?.remove();
    menu = null;
  };
  const get = <T>(k: string, d: T) => ctx.settings.get<T>(k, d);
  const set = <T>(k: string, v: T) => ctx.settings.set(k, v);

  const toggleBtn = (label: string, key: string, def: boolean, title: string) =>
    h("button", { class: "s3v-btn" + (get(key, def) ? " on" : ""), title, onClick: () => set(key, !get(key, def)) }, label);
  const numInput = (key: string, def: number, min: number, step: number, title: string) => {
    const i = h("input", { class: "s3v-num", type: "number", min: String(min), step: String(step), value: String(get(key, def)), title });
    i.addEventListener("change", () => {
      const v = Number(i.value);
      if (Number.isFinite(v) && v >= min) set(key, v);
      else i.value = String(get(key, def));
    });
    // klawisze w polu nie mogą uruchamiać skrótów Studia
    i.addEventListener("keydown", (e) => e.stopPropagation());
    return i;
  };

  function render() {
    el.replaceChildren();
    const tools = h("div", { class: "s3v-grp" });
    for (const t of ctx.tools.all()) {
      tools.append(h("button", { class: "s3v-btn" + (ctx.tools.active === t.id ? " on" : ""), title: t.label + (t.shortcut ? ` (${t.shortcut})` : ""), onClick: () => ctx.tools.set(t.id) }, (TOOL_ICONS[t.id] ?? "") + (ctx.env.phone ? "" : " " + t.label)));
    }
    const space = get<string>(SETTINGS.space, "world");
    const pivot = get<string>(SETTINGS.pivot, "center");
    const frame = h(
      "div", { class: "s3v-grp" },
      h("button", { class: "s3v-btn", title: "Osie uchwytów: świata albo klocka", onClick: () => set(SETTINGS.space, space === "world" ? "local" : "world") }, space === "world" ? "Świat" : "Lokalnie"),
      h("button", { class: "s3v-btn", title: "Środek obrotu i skalowania: środek zaznaczenia albo położenie głównego klocka", onClick: () => set(SETTINGS.pivot, pivot === "center" ? "origin" : "center") }, pivot === "center" ? "Oś: środek" : "Oś: klocek"),
    );
    const snap = h(
      "div", { class: "s3v-grp" },
      toggleBtn("Przyciąganie", SETTINGS.snap, true, "Przyciąganie do siatki"),
      h("span", { class: "s3v-lbl" }, "Ruch"),
      numInput(SETTINGS.moveStep, 1, 0.01, 0.25, "Krok przesuwania i skalowania (jednostki)"),
      h("span", { class: "s3v-lbl" }, "Obrót°"),
      numInput(SETTINGS.rotStep, 15, 0.1, 5, "Krok obrotu (stopnie)"),
      toggleBtn("Powierzchnie", SETTINGS.surface, true, "Przeciągany klocek przylega do ścian i terenu pod kursorem"),
    );
    const viewBtn = h("button", { class: "s3v-btn", title: "Siatka, ramki, zakładki kamery", onClick: (e: Event) => (e.stopPropagation(), menu ? closeMenu() : openMenu()) }, "Widok ▾");
    el.append(tools, frame, snap, h("div", { class: "s3v-grp" }, viewBtn));
  }

  function openMenu() {
    closeMenu();
    const m = h("div", { class: "s3v-menu" });
    menu = m;
    m.addEventListener("pointerdown", (e) => e.stopPropagation());
    const check = (label: string, key: string, def: boolean) => {
      const row = h("div", { class: "row" }, h("span", null, get(key, def) ? "☑" : "☐"), label);
      row.addEventListener("click", () => {
        set(key, !get(key, def));
        openMenu();
      });
      return row;
    };
    m.append(
      h("div", { class: "head" }, "Rysunki pomocnicze"),
      check("Siatka na ziemi", SETTINGS.grid, true),
      check("Ramki modeli", SETTINGS.bounds, false),
      check("Szkielet klocków (krawędzie)", SETTINGS.wire, false),
      check("Kolizje (zielone = zderza się)", SETTINGS.collide, false),
      check("Światła i ich zasięg", SETTINGS.lights, false),
      check("Nazwy obiektów", SETTINGS.names, false),
      h("div", { class: "sep" }),
      h("div", { class: "head" }, "Kamera"),
    );
    const speed = h("input", { type: "range", min: "5", max: "300", step: "5", value: String(get(SETTINGS.speed, 50)), style: "width:100%" });
    speed.addEventListener("input", () => set(SETTINGS.speed, Number(speed.value)));
    m.append(h("div", { class: "row" }, "Prędkość lotu", speed));
    const all = h("div", { class: "row" }, "Pokaż całą scenę");
    all.addEventListener("click", () => (view.frameAll(), closeMenu()));
    m.append(all);
    const add = h("div", { class: "row" }, "＋ Zapisz bieżący widok");
    add.addEventListener("click", () => (view.addBookmark(), openMenu()));
    m.append(add);
    view.bookmarks().forEach((b, i) => {
      const row = h("div", { class: "row" }, h("span", { style: "flex:1" }, `${i < 9 ? `Alt+${i + 1}  ` : ""}${b.name}`));
      row.addEventListener("click", () => (view.gotoBookmark(i), closeMenu()));
      const del = h("span", { title: "Usuń zakładkę", style: "opacity:.7" }, "✕");
      del.addEventListener("click", (e) => (e.stopPropagation(), view.removeBookmark(i), openMenu()));
      row.append(del);
      m.append(row);
    });
    el.parentElement?.append(m);
  }

  const offs = [
    ctx.bus.on("settings", (e) => {
      if (e.key.startsWith("viewport.") && !/camera|speed/.test(e.key)) {
        render();
        if (menu) openMenu();
      }
    }),
    ctx.bus.on("tool", render),
    ctx.bus.on("env", render),
  ];
  const outside = () => closeMenu();
  document.addEventListener("pointerdown", outside);
  render();
  return {
    el,
    refresh: render,
    dispose() {
      offs.forEach((f) => f());
      document.removeEventListener("pointerdown", outside);
      closeMenu();
    },
  };
}
