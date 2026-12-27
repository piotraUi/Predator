// Cofnij / ponów dla drzewa obiektów. Zapisuje wyłącznie zmiany lokalne (origin "local");
// cofanie, ponawianie i zmiany od współpracowników nie trafiają na stos jako nowe kroki.
import { invertChange, type Batch, type InstanceTree } from "./instance.ts";

export interface HistoryEntry {
  label: string;
  batch: Batch;
}

export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private listeners = new Set<() => void>();
  private off: () => void;
  /** wstrzymane zapisywanie (np. w trakcie wczytywania gry) */
  paused = false;
  /** otwarta grupa: kolejne operacje lokalne łączą się w jeden krok cofania (np. cała prośba do asystenta AI) */
  private group: HistoryEntry | null = null;
  private grouping: string | null = null;

  constructor(readonly tree: InstanceTree, readonly limit = 200) {
    this.off = tree.onBatch((b) => {
      if (this.paused || b.origin !== "local") return;
      if (this.grouping !== null) {
        if (this.group) this.group.batch = { ...this.group.batch, changes: [...this.group.batch.changes, ...b.changes] };
        else {
          this.group = { label: this.grouping, batch: { ...b, label: this.grouping, changes: [...b.changes] } };
          this.undoStack.push(this.group);
          if (this.undoStack.length > this.limit) this.undoStack.shift();
        }
        this.redoStack = [];
        this.fire();
        return;
      }
      this.undoStack.push({ label: b.label, batch: b });
      if (this.undoStack.length > this.limit) this.undoStack.shift();
      this.redoStack = [];
      this.fire();
    });
  }

  dispose() {
    this.off();
    this.listeners.clear();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  get undoLabel() {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }
  get redoLabel() {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }
  /** liczba kroków do cofnięcia (do wskaźnika "zmieniono od ostatniego zapisu") */
  get depth() {
    return this.undoStack.length;
  }
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private fire() {
    for (const l of [...this.listeners]) l();
  }

  /** wykonuje fn jako jeden krok cofania (skrót do tree.batch) */
  run<T>(label: string, fn: () => T): T {
    return this.tree.batch(label, fn);
  }

  undo(): string | undefined {
    const e = this.undoStack.pop();
    if (!e) return undefined;
    this.tree.batch(e.label, () => {
      for (const c of [...e.batch.changes].reverse()) this.tree.applyChange(invertChange(c), "undo");
    }, "undo");
    this.redoStack.push(e);
    this.fire();
    return e.label;
  }

  redo(): string | undefined {
    const e = this.redoStack.pop();
    if (!e) return undefined;
    this.tree.batch(e.label, () => {
      for (const c of e.batch.changes) this.tree.applyChange(c, "redo");
    }, "redo");
    this.undoStack.push(e);
    this.fire();
    return e.label;
  }

  /** od teraz do endGroup() wszystkie zmiany lokalne to jeden krok cofania (zmiany przychodzą do widoków na bieżąco, nie na końcu) */
  beginGroup(label: string) {
    this.grouping = label;
    this.group = null;
  }
  endGroup() {
    this.grouping = null;
    this.group = null;
  }
  /** lista kroków od najstarszego (do panelu Historia) */
  entries(): readonly { label: string; changes: number }[] {
    return this.undoStack.map((e) => ({ label: e.label, changes: e.batch.changes.length }));
  }
  redoEntries(): readonly { label: string }[] {
    return this.redoStack.map((e) => ({ label: e.label }));
  }
  /** cofa kilka kroków naraz, aż zostanie `depth` kroków */
  undoTo(depth: number): number {
    let n = 0;
    while (this.undoStack.length > depth && this.undo()) n++;
    return n;
  }

  clear() {
    this.group = null;
    this.undoStack = [];
    this.redoStack = [];
    this.fire();
  }
}
