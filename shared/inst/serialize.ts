// Zapis drzewa obiektów (format "predator-tree") z numerem wersji i migracjami kolejnych wersji.
// Zasady zgodności (docs/studio3d-v2.md, rozdział 5): nowe właściwości dostają wartość domyślną, więc stare zapisy
// się wczytują bez zmian; zmianę nazwy właściwości / klasy opisuje się przez `aliases`, nie przez podnoszenie wersji.
// Wersję podnosi się tylko przy zmianie układu pliku i dopisuje wtedy krok w MIGRATIONS.
import { InstanceTree, type NodeJSON } from "./instance.ts";
import type { JsonValue } from "./value.ts";

export const TREE_FORMAT = "predator-tree";
export const TREE_VERSION = 1;
export const MAX_TREE_NODES = 2_000_000;

export interface TreeFile {
  format: typeof TREE_FORMAT;
  version: number;
  /** usługi (dzieci DataModel) razem z poddrzewami */
  nodes: NodeJSON[];
  /** właściwości i atrybuty samego DataModel (np. Genre) - pole opcjonalne, więc bez zmiany wersji */
  root?: { p?: Record<string, JsonValue>; a?: Record<string, JsonValue> };
}

/** kroki migracji: klucz = wersja, z której przechodzi do następnej */
const MIGRATIONS: Record<number, (f: TreeFile) => TreeFile> = {};

export function serializeTree(tree: InstanceTree): TreeFile {
  const rp = tree.root.ownProps();
  const ra = { ...tree.root.attributes };
  return {
    format: TREE_FORMAT,
    version: TREE_VERSION,
    nodes: tree.root.children.map((s) => tree.toNode(s)),
    ...(Object.keys(rp).length || Object.keys(ra).length ? { root: { ...(Object.keys(rp).length ? { p: rp } : {}), ...(Object.keys(ra).length ? { a: ra } : {}) } } : {}),
  };
}

const countNodes = (nodes: NodeJSON[]): number => nodes.reduce((n, x) => n + 1 + countNodes(x.k ?? []), 0);

/** Czyta zapis. Rzuca Error z polskim opisem, gdy to nie jest zapis drzewa albo pochodzi z nowszej wersji. */
export function loadTree(raw: unknown): InstanceTree {
  let f = raw as TreeFile;
  if (!f || typeof f !== "object" || f.format !== TREE_FORMAT || !Array.isArray(f.nodes)) throw new Error("To nie jest zapis drzewa obiektów");
  if (typeof f.version !== "number" || f.version > TREE_VERSION) throw new Error("Ten zapis jest z nowszej wersji Studia - zaktualizuj grę");
  while (f.version < TREE_VERSION) {
    const step = MIGRATIONS[f.version];
    if (!step) throw new Error(`Brak migracji zapisu z wersji ${f.version}`);
    f = { ...step(f), version: f.version + 1 };
  }
  if (countNodes(f.nodes) > MAX_TREE_NODES) throw new Error("Za dużo obiektów w grze");
  const tree = new InstanceTree();
  tree.batch("Wczytaj", () => {
    for (const [k, v] of Object.entries(f.root?.p ?? {})) {
      try {
        tree.setProp(tree.root, k, v);
      } catch {
        tree.warnings.push(`DataModel.${k}: zła wartość`);
      }
    }
    for (const [k, v] of Object.entries(f.root?.a ?? {})) tree.setAttr(tree.root, k, v);
    for (const n of f.nodes) {
      const svc = tree.get(n.id);
      if (!svc || svc.parent !== tree.root || svc.className !== n.c) {
        tree.warnings.push(`nieznana usługa „${n.c}”`);
        continue;
      }
      for (const [k, v] of Object.entries(n.p ?? {})) {
        try {
          tree.setProp(svc, k, v);
        } catch {
          tree.warnings.push(`${n.c}.${k}: zła wartość`);
        }
      }
      for (const [k, v] of Object.entries(n.a ?? {})) tree.setAttr(svc, k, v);
      for (const c of n.k ?? []) tree.importNode(c, svc);
    }
  }, "load");
  return tree;
}

/** Sprawdza zapis z niezaufanego źródła (serwer): wczytuje i zapisuje ponownie, więc zostaje tylko to, co poprawne. */
export function sanitizeTreeFile(raw: unknown): TreeFile | undefined {
  try {
    return serializeTree(loadTree(raw));
  } catch {
    return undefined;
  }
}

export const treeToJson = (tree: InstanceTree) => JSON.stringify(serializeTree(tree));
export const treeFromJson = (text: string) => loadTree(JSON.parse(text));
