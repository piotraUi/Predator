// Migracja danych: siatki, obrazy, postacie, animacje, narzędzia, odznaki, produkty. Właściciel po fundamencie: pakiet 6.
import type { AnimDef, BadgeDef, CharacterDef, ProductDef, ToolDef, WorldData } from "../../types.ts";
import type { PartMesh } from "../../meshes.ts";
import type { JsonValue } from "../value.ts";
import type { Instance } from "../instance.ts";
import { mk, oid, plain, type FromTree, type ToTree } from "./ctx.ts";

const without = <T extends object>(o: T, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const empty = (o: object) => (Object.keys(o).length ? plain(o) : undefined);

// Narzędzie: pole definicji <-> właściwość obiektu. Reszta definicji (nieznane pola) zostaje w ukrytym `Def`.
const TOOL_FIELDS: [prop: string, key: string][] = [
  ["Type", "type"], ["Model", "model"], ["Color", "color"], ["Icon", "icon"], ["Damage", "damage"], ["Range", "range"], ["Cooldown", "cooldown"],
  ["Heal", "heal"], ["Boost", "boost"], ["Uses", "uses"], ["Anim", "anim"], ["UseAnim", "useAnim"], ["Tip", "tip"], ["Parts", "parts"],
];
const LOOK_FIELDS: [prop: string, key: string][] = [
  ["HeadColor", "head"], ["TorsoColor", "torso"], ["ArmsColor", "arms"], ["LegsColor", "legs"], ["Face", "face"], ["Hair", "hair"], ["HairColor", "hairColor"],
  ["Hat", "hat"], ["Shirt", "shirt"], ["Pants", "pants"], ["Back", "back"], ["Neck", "neck"], ["FaceAccessory", "acc"], ["Body", "body"],
];
const ANIM_FIELDS: [prop: string, key: string][] = [
  ["Duration", "duration"], ["Loop", "loop"], ["Smooth", "smooth"], ["Speed", "speed"], ["Emote", "emote"], ["Priority", "priority"], ["Weight", "weight"],
  ["Bite", "bite"], ["Mask", "mask"], ["Keyframes", "keyframes"],
];
const MODEL_FIELDS: [prop: string, key: string][] = [["ModelData", "data"], ["ModelScale", "scale"], ["ModelRotationY", "ry"], ["HideBody", "hideBody"]];

/** wartość: własna właściwość obiektu, a gdy jej nie ma - ze starego `Def` (zapisy sprzed typowanych pól), a potem domyślna */
function field(i: Instance, prop: string, legacy: Rec, key: string): JsonValue | undefined {
  if (i.isSet(prop)) return i.get(prop);
  return (legacy[key] as JsonValue | undefined) ?? i.get(prop);
}

export function dataToTree(c: ToTree) {
  const w = c.world;
  const rs = c.svc("ReplicatedStorage");
  for (const [key, m] of Object.entries(w.meshes ?? {})) (rs.k ??= []).push(mk("MeshAsset", c.claim("mesh:" + key).id, { Name: key, Key: key, Positions: m.p, Triangles: m.t, Colors: m.c ? plain(m.c) : undefined }));
  for (const [key, data] of Object.entries(w.textures ?? {})) (rs.k ??= []).push(mk("TextureAsset", c.claim("tex:" + key).id, { Name: key, Key: key, Data: data }));
  for (const ch of w.characters) {
    const { id, attrs } = c.claim(ch.id);
    const look = rec(ch.look), model = rec(ch.model);
    const p: Rec = { Name: ch.name, Scale: ch.scale, Accessories: ch.accessories?.length ? plain(ch.accessories) : undefined };
    for (const [prop, key] of LOOK_FIELDS) p[prop] = look[key];
    for (const [prop, key] of MODEL_FIELDS) p[prop] = model[key];
    if (ch.model) p.ModelOffset = [model.x ?? 0, model.y ?? 0, model.z ?? 0];
    p.Def = empty(without(ch, "id", "name", "look", "scale", "accessories", "model"));
    (rs.k ??= []).push(mk("CharacterTemplate", id, p, [], attrs));
  }
  for (const a of w.animations) {
    const { id, attrs } = c.claim(a.id);
    const p: Rec = { Name: a.name };
    for (const [prop, key] of ANIM_FIELDS) p[prop] = (a as unknown as Rec)[key];
    p.Def = empty(without(a, "id", "name", ...ANIM_FIELDS.map(([, k]) => k)));
    (rs.k ??= []).push(mk("AnimationClip", id, p, [], attrs));
  }
  for (const t of w.tools) {
    const { id, attrs } = c.claim(t.id);
    const p: Rec = { Name: t.name };
    for (const [prop, key] of TOOL_FIELDS) p[prop] = (t as unknown as Rec)[key];
    p.Def = empty(without(t, "id", "name", "starter", ...TOOL_FIELDS.map(([, k]) => k)));
    (c.svc(t.starter ? "StarterPack" : "ServerStorage").k ??= []).push(mk("Tool", id, p, [], attrs));
  }
  for (const b of w.badges ?? []) {
    const { id, attrs } = c.claim(b.id);
    (c.svc("BadgeService").k ??= []).push(mk("Badge", id, { Name: b.name, Description: b.description, Icon: b.icon, Trigger: b.trigger, Reward: b.reward }, [], attrs));
  }
  for (const p of w.products ?? []) {
    const { id, attrs } = c.claim(p.id);
    (c.svc("MarketplaceService").k ??= []).push(mk("Product", id, { Name: p.name, Description: p.description, Icon: p.icon, Price: p.price, Kind: p.kind }, [], attrs));
  }
}

/** obiekt Postać (CharacterTemplate) -> definicja postaci starego formatu (też dla podglądu w Studiu) */
export function characterFromInst(i: Instance): CharacterDef {
  const d = rec(i.get("Def")), lookOld = rec(d.look), modelOld = rec(d.model);
  const look: Rec = { ...lookOld };
  for (const [prop, key] of LOOK_FIELDS) look[key] = field(i, prop, lookOld, key);
  const o: Rec = { ...without(d, "look", "model", "scale", "accessories"), id: oid(i), name: i.name, look, scale: field(i, "Scale", d, "scale") };
  o.accessories = i.isSet("Accessories") ? i.get("Accessories") : (d.accessories ?? []);
  const data = field(i, "ModelData", modelOld, "data");
  if (data) {
    const off = i.isSet("ModelOffset") ? (i.get("ModelOffset") as number[]) : [modelOld.x ?? 0, modelOld.y ?? 0, modelOld.z ?? 0];
    const m: Rec = { data, scale: field(i, "ModelScale", modelOld, "scale"), x: off[0], y: off[1], z: off[2], ry: field(i, "ModelRotationY", modelOld, "ry"), hideBody: field(i, "HideBody", modelOld, "hideBody") };
    o.model = m;
  }
  return o as unknown as CharacterDef;
}

export function dataFromTree(c: FromTree) {
  const { tree, out } = c;
  const meshes: Record<string, PartMesh> = {};
  for (const m of tree.ofClass("MeshAsset")) {
    const key = m.str("Key") || m.name;
    const col = m.get("Colors");
    meshes[key] = { p: m.str("Positions"), t: m.str("Triangles"), ...(Array.isArray(col) && col.length ? { c: col as [string, number][] } : {}) };
  }
  if (Object.keys(meshes).length) out.meshes = meshes;
  const textures: Record<string, string> = {};
  for (const t of tree.ofClass("TextureAsset")) textures[t.str("Key") || t.name] = t.str("Data");
  if (Object.keys(textures).length) out.textures = textures;
  const def = (i: Instance) => rec(i.get("Def"));
  out.characters = tree.ofClass("CharacterTemplate").map(characterFromInst);
  out.animations = tree.ofClass("AnimationClip").map((i) => {
    const d = def(i);
    const o: Rec = { ...without(d, ...ANIM_FIELDS.map(([, k]) => k)), id: oid(i), name: i.name };
    for (const [prop, key] of ANIM_FIELDS) o[key] = field(i, prop, d, key);
    if (o.bite === -1 || o.bite === undefined) delete o.bite;
    if (Array.isArray(o.mask) && !o.mask.length) delete o.mask;
    return o as unknown as AnimDef;
  });
  out.tools = tree.ofClass("Tool").map((i) => {
    const d = def(i);
    const o: Rec = { ...without(d, ...TOOL_FIELDS.map(([, k]) => k)), id: oid(i), name: i.name, starter: i.parent?.className === "StarterPack" };
    for (const [prop, key] of TOOL_FIELDS) o[key] = field(i, prop, d, key);
    if (!o.uses) delete o.uses;
    if (!o.icon) delete o.icon;
    if (o.anim === "auto") delete o.anim;
    if (!o.useAnim) delete o.useAnim;
    if (Array.isArray(o.tip) && o.tip.length !== 3) delete o.tip;
    if (Array.isArray(o.parts) && !o.parts.length) delete o.parts;
    return o as unknown as ToolDef;
  });
  const badges = tree.ofClass("Badge").map((i): BadgeDef => ({ id: oid(i), name: i.name, description: i.str("Description"), icon: i.str("Icon", "🏅"), trigger: i.str("Trigger", "script") as BadgeDef["trigger"], reward: i.num("Reward") }));
  out.badges = badges;
  const products = tree.ofClass("Product").map((i): ProductDef => ({ id: oid(i), name: i.name, description: i.str("Description"), icon: i.str("Icon", "🛒"), price: i.num("Price", 1), kind: i.str("Kind", "item") as ProductDef["kind"] }));
  if (products.length) (out as WorldData).products = products;
}
