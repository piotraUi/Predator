// Rejestry Studia 3D v2: panele, polecenia (skróty, wstążka, pad), narzędzia widoku i usługi. Czysta logika (bez DOM) - łatwa do testów.
import type { StudioContext } from "./context.ts";

// ---------- panele ----------
export type DockSide = "left" | "right" | "bottom" | "center" | "float";

export interface PanelHost {
  /** element, do którego panel wstawia swoją zawartość */
  readonly el: HTMLElement;
  readonly ctx: StudioContext;
  /** panel jest teraz widoczny (zakładka aktywna, dok rozwinięty) */
  visible(): boolean;
  /** wołane przy zmianie rozmiaru (w pikselach) */
  onResize(fn: (w: number, h: number) => void): void;
  setTitle(title: string): void;
}
export interface PanelInstance {
  dispose(): void;
  onShow?(): void;
  onHide?(): void;
  focus?(): void;
}
export interface PanelDef {
  /** stałe id, np. "explorer", "properties", "toolbox", "output", "viewport" */
  id: string;
  title: string;
  /** nazwa ikony (ui/icons.ts albo studio/glyphs.ts) */
  icon?: string;
  defaultDock: DockSide;
  /** kolejność zakładek w doku (mniejsza = wcześniej) */
  order?: number;
  /** domyślnie schowany (otwierany z menu Widok albo zdarzeniem panel:open) */
  hiddenByDefault?: boolean;
  /** układ telefonu: panel pojawia się w dolnym arkuszu w tej zakładce (brak = tylko na komputerze) */
  phone?: "scene" | "properties" | "tools" | "output";
  create(host: PanelHost): PanelInstance;
}

// ---------- polecenia ----------
export interface ActionDef {
  /** np. "edit.undo", "view.toggle-explorer", "model.group" */
  id: string;
  label: string;
  icon?: string;
  /** skrót klawiszowy: "Ctrl+Z", "Ctrl+Shift+Z", "Delete", "F"; wiele po przecinku */
  shortcut?: string;
  /** przyciski pada w grze/Studiu, np. "Y", "LB+X" (patrz engine/gamepad.ts) */
  pad?: string;
  /** miejsce na wstążce; brak = tylko skrót / menu poleceń */
  ribbon?: { tab: string; section: string; order?: number; size?: "large" | "small" };
  enabled?(ctx: StudioContext): boolean;
  checked?(ctx: StudioContext): boolean;
  run(ctx: StudioContext, arg?: unknown): void | Promise<void>;
}

export class ActionRegistry {
  private map = new Map<string, ActionDef>();
  private listeners = new Set<() => void>();
  register(def: ActionDef): () => void {
    if (this.map.has(def.id)) throw new Error(`polecenie ${def.id} już istnieje`);
    this.map.set(def.id, def);
    this.fire();
    return () => {
      this.map.delete(def.id);
      this.fire();
    };
  }
  get(id: string) {
    return this.map.get(id);
  }
  all() {
    return [...this.map.values()];
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private fire() {
    for (const l of [...this.listeners]) l();
  }
  /** polecenie dla skrótu z klawiatury (porównanie bez rozróżniania wielkości liter) */
  byShortcut(combo: string): ActionDef | undefined {
    const want = normalizeCombo(combo);
    return this.all().find((a) => a.shortcut?.split(",").some((s) => normalizeCombo(s) === want));
  }
}

/** "ctrl+shift+Z" -> "Ctrl+Shift+Z"; kolejność modyfikatorów stała: Ctrl, Alt, Shift, Meta */
export function normalizeCombo(combo: string): string {
  const parts = combo.split("+").map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? "";
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const out: string[] = [];
  if (mods.has("ctrl") || mods.has("cmd") || mods.has("meta")) out.push("Ctrl");
  if (mods.has("alt")) out.push("Alt");
  if (mods.has("shift")) out.push("Shift");
  out.push(key.length === 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1));
  return out.join("+");
}

export function comboFromEvent(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string {
  const key = e.key === " " ? "Space" : e.key;
  return normalizeCombo([e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key].filter(Boolean).join("+"));
}

// ---------- narzędzia widoku ----------
export interface ToolDef {
  id: string;
  label: string;
  icon?: string;
  shortcut?: string;
  /** kursor CSS nad widokiem 3D */
  cursor?: string;
  /** narzędzie w pasku narzędzi widoku (kolejność); brak = tylko przez ctx.tool.set */
  order?: number;
}
export class ToolRegistry {
  private map = new Map<string, ToolDef>();
  active = "select";
  private listeners = new Set<(id: string) => void>();
  register(def: ToolDef): () => void {
    this.map.set(def.id, def);
    return () => this.map.delete(def.id);
  }
  all() {
    return [...this.map.values()].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }
  get(id: string) {
    return this.map.get(id);
  }
  set(id: string) {
    if (this.active === id || !this.map.has(id)) return;
    this.active = id;
    for (const l of [...this.listeners]) l(id);
  }
  onChange(fn: (id: string) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

// ---------- panele ----------
export class PanelRegistry {
  private map = new Map<string, PanelDef>();
  private listeners = new Set<() => void>();
  register(def: PanelDef): () => void {
    if (this.map.has(def.id)) throw new Error(`panel ${def.id} już istnieje`);
    this.map.set(def.id, def);
    this.fire();
    return () => {
      this.map.delete(def.id);
      this.fire();
    };
  }
  get(id: string) {
    return this.map.get(id);
  }
  all() {
    return [...this.map.values()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private fire() {
    for (const l of [...this.listeners]) l();
  }
}

// ---------- ustawienia ----------
export class Settings {
  private cache = new Map<string, unknown>();
  constructor(private bus: { emit(name: "settings", p: { key: string }): void }, private storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()) {}
  get<T>(key: string, def: T): T {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    try {
      const raw = this.storage?.getItem("studio3." + key);
      if (raw !== null && raw !== undefined) {
        const v = JSON.parse(raw) as T;
        this.cache.set(key, v);
        return v;
      }
    } catch {
      /* uszkodzone ustawienie - wartość domyślna */
    }
    return def;
  }
  set<T>(key: string, value: T) {
    this.cache.set(key, value);
    try {
      this.storage?.setItem("studio3." + key, JSON.stringify(value));
    } catch {
      /* brak miejsca - ustawienie działa do końca sesji */
    }
    this.bus.emit("settings", { key });
  }
}
function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
