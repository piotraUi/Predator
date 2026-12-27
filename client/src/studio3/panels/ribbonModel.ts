// Wstążka - czysty model (bez DOM): z listy poleceń składa zakładki i sekcje. Polecenia z polem `ribbon` mają pierwszeństwo,
// a podstawowe polecenia fundamentu (schowek, narzędzia) dostają miejsce z tabeli EXTRA, bo fundament nie ustawia im `ribbon`.
export interface RibbonAction {
  id: string;
  label: string;
  icon?: string;
  ribbon?: { tab: string; section: string; order?: number; size?: "large" | "small" };
}
export interface RibbonEntry {
  id: string;
  label: string;
  icon?: string;
  order: number;
  size: "large" | "small";
}
export interface RibbonSection {
  name: string;
  items: RibbonEntry[];
}
export interface RibbonTab {
  name: string;
  sections: RibbonSection[];
}

export const TAB_ORDER = ["Plik", "Główna", "Model", "Widok", "GUI", "Skrypty", "Świat", "Test", "Wtyczki"];
const SECTION_ORDER: Record<string, string[]> = {
  Główna: ["Schowek", "Edycja", "Narzędzia", "Wstaw", "Model"],
  Model: ["Transformacja", "Układ", "Model", "Zachowanie"],
  Świat: ["Teren", "Efekty", "Dane"],
  Widok: ["Panele", "Widok", "Pomoce", "Układ"],
};

/** miejsca poleceń, którym fundament nie dał `ribbon` */
export const EXTRA: Record<string, { tab: string; section: string; order: number; size?: "large" | "small" }> = {
  "edit.cut": { tab: "Główna", section: "Schowek", order: 1, size: "small" },
  "edit.copy": { tab: "Główna", section: "Schowek", order: 2, size: "small" },
  "edit.paste": { tab: "Główna", section: "Schowek", order: 3 },
  "tool.select": { tab: "Główna", section: "Narzędzia", order: 1 },
  "tool.move": { tab: "Główna", section: "Narzędzia", order: 2 },
  "tool.rotate": { tab: "Główna", section: "Narzędzia", order: 3 },
  "tool.scale": { tab: "Główna", section: "Narzędzia", order: 4 },
  "view.focus": { tab: "Widok", section: "Widok", order: 1 },
  "edit.select-all": { tab: "Model", section: "Układ", order: 9, size: "small" },
};

export function buildRibbon(actions: readonly RibbonAction[]): RibbonTab[] {
  const tabs = new Map<string, Map<string, RibbonEntry[]>>();
  for (const a of actions) {
    const pos = a.ribbon ?? EXTRA[a.id];
    if (!pos) continue;
    const secs = tabs.get(pos.tab) ?? tabs.set(pos.tab, new Map()).get(pos.tab)!;
    const list = secs.get(pos.section) ?? secs.set(pos.section, []).get(pos.section)!;
    list.push({ id: a.id, label: a.label, icon: a.icon, order: pos.order ?? 50, size: pos.size ?? "large" });
  }
  const rank = (arr: readonly string[], v: string) => {
    const i = arr.indexOf(v);
    return i < 0 ? 99 : i;
  };
  return [...tabs.entries()]
    .sort(([a], [b]) => rank(TAB_ORDER, a) - rank(TAB_ORDER, b))
    .map(([name, secs]) => ({
      name,
      sections: [...secs.entries()]
        .sort(([a], [b]) => rank(SECTION_ORDER[name] ?? [], a) - rank(SECTION_ORDER[name] ?? [], b))
        .map(([sname, items]) => ({ name: sname, items: items.sort((x, y) => x.order - y.order || x.label.localeCompare(y.label, "pl")) })),
    }));
}

/** domyślne ikony przycisków (nazwy z client/src/ui/icons.ts) */
export const ACTION_ICON: Record<string, string> = {
  "edit.undo": "undo",
  "edit.redo": "redo",
  "edit.delete": "trash",
  "edit.duplicate": "copy",
  "edit.cut": "eraser",
  "edit.copy": "copy",
  "edit.paste": "paste",
  "model.group": "layers",
  "model.ungroup": "multi",
  "model.lock": "lock",
  "model.anchor": "attach",
  "tool.select": "cursor",
  "tool.move": "move",
  "tool.rotate": "rotate",
  "tool.scale": "scale",
  "view.focus": "target",
  "insert.dialog": "plus",
  "insert.part": "cube",
  "insert.model": "build",
  "insert.script": "script",
  "insert.light": "bulb",
  "edit.rename": "pencil",
  "edit.select-all": "marquee",
  "view.layout-reset": "window",
};
