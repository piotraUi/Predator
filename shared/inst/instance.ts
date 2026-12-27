// Drzewo obiektów Studia 3D v2: Instance + InstanceTree (jak DataModel w Robloxie).
// Wszystkie zmiany idą przez metody drzewa; każda zmiana to ChangeEvent (JSON), który da się cofnąć, wysłać
// współpracownikom i wczytać z powrotem (History, współpraca, wtyczki, asystent AI używają tych samych zdarzeń).
import "./classes/index.ts";
import { ancestry, canParent, coerceProp, getClass, isA, propDef, resolveClassName, classProps } from "./schema.ts";
import { cloneValue, valueEquals, type JsonValue } from "./value.ts";

export class InstError extends Error {}

let idCounter = 0;
export const newInstId = () => "i" + Date.now().toString(36) + (idCounter++).toString(36) + Math.random().toString(36).slice(2, 6);

/** zapis jednego obiektu z poddrzewem: tylko właściwości różne od domyślnych */
export interface NodeJSON {
  id: string;
  /** klasa */
  c: string;
  /** właściwości ustawione przez twórcę (różne od domyślnych), razem z Name */
  p?: Record<string, JsonValue>;
  /** atrybuty (dowolne dane twórcy, jak SetAttribute) */
  a?: Record<string, JsonValue>;
  /** dzieci w kolejności */
  k?: NodeJSON[];
}

export type Origin = "local" | "undo" | "redo" | "remote" | "load";

/** null w old / value = "brak własnej wartości" (domyślna) */
export type ChangeEvent =
  | { t: "create"; node: NodeJSON; parent: string; index: number }
  | { t: "destroy"; node: NodeJSON; parent: string; index: number }
  | { t: "prop"; id: string; name: string; old: JsonValue; value: JsonValue }
  | { t: "attr"; id: string; name: string; old: JsonValue; value: JsonValue }
  | { t: "move"; id: string; from: string; fromIndex: number; to: string; index: number };

export interface Batch {
  label: string;
  origin: Origin;
  changes: ChangeEvent[];
}

export interface CreateInit {
  /** własne id (domyślnie nowe) - przy migracji starych gier id klocka zostaje id obiektu */
  id?: string;
  props?: Record<string, unknown>;
  attrs?: Record<string, JsonValue>;
  /** miejsce wśród dzieci (domyślnie na końcu) */
  index?: number;
}

export class Instance {
  readonly id: string;
  readonly className: string;
  /** @internal zmienia tylko InstanceTree */
  _parent: Instance | null = null;
  /** @internal */
  _children: Instance[] = [];
  /** @internal ustawione przez twórcę właściwości (reszta = wartości domyślne ze schematu) */
  _props: Record<string, JsonValue> = {};
  /** @internal */
  _attrs: Record<string, JsonValue> = {};

  constructor(id: string, className: string) {
    this.id = id;
    this.className = className;
  }

  get parent(): Instance | null {
    return this._parent;
  }
  get children(): readonly Instance[] {
    return this._children;
  }
  get name(): string {
    const n = this._props.Name;
    return typeof n === "string" ? n : this.className;
  }
  get attributes(): Readonly<Record<string, JsonValue>> {
    return this._attrs;
  }
  /** wartość właściwości (ustawiona albo domyślna); undefined = klasa nie ma takiej właściwości */
  get(name: string): JsonValue | undefined {
    if (name in this._props) return this._props[name];
    if (name === "Name") return this.className;
    return propDef(this.className, name)?.default;
  }
  /** czy właściwość ma wartość różną od domyślnej */
  isSet(name: string) {
    return name in this._props;
  }
  isA(cls: string) {
    return isA(this.className, cls);
  }
  /** właściwości ustawione przez twórcę (kopia) */
  ownProps(): Record<string, JsonValue> {
    return cloneValue(this._props);
  }
  toString() {
    return `${this.className} "${this.name}"`;
  }
  // wygodne czytanie typowanych wartości
  num(name: string, d = 0) {
    const v = this.get(name);
    return typeof v === "number" ? v : d;
  }
  str(name: string, d = "") {
    const v = this.get(name);
    return typeof v === "string" ? v : d;
  }
  bool(name: string, d = false) {
    const v = this.get(name);
    return typeof v === "boolean" ? v : d;
  }
  vec3(name: string): [number, number, number] {
    const v = this.get(name);
    return Array.isArray(v) && v.length === 3 ? ([v[0], v[1], v[2]] as [number, number, number]) : [0, 0, 0];
  }
}

export type ChangeListener = (ev: ChangeEvent, origin: Origin) => void;
export type BatchListener = (batch: Batch) => void;

/** korzeń drzewa: DataModel z usługami jako dziećmi */
export class InstanceTree {
  readonly root: Instance;
  private byId = new Map<string, Instance>();
  private listeners = new Set<ChangeListener>();
  private batchListeners = new Set<BatchListener>();
  private depth = 0;
  private cur: Batch | null = null;
  /** ostrzeżenia z wczytywania (nieznane klasy / właściwości) */
  warnings: string[] = [];

  constructor() {
    this.root = new Instance("game", "DataModel");
    this.byId.set("game", this.root);
    for (const cn of orderedServices()) {
      const s = new Instance(cn, cn);
      s._parent = this.root;
      this.root._children.push(s);
      this.byId.set(cn, s);
    }
  }

  // ---------- czytanie ----------
  get(id: string): Instance | undefined {
    return this.byId.get(id);
  }
  has(id: string) {
    return this.byId.has(id);
  }
  get size() {
    return this.byId.size;
  }
  /** usługa po nazwie klasy ("Workspace") */
  service(name: string): Instance {
    const s = this.byId.get(name);
    if (!s || s._parent !== this.root) throw new InstError(`nie ma usługi „${name}”`);
    return s;
  }
  /** Instance albo id -> Instance (rzuca błąd, gdy obiektu nie ma) */
  private need(x: Instance | string): Instance {
    const i = typeof x === "string" ? this.byId.get(x) : this.byId.get(x.id) === x ? x : undefined;
    if (!i) throw new InstError(`nie ma obiektu „${typeof x === "string" ? x : x.id}”`);
    return i;
  }
  *descendants(inst: Instance = this.root): Generator<Instance> {
    for (const c of inst._children) {
      yield c;
      yield* this.descendants(c);
    }
  }
  ancestors(inst: Instance): Instance[] {
    const out: Instance[] = [];
    for (let p = inst._parent; p; p = p._parent) out.push(p);
    return out;
  }
  isDescendantOf(inst: Instance, ancestor: Instance) {
    for (let p = inst._parent; p; p = p._parent) if (p === ancestor) return true;
    return false;
  }
  indexOf(inst: Instance) {
    return inst._parent ? inst._parent._children.indexOf(inst) : -1;
  }
  findFirstChild(inst: Instance, name: string, recursive = false): Instance | undefined {
    for (const c of inst._children) if (c.name === name) return c;
    if (recursive) for (const c of inst._children) {
      const r = this.findFirstChild(c, name, true);
      if (r) return r;
    }
    return undefined;
  }
  findFirstChildWhichIsA(inst: Instance, cls: string, recursive = false): Instance | undefined {
    for (const c of inst._children) if (isA(c.className, cls)) return c;
    if (recursive) for (const c of inst._children) {
      const r = this.findFirstChildWhichIsA(c, cls, true);
      if (r) return r;
    }
    return undefined;
  }
  findAll(pred: (i: Instance) => boolean, within: Instance = this.root): Instance[] {
    const out: Instance[] = [];
    for (const d of this.descendants(within)) if (pred(d)) out.push(d);
    return out;
  }
  /** wszystkie obiekty danej klasy (z podklasami) */
  ofClass(cls: string, within: Instance = this.root): Instance[] {
    return this.findAll((i) => isA(i.className, cls), within);
  }
  /** ścieżka jak w Robloxie: "Workspace/Dom/Drzwi" (nazwy; "/" w nazwie jest zamieniany na "∕") */
  pathOf(inst: Instance): string {
    const names: string[] = [];
    for (let i: Instance | null = inst; i && i !== this.root; i = i._parent) names.push(i.name.replaceAll("/", "∕"));
    return names.reverse().join("/");
  }
  findByPath(path: string): Instance | undefined {
    let cur: Instance | undefined = this.root;
    for (const part of path.split("/").filter(Boolean)) {
      cur = cur._children.find((c) => c.name.replaceAll("/", "∕") === part);
      if (!cur) return undefined;
    }
    return cur === this.root ? undefined : cur;
  }

  // ---------- zdarzenia ----------
  /** każda pojedyncza zmiana (do odświeżania paneli) */
  on(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  /** zmiany zebrane w jedną operację (do cofania, współpracy, zapisu) */
  onBatch(fn: BatchListener): () => void {
    this.batchListeners.add(fn);
    return () => this.batchListeners.delete(fn);
  }
  private emit(ev: ChangeEvent) {
    const origin = this.cur?.origin ?? "local";
    this.cur?.changes.push(ev);
    for (const l of [...this.listeners]) l(ev, origin);
  }
  /** Grupuje zmiany w jedną operację cofania. Można zagnieżdżać (liczy się najbardziej zewnętrzna). */
  batch<T>(label: string, fn: () => T, origin: Origin = "local"): T {
    if (this.depth === 0) this.cur = { label, origin, changes: [] };
    this.depth++;
    try {
      return fn();
    } finally {
      this.depth--;
      if (this.depth === 0) {
        const b = this.cur!;
        this.cur = null;
        b.changes = collapse(b.changes);
        if (b.changes.length) for (const l of [...this.batchListeners]) l(b);
      }
    }
  }
  /** ręczne otwarcie / zamknięcie operacji (np. przeciąganie myszą); każde begin musi mieć end */
  begin(label: string, origin: Origin = "local") {
    if (this.depth === 0) this.cur = { label, origin, changes: [] };
    this.depth++;
  }
  end() {
    if (this.depth === 0) return;
    this.depth--;
    if (this.depth === 0) {
      const b = this.cur!;
      this.cur = null;
      b.changes = collapse(b.changes);
      if (b.changes.length) for (const l of [...this.batchListeners]) l(b);
    }
  }
  get inBatch() {
    return this.depth > 0;
  }

  // ---------- tworzenie ----------
  /** Tworzy obiekt pod rodzicem. Rzuca InstError z polskim opisem, gdy klasa / rodzic / wartość są złe. */
  create(className: string, parent: Instance | string, init: CreateInit = {}): Instance {
    const cn = resolveClassName(className);
    if (!cn) throw new InstError(`nie ma klasy „${className}”`);
    const def = getClass(cn);
    if (def.abstract) throw new InstError(`klasa ${cn} jest bazowa - nie da się jej utworzyć`);
    if (def.service) throw new InstError(`usługa ${cn} jest tylko jedna i istnieje od początku`);
    const p = this.need(parent);
    if (!canParent(p.className, cn)) throw new InstError(`${cn} nie może być w obiekcie ${p.className}`);
    const props: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(init.props ?? {})) {
      const r = coerceProp(cn, k, v);
      if (!r.ok) throw new InstError(`${cn}.${k}: ${r.error}`);
      const def2 = propDef(cn, k);
      const key = def2?.name ?? k;
      if (!isDefault(cn, key, r.value)) props[key] = r.value;
    }
    const id = init.id ?? newInstId();
    if (this.byId.has(id)) throw new InstError(`id „${id}” jest już zajęte`);
    const node: NodeJSON = { id, c: cn, ...(Object.keys(props).length ? { p: props } : {}), ...(init.attrs && Object.keys(init.attrs).length ? { a: cloneValue(init.attrs) } : {}) };
    return this.batch(`Dodaj ${def.label}`, () => this.insertNode(node, p, init.index, true));
  }

  /** wstawia poddrzewo z NodeJSON (też przy cofaniu, wklejaniu i wczytywaniu) */
  private insertNode(node: NodeJSON, parent: Instance, index: number | undefined, emit: boolean): Instance {
    const inst = this.buildNode(node, true);
    const at = index === undefined ? parent._children.length : Math.max(0, Math.min(parent._children.length, index));
    parent._children.splice(at, 0, inst);
    inst._parent = parent;
    this.register(inst);
    if (emit) this.emit({ t: "create", node: this.toNode(inst), parent: parent.id, index: at });
    return inst;
  }

  private register(inst: Instance) {
    this.byId.set(inst.id, inst);
    for (const c of inst._children) this.register(c);
  }

  /** buduje poddrzewo z zapisu (bez rejestrowania w drzewie); nieznane klasy i właściwości są łagodnie pomijane */
  private buildNode(node: NodeJSON, strictIds: boolean): Instance {
    let cn = resolveClassName(node.c);
    const attrs = { ...(node.a ?? {}) };
    if (!cn) {
      this.warnings.push(`nieznana klasa „${node.c}” (${node.id})`);
      cn = "UnknownInstance";
      attrs._class = node.c;
    }
    if (strictIds && this.byId.has(node.id)) throw new InstError(`id „${node.id}” jest już zajęte`);
    const inst = new Instance(node.id, cn);
    inst._attrs = cloneValue(attrs);
    const open = ancestry(cn).some((c) => getClass(c).open);
    for (const [k, v] of Object.entries(node.p ?? {})) {
      const def = propDef(cn, k);
      if (!def && !open) {
        this.warnings.push(`${cn}: nieznana właściwość „${k}”`);
        continue;
      }
      const key = def?.name ?? k;
      const r = coerceProp(cn, key, v);
      if (!r.ok) {
        // readonly nadal wolno wczytać z zapisu
        if (def?.readonly) inst._props[key] = cloneValue(v as JsonValue);
        else this.warnings.push(`${cn}.${key}: ${r.error}`);
        continue;
      }
      if (!isDefault(cn, key, r.value)) inst._props[key] = r.value;
    }
    for (const k of node.k ?? []) {
      const c = this.buildNode(k, strictIds);
      c._parent = inst;
      inst._children.push(c);
    }
    return inst;
  }

  /** Wczytuje poddrzewo z zapisu pod rodzica (bez sprawdzania zasad rodzica - dla migracji i wczytywania zapisów) */
  importNode(node: NodeJSON, parent: Instance | string, index?: number): Instance {
    const p = this.need(parent);
    return this.batch("Wczytaj", () => this.insertNode(node, p, index, true));
  }

  toNode(inst: Instance): NodeJSON {
    const unknown = inst.className === "UnknownInstance" && typeof inst._attrs._class === "string";
    const attrs = { ...inst._attrs };
    if (unknown) delete attrs._class;
    const n: NodeJSON = { id: inst.id, c: unknown ? (inst._attrs._class as string) : inst.className };
    if (Object.keys(inst._props).length) n.p = cloneValue(inst._props);
    if (Object.keys(attrs).length) n.a = cloneValue(attrs);
    if (inst._children.length) n.k = inst._children.map((c) => this.toNode(c));
    return n;
  }

  // ---------- zmiany ----------
  /** Ustawia właściwość. Rzuca InstError, gdy wartość jest zła (komunikat po polsku). */
  setProp(target: Instance | string, name: string, value: unknown): void {
    const inst = this.need(target);
    const def = propDef(inst.className, name);
    const key = def?.name ?? name;
    const r = coerceProp(inst.className, key, value);
    if (!r.ok) throw new InstError(`${inst.className}.${key}: ${r.error}`);
    this.writeProp(inst, key, r.value);
  }
  /** jak setProp, ale zwraca tekst błędu zamiast rzucać (do pól w panelu) */
  trySetProp(target: Instance | string, name: string, value: unknown): string | null {
    try {
      this.setProp(target, name, value);
      return null;
    } catch (e) {
      if (e instanceof InstError) return e.message;
      throw e;
    }
  }
  setProps(target: Instance | string, props: Record<string, unknown>, label = "Zmień właściwości"): void {
    this.batch(label, () => {
      for (const [k, v] of Object.entries(props)) this.setProp(target, k, v);
    });
  }
  /** przywraca wartość domyślną */
  resetProp(target: Instance | string, name: string): void {
    const inst = this.need(target);
    this.writeProp(inst, propDef(inst.className, name)?.name ?? name, null);
  }
  private writeProp(inst: Instance, name: string, value: JsonValue) {
    const old = name in inst._props ? inst._props[name] : null;
    const next = value === null || isDefault(inst.className, name, value) ? null : value;
    if (valueEquals(old, next)) return;
    if (next === null) delete inst._props[name];
    else inst._props[name] = next;
    this.batch(`Zmień ${name}`, () => this.emit({ t: "prop", id: inst.id, name, old: old === null ? null : cloneValue(old), value: next === null ? null : cloneValue(next) }));
  }
  setName(target: Instance | string, name: string) {
    this.setProp(target, "Name", name);
  }
  /** atrybut (własne dane twórcy); null usuwa */
  setAttr(target: Instance | string, name: string, value: JsonValue): void {
    const inst = this.need(target);
    if (!name || name === "__proto__") throw new InstError("zła nazwa atrybutu");
    const old = name in inst._attrs ? inst._attrs[name] : null;
    if (valueEquals(old, value)) return;
    if (value === null) delete inst._attrs[name];
    else inst._attrs[name] = cloneValue(value);
    this.batch(`Atrybut ${name}`, () => this.emit({ t: "attr", id: inst.id, name, old: cloneValue(old), value: cloneValue(value) }));
  }

  /** Przenosi obiekt pod innego rodzica (albo zmienia kolejność). index = miejsce wśród dzieci PO przeniesieniu. */
  setParent(target: Instance | string, parent: Instance | string, index?: number): void {
    const inst = this.need(target);
    const np = this.need(parent);
    if (inst === this.root || getClass(inst.className).service) throw new InstError("usług nie da się przenosić");
    if (np === inst || this.isDescendantOf(np, inst)) throw new InstError("obiekt nie może być w samym sobie");
    if (!canParent(np.className, inst.className)) throw new InstError(`${inst.className} nie może być w obiekcie ${np.className}`);
    const op = inst._parent!;
    const from = op._children.indexOf(inst);
    const without = np === op ? np._children.length - 1 : np._children.length;
    const to = index === undefined ? without : Math.max(0, Math.min(without, index));
    if (np === op && to === from) return;
    this.batch("Przenieś", () => {
      this.rawMove(inst, np, to);
      this.emit({ t: "move", id: inst.id, from: op.id, fromIndex: from, to: np.id, index: to });
    });
  }
  private rawMove(inst: Instance, np: Instance, to: number) {
    const op = inst._parent!;
    op._children.splice(op._children.indexOf(inst), 1);
    np._children.splice(to, 0, inst);
    inst._parent = np;
  }

  /** Usuwa obiekt z całym poddrzewem. */
  destroy(target: Instance | string): void {
    const inst = this.need(target);
    if (inst === this.root || getClass(inst.className).service) throw new InstError("usług nie da się usunąć");
    this.batch(`Usuń ${inst.name}`, () => {
      const parent = inst._parent!;
      const index = parent._children.indexOf(inst);
      const node = this.toNode(inst);
      this.rawRemove(inst);
      this.emit({ t: "destroy", node, parent: parent.id, index });
    });
  }
  private rawRemove(inst: Instance) {
    const p = inst._parent!;
    p._children.splice(p._children.indexOf(inst), 1);
    inst._parent = null;
    const drop = (i: Instance) => {
      this.byId.delete(i.id);
      i._children.forEach(drop);
    };
    drop(inst);
  }

  /** Kopiuje obiekt z poddrzewem (nowe id; odwołania ref wewnątrz kopii wskazują na kopie). Zwraca kopię. */
  clone(target: Instance | string, parent?: Instance | string, index?: number): Instance {
    const inst = this.need(target);
    const np = parent ? this.need(parent) : inst._parent;
    if (!np || inst === this.root || getClass(inst.className).service) throw new InstError("tego nie da się skopiować");
    if (!canParent(np.className, inst.className)) throw new InstError(`${inst.className} nie może być w obiekcie ${np.className}`);
    const node = this.freshNode(this.toNode(inst));
    const at = index ?? (np === inst._parent ? np._children.indexOf(inst) + 1 : undefined);
    return this.batch(`Kopiuj ${inst.name}`, () => this.insertNode(node, np, at, true));
  }

  /** kopia zapisu z nowymi id (ref wewnątrz poddrzewa przepisane) - też do wklejania ze schowka */
  freshNode(node: NodeJSON): NodeJSON {
    const map = new Map<string, string>();
    const assign = (n: NodeJSON) => {
      map.set(n.id, newInstId());
      n.k?.forEach(assign);
    };
    const copy = cloneValue(node as unknown as JsonValue) as unknown as NodeJSON;
    assign(copy);
    const apply = (n: NodeJSON) => {
      const cn = resolveClassName(n.c);
      if (cn && n.p) for (const p of classProps(cn)) {
        const v = n.p[p.name];
        if (p.type === "ref" && typeof v === "string" && map.has(v)) n.p[p.name] = map.get(v)!;
      }
      n.id = map.get(n.id)!;
      n.k?.forEach(apply);
    };
    apply(copy);
    return copy;
  }

  /** Wstawia poddrzewo z zapisu z nowymi id (wklejanie) pod rodzica, sprawdzając zasady rodzica */
  paste(node: NodeJSON, parent: Instance | string, index?: number): Instance {
    const p = this.need(parent);
    const fresh = this.freshNode(node);
    const cn = resolveClassName(fresh.c);
    if (!cn || !canParent(p.className, cn)) throw new InstError(`${fresh.c} nie może być w obiekcie ${p.className}`);
    return this.batch("Wklej", () => this.insertNode(fresh, p, index, true));
  }

  // ---------- zdarzenia z zewnątrz (cofanie, współpraca) ----------
  /** Zastosowanie zmiany odwróconej / przychodzącej od innego twórcy. Bez sprawdzania zasad (zmiana była już poprawna). */
  applyChange(ev: ChangeEvent, origin: Origin): void {
    this.batch("Zastosuj", () => {
      switch (ev.t) {
        case "create": {
          const p = this.need(ev.parent);
          this.insertNode(ev.node, p, ev.index, true);
          break;
        }
        case "destroy": {
          const inst = this.need(ev.node.id);
          const parent = inst._parent!;
          const index = parent._children.indexOf(inst);
          const node = this.toNode(inst);
          this.rawRemove(inst);
          this.emit({ t: "destroy", node, parent: parent.id, index });
          break;
        }
        case "prop": {
          const inst = this.need(ev.id);
          const old = ev.name in inst._props ? inst._props[ev.name] : null;
          if (ev.value === null) delete inst._props[ev.name];
          else inst._props[ev.name] = cloneValue(ev.value);
          this.emit({ t: "prop", id: ev.id, name: ev.name, old, value: ev.value });
          break;
        }
        case "attr": {
          const inst = this.need(ev.id);
          const old = ev.name in inst._attrs ? inst._attrs[ev.name] : null;
          if (ev.value === null) delete inst._attrs[ev.name];
          else inst._attrs[ev.name] = cloneValue(ev.value);
          this.emit({ t: "attr", id: ev.id, name: ev.name, old, value: ev.value });
          break;
        }
        case "move": {
          const inst = this.need(ev.id);
          const np = this.need(ev.to);
          const op = inst._parent!;
          const from = op._children.indexOf(inst);
          this.rawMove(inst, np, Math.max(0, Math.min(np._children.length, ev.index)));
          this.emit({ t: "move", id: ev.id, from: op.id, fromIndex: from, to: np.id, index: np._children.indexOf(inst) });
          break;
        }
      }
    }, origin);
  }
}

/** zmiana odwrotna (cofanie) */
export function invertChange(ev: ChangeEvent): ChangeEvent {
  switch (ev.t) {
    case "create": return { t: "destroy", node: ev.node, parent: ev.parent, index: ev.index };
    case "destroy": return { t: "create", node: ev.node, parent: ev.parent, index: ev.index };
    case "prop": return { ...ev, old: ev.value, value: ev.old };
    case "attr": return { ...ev, old: ev.value, value: ev.old };
    case "move": return { t: "move", id: ev.id, from: ev.to, fromIndex: ev.index, to: ev.from, index: ev.fromIndex };
  }
}

/** kolejne zmiany tej samej właściwości łączą się w jedną (stara wartość z pierwszej, nowa z ostatniej) */
function collapse(changes: ChangeEvent[]): ChangeEvent[] {
  const out: ChangeEvent[] = [];
  for (const c of changes) {
    const prev = out[out.length - 1];
    if ((c.t === "prop" || c.t === "attr") && prev && prev.t === c.t && prev.id === c.id && prev.name === c.name) {
      if (valueEquals(prev.old, c.value)) out.pop();
      else out[out.length - 1] = { ...prev, value: c.value };
      continue;
    }
    out.push(c);
  }
  return out;
}

function isDefault(cls: string, name: string, v: JsonValue) {
  if (name === "Name") return v === cls || v === (resolveClassName(cls) ?? cls);
  const d = propDef(cls, name);
  return d ? valueEquals(d.default, v) : false;
}

import { allClasses } from "./schema.ts";
function orderedServices(): string[] {
  return allClasses().filter((c) => c.service && c.name !== "DataModel").map((c) => c.name);
}
