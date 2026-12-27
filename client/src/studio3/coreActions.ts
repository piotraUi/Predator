// Podstawowe polecenia edycji (cofnij, ponów, usuń, duplikuj, grupuj, kopiuj, wklej, zaznacz wszystko, narzędzia).
// Właściciel: fundament. Pakiety dopisują własne polecenia w swoich modułach (ctx.actions.register).
import { deleteInstances, duplicateInstances, groupInstances, ungroupInstance, InstError } from "../../../shared/inst/index.ts";
import type { StudioContext } from "./context.ts";

const sel = (ctx: StudioContext) => ctx.selection.instances;
const guard = (ctx: StudioContext, fn: () => void) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof InstError) ctx.notify(e.message, "error");
    else throw e;
  }
};

export function registerCoreActions(ctx: StudioContext): void {
  const add = (def: Parameters<typeof ctx.actions.register>[0]) => ctx.actions.register(def);
  add({ id: "edit.undo", label: "Cofnij", icon: "back", shortcut: "Ctrl+Z", pad: "LB", enabled: (c) => c.history.canUndo, ribbon: { tab: "Główna", section: "Edycja", order: 1 }, run: (c) => void c.history.undo() });
  add({ id: "edit.redo", label: "Ponów", shortcut: "Ctrl+Y,Ctrl+Shift+Z", pad: "RB", enabled: (c) => c.history.canRedo, ribbon: { tab: "Główna", section: "Edycja", order: 2 }, run: (c) => void c.history.redo() });
  add({
    id: "edit.delete", label: "Usuń", icon: "trash", shortcut: "Delete,Backspace", pad: "LB+X", enabled: (c) => c.selection.size > 0,
    ribbon: { tab: "Główna", section: "Edycja", order: 3 }, run: (c) => guard(c, () => void deleteInstances(c.tree, sel(c))),
  });
  add({
    id: "edit.duplicate", label: "Duplikuj", icon: "copy", shortcut: "Ctrl+D", enabled: (c) => c.selection.size > 0,
    ribbon: { tab: "Główna", section: "Edycja", order: 4 }, run: (c) => guard(c, () => c.selection.set(duplicateInstances(c.tree, sel(c)))),
  });
  // schowek wspólny z Eksploratorem (panels/clipboard.ts); wklejanie do zaznaczonego kontenera
  add({ id: "edit.copy", label: "Kopiuj", shortcut: "Ctrl+C", enabled: (c) => c.selection.size > 0, run: async (c) => void (await (await import("./panels/clipboard.ts")).copyToClipboard(c, sel(c))) });
  add({ id: "edit.cut", label: "Wytnij", shortcut: "Ctrl+X", enabled: (c) => c.selection.size > 0, run: async (c) => void (await (await import("./panels/clipboard.ts")).cutToClipboard(c, sel(c))) });
  add({
    id: "edit.paste", label: "Wklej", shortcut: "Ctrl+V",
    run: async (c) => void (await (await import("./panels/clipboard.ts")).pasteInto(c, c.selection.primary ?? c.tree.service("Workspace"))),
  });
  add({
    id: "model.group", label: "Grupuj", icon: "box", shortcut: "Ctrl+G", enabled: (c) => c.selection.size > 0,
    ribbon: { tab: "Główna", section: "Model", order: 1 }, run: (c) => guard(c, () => c.selection.set([groupInstances(c.tree, sel(c))])),
  });
  add({
    id: "model.ungroup", label: "Rozgrupuj", shortcut: "Ctrl+U", enabled: (c) => !!c.selection.primary && c.selection.primary.isA("Model"),
    ribbon: { tab: "Główna", section: "Model", order: 2 }, run: (c) => guard(c, () => c.selection.set(ungroupInstance(c.tree, c.selection.primary!))),
  });
  add({
    id: "edit.select-all", label: "Zaznacz wszystko", shortcut: "Ctrl+A",
    run: (c) => c.selection.set(c.tree.service("Workspace").children),
  });
  add({ id: "edit.deselect", label: "Odznacz", shortcut: "Escape", run: (c) => c.selection.clear() });
  for (const [id, label, key] of [["select", "Zaznacz", "Q"], ["move", "Przesuń", "W"], ["rotate", "Obróć", "E"], ["scale", "Skaluj", "R"]] as const) {
    add({ id: `tool.${id}`, label, shortcut: key, checked: (c) => c.tools.active === id, run: (c) => c.tools.set(id) });
  }
  add({ id: "view.focus", label: "Skup na zaznaczeniu", shortcut: "F", enabled: (c) => c.selection.size > 0, run: (c) => c.service("viewport")?.focus() });
}
