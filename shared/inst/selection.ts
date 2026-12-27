// Zaznaczenie: zbiór id obiektów w kolejności zaznaczania (ostatni = główny). Czysta logika bez DOM.
import type { Instance, InstanceTree } from "./instance.ts";

export interface SelectionChange {
  ids: string[];
  added: string[];
  removed: string[];
}

export class Selection {
  private ids: string[] = [];
  private listeners = new Set<(c: SelectionChange) => void>();
  private off: () => void;

  constructor(readonly tree: InstanceTree) {
    // usunięte obiekty znikają z zaznaczenia
    this.off = tree.on((ev) => {
      if (ev.t !== "destroy") return;
      const gone = new Set<string>();
      const walk = (n: typeof ev.node) => {
        gone.add(n.id);
        n.k?.forEach(walk);
      };
      walk(ev.node);
      if (this.ids.some((i) => gone.has(i))) this.set(this.ids.filter((i) => !gone.has(i)));
    });
  }

  dispose() {
    this.off();
    this.listeners.clear();
  }

  get list(): readonly string[] {
    return this.ids;
  }
  /** główny (ostatnio zaznaczony) */
  get primary(): Instance | undefined {
    const id = this.ids[this.ids.length - 1];
    return id ? this.tree.get(id) : undefined;
  }
  get instances(): Instance[] {
    return this.ids.map((i) => this.tree.get(i)).filter((i): i is Instance => !!i);
  }
  has(id: string) {
    return this.ids.includes(id);
  }
  get size() {
    return this.ids.length;
  }

  onChange(fn: (c: SelectionChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** zastępuje zaznaczenie (nieistniejące id i usługi pomija; powtórzenia usuwa) */
  set(ids: readonly (string | Instance)[]) {
    const next: string[] = [];
    for (const x of ids) {
      const id = typeof x === "string" ? x : x.id;
      const inst = this.tree.get(id);
      if (!inst || inst === this.tree.root || next.includes(id)) continue;
      next.push(id);
    }
    const added = next.filter((i) => !this.ids.includes(i));
    const removed = this.ids.filter((i) => !next.includes(i));
    if (!added.length && !removed.length && next.every((x, i) => x === this.ids[i])) return;
    this.ids = next;
    const c = { ids: [...next], added, removed };
    for (const l of [...this.listeners]) l(c);
  }
  add(...ids: (string | Instance)[]) {
    this.set([...this.ids, ...ids]);
  }
  remove(...ids: (string | Instance)[]) {
    const drop = new Set(ids.map((x) => (typeof x === "string" ? x : x.id)));
    this.set(this.ids.filter((i) => !drop.has(i)));
  }
  toggle(id: string | Instance) {
    const i = typeof id === "string" ? id : id.id;
    if (this.has(i)) this.remove(i);
    else this.add(i);
  }
  clear() {
    this.set([]);
  }
  /** zaznaczone obiekty, których żaden przodek nie jest zaznaczony (do przesuwania, usuwania, kopiowania) */
  topLevel(): Instance[] {
    const sel = new Set(this.ids);
    return this.instances.filter((i) => !this.tree.ancestors(i).some((a) => sel.has(a.id)));
  }
}
