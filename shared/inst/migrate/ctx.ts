// Wspólne narzędzia migracji WorldData <-> drzewo obiektów.
import type { JsonValue } from "../value.ts";
import type { Instance, InstanceTree, NodeJSON } from "../instance.ts";
import type { WorldData } from "../../types.ts";
import { classProps, resolveClassName } from "../schema.ts";

/** Buduje zapis obiektu; pomija właściwości undefined */
export function mk(c: string, id: string, p: Record<string, unknown> = {}, k: NodeJSON[] = [], a?: Record<string, JsonValue>): NodeJSON {
  const props: Record<string, JsonValue> = {};
  for (const [key, v] of Object.entries(p)) if (v !== undefined) props[key] = v as JsonValue;
  const n: NodeJSON = { id, c };
  if (Object.keys(props).length) n.p = props;
  if (a && Object.keys(a).length) n.a = a;
  if (k.length) n.k = k;
  return n;
}

/** JSON bez undefined i funkcji (kopia) */
export const plain = <T>(v: T): JsonValue => JSON.parse(JSON.stringify(v ?? null)) as JsonValue;

export interface ToTree {
  world: WorldData;
  /** usługi jako "wirtualne" obiekty: moduły dopisują im dzieci i właściwości */
  svc: (name: string) => NodeJSON;
  /** kontener miejsca: Place (id miejsca) albo Workspace dla głównej mapy */
  place: (placeId: string | undefined) => NodeJSON;
  /** rezerwuje id obiektu: stare id zostaje, a przy kolizji dostaje końcówkę ~n i atrybut _oid */
  claim: (oldId: string) => { id: string; attrs?: Record<string, JsonValue> };
  /** węzły klocków po starym id i po nazwie (do GUI w świecie i skryptów przypiętych do klocka) */
  partNodes: Map<string, NodeJSON>;
  partsByName: Map<string, { node: NodeJSON; place: string | undefined }[]>;
  /** w którym miejscu (id) jest klocek (undefined = główne) */
  partPlace: Map<string, string | undefined>;
  root: NodeJSON;
  warn: (text: string) => void;
}

export interface FromTree {
  tree: InstanceTree;
  out: WorldData;
  warn: (text: string) => void;
}

/** oryginalne id (przed ewentualną zmianą przy kolizji) */
export const oid = (i: Instance) => (typeof i.attributes._oid === "string" ? i.attributes._oid : i.id);

/** czy obiekt jest wewnątrz danej klasy (po przodkach, z IsA) */
export function ancestorOf(tree: InstanceTree, i: Instance, cls: string): Instance | undefined {
  return tree.ancestors(i).find((a) => a.isA(cls));
}

export function hasProp(className: string, name: string) {
  const c = resolveClassName(className);
  return !!c && classProps(c).some((p) => p.name === name);
}

/** atrybut "_order": miejsce na starej liście (skrypty i GUI działają w tej kolejności); atrybuty zaczynające się od "_" są techniczne i panele ich nie pokazują */
export const withOrder = (attrs: Record<string, JsonValue> | undefined, index: number): Record<string, JsonValue> => ({ ...(attrs ?? {}), _order: index });
export const byOrder = (a: Instance, b: Instance) => {
  const x = typeof a.attributes._order === "number" ? a.attributes._order : Infinity;
  const y = typeof b.attributes._order === "number" ? b.attributes._order : Infinity;
  return x === y ? 0 : x < y ? -1 : 1;
};
