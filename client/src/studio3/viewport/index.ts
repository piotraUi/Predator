// Moduł "viewport" - pakiet 2: widok 3D (Apex), swobodna kamera, zaznaczanie, uchwyty, przyciąganie, pasek narzędzi, zakładki kamery.
// Usługa `viewport` (services.ts) + rozszerzenia (types.ts). Cała edycja idzie przez drzewo (jeden krok cofania na przeciągnięcie).
import type { Register } from "../modules.ts";
import type { StudioContext } from "../context.ts";
import { SETTINGS, type ViewportServiceEx } from "./types.ts";
import { ViewportView } from "./viewport.ts";

export const register: Register = (ctx) => {
  for (const [id, label, shortcut, order] of [["select", "Zaznacz", "Q", 1], ["move", "Przesuń", "W", 2], ["rotate", "Obróć", "E", 3], ["scale", "Skaluj", "R", 4]] as const) {
    ctx.tools.register({ id, label, shortcut, order });
  }

  let view: ViewportView | null = null;
  const vp = (c: StudioContext) => c.service("viewport") as ViewportServiceEx | undefined;
  const toggleSetting = (key: string, def: boolean) => (c: StudioContext) => c.settings.set(key, !c.settings.get<boolean>(key, def));

  ctx.panels.register({
    id: "viewport",
    title: "Widok",
    defaultDock: "center",
    create: (host) => {
      view = new ViewportView(ctx, host);
      const off = view.ready ? ctx.provide("viewport", view) : () => {};
      return {
        dispose: () => {
          off();
          view?.dispose();
          view = null;
        },
        focus: () => host.el.querySelector("canvas")?.focus(),
      };
    },
  });

  const add = (def: Parameters<typeof ctx.actions.register>[0]) => ctx.actions.register(def);
  const flag = (id: string, label: string, key: string, def: boolean, order: number) =>
    add({ id, label, checked: (c) => c.settings.get<boolean>(key, def), ribbon: { tab: "Widok", section: "Widok 3D", order }, run: toggleSetting(key, def) });

  add({ id: "view.frame-all", label: "Pokaż całą scenę", shortcut: "Shift+F", ribbon: { tab: "Widok", section: "Kamera", order: 1 }, run: (c) => vp(c)?.frameAll() });
  add({ id: "view.bookmark.add", label: "Zapisz widok", ribbon: { tab: "Widok", section: "Kamera", order: 2 }, run: (c) => void vp(c)?.addBookmark() });
  for (let n = 1; n <= 9; n++) {
    add({ id: `view.bookmark.${n}`, label: `Widok ${n}`, shortcut: `Alt+${n}`, enabled: (c) => (vp(c)?.bookmarks().length ?? 0) >= n, run: (c) => vp(c)?.gotoBookmark(n - 1) });
  }
  flag("view.grid", "Siatka", SETTINGS.grid, true, 1);
  flag("view.bounds", "Ramki modeli", SETTINGS.bounds, false, 2);
  flag("view.wire", "Szkielet", SETTINGS.wire, false, 3);
  flag("view.collide", "Kolizje", SETTINGS.collide, false, 4);
  flag("view.lights", "Światła", SETTINGS.lights, false, 5);
  flag("view.names", "Nazwy", SETTINGS.names, false, 6);
  add({ id: "view.snap", label: "Przyciąganie", checked: (c) => c.settings.get<boolean>(SETTINGS.snap, true), ribbon: { tab: "Widok", section: "Przyciąganie", order: 1 }, run: toggleSetting(SETTINGS.snap, true) });
  add({ id: "view.surface", label: "Przyleganie do powierzchni", checked: (c) => c.settings.get<boolean>(SETTINGS.surface, true), ribbon: { tab: "Widok", section: "Przyciąganie", order: 2 }, run: toggleSetting(SETTINGS.surface, true) });
  add({
    id: "view.space", label: "Osie: świat / lokalnie", checked: (c) => c.settings.get<string>(SETTINGS.space, "world") === "local",
    ribbon: { tab: "Widok", section: "Przyciąganie", order: 3 }, run: (c) => c.settings.set(SETTINGS.space, c.settings.get<string>(SETTINGS.space, "world") === "world" ? "local" : "world"),
  });

  add({
    id: "edit.select-children", label: "Zaznacz dzieci", shortcut: "Shift+ArrowDown", enabled: (c) => c.selection.instances.some((i) => i.children.length > 0),
    ribbon: { tab: "Główna", section: "Model", order: 3 }, run: (c) => c.selection.set(c.selection.instances.flatMap((i) => [...i.children])),
  });
  add({
    id: "edit.select-parent", label: "Zaznacz rodzica", shortcut: "Shift+ArrowUp", enabled: (c) => c.selection.instances.some((i) => i.parent && i.parent !== c.tree.root && i.parent.parent !== c.tree.root),
    run: (c) => c.selection.set(c.selection.instances.map((i) => (i.parent && i.parent.parent !== c.tree.root ? i.parent : i))),
  });
};
