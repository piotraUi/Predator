// Most między starym zapisem GUI (shared/guiTree.ts: GuiNode.props) a typowanymi właściwościami obiektów GUI.
// Cel: obieg bez strat. Wartość trafia do właściwości typowanej tylko wtedy, gdy po zapisie i odczycie jest dokładnie taka sama;
// każda inna (zły zakres, zła nazwa opcji, dziwna postać) zostaje w atrybucie technicznym `_gx.raw` i wraca bez zmian.
// Wartość równą domyślnej drzewo pomija, więc jej nazwa ląduje w `_gx.set` (stary format odróżnia "ustawione na 0" od "brak").
import type { GuiNode } from "../guiTree.ts";
import { ROLES } from "../guiThemes.ts";
import type { LuaValue } from "../scripting/lua.ts";
import type { Instance, NodeJSON } from "./instance.ts";
import { coerceProp, propDef, type PropDef } from "./schema.ts";
import { isJson, valueEquals, type JsonValue } from "./value.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** stara postać -> nowa (vec2: {X, Y} -> [x, y]); inne typy zapisują się tak samo */
export function toNew(def: PropDef, v: unknown): unknown {
  if (def.type === "vec2" && isObj(v) && finite(v.X) && finite(v.Y) && Object.keys(v).length === 2) return [v.X, v.Y];
  return v;
}
/** nowa postać -> stara */
export function toOld(def: PropDef, v: JsonValue): JsonValue {
  if (def.type === "vec2" && Array.isArray(v) && v.length === 2) return { X: v[0], Y: v[1] };
  return v;
}

export interface GxExtra {
  /** wartości, których nie da się wyrazić w typowanej właściwości - wracają bez zmian */
  raw?: Record<string, JsonValue>;
  /** właściwości ustawione jawnie na wartość domyślną */
  set?: string[];
}

export interface EncodedProps {
  p: Record<string, JsonValue>;
  gx?: GxExtra;
}

/** właściwości elementu w starym zapisie -> właściwości obiektu klasy `cls` (+ dodatek `_gx`) */
export function encodeGuiProps(cls: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}): EncodedProps {
  const p: Record<string, JsonValue> = {};
  const raw: Record<string, JsonValue> = {};
  const set: string[] = [];
  for (const [k, v] of Object.entries({ ...props, ...extra })) {
    if (v === undefined) continue;
    if (k === "Name") {
      raw[k] = v as JsonValue;
      continue;
    }
    if (!isJson(v)) continue;
    const def = propDef(cls, k);
    if (!def) {
      // klasa open: właściwość spoza schematu zostaje jak była
      const r = coerceProp(cls, k, v);
      if (r.ok) p[k] = r.value;
      else raw[k] = v as JsonValue;
      continue;
    }
    const r = coerceProp(cls, def.name, toNew(def, v));
    if (!r.ok || def.name !== k || !valueEquals(toOld(def, r.value), v)) {
      raw[k] = v as JsonValue;
    } else if (valueEquals(r.value, def.default)) {
      set.push(k);
    } else {
      p[k] = r.value;
    }
  }
  const gx: GxExtra = {};
  if (Object.keys(raw).length) gx.raw = raw;
  if (set.length) gx.set = set;
  return { p, ...(gx.raw || gx.set ? { gx } : {}) };
}

/** atrybuty obiektu z dodatkiem `_gx` */
export function withGx(attrs: Record<string, JsonValue> | undefined, gx: GxExtra | undefined): Record<string, JsonValue> | undefined {
  if (!gx) return attrs;
  return { ...(attrs ?? {}), _gx: gx as unknown as JsonValue };
}

/** właściwości obiektu -> stary zapis (GuiNode.props); wartości jawnie domyślne i niewyrażalne wracają z `_gx` */
export function decodeGuiProps(inst: Instance): Record<string, LuaValue> {
  const out: Record<string, LuaValue> = {};
  for (const [k, v] of Object.entries(inst.ownProps())) {
    if (k === "Name") continue;
    const def = propDef(inst.className, k);
    out[k] = (def ? toOld(def, v) : v) as LuaValue;
  }
  const gx = inst.attributes._gx as GxExtra | undefined;
  if (gx && typeof gx === "object") {
    for (const k of Array.isArray(gx.set) ? gx.set : []) {
      if (k in out) continue;
      const def = propDef(inst.className, k);
      if (def) out[k] = toOld(def, def.default) as LuaValue;
    }
    if (isObj(gx.raw)) for (const [k, v] of Object.entries(gx.raw)) if (!(k in out) && k !== "Name") out[k] = v as LuaValue;
  }
  return out;
}

/** poddrzewo GUI (dzieci obiektu) -> płaska lista GuiNode (rodzic przed dziećmi), id = id obiektu (albo oryginalne `_oid`) */
export function guiNodesOf(root: Instance, idOf: (i: Instance) => string = (i) => i.id): GuiNode[] {
  const out: GuiNode[] = [];
  const walk = (i: Instance, parent: string | undefined) => {
    for (const k of i.children) {
      const id = idOf(k);
      out.push({ id, cls: k.className, name: k.name, props: decodeGuiProps(k), ...(parent ? { parent } : {}) });
      walk(k, id);
    }
  };
  walk(root, undefined);
  return out;
}

/** płaska lista GuiNode -> drzewo zapisów obiektów (korzenie = elementy bez rodzica); `claim` wybiera id obiektu */
export function guiNodesToJson(nodes: readonly GuiNode[], claim: (oldId: string) => { id: string; attrs?: Record<string, JsonValue> }): NodeJSON[] {
  const byId = new Map<string, NodeJSON>();
  const top: NodeJSON[] = [];
  for (const n of nodes) {
    const cl = claim(n.id);
    const { p, gx } = encodeGuiProps(n.cls, n.props);
    const attrs = withGx(cl.attrs, gx);
    const node: NodeJSON = { id: cl.id, c: n.cls };
    const props = { ...p, ...(n.name !== n.cls ? { Name: n.name } : {}) };
    if (Object.keys(props).length) node.p = props;
    if (attrs && Object.keys(attrs).length) node.a = attrs;
    byId.set(n.id, node);
    const parent = n.parent ? byId.get(n.parent) : undefined;
    (parent ? (parent.k ??= []) : top).push(node);
  }
  return top;
}

export const GUI_ROLES: readonly string[] = ROLES;
