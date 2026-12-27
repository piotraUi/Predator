// Migracja w obie strony: stary WorldData (gry 3D .pgame, serwer) <-> drzewo obiektów Studia 3D v2.
// worldToTree buduje zapis drzewa (TreeFile) i wczytuje go loadTree - te same zasady co wczytanie z pliku.
// treeToWorld daje WorldData przepuszczone przez sanitizeWorld, więc serwer i gra dostają dokładnie to, co znają.
// Zasady (docs/studio3d-v2.md, rozdział 5):
//  - id klocków, skryptów, GUI, narzędzi itd. zostają id obiektów (przy kolizji id dostaje końcówkę ~n i atrybut _oid);
//  - to, czego stary format nie umie (nowe klasy, zagnieżdżone Modele, ModuleScript), nie trafia do WorldData -
//    taką treść zachowuje pole WorldData.studio3 (pełny zapis drzewa) - patrz needsTreeExtension.
import type { WorldData } from "../types.ts";
import { sanitizeWorld } from "../world.ts";
import { InstanceTree, type NodeJSON } from "./instance.ts";
import { loadTree, serializeTree, TREE_FORMAT, TREE_VERSION } from "./serialize.ts";
import type { JsonValue } from "./value.ts";
import { dataFromTree, dataToTree } from "./migrate/data.ts";
import { guiFromTree, guiToTree } from "./migrate/gui.ts";
import { partsFromTree, partsToTree } from "./migrate/parts.ts";
import { scriptsFromTree, scriptsToTree } from "./migrate/scripts.ts";
import { worldFromTree, worldToTree as worldSettingsToTree } from "./migrate/world.ts";
import type { ToTree } from "./migrate/ctx.ts";

/** czy ten świat da się otworzyć w Studiu 3D (gry 2D, HTML i Waternelo mają własne edytory) */
export const canMigrate = (w: WorldData) => w.mode === undefined || w.mode === "3d";

const SERVICES = ["Workspace", "Players", "Lighting", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "SoundService", "Teams", "Places", "BadgeService", "MarketplaceService"];

export interface Migrated {
  tree: InstanceTree;
  warnings: string[];
}

/** WorldData -> drzewo. Zwraca drzewo (ostrzeżenia w tree.warnings). */
export function worldToTree(input: WorldData): InstanceTree {
  // stare pola (np. music) i dane z niezaufanych źródeł najpierw przechodzą przez sanitizeWorld - tak samo jak na serwerze
  const world = sanitizeWorld(input);
  const used = new Set<string>(["game", ...SERVICES]);
  const svcs = new Map<string, NodeJSON>(SERVICES.map((s) => [s, { id: s, c: s }]));
  const placeNodes = new Map<string, NodeJSON>();
  const warnings: string[] = [];
  const c: ToTree = {
    world,
    root: { id: "game", c: "DataModel" },
    svc: (name) => svcs.get(name)!,
    place: (placeId) => {
      if (!placeId) return svcs.get("Workspace")!;
      let n = placeNodes.get(placeId);
      if (!n) {
        // miejsce wskazane przez klocek / skrypt, którego nie ma na liście miejsc - pozostaje w głównej mapie
        n = (svcs.get("Places")!.k ?? []).find((x) => x.id === placeId || x.a?._oid === placeId);
        if (n) placeNodes.set(placeId, n);
      }
      return n ?? svcs.get("Workspace")!;
    },
    claim: (oldId) => {
      if (!used.has(oldId)) {
        used.add(oldId);
        return { id: oldId };
      }
      let i = 2;
      while (used.has(`${oldId}~${i}`)) i++;
      used.add(`${oldId}~${i}`);
      return { id: `${oldId}~${i}`, attrs: { _oid: oldId } };
    },
    partNodes: new Map(),
    partsByName: new Map(),
    partPlace: new Map(),
    warn: (t) => warnings.push(t),
  };
  // kolejność ma znaczenie: miejsca (kontenery), dane, klocki, GUI w świecie i skrypty przypięte do klocków
  worldSettingsToTree(c);
  // miejsca muszą istnieć, zanim klocki do nich trafią (c.place szuka w Places)
  dataToTree(c);
  partsToTree(c);
  guiToTree(c);
  scriptsToTree(c);
  const nodes: NodeJSON[] = SERVICES.map((s) => svcs.get(s)!);
  const tree = loadTree({ format: TREE_FORMAT, version: TREE_VERSION, nodes });
  if (c.root.p) for (const [k, v] of Object.entries(c.root.p)) tree.setProp(tree.root, k, v);
  tree.warnings.unshift(...warnings);
  return tree;
}

/** drzewo -> WorldData (przepuszczone przez sanitizeWorld) */
export function treeToWorld(tree: InstanceTree, opts: { sanitize?: boolean; warn?: (t: string) => void } = {}): WorldData {
  const out = { parts: [], scripts: [], tools: [], characters: [], animations: [], skyColor: "#8ec8ff", gravity: 196.2, pvp: true } as WorldData;
  const c = { tree, out, warn: opts.warn ?? (() => {}) };
  worldFromTree(c);
  dataFromTree(c);
  partsFromTree(c);
  guiFromTree(c);
  scriptsFromTree(c);
  return opts.sanitize === false ? out : sanitizeWorld(out);
}

/** zapis ze stałą kolejnością kluczy (do porównań światów) */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Wczytuje świat do Studia: z WorldData.studio3 (pełne drzewo), a gdy go brak, jest uszkodzony albo NIE PASUJE do starych pól - ze starych pól.
 * Niepasowanie znaczy, że grę po zapisie w nowym Studiu zmieniło stare Studio (nie zna ono pola studio3 i zostawia je bez zmian) -
 * wtedy ważniejsze są świeże zmiany ze starych pól, a nie nieaktualna kopia drzewa.
 */
export function loadWorldTree(world: WorldData & { studio3?: unknown }): InstanceTree {
  if (world.studio3) {
    try {
      const t = loadTree(world.studio3);
      const { studio3: _s, ...legacy } = world;
      if (stable(treeToWorld(t)) === stable(sanitizeWorld(legacy))) return t;
      const old = worldToTree(legacy as WorldData);
      old.warnings.unshift("Gra była zmieniana w starym Studiu po zapisie w nowym - wczytano jej wersję ze starego formatu (elementy tylko z nowego Studia, np. ModuleScript, mogły zostać pominięte)");
      return old;
    } catch {
      /* uszkodzony dodatek - wracamy do starych pól */
    }
  }
  return worldToTree(world);
}
export { treeToWorld as worldFromTree };

/** Czy zapis w starym formacie gubi coś z drzewa (wtedy do WorldData trzeba dołączyć pełny zapis jako studio3) */
export function needsTreeExtension(tree: InstanceTree): boolean {
  const again = worldToTree(treeToWorld(tree));
  const a = JSON.stringify(canonical(serializeTree(tree).nodes));
  const b = JSON.stringify(canonical(serializeTree(again).nodes));
  return a !== b;
}

/** posortowany zapis do porównań (kolejność dzieci i kluczy bez znaczenia) */
function canonical(nodes: NodeJSON[]): JsonValue {
  const norm = (n: NodeJSON): JsonValue => ({
    id: n.id, c: n.c, p: sortObj(n.p), a: sortObj(n.a),
    k: [...(n.k ?? [])].map(norm).sort((x, y) => String((x as { id: string }).id).localeCompare(String((y as { id: string }).id))),
  });
  return nodes.map(norm);
}
const sortObj = (o: Record<string, JsonValue> | undefined): JsonValue => Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => a.localeCompare(b)));
