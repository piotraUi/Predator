// Narzędzia asystenta AI i MCP nad drzewem obiektów Studia 3D v2 (docs/studio3d-v2.md, rozdział 11).
// Wszystko idzie WYŁĄCZNIE przez InstanceTree: walidacja schematu, jeden krok cofania na wywołanie, błędy po polsku wracają do modelu.
// Bez DOM - działa też w testach. Elementy zależne od Studia (Toolbox, zrzut ekranu, test gry) dostarcza host.
import { InstanceTree, InstError, invertChange, type ChangeEvent, type Instance } from "./instance.ts";
import { allClasses, canParent, classProps, getClass, insertableUnder, isA, resolveClassName } from "./schema.ts";
import type { JsonValue } from "./value.ts";

export class TreeToolError extends Error {}

export interface TreeToolHost {
  tree: InstanceTree;
  /** id zaznaczonych obiektów */
  selection(): string[];
  select?(ids: string[]): void;
  focus?(ids: string[]): void;
  toolbox?: { list(search?: string): { id: string; name: string; category?: string }[]; insert(id: string, at?: [number, number, number]): string[] };
  /** zrzut widoku jako data URL */
  screenshot?(): Promise<string>;
  /** test gry bez grafiki: gracze, akcje, czas */
  runTest?(args: Record<string, unknown>): unknown;
  /** wynik czytany z okna Wyjście */
  output?(limit: number): { level: string; text: string }[];
}

type Args = Record<string, unknown>;
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const list = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const r2 = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(r2) : v);

/** nazwy narzędzi, które tylko czytają (bez kroku cofania) */
export const TREE_READ_ONLY = new Set(["get_overview", "get_tree", "find_instances", "get_properties", "list_classes", "describe_class", "read_script", "list_toolbox", "screenshot", "get_output", "run_test", "read_skill", "select", "lua_api_reference"]);

/** Instancja po id, ścieżce („Workspace/Dom/Drzwi”) albo (gdy jedyna) po nazwie */
export function resolveRef(tree: InstanceTree, ref: unknown, what = "obiekt"): Instance {
  if (typeof ref !== "string" || !ref) throw new TreeToolError(`brak: ${what} (podaj id albo ścieżkę, np. Workspace/Dom)`);
  const byId = tree.get(ref);
  if (byId) return byId;
  const byPath = tree.findByPath(ref.replace(/^game\//, "").replace(/\./g, "/"));
  if (byPath) return byPath;
  const byName = tree.findAll((i) => i.name === ref);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) throw new TreeToolError(`„${ref}” to ${byName.length} obiektów - podaj id: ${byName.slice(0, 5).map((i) => `${i.id} (${tree.pathOf(i)})`).join(", ")}`);
  throw new TreeToolError(`nie ma obiektu „${ref}” (użyj find_instances albo get_tree)`);
}

const brief = (tree: InstanceTree, i: Instance) => ({ id: i.id, name: i.name, class: i.className, path: tree.pathOf(i) });

function nodeView(tree: InstanceTree, i: Instance, depth: number, budget: { n: number }): unknown {
  budget.n--;
  const o: Record<string, unknown> = { id: i.id, name: i.name, class: i.className };
  if (i.children.length) {
    if (depth <= 0 || budget.n <= 0) o.children = `(${i.children.length} dzieci)`;
    else {
      const kids: unknown[] = [];
      for (const c of i.children) {
        if (budget.n <= 0) {
          kids.push(`… i ${i.children.length - kids.length} więcej`);
          break;
        }
        kids.push(nodeView(tree, c, depth - 1, budget));
      }
      o.children = kids;
    }
  }
  return o;
}

function propHint(cls: string): string {
  return `Właściwości klasy ${cls}: ${classProps(cls).filter((p) => !p.hidden).map((p) => p.name).join(", ")}`;
}

/** jedna operacja cofania; gdy coś w środku rzuci błąd, wszystkie zmiany tego wywołania są wycofywane (model dostaje błąd i próbuje od nowa na czystym drzewie) */
function atomic<T>(tree: InstanceTree, label: string, fn: () => T): T {
  const done: ChangeEvent[] = [];
  const off = tree.on((ev) => done.push(ev));
  try {
    return tree.batch(label, () => {
      try {
        return fn();
      } catch (e) {
        off();
        for (const c of done.reverse()) {
          try {
            tree.applyChange(invertChange(c), "local");
          } catch {
            /* zmiana już nieaktualna */
          }
        }
        throw e;
      }
    });
  } finally {
    off();
  }
}

function wrap<T>(cls: string | undefined, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof InstError) throw new TreeToolError(e.message + (cls && /właściwo|nie ma|nieznan/i.test(e.message) ? ". " + propHint(cls) : ""));
    throw e;
  }
}

function describeClass(name: string) {
  const cn = resolveClassName(name);
  if (!cn) throw new TreeToolError(`nie ma klasy „${name}” (list_classes pokaże dostępne)`);
  const c = getClass(cn);
  return {
    class: cn,
    label: c.label,
    description: c.description,
    category: c.category,
    canBeChildOf: allClasses().filter((p) => !p.abstract && canParent(p.name, cn) && !p.leaf).map((p) => p.name).slice(0, 40),
    properties: classProps(cn)
      .filter((p) => !p.hidden)
      .map((p) => ({ name: p.name, type: p.type, default: r2(p.default), ...(p.options ? { options: p.options } : {}), ...(p.min !== undefined ? { min: p.min } : {}), ...(p.max !== undefined ? { max: p.max } : {}), ...(p.readonly ? { readonly: true } : {}), ...(p.description ? { description: p.description } : {}) })),
  };
}

function createOne(tree: InstanceTree, a: Args, keys: Map<string, Instance>): Instance {
  const cn = resolveClassName(str(a.class));
  if (!cn) throw new TreeToolError(`nie ma klasy „${str(a.class)}” (list_classes)`);
  const pRef = str(a.parent);
  const parent = pRef.startsWith("$") && keys.has(pRef.slice(1)) ? keys.get(pRef.slice(1))! : resolveRef(tree, a.parent ?? "Workspace", "parent");
  const props = { ...(a.props && typeof a.props === "object" && !Array.isArray(a.props) ? (a.props as Args) : {}) };
  if (typeof a.name === "string" && a.name) props.Name = a.name;
  const inst = wrap(cn, () => tree.create(cn, parent, { props, index: num(a.index) }));
  if (a.attributes && typeof a.attributes === "object") for (const [k, v] of Object.entries(a.attributes as Args)) tree.setAttr(inst, k, v as JsonValue);
  if (typeof a.key === "string") keys.set(a.key, inst);
  return inst;
}

/** Wykonuje narzędzie. Zwraca wynik do przekazania modelowi (JSON). Błędy użytkowe: TreeToolError (po polsku). */
export async function runTreeTool(host: TreeToolHost, name: string, a: Args = {}): Promise<unknown> {
  const tree = host.tree;
  switch (name) {
    case "get_overview": {
      const counts: Record<string, number> = {};
      for (const i of tree.descendants()) counts[i.className] = (counts[i.className] ?? 0) + 1;
      const top = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 25);
      return {
        objects: tree.size,
        services: tree.root.children.map((s) => ({ name: s.name, children: s.children.length })),
        classes: Object.fromEntries(top),
        selection: host.selection().map((id) => tree.get(id)).filter((i): i is Instance => !!i).slice(0, 20).map((i) => brief(tree, i)),
        workspace: { gravity: tree.service("Workspace").get("Gravity") },
        warnings: tree.warnings.slice(0, 5),
        hint: "Use get_tree to see the structure, find_instances to search, describe_class before using an unfamiliar class.",
      };
    }
    case "get_tree": {
      const root = a.id ? resolveRef(tree, a.id) : tree.root;
      return nodeView(tree, root, Math.max(0, Math.min(8, num(a.depth) ?? 2)), { n: Math.max(10, Math.min(600, num(a.max) ?? 200)) });
    }
    case "find_instances": {
      const within = a.within ? resolveRef(tree, a.within, "within") : tree.root;
      const cls = str(a.class) ? resolveClassName(str(a.class)) : undefined;
      if (str(a.class) && !cls) throw new TreeToolError(`nie ma klasy „${str(a.class)}”`);
      const nm = str(a.name).toLowerCase();
      const path = str(a.path).toLowerCase();
      const limit = Math.max(1, Math.min(300, num(a.limit) ?? 80));
      const sel = a.selected === true ? new Set(host.selection()) : null;
      const out: ReturnType<typeof brief>[] = [];
      let total = 0;
      for (const i of tree.descendants(within)) {
        if (cls && !i.isA(cls)) continue;
        if (nm && !i.name.toLowerCase().includes(nm)) continue;
        if (path && !tree.pathOf(i).toLowerCase().includes(path)) continue;
        if (sel && !sel.has(i.id)) continue;
        if (a.near && typeof a.near === "object") {
          const n = a.near as Args;
          const p = i.isA("BasePart") ? i.vec3("Position") : null;
          if (!p || Math.hypot(p[0] - (num(n.x) ?? 0), p[1] - (num(n.y) ?? 0), p[2] - (num(n.z) ?? 0)) > (num(n.radius) ?? 20)) continue;
        }
        total++;
        if (out.length < limit) out.push(brief(tree, i));
      }
      return { total, shown: out.length, instances: out };
    }
    case "get_properties": {
      const i = resolveRef(tree, a.id);
      const want = Array.isArray(a.props) ? new Set(a.props.map(String)) : null;
      const props: Record<string, unknown> = {};
      for (const p of classProps(i.className)) {
        if (p.hidden || (want && !want.has(p.name))) continue;
        const v = i.get(p.name);
        props[p.name] = typeof v === "string" && v.length > 400 ? v.slice(0, 400) + `… (${v.length} znaków)` : r2(v);
      }
      return { ...brief(tree, i), props, attributes: Object.fromEntries(Object.entries(i.attributes).filter(([k]) => !k.startsWith("_"))), children: i.children.length, childNames: i.children.slice(0, 20).map((c) => `${c.name} (${c.className})`) };
    }
    case "list_classes": {
      const q = str(a.search).toLowerCase();
      const cat = str(a.category).toLowerCase();
      const under = a.parent ? resolveRef(tree, a.parent, "parent") : null;
      const src = under ? insertableUnder(under.className) : allClasses().filter((c) => !c.abstract && !c.service);
      return src
        .filter((c) => (!q || c.name.toLowerCase().includes(q) || c.label.toLowerCase().includes(q)) && (!cat || c.category.toLowerCase() === cat))
        .map((c) => ({ class: c.name, label: c.label, category: c.category, ...(c.description ? { description: c.description } : {}) }));
    }
    case "describe_class":
      return describeClass(str(a.class));
    case "create_instance": {
      return atomic(tree, "Asystent: dodaj", () => {
        const i = createOne(tree, a, new Map());
        return { created: brief(tree, i) };
      });
    }
    case "create_instances": {
      const items = list<Args>(a.items).slice(0, 500);
      if (!items.length) throw new TreeToolError("items jest puste");
      return atomic(tree, `Asystent: dodaj ${items.length}`, () => {
        const keys = new Map<string, Instance>();
        const out = items.map((it, n) => {
          try {
            return createOne(tree, it, keys);
          } catch (e) {
            throw new TreeToolError(`items[${n}] (${str(it.class)} ${str(it.name)}): ${(e as Error).message}. Wszystkie zmiany z tej paczki zostały cofnięte.`);
          }
        });
        return { created: out.length, ids: out.slice(0, 100).map((i) => ({ id: i.id, name: i.name })) };
      });
    }
    case "set_properties": {
      const ids = a.ids ? list<string>(a.ids) : [a.id];
      const props = a.props && typeof a.props === "object" && !Array.isArray(a.props) ? (a.props as Args) : null;
      if (!props || !Object.keys(props).length) throw new TreeToolError("props jest puste");
      return atomic(tree, "Asystent: zmień właściwości", () => {
        for (const id of ids.slice(0, 500)) {
          const i = resolveRef(tree, id);
          wrap(i.className, () => {
            for (const [k, v] of Object.entries(props)) tree.setProp(i, k, v);
          });
        }
        return { ok: true, changed: ids.length };
      });
    }
    case "set_attributes": {
      const i = resolveRef(tree, a.id);
      const at = a.attributes && typeof a.attributes === "object" ? (a.attributes as Args) : {};
      return atomic(tree, "Asystent: atrybuty", () => {
        for (const [k, v] of Object.entries(at)) wrap(undefined, () => tree.setAttr(i, k, v as JsonValue));
        return { ok: true };
      });
    }
    case "move_instance": {
      const ids = a.ids ? list<string>(a.ids) : [a.id];
      const parent = resolveRef(tree, a.parent, "parent");
      return atomic(tree, "Asystent: przenieś", () => {
        for (const id of ids) wrap(undefined, () => tree.setParent(resolveRef(tree, id), parent, num(a.index)));
        return { ok: true, moved: ids.length, parent: parent.name };
      });
    }
    case "clone_instance": {
      const src = resolveRef(tree, a.id);
      const count = Math.max(1, Math.min(100, num(a.count) ?? 1));
      const off = Array.isArray(a.offset) && a.offset.length === 3 ? (a.offset as number[]) : null;
      const parent = a.parent ? resolveRef(tree, a.parent, "parent") : undefined;
      return atomic(tree, "Asystent: kopiuj", () => {
        const out: Instance[] = [];
        for (let k = 1; k <= count; k++) {
          const c = wrap(src.className, () => tree.clone(src, parent));
          if (off && c.isA("BasePart")) {
            const p = src.vec3("Position");
            tree.setProp(c, "Position", [p[0] + off[0] * k, p[1] + off[1] * k, p[2] + off[2] * k]);
          }
          out.push(c);
        }
        return { created: out.map((c) => ({ id: c.id, name: c.name })) };
      });
    }
    case "destroy_instance": {
      const ids = a.ids ? list<string>(a.ids) : [a.id];
      return atomic(tree, "Asystent: usuń", () => {
        let n = 0;
        for (const id of ids) {
          const i = resolveRef(tree, id);
          wrap(undefined, () => tree.destroy(i));
          n++;
        }
        return { ok: true, destroyed: n };
      });
    }
    case "read_script": {
      const i = resolveRef(tree, a.id, "skrypt");
      if (!i.isA("LuaSourceContainer") && !["Script", "LocalScript", "ModuleScript"].includes(i.className)) throw new TreeToolError(`${i.className} nie jest skryptem`);
      const src = i.str("Source");
      const lines = src.split("\n");
      return { ...brief(tree, i), enabled: i.bool("Enabled", true), lines: lines.length, source: lines.slice(Math.max(0, (num(a.from) ?? 1) - 1), num(a.to) ?? lines.length).map((l, n) => `${(num(a.from) ?? 1) + n}| ${l}`).join("\n") };
    }
    case "write_script": {
      let i: Instance;
      return atomic(tree, "Asystent: skrypt", () => {
        if (a.id) i = resolveRef(tree, a.id, "skrypt");
        else {
          const cn = resolveClassName(str(a.class, "Script"));
          if (!cn || !["Script", "LocalScript", "ModuleScript"].includes(cn)) throw new TreeToolError("class: Script, LocalScript albo ModuleScript");
          i = createOne(tree, { class: cn, parent: a.parent ?? "ServerScriptService", name: str(a.name, cn) }, new Map());
        }
        wrap(i.className, () => tree.setProp(i, "Source", str(a.source)));
        return { ok: true, id: i.id, name: i.name, lines: str(a.source).split("\n").length };
      });
    }
    case "list_toolbox": {
      if (!host.toolbox) throw new TreeToolError("Toolbox nie jest jeszcze dostępny");
      return host.toolbox.list(str(a.search)).slice(0, 120);
    }
    case "insert_toolbox": {
      if (!host.toolbox) throw new TreeToolError("Toolbox nie jest jeszcze dostępny");
      const at = Array.isArray(a.at) && a.at.length === 3 ? (a.at as [number, number, number]) : undefined;
      return atomic(tree, "Asystent: Toolbox", () => ({ inserted: host.toolbox!.insert(str(a.id), at).map((id) => tree.get(id)).filter((i): i is Instance => !!i).map((i) => brief(tree, i)) }));
    }
    case "select": {
      const ids = list<string>(a.ids).map((x) => resolveRef(tree, x).id);
      host.select?.(ids);
      if (a.focus === true) host.focus?.(ids);
      return { ok: true, selected: ids.length };
    }
    case "screenshot": {
      if (!host.screenshot) throw new TreeToolError("Zrzut ekranu jest niedostępny (widok 3D się nie załadował)");
      return { image: await host.screenshot() };
    }
    case "run_test": {
      if (!host.runTest) throw new TreeToolError("Test gry jest niedostępny");
      return host.runTest(a);
    }
    case "get_output":
      return host.output ? host.output(Math.min(100, num(a.limit) ?? 40)) : [];
    default:
      throw new TreeToolError(`nieznane narzędzie „${name}”`);
  }
}

export { isA };
