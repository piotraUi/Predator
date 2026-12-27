// Runtime Lua nad drzewem obiektów (Studio 3D v2): `installInstanceApi(engine, { tree })` daje skryptom
// game / workspace / Instance.new / require / TweenService... jako żywe obiekty drzewa (InstanceTree).
// Stare funkcje i obiekty (setColor, onTouch, StarterGui, Players...) zostają - to dodatkowa warstwa, włączana przez serwer / test gry.
// Zmiany ze skryptów to zwykłe ChangeEvent drzewa (tree.on / onBatch) - reszta gry (replikacja, widok) nasłuchuje drzewa.
// Obiekty bez rodzica (Instance.new bez Parent) żyją w drugim, ukrytym drzewie ("limbo") i trafiają do gry po `Parent = ...`.
import { InstanceTree, InstError, type ChangeEvent, type Instance, type NodeJSON, type Origin } from "../inst/instance.ts";
import { canParent, getClass, hasClass, isA, propDef, resolveClassName } from "../inst/schema.ts";
import type { JsonValue } from "../inst/value.ts";
import { rotationMatrix } from "../physics.ts";
import { cleanLuaValue, type LuaEngine, type LuaValue } from "./lua.ts";
import { UI_CLASSES } from "./objects.ts";
import { INST_PRELUDE } from "./instPrelude.ts";
import { inWorldScope, isGeometryProp, QueryWorld } from "./instQuery.ts";

export interface InstLimits {
  /** ile obiektów naraz mogą mieć na koncie skrypty (stworzone Instance.new / Clone, jeszcze nie usunięte) */
  maxCreated: number;
  /** zmian właściwości i danych na jeden tyk silnika */
  maxWritesPerTick: number;
  /** zdarzeń czekających na dostarczenie (nadmiar jest gubiony) */
  maxQueuedEvents: number;
  /** zdarzeń dostarczanych skryptom na jeden tyk */
  eventsPerTick: number;
  /** największa liczba obiektów w całym drzewie */
  maxTreeSize: number;
}

export const DEFAULT_INST_LIMITS: InstLimits = { maxCreated: 5000, maxWritesPerTick: 20000, maxQueuedEvents: 4000, eventsPerTick: 400, maxTreeSize: 30000 };

export interface InstRuntimeOptions {
  tree: InstanceTree;
  /** kto uruchamia skrypty: serwer (Script) czy przeglądarka gracza (LocalScript) */
  side?: "server" | "client";
  /** aktywne miejsce (id obiektu Place); brak = główna mapa (Workspace) */
  place?: string;
  /** źródło modułu po nazwie ze starego formatu (require("Nazwa")) */
  legacyModuleSource?(name: string): string | undefined;
  /** skąd pochodzą zmiany robione przez skrypty (domyślnie "load": nie trafiają do cofania Studia ani do znacznika "zmieniono") */
  origin?: Origin;
  limits?: Partial<InstLimits>;
  /** czy skrypty mogą zapisywać Source innych skryptów (domyślnie nie) */
  allowSourceWrite?: boolean;
}

/** zdarzenie czekające na dostarczenie do Lua: [rodzaj, id, a, b, c] */
type QueuedEvent = LuaValue[];

function cleanJson(v: unknown): JsonValue {
  return cleanLuaValue(v) as JsonValue;
}

export class InstRuntime {
  readonly tree: InstanceTree;
  /** ukryte drzewo obiektów bez rodzica (Instance.new przed ustawieniem Parent) */
  readonly limbo = new InstanceTree();
  readonly limits: InstLimits;
  readonly query: QueryWorld;
  readonly side: "server" | "client";
  readonly place: string | undefined;
  private origin: Origin;
  private queue: QueuedEvent[] = [];
  private watch = new Map<string, Set<string>>();
  private watchedTags = new Set<string>();
  private tagIndex = new Map<string, Set<string>>();
  private made = new Set<string>();
  private writes = 0;
  private transfer = false;
  private holders = new Map<string, Instance>();
  private offs: (() => void)[] = [];
  /** ile zdarzeń zgubiono (kolejka pełna) - do diagnozy */
  dropped = 0;
  /** ile razy przekroczono limity zapisu (do diagnozy / testów) */
  throttled = 0;
  /** nazwy fragmentów kodu (chunkname) uruchomionych skryptów -> id obiektu skryptu (mapowanie błędów na skrypt) */
  readonly chunks = new Map<string, string>();
  private extraListeners = new Set<(ev: ChangeEvent, origin: Origin) => void>();

  constructor(readonly engine: LuaEngine, readonly o: InstRuntimeOptions) {
    this.tree = o.tree;
    this.side = o.side ?? "server";
    this.place = o.place;
    this.origin = o.origin ?? "load";
    this.limits = { ...DEFAULT_INST_LIMITS, ...o.limits };
    this.query = new QueryWorld(this.tree, this.place);
    for (const i of this.tree.descendants()) this.indexTags(i, true);
    this.offs.push(this.tree.on((ev, origin) => this.onChange(ev, "main", origin)));
    this.offs.push(this.limbo.on((ev, origin) => this.onChange(ev, "limbo", origin)));
    this.define();
    engine.runScript("instancje", INST_PRELUDE);
  }

  dispose() {
    for (const off of this.offs) off();
    this.offs = [];
    this.extraListeners.clear();
  }

  /** nasłuch zmian drzewa dla innych modułów (np. uruchamianie nowych skryptów) */
  onTreeChange(fn: (ev: ChangeEvent, origin: Origin) => void): () => void {
    this.extraListeners.add(fn);
    return () => this.extraListeners.delete(fn);
  }

  // ---------- zdarzenia z gry (serwer / test) ----------
  /** gracz (lub coś innego) dotknął klocka; other = id gracza w starym formacie */
  touched(partId: string, other: string) {
    if (this.isWatched(partId, "Touched")) this.push(["touched", partId, other]);
  }
  touchEnded(partId: string, other: string) {
    if (this.isWatched(partId, "TouchEnded")) this.push(["touchEnded", partId, other]);
  }
  /** gracz kliknął klocek / nacisnął E przy nim: uruchamia ClickDetector i ProximityPrompt tego klocka */
  clicked(partId: string, player: string) {
    const part = this.tree.get(partId);
    if (!part) return;
    for (const c of part.children) {
      if (c.className === "ClickDetector" && this.isWatched(c.id, "MouseClick", "Activated")) this.push(["click", c.id, player]);
      else if (c.className === "ProximityPrompt" && c.bool("Enabled", true) && this.isWatched(c.id, "Triggered", "MouseClick")) this.push(["click", c.id, player]);
    }
  }

  private isWatched(id: string, ...events: string[]) {
    const w = this.watch.get(id);
    return !!w && events.some((e) => w.has(e));
  }
  private watching(id: string, ...events: string[]) {
    return this.isWatched(id, ...events);
  }
  private push(ev: QueuedEvent) {
    if (this.queue.length >= this.limits.maxQueuedEvents) {
      this.dropped++;
      return;
    }
    this.queue.push(ev);
  }

  // ---------- zmiany drzewa -> zdarzenia Lua ----------
  private indexTags(i: Instance, add: boolean) {
    const tags = i.attributes._tags;
    if (!Array.isArray(tags)) return;
    for (const t of tags) {
      if (typeof t !== "string") continue;
      let s = this.tagIndex.get(t);
      if (add) {
        if (!s) this.tagIndex.set(t, (s = new Set()));
        s.add(i.id);
      } else s?.delete(i.id);
    }
  }

  private chain(id: string): Instance[] {
    const out: Instance[] = [];
    for (let p: Instance | null | undefined = this.tree.get(id); p; p = p.parent) out.push(p);
    return out;
  }

  private onChange(ev: ChangeEvent, where: "main" | "limbo", origin: Origin) {
    for (const l of [...this.extraListeners]) l(ev, origin);
    const main = where === "main";
    switch (ev.t) {
      case "prop": {
        const inst = this.tree.get(ev.id) ?? this.limbo.get(ev.id);
        if (!inst) return;
        if (main && isGeometryProp(ev.name)) this.query.touch(ev.id);
        if (this.watching(ev.id, "Changed", "prop:" + ev.name)) this.push(["prop", ev.id, ev.name, null, inst.get(ev.name) as LuaValue]);
        return;
      }
      case "attr": {
        if (ev.name === "_tags") {
          const inst = this.tree.get(ev.id);
          const was = new Set(Array.isArray(ev.old) ? (ev.old as unknown[]).filter((x): x is string => typeof x === "string") : []);
          const now = new Set(Array.isArray(ev.value) ? (ev.value as unknown[]).filter((x): x is string => typeof x === "string") : []);
          if (inst) {
            for (const t of now) if (!was.has(t)) this.tagChange(t, inst, true);
            for (const t of was) if (!now.has(t)) this.tagChange(t, inst, false);
          }
        }
        if (this.watching(ev.id, "AttributeChanged", "attr:" + ev.name)) this.push(["attr", ev.id, ev.name]);
        return;
      }
      case "create": {
        if (!main) return;
        const parent = this.tree.get(ev.parent);
        let n = 0;
        const visit = (node: NodeJSON, parentId: string) => {
          const inst = this.tree.get(node.id);
          if (inst) {
            this.indexTags(inst, true);
            if (inst.isA("BasePart")) this.query.touch(inst.id);
            for (const t of Array.isArray(inst.attributes._tags) ? (inst.attributes._tags as unknown[]) : []) if (typeof t === "string") this.tagChange(t, inst, true, false);
          }
          if (this.watching(parentId, "ChildAdded")) this.push(["childAdded", parentId, node.id, node.c]);
          for (let a: Instance | null | undefined = this.tree.get(parentId); a; a = a.parent) if (this.watching(a.id, "DescendantAdded")) this.push(["descAdded", a.id, node.id, node.c]);
          if (++n > 500) return;
          for (const k of node.k ?? []) visit(k, node.id);
        };
        if (parent) visit(ev.node, parent.id);
        return;
      }
      case "destroy": {
        if (!main) return;
        const parent = this.tree.get(ev.parent);
        const visit = (node: NodeJSON, parentId: string, top: boolean) => {
          this.query.touch(node.id);
          const tags = node.a?._tags;
          for (const t of Array.isArray(tags) ? tags : []) if (typeof t === "string") {
            this.tagIndex.get(t)?.delete(node.id);
            if (!this.transfer && this.watchedTags.has(t)) this.push(["tagRemoved", t, node.id, node.c]);
          }
          if (!this.transfer && this.watching(node.id, "Destroying")) this.push(["destroying", node.id]);
          if (top && this.watching(parentId, "ChildRemoved")) this.push(["childRemoved", parentId, node.id, node.c, node.p?.Name ?? node.c]);
          if (top) for (let a: Instance | null | undefined = parent; a; a = a.parent) if (this.watching(a.id, "DescendantRemoving")) this.push(["descRemoving", a.id, node.id, node.c, node.p?.Name ?? node.c]);
          if (!this.transfer && this.watch.has(node.id)) {
            this.push(["gone", node.id]);
            this.watch.delete(node.id);
          }
          for (const k of node.k ?? []) visit(k, node.id, false);
        };
        visit(ev.node, ev.parent, true);
        if (this.transfer && this.watching(ev.node.id, "AncestryChanged")) this.push(["ancestry", ev.node.id, null]);
        return;
      }
      case "move": {
        if (!main) return;
        this.query.touch(ev.id);
        const inst = this.tree.get(ev.id);
        if (inst) for (const d of this.tree.descendants(inst)) if (d.isA("BasePart")) this.query.touch(d.id);
        if (this.watching(ev.from, "ChildRemoved")) this.push(["childRemoved", ev.from, ev.id, inst?.className ?? null, inst?.name ?? null]);
        if (this.watching(ev.to, "ChildAdded")) this.push(["childAdded", ev.to, ev.id, inst?.className ?? null]);
        if (this.watching(ev.id, "AncestryChanged")) this.push(["ancestry", ev.id, ev.to]);
        return;
      }
    }
  }

  private tagChange(tag: string, inst: Instance, added: boolean, index = true) {
    if (index) {
      let s = this.tagIndex.get(tag);
      if (added) {
        if (!s) this.tagIndex.set(tag, (s = new Set()));
        s.add(inst.id);
      } else s?.delete(inst.id);
    }
    if (this.watchedTags.has(tag)) this.push([added ? "tagAdded" : "tagRemoved", tag, inst.id, inst.className]);
  }

  // ---------- pomocnicze ----------
  private find(id: LuaValue): Instance | undefined {
    const s = String(id ?? "");
    return this.tree.get(s) ?? this.limbo.get(s);
  }
  private need(id: LuaValue): Instance {
    const i = this.find(id);
    if (!i) throw new Error("ten obiekt został usunięty");
    return i;
  }
  private treeOf(i: Instance): InstanceTree {
    return this.tree.get(i.id) === i ? this.tree : this.limbo;
  }
  private inMain(i: Instance) {
    return this.tree.get(i.id) === i;
  }
  private write<T>(label: string, fn: () => T): T {
    if (++this.writes > this.limits.maxWritesPerTick) {
      this.throttled++;
      throw new Error("za dużo zmian w jednej klatce - rozłóż je w czasie (wait)");
    }
    return this.tree.batch(label, () => this.limbo.batch(label, fn, this.origin), this.origin);
  }

  /** gdzie w ukrytym drzewie można umieścić obiekt tej klasy (usługa albo pomocniczy rodzic) */
  private holderFor(cls: string): Instance {
    const hit = this.holders.get(cls);
    if (hit && this.limbo.get(hit.id)) return hit;
    const svcs = this.limbo.root.children;
    for (const s of svcs) if (canParent(s.className, cls)) {
      this.holders.set(cls, s);
      return s;
    }
    const ws = this.limbo.service("Workspace");
    for (const hc of ["Part", "Model", "Folder", "Place"]) {
      if (!canParent(hc, cls)) continue;
      let h = ws.children.find((c) => c.className === hc && c.attributes._holder === true);
      if (!h) h = this.limbo.create(hc, hc === "Place" ? this.limbo.service("Places") : ws, { attrs: { _holder: true } });
      this.holders.set(cls, h);
      return h;
    }
    throw new Error(`obiektu klasy ${cls} nie da się utworzyć bez rodzica - podaj rodzica w Instance.new("${cls}", rodzic)`);
  }

  private expand(ids: unknown): Set<string> {
    const out = new Set<string>();
    for (const raw of Array.isArray(ids) ? ids : []) {
      const id = String(raw);
      out.add(id);
      const i = this.find(id);
      if (i) for (const d of this.treeOf(i).descendants(i)) out.add(d.id);
    }
    return out;
  }

  private count(node: NodeJSON): number {
    return 1 + (node.k ?? []).reduce((s, k) => s + this.count(k), 0);
  }

  private resolveClass(c: LuaValue) {
    const cn = resolveClassName(String(c));
    if (!cn) throw new Error(`nie ma klasy „${String(c)}”`);
    const def = getClass(cn);
    if (def.abstract || def.service) throw new Error(`klasa ${cn} nie jest do tworzenia`);
    return cn;
  }

  // ---------- funkcje dla Lua ----------
  private define() {
    const e = this.engine;
    const n = (v: LuaValue) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const s = (v: LuaValue) => String(v ?? "");
    const tree = this.tree;

    e.defineFunctions({
      __iuiClasses: () => [...UI_CLASSES],
      __ihasClass: (c) => hasClass(s(c)) && !getClass(s(c)).abstract && !getClass(s(c)).service,
      __iisa: (c, other) => {
        try {
          return isA(s(c), s(other));
        } catch {
          return false;
        }
      },
      __ipt: (c, p) => {
        try {
          const d = propDef(s(c), s(p));
          if (d) return d.type;
          return null;
        } catch {
          return null;
        }
      },
      __iservice: (name) => {
        const sv = tree.root.children.find((c) => c.name === s(name));
        return sv ? sv.id : null;
      },
      __iget: (id, prop) => {
        const i = this.find(id);
        if (!i) return null;
        const v = i.get(s(prop));
        return (v === undefined ? null : v) as LuaValue;
      },
      __iset: (id, prop, value) => {
        const i = this.need(id);
        const name = s(prop);
        if (name === "Source" && !this.o.allowSourceWrite) throw new Error("skrypt nie może zmieniać kodu innych skryptów (Source)");
        const t = this.treeOf(i);
        if (name === "Name") return this.write("Nazwa", () => t.setName(i, s(value).slice(0, 100)));
        this.write("Właściwość", () => t.setProp(i, name, value instanceof Object ? cleanJson(value) : value));
      },
      __ichildren: (id) => {
        const i = this.find(id);
        return i ? i.children.map((c) => c.id).slice(0, 20000) : [];
      },
      __idesc: (id) => {
        const i = this.find(id);
        return i ? [...this.treeOf(i).descendants(i)].map((c) => c.id).slice(0, 20000) : [];
      },
      __ifind: (id, name, rec) => {
        const i = this.find(id);
        return i ? (this.treeOf(i).findFirstChild(i, s(name), rec === true)?.id ?? null) : null;
      },
      __ifindClass: (id, cls, rec, exact) => {
        const i = this.find(id);
        if (!i) return null;
        const t = this.treeOf(i);
        if (exact === true) return i.children.find((c) => c.className === s(cls))?.id ?? null;
        return t.findFirstChildWhichIsA(i, s(cls), rec === true)?.id ?? null;
      },
      __ianc: (id, mode, arg) => {
        const i = this.find(id);
        if (!i) return null;
        for (let p = i.parent; p; p = p.parent) {
          if (p === this.tree.root || p === this.limbo.root) return null;
          if (mode === "name" ? p.name === s(arg) : mode === "class" ? p.className === s(arg) : p.isA(s(arg))) return p.id;
        }
        return null;
      },
      __idescOf: (a, b) => {
        const x = this.find(a), y = this.find(b);
        return !!x && !!y && this.treeOf(x).isDescendantOf(x, y);
      },
      __ifull: (id) => {
        const i = this.find(id);
        if (!i) return "";
        return this.treeOf(i).ancestors(i).filter((a) => a.parent).map((a) => a.name).reverse().concat(i.name).join(".");
      },
      __iattrGet: (id, name) => (this.find(id)?.attributes[s(name)] ?? null) as LuaValue,
      __iattrSet: (id, name, v) => {
        const i = this.need(id);
        if (s(name).startsWith("_")) throw new Error("nazwy danych zaczynające się od _ są zarezerwowane");
        this.write("Dana", () => this.treeOf(i).setAttr(i, s(name).slice(0, 100), v === null || v === undefined ? null : cleanJson(v)));
      },
      __iattrs: (id) => {
        const i = this.find(id);
        const out: Record<string, LuaValue> = {};
        if (i) for (const [k, v] of Object.entries(i.attributes)) if (!k.startsWith("_")) out[k] = v as LuaValue;
        return out;
      },
      __itags: (id) => {
        const t = this.find(id)?.attributes._tags;
        return Array.isArray(t) ? (t.filter((x) => typeof x === "string") as string[]) : [];
      },
      __itagSet: (id, tag, on) => {
        const i = this.need(id);
        const name = s(tag).slice(0, 60);
        if (!name) throw new Error("znacznik nie może być pusty");
        const cur = Array.isArray(i.attributes._tags) ? (i.attributes._tags as string[]).filter((x) => typeof x === "string") : [];
        const has = cur.includes(name);
        if (on === true && !has) this.write("Znacznik", () => this.treeOf(i).setAttr(i, "_tags", [...cur, name].slice(0, 50)));
        else if (on !== true && has) this.write("Znacznik", () => this.treeOf(i).setAttr(i, "_tags", cur.filter((x) => x !== name).length ? cur.filter((x) => x !== name) : null as unknown as JsonValue));
      },
      __itagged: (tag) => [...(this.tagIndex.get(s(tag)) ?? [])].filter((id) => { const i = this.tree.get(id); return !!i && inWorldScope(this.tree, i, this.place); }).slice(0, 20000),
      __iwatch: (id, event) => {
        let w = this.watch.get(s(id));
        if (!w) this.watch.set(s(id), (w = new Set()));
        w.add(s(event));
      },
      __iwatchTag: (tag) => void this.watchedTags.add(s(tag)),
      __idrain: () => {
        this.writes = 0;
        return this.queue.splice(0, this.limits.eventsPerTick) as LuaValue[];
      },
      __inew: (cls) => {
        if (this.made.size >= this.limits.maxCreated) throw new Error(`skrypty stworzyły za dużo obiektów (maks. ${this.limits.maxCreated}) - usuwaj je przez :Destroy()`);
        if (this.tree.size >= this.limits.maxTreeSize) throw new Error("w grze jest za dużo obiektów");
        const cn = this.resolveClass(cls);
        const inst = this.write("Nowy obiekt", () => this.limbo.create(cn, this.holderFor(cn)));
        this.made.add(inst.id);
        return inst.id;
      },
      __iclone: (id) => {
        const i = this.need(id);
        if (i.parent === null || i.parent === this.tree.root || getClass(i.className).service) throw new Error("tego obiektu nie da się skopiować");
        const node = this.treeOf(i).freshNode(this.treeOf(i).toNode(i));
        const cnt = this.count(node);
        if (this.made.size + cnt > this.limits.maxCreated) throw new Error(`skrypty stworzyły za dużo obiektów (maks. ${this.limits.maxCreated})`);
        const copy = this.write("Kopia", () => this.limbo.importNode(node, this.holderFor(node.c)));
        const mark = (x: Instance) => {
          this.made.add(x.id);
          x.children.forEach(mark);
        };
        mark(copy);
        return copy.id;
      },
      __idestroy: (id) => {
        const i = this.find(id);
        if (!i) return;
        if (i === this.tree.root || getClass(i.className).service) throw new Error("usług nie da się usunąć");
        const forget = (x: Instance) => {
          this.made.delete(x.id);
          x.children.forEach(forget);
        };
        forget(i);
        const t = this.treeOf(i);
        this.write("Usuń", () => t.destroy(i));
        if (t === this.limbo) this.push(["gone", i.id]);
      },
      __iclear: (id) => {
        const i = this.find(id);
        if (!i) return;
        const t = this.treeOf(i);
        this.write("Usuń dzieci", () => {
          for (const c of [...i.children]) t.destroy(c);
        });
      },
      __isetParent: (id, pid) => {
        const i = this.need(id);
        if (getClass(i.className).service) throw new Error("usługi nie da się przenieść");
        const wasMain = this.inMain(i);
        if (pid === null || pid === undefined) {
          if (wasMain) this.moveToLimbo(i);
          return;
        }
        const target = this.need(pid);
        const targetMain = this.inMain(target);
        if (!canParent(target.className, i.className)) throw new Error(`${i.className} nie może być w obiekcie ${target.className}`);
        if (target === i || this.treeOf(target).isDescendantOf(target, i)) throw new Error("obiekt nie może być w sobie samym");
        if (wasMain && targetMain) return void this.write("Przenieś", () => this.tree.setParent(i, target));
        if (!wasMain && !targetMain) return void this.write("Przenieś", () => this.limbo.setParent(i, target));
        if (!wasMain && targetMain) {
          const node = this.limbo.toNode(i);
          if (this.tree.size + this.count(node) > this.limits.maxTreeSize) throw new Error("w grze jest za dużo obiektów");
          this.write("Wstaw", () => {
            this.limbo.destroy(i);
            this.tree.importNode(node, target);
          });
          return;
        }
        this.moveToLimbo(i);
        this.write("Przenieś", () => this.limbo.setParent(this.limbo.get(i.id)!, target));
      },
      __ibounds: (id) => {
        const i = this.find(id);
        if (!i || !this.inMain(i)) return [];
        const b = this.query.bounds(i);
        return b ? [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, b[3] - b[0], b[4] - b[1], b[5] - b[2]] : [];
      },
      __ishift: (id, dx, dy, dz) => {
        const i = this.find(id);
        if (!i) return;
        const t = this.treeOf(i);
        this.write("Przesuń", () => {
          const move = (x: Instance) => {
            if (x.isA("BasePart") && !(x.parent && x.parent.isA("UnionOperation"))) {
              const p = x.vec3("Position");
              t.setProp(x, "Position", [p[0] + n(dx), p[1] + n(dy), p[2] + n(dz)]);
            }
            x.children.forEach(move);
          };
          move(i);
        });
      },
      // obrót modelu wokół jego środka o kąty (stopnie, jak CFrame.Angles) i przeniesienie środka do (px, py, pz)
      __ipivot: (id, px, py, pz, rx, ry, rz) => {
        const i = this.find(id);
        if (!i || !this.inMain(i)) return;
        const b = this.query.bounds(i);
        if (!b) return;
        const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
        const R = rotationMatrix(n(rx), n(ry), n(rz));
        const t = this.treeOf(i);
        this.write("Obróć model", () => {
          const move = (x: Instance) => {
            if (x.isA("BasePart") && !(x.parent && x.parent.isA("UnionOperation"))) {
              const p = x.vec3("Position");
              const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
              const q = [0, 1, 2].map((r) => R[r * 3] * d[0] + R[r * 3 + 1] * d[1] + R[r * 3 + 2] * d[2]);
              const rot = x.vec3("Rotation");
              const M = mulMat(R, rotationMatrix(rot[0], rot[1], rot[2]));
              t.setProp(x, "Position", [n(px) + q[0], n(py) + q[1], n(pz) + q[2]]);
              t.setProp(x, "Rotation", eulerOf(M));
            }
            x.children.forEach(move);
          };
          move(i);
        });
      },
      __imoduleKey: (name) => {
        const nm = s(name);
        if (this.o.legacyModuleSource?.(nm) !== undefined) return null;
        const named = this.tree.findAll((x) => x.isA("LuaSourceContainer") && x.name === nm);
        const hit = named.find((x) => x.className === "ModuleScript") ?? named[0];
        return hit ? "~" + hit.id : null;
      },
      __iexpand: (ids) => [...this.expand(ids)],
      __iray: (ox, oy, oz, dx, dy, dz, ignore, only, respect) => {
        const r = this.query.raycast([n(ox), n(oy), n(oz)], [n(dx), n(dy), n(dz)], this.expand(ignore), only === true, respect === true);
        return r ? [r.id, false, r.dist, r.x, r.y, r.z, r.nx, r.ny, r.nz] : null;
      },
      __ibox: (cx, cy, cz, rx, ry, rz, sx, sy, sz, ignore, only, respect) =>
        this.query.overlapBox([n(cx), n(cy), n(cz)], [n(rx), n(ry), n(rz)], [Math.abs(n(sx)), Math.abs(n(sy)), Math.abs(n(sz))], this.expand(ignore), only === true, respect === true),
      __iradius: (cx, cy, cz, r, ignore, only, respect) => this.query.overlapRadius([n(cx), n(cy), n(cz)], Math.abs(n(r)), this.expand(ignore), only === true, respect === true),
      __itouching: (id) => this.query.touching(s(id)),
      __ipath: (ax, ay, az, bx, by, bz) => this.query.path([n(ax), n(ay), n(az)], [n(bx), n(by), n(bz)]) as LuaValue,
    });
    // __iinfo zwraca kilka wartości: klasa, nazwa, id rodzica
    e.defineMulti("__iinfo", (id) => {
      const i = this.find(id);
      if (!i) return [null];
      const p = i.parent;
      // w ukrytym drzewie rodzic to tylko "półka" (usługa albo pomocniczy klocek) - skrypt widzi obiekt jako bez rodzica
      const shelf = !p || (this.limbo.get(i.id) === i && (p === this.limbo.root || p.parent === this.limbo.root || p.attributes._holder === true));
      return [i.className, i.name, shelf ? null : p.id];
    });
    e.defineModuleLoader((name) => this.moduleSource(name));
  }

  /** wyjmuje obiekt z gry do ukrytego drzewa (Parent = nil) */
  private moveToLimbo(i: Instance) {
    const node = this.tree.toNode(i);
    this.transfer = true;
    try {
      this.write("Wyjmij", () => {
        this.tree.destroy(i);
        this.limbo.importNode(node, this.holderFor(node.c));
      });
    } finally {
      this.transfer = false;
    }
  }

  /** źródło modułu dla require: "~id" = ModuleScript z drzewa, inaczej stary moduł po nazwie, a potem ModuleScript po nazwie */
  moduleSource(name: string): string | undefined {
    let inst: Instance | undefined;
    if (name.startsWith("~")) inst = this.find(name.slice(1));
    else {
      const legacy = this.o.legacyModuleSource?.(name);
      if (legacy !== undefined) return legacy;
      // moduły ze starych gier to wyłączone zwykłe skrypty - też da się je wczytać po nazwie
      const named = this.tree.findAll((x) => x.isA("LuaSourceContainer") && x.name === name);
      inst = named.find((x) => x.className === "ModuleScript") ?? named[0];
    }
    if (!inst || !inst.isA("LuaSourceContainer")) return undefined;
    return scriptPrefix(inst.id) + inst.str("Source");
  }
}

const mulMat = (a: number[], b: number[]) => {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o;
};
/** odwrotność rotationMatrix (M = Ry * Rx * Rz): kąty w stopniach */
function eulerOf(m: number[]): [number, number, number] {
  const deg = 180 / Math.PI;
  const sa = Math.max(-1, Math.min(1, -m[5]));
  const rx = Math.asin(sa);
  if (Math.abs(sa) > 0.9999) return [rx * deg, Math.atan2(-m[6], m[0]) * deg, 0];
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return [round(rx * deg), round(Math.atan2(m[2], m[8]) * deg), round(Math.atan2(m[3], m[4]) * deg)];
}

/** początek skryptu: `script` wskazuje obiekt skryptu (w tej samej linii - numery linii w błędach się zgadzają) */
export const scriptPrefix = (id: string) => `local script = __iScript(${JSON.stringify(id)}) `;

/** zamienia błąd z drzewa na tekst po polsku (do komunikatów) */
export const instErrorText = (e: unknown) => (e instanceof InstError ? e.message : e instanceof Error ? e.message : String(e));

/** Instaluje API obiektów w silniku Lua (po installObjects). Zwraca runtime: touched / clicked / dispose. */
export function installInstanceApi(engine: LuaEngine, o: InstRuntimeOptions): InstRuntime {
  return new InstRuntime(engine, o);
}
