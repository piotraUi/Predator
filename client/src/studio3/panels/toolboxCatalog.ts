// Toolbox Studia 3D v2 - katalog i budowa obiektów (bez DOM, testowalne): wszystkie modele ze starego Zestawu (studio/toolbox*.ts),
// przedmioty (narzędzia), dźwięki z biblioteki i zachowania. Modele przechodzą przez te same konwersje co stare gry (worldToTree),
// więc w drzewie są zwykłymi obiektami: Part / Seat / SpawnLocation, grupa = Model.
import { emptyWorld, makePart, newId } from "../../../../shared/world.ts";
import { SOUND_LIBRARY, type LibrarySound } from "../../../../shared/soundLibrary.ts";
import { ITEM_PRESETS, TOOL_TEMPLATES } from "../../../../shared/tools.ts";
import type { Part, ToolDef, WorldData } from "../../../../shared/types.ts";
import { type Instance, type InstanceTree, type NodeJSON, worldToTree } from "../../../../shared/inst/index.ts";
import { BEHAVIORS, MODEL_BEHAVIOR, TOOLBOX, TOOLBOX_CATS, behaviorScript, type Behavior, type ToolboxModel } from "../../studio/toolbox.ts";
import { extentOf, freeSpot, groundTop, round1, worldBoxes } from "./placement.ts";
import { fold } from "./explorerLogic.ts";

export type ToolboxKind = "model" | "item" | "sound" | "behavior" | "class";

/** stały klucz modelu: "Kategoria/id" (same id się powtarzają, np. "bench" w Pojazdach i w Mieście) */
export const modelKey = (m: Pick<ToolboxModel, "cat" | "id">) => `${m.cat}/${m.id}`;

const byKey = new Map<string, ToolboxModel>();
for (const m of TOOLBOX) if (!byKey.has(modelKey(m))) byKey.set(modelKey(m), m);

export const MODEL_CATEGORIES = TOOLBOX_CATS.filter((c) => TOOLBOX.some((m) => m.cat === c));

/** model po kluczu "Kategoria/id" albo po samym id (pierwszy pasujący) */
export function findModel(key: string): ToolboxModel | undefined {
  return byKey.get(key) ?? TOOLBOX.find((m) => m.id === key);
}

/** wszystkie modele bez powtórzeń kluczy, opcjonalnie filtr po kategorii i szukanej frazie */
export function searchModels(query: string, cat?: string): ToolboxModel[] {
  const q = fold(query.trim());
  const seen = new Set<string>();
  return TOOLBOX.filter((m) => {
    const k = modelKey(m);
    if (seen.has(k)) return false;
    seen.add(k);
    if (cat && m.cat !== cat) return false;
    return !q || q.split(/\s+/).every((w) => fold(m.name + " " + m.cat + " " + m.id).includes(w));
  });
}

export interface Placement {
  /** środek modelu w świecie (x, z) i wysokość podłoża */
  x: number;
  y: number;
  z: number;
}

const bare = (): WorldData => ({ ...emptyWorld(), parts: [], scripts: [], tools: [], characters: [], animations: [] });

export interface Fragment {
  /** obiekty do wklejenia pod Workspace / wskazanego rodzica */
  world: NodeJSON[];
  /** skrypty (zachowania modelu) - do ServerScriptService */
  scripts: NodeJSON[];
  /** nazwa nadana modelowi */
  name: string;
}

/** Buduje obiekty modelu postawionego w punkcie `at` (y = podłoże). Nazwa jest unikalna wśród `siblings`. */
export function buildModel(m: ToolboxModel, at: Placement, taken: ReadonlySet<string>, withBehavior = true): Fragment {
  const defs = m.parts();
  const name = uniqueName(defs.length > 1 ? m.name : defs[0].name ?? m.name, taken);
  const group = defs.length > 1 ? newId() : undefined;
  const parts: Part[] = defs.map((d, i) => {
    const sy = d.sy ?? 1;
    return makePart({ ...d, id: `m${i}`, name, ...(group ? { group } : {}), x: round1(at.x + (d.x ?? 0)), y: round1(at.y + (d.y ?? sy / 2)), z: round1(at.z + (d.z ?? 0)) });
  });
  const world = bare();
  world.parts = parts;
  const b = withBehavior ? BEHAVIORS.find((x) => x.id === MODEL_BEHAVIOR[m.id]) : undefined;
  if (b?.lua) world.scripts.push({ ...behaviorScript(b, name), id: "bs" });
  const tmp = worldToTree(world);
  const ws = tmp.service("Workspace").children.map((c) => tmp.toNode(c));
  const scripts = [...tmp.service("ServerScriptService").children, ...tmp.service("Workspace").children.flatMap((c) => c.children.filter((k) => k.isA("Script")))].map((c) => tmp.toNode(c));
  // grupa nazywa się tak samo jak model
  for (const n of ws) if (n.c === "Model") n.p = { ...(n.p ?? {}), Name: name };
  return { world: ws, scripts, name };
}

export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  const stem = base.replace(/\s\d+$/, "");
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

/** nazwy już zajęte pod rodzicem (do unikalnych nazw wstawianych modeli) */
export const takenNames = (parent: Instance) => new Set(parent.children.map((c) => c.name));

/** gdzie postawić model, gdy nie wskazano punktu: wolne miejsce obok innych klocków, wokół celu kamery */
export function spotForModel(tree: InstanceTree, m: ToolboxModel, cam: { x: number; z: number }, at?: [number, number, number]): Placement {
  const defs = m.parts();
  const boxes = worldBoxes(tree);
  if (at) return { x: Math.round(at[0]), y: at[1], z: Math.round(at[2]) };
  const { x, z } = freeSpot(boxes, extentOf(defs), cam.x, cam.z);
  return { x, y: groundTop(boxes, x, z), z };
}

// ---------- przedmioty (narzędzia) ----------
export interface ItemEntry {
  name: string;
  icon: string;
  desc: string;
}
const TEMPLATES = [...TOOL_TEMPLATES, ...ITEM_PRESETS];
export function itemCatalog(): ItemEntry[] {
  return TEMPLATES.map((t) => ({ name: t.name, icon: t.icon ?? ({ melee: "⚔️", ranged: "🔫", heal: "🩹", boost: "⚡", custom: "🎁" } as const)[t.type] ?? "🎁", desc: t.type === "melee" ? "broń biała" : t.type === "ranged" ? "broń palna" : t.type === "heal" ? "leczy" : t.type === "boost" ? "przyspiesza" : "przedmiot" }));
}

/** węzły Tool dla gotowego przedmiotu (gracz ma go od startu - trafia do StarterPack) */
export function buildItem(name: string, starter = true): NodeJSON[] {
  const t = TEMPLATES.find((x) => x.name === name);
  if (!t) return [];
  const tool: ToolDef = { ...structuredClone(t), id: "tool0", starter };
  const world = bare();
  world.tools = [tool];
  const tmp = worldToTree(world);
  const where = starter ? "StarterPack" : "ServerStorage";
  return tmp.service(where).children.map((c) => tmp.toNode(c));
}

// ---------- dźwięki ----------
export function soundProps(s: LibrarySound): Record<string, unknown> {
  return { Name: s.name.slice(0, 40), SoundId: s.url, Volume: 0.7, ...(s.music ? { Looping: true, Playing: true } : {}), ...(s.credit ? { Credit: s.credit } : {}) };
}
export { SOUND_LIBRARY };

// ---------- zachowania ----------
export interface BehaviorPlan {
  kind?: "kill" | "bounce" | "water";
  spawn?: boolean;
  script?: { name: string; source: string };
}

/** co zrobić dla zachowania przy danym klocku (nazwa klocka jest kluczem starych skryptów) */
export function planBehavior(b: Behavior, partName: string, target?: string): BehaviorPlan {
  if (b.kind === "spawn") return { spawn: true };
  if (b.kind) return { kind: b.kind as "kill" | "bounce" | "water" };
  if (b.lua) {
    const s = behaviorScript(b, partName, target);
    return { script: { name: s.name, source: s.source } };
  }
  return {};
}
export { BEHAVIORS };
