// Zakładki edytora skryptów (bez DOM): które skrypty są otwarte, który jest aktywny, gdzie ustawić kursor.
import type { InstanceTree } from "../../../../shared/inst/index.ts";

export interface TabsState {
  open: string[];
  active: string | null;
}

export class ScriptTabs {
  open: string[] = [];
  active: string | null = null;
  /** linia do pokazania po otwarciu (jednorazowa) */
  pendingLine: number | undefined;
  private listeners = new Set<() => void>();

  constructor(private tree: InstanceTree) {}

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private fire() {
    for (const l of [...this.listeners]) l();
  }

  /** otwiera skrypt (tylko LuaSourceContainer) i robi go aktywnym */
  openScript(id: string, line?: number): boolean {
    const i = this.tree.get(id);
    if (!i || !i.isA("LuaSourceContainer")) return false;
    if (!this.open.includes(id)) this.open.push(id);
    this.active = id;
    this.pendingLine = line;
    this.fire();
    return true;
  }
  close(id: string) {
    const at = this.open.indexOf(id);
    if (at < 0) return;
    this.open.splice(at, 1);
    if (this.active === id) this.active = this.open[Math.min(at, this.open.length - 1)] ?? null;
    this.fire();
  }
  activate(id: string) {
    if (this.open.includes(id) && this.active !== id) {
      this.active = id;
      this.fire();
    }
  }
  /** usuwa zakładki skryptów, których już nie ma w drzewie */
  prune() {
    const gone = this.open.filter((id) => !this.tree.get(id));
    for (const id of gone) this.close(id);
  }
  save(): TabsState {
    return { open: [...this.open], active: this.active };
  }
  restore(s: Partial<TabsState> | undefined) {
    this.open = (s?.open ?? []).filter((id) => this.tree.get(id)?.isA("LuaSourceContainer"));
    this.active = s?.active && this.open.includes(s.active) ? s.active : (this.open[0] ?? null);
    this.fire();
  }
}

/** Zamiana tekstu: numer linii (1...) -> przesunięcie znaku początku linii */
export function lineStart(src: string, line: number): number {
  let at = 0;
  for (let l = 1; l < line; l++) {
    const n = src.indexOf("\n", at);
    if (n < 0) return src.length;
    at = n + 1;
  }
  return at;
}
export const lineOf = (src: string, pos: number) => src.slice(0, pos).split("\n").length;

/** wcięcie nowej linii po Enter: tyle co bieżąca, +1 po then / do / function / else / repeat / { */
export function indentAfterEnter(src: string, pos: number): string {
  const start = src.lastIndexOf("\n", pos - 1) + 1;
  const line = src.slice(start, pos);
  const base = /^[ \t]*/.exec(line)![0];
  const opens = /(?:\bthen|\bdo|\belse|\brepeat|\bfunction\b.*\)|[{(])\s*$/.test(line.replace(/--.*$/, ""));
  return base + (opens ? "  " : "");
}

/** Ctrl+/ : komentuje / odkomentowuje zaznaczone linie; zwraca nowy tekst i zaznaczenie */
export function toggleComment(src: string, from: number, to: number): { text: string; from: number; to: number } {
  const a = src.lastIndexOf("\n", from - 1) + 1;
  let b = src.indexOf("\n", to);
  if (b < 0) b = src.length;
  const lines = src.slice(a, b).split("\n");
  const all = lines.every((l) => !l.trim() || /^\s*--/.test(l));
  const out = lines.map((l) => (!l.trim() ? l : all ? l.replace(/^(\s*)-- ?/, "$1") : l.replace(/^(\s*)/, "$1-- ")));
  const text = src.slice(0, a) + out.join("\n") + src.slice(b);
  return { text, from: a, to: a + out.join("\n").length };
}
