// Rig Builder (Studio 3D v2): budowa postaci jako obiektów drzewa i odwzorowanie ich na stary format gry (NPC).
// Rig = Model z częściami ciała (Head, Torso, LeftArm, RightArm, LeftLeg, RightLeg), stawami (RigJoint) i Humanoid.
// W grze taki Model staje się jednym klockiem `kind: "npc"` (rysuje go awatar Apex), a zachowanie chodzenia - skryptem Lua.
// Bez DOM: działa w testach i na serwerze.
import { DEFAULT_AVATAR } from "../catalog.ts";
import { BODIES, bodyOf, LIMB_JOINT, type BodyDef } from "../rig.ts";
import type { AnimDef, CharacterDef, Part, WorldScript } from "../types.ts";
import type { Instance, InstanceTree } from "./instance.ts";
import { oid } from "./migrate/ctx.ts";

export type V3 = [number, number, number];

/** nazwy części rigu w drzewie i staw animacji, który każdą z nich rusza */
export const RIG_PART_DEFS = [
  { name: "Head", joint: "head", color: "head" },
  { name: "Torso", joint: "torso", color: "torso" },
  { name: "LeftArm", joint: "leftArm", color: "arms" },
  { name: "RightArm", joint: "rightArm", color: "arms" },
  { name: "LeftLeg", joint: "leftLeg", color: "legs" },
  { name: "RightLeg", joint: "rightLeg", color: "legs" },
] as const;
export type RigPartName = (typeof RIG_PART_DEFS)[number]["name"];

export interface RigPartLayout {
  name: RigPartName;
  joint: (typeof RIG_PART_DEFS)[number]["joint"];
  color: "head" | "torso" | "arms" | "legs";
  /** środek względem stóp (x, y w górę, z), już ze skalą */
  center: V3;
  size: V3;
  /** punkt obrotu stawu względem stóp */
  pivot: V3;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const scaled = (v: V3, s: number): V3 => [r2(v[0] * s), r2(v[1] * s), r2(v[2] * s)];

/** rozmieszczenie sześciu części ciała dla danego ciała i skali (stopy na y = 0, postać na środku) */
export function bodyLayout(body: BodyDef | string | undefined, scale = 1): RigPartLayout[] {
  const b = typeof body === "object" ? body : (BODIES.find((x) => x.id === body) ?? bodyOf(null));
  const out: RigPartLayout[] = [];
  const put = (def: (typeof RIG_PART_DEFS)[number], center: V3, size: V3, pivot: V3) =>
    out.push({ name: def.name, joint: def.joint, color: def.color, center: scaled(center, scale), size: scaled(size, scale), pivot: scaled(pivot, scale) });
  const [d0, d1, d2, d3, d4, d5] = RIG_PART_DEFS;
  put(d0, [b.neck[0], b.neck[1] + b.headUp, b.neck[2]], b.head, b.neck);
  put(d1, b.torsoCenter, b.torso, b.torsoCenter);
  const limbs: [(typeof RIG_PART_DEFS)[number], "la" | "ra" | "ll" | "rl"][] = [[d2, "la"], [d3, "ra"], [d4, "ll"], [d5, "rl"]];
  for (const [def, k] of limbs) {
    const l = b.limbs[k];
    put(def, [l.root[0], l.root[1] - l.size[1] / 2, l.root[2]], l.size, l.root);
  }
  return out;
}

/** wymiary całej postaci (szerokość, wysokość, głębokość) ze skalą */
export function bodyExtent(body: BodyDef | string | undefined, scale = 1): V3 {
  const lay = bodyLayout(body, scale);
  let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of lay) {
    x0 = Math.min(x0, p.center[0] - p.size[0] / 2);
    x1 = Math.max(x1, p.center[0] + p.size[0] / 2);
    y1 = Math.max(y1, p.center[1] + p.size[1] / 2);
    z0 = Math.min(z0, p.center[2] - p.size[2] / 2);
    z1 = Math.max(z1, p.center[2] + p.size[2] / 2);
  }
  return [r2(x1 - x0), r2(y1), r2(z1 - z0)];
}

export type RigBehavior = "dummy" | "idle" | "walk" | "patrol" | "ragdoll";

export interface RigLook {
  head: string; torso: string; arms: string; legs: string;
  face: string; hair: string; hairColor: string; hat: string; shirt: string; pants: string; back: string; neck: string; acc: string;
  body: string;
}

/** wygląd z pól obiektu Postać (CharacterTemplate) */
export function lookOfTemplate(t: Instance): RigLook {
  return {
    head: t.str("HeadColor", DEFAULT_AVATAR.head), torso: t.str("TorsoColor", DEFAULT_AVATAR.torso), arms: t.str("ArmsColor", DEFAULT_AVATAR.arms), legs: t.str("LegsColor", DEFAULT_AVATAR.legs),
    face: t.str("Face", "smile"), hair: t.str("Hair", "none"), hairColor: t.str("HairColor", DEFAULT_AVATAR.hairColor), hat: t.str("Hat", "none"),
    shirt: t.str("Shirt", "none"), pants: t.str("Pants", "none"), back: t.str("Back", "none"), neck: t.str("Neck", "none"), acc: t.str("FaceAccessory", "none"),
    body: t.str("Body", "classic"),
  };
}

const TEMPLATE_PROPS: [keyof RigLook, string][] = [
  ["head", "HeadColor"], ["torso", "TorsoColor"], ["arms", "ArmsColor"], ["legs", "LegsColor"], ["face", "Face"], ["hair", "Hair"], ["hairColor", "HairColor"],
  ["hat", "Hat"], ["shirt", "Shirt"], ["pants", "Pants"], ["back", "Back"], ["neck", "Neck"], ["acc", "FaceAccessory"], ["body", "Body"],
];

/** pole wyglądu -> właściwość obiektu Postać */
export const LOOK_PROP = Object.fromEntries(TEMPLATE_PROPS) as Record<keyof RigLook, string>;

export interface RigSpec {
  name?: string;
  /** istniejąca Postać (id obiektu) - pomija tworzenie nowej */
  character?: string;
  /** wygląd nowej Postaci (brak pól = domyślne) */
  look?: Partial<RigLook>;
  scale?: number;
  behavior?: RigBehavior;
  health?: number;
  walkSpeed?: number;
  jumpPower?: number;
  displayName?: string;
  idleAnim?: string;
  walkAnim?: string;
}

/** wolna nazwa wśród rodzeństwa: "Postać", "Postać 2"... */
export function freeName(parent: Instance, base: string, skip?: Instance): string {
  const taken = new Set(parent.children.filter((c) => c !== skip).map((c) => c.name));
  if (!taken.has(base)) return base;
  const stem = base.replace(/\s\d+$/, "");
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

/** Postać o takim samym wyglądzie, jeśli już jest w grze (żeby 10 manekinów nie dawało 10 Postaci) */
export function findTemplate(tree: InstanceTree, look: Partial<RigLook>, scale: number): Instance | undefined {
  const want = { ...DEFAULT_AVATAR, body: "classic", ...look } as RigLook;
  return tree.ofClass("CharacterTemplate").find((t) => {
    if (Math.abs(t.num("Scale", 1) - scale) > 1e-6 || t.get("ModelData") || (Array.isArray(t.get("Accessories")) && (t.get("Accessories") as unknown[]).length)) return false;
    const l = lookOfTemplate(t);
    return TEMPLATE_PROPS.every(([k]) => l[k] === want[k]);
  });
}

/** Tworzy Postać (obiekt-dane) w ReplicatedStorage */
export function createTemplate(tree: InstanceTree, name: string, look: Partial<RigLook>, scale = 1): Instance {
  const rs = tree.service("ReplicatedStorage");
  const props: Record<string, unknown> = { Name: freeName(rs, name), Scale: scale };
  for (const [k, prop] of TEMPLATE_PROPS) if (look[k] !== undefined) props[prop] = look[k];
  return tree.create("CharacterTemplate", rs, { props: props as never });
}

/** Model rigu (z Humanoid) - sam obiekt albo jego przodek */
export function rigOf(i: Instance | undefined): Instance | undefined {
  for (let p: Instance | null | undefined = i; p; p = p.parent) if (p.className === "Model" && p.children.some((c) => c.className === "Humanoid")) return p;
  return undefined;
}
export const humanoidOf = (rig: Instance) => rig.children.find((c) => c.className === "Humanoid");
export const isRig = (i: Instance) => i.className === "Model" && !!humanoidOf(i);
export const allRigs = (tree: InstanceTree) => tree.ofClass("Model").filter(isRig);

/** części ciała rigu po nazwie */
export function rigParts(rig: Instance): Partial<Record<RigPartName, Instance>> {
  const out: Partial<Record<RigPartName, Instance>> = {};
  for (const c of rig.children) if (c.isA("BasePart") && RIG_PART_DEFS.some((d) => d.name === c.name)) out[c.name as RigPartName] = c;
  return out;
}

/** punkt stóp rigu (środek x, z i dolna krawędź) */
export function rigFeet(rig: Instance): V3 {
  const ps = Object.values(rigParts(rig));
  if (!ps.length) return [0, 0, 0];
  const torso = rigParts(rig).Torso ?? ps[0]!;
  let y = Infinity;
  for (const p of ps) y = Math.min(y, p!.vec3("Position")[1] - p!.vec3("Size")[1] / 2);
  return [torso.vec3("Position")[0], r2(y), torso.vec3("Position")[2]];
}

function placeParts(tree: InstanceTree, rig: Instance, look: RigLook, scale: number, feet: V3, ry: number) {
  const lay = bodyLayout(look.body, scale);
  const parts = rigParts(rig);
  const a = (ry * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  for (const l of lay) {
    const p = parts[l.name];
    if (!p) continue;
    const [cx, cy, cz] = l.center;
    // obrót wokół osi Y (jak Part.Rotation[1])
    const x = feet[0] + cx * cos + cz * sin;
    const z = feet[2] - cx * sin + cz * cos;
    tree.setProps(p, { Position: [r2(x), r2(feet[1] + cy), r2(z)], Size: l.size, Color: look[l.color], Rotation: [0, ry, 0] });
  }
  for (const j of rig.children.filter((c) => c.className === "RigJoint")) {
    const l = lay.find((x) => x.joint === j.str("Joint"));
    if (l) tree.setProp(j, "Pivot", l.pivot);
  }
}

export interface MadeRig {
  model: Instance;
  character: Instance;
}

/** Wstawia rig postaci w punkcie `at` (stopy na at[1]) pod `parent` (domyślnie Workspace). Jeden krok cofania. */
export function createRig(tree: InstanceTree, spec: RigSpec, at: V3, parent?: Instance): MadeRig {
  return tree.batch("Wstaw postać", () => {
    const host = parent ?? tree.service("Workspace");
    const scale = spec.scale ?? 1;
    const base = spec.name?.trim() || "Postać";
    let character = spec.character ? tree.get(spec.character) : undefined;
    if (character && character.className !== "CharacterTemplate") character = undefined;
    if (!character) character = findTemplate(tree, spec.look ?? {}, scale) ?? createTemplate(tree, base, spec.look ?? {}, scale);
    const look = lookOfTemplate(character);
    const sc = character.num("Scale", 1);
    const model = tree.create("Model", host, { props: { Name: freeName(host, base) } });
    const lay = bodyLayout(look.body, sc);
    const made: Record<string, Instance> = {};
    for (const l of lay) {
      made[l.name] = tree.create("Part", model, { props: { Name: l.name, Position: [0, 0, 0], Size: l.size, Color: look[l.color], CanCollide: false } });
    }
    tree.setProp(model, "PrimaryPart", made.Torso.id);
    for (const l of lay) {
      tree.create("RigJoint", model, { props: { Name: `${l.name}Joint`, Joint: l.joint, Part0: l.name === "Torso" ? "" : made.Torso.id, Part1: made[l.name].id, Pivot: l.pivot } });
    }
    const props: Record<string, unknown> = {
      Name: "Humanoid", Character: character.id, Behavior: spec.behavior ?? "dummy",
      ...(spec.health !== undefined ? { Health: spec.health } : {}), ...(spec.walkSpeed !== undefined ? { WalkSpeed: spec.walkSpeed } : {}),
      ...(spec.jumpPower !== undefined ? { JumpPower: spec.jumpPower } : {}), ...(spec.displayName ? { DisplayName: spec.displayName } : {}),
      ...(spec.idleAnim ? { IdleAnim: spec.idleAnim } : {}), ...(spec.walkAnim ? { WalkAnim: spec.walkAnim } : {}),
    };
    tree.create("Humanoid", model, { props: props as never });
    placeParts(tree, model, look, sc, at, 0);
    return { model, character };
  });
}

/** Ustawia rig na wygląd Postaci (typ ciała, skala, kolory), zostawiając stopy w miejscu. Zwraca false, gdy rig nie ma Postaci. */
export function applyTemplateToRig(tree: InstanceTree, rig: Instance, template: Instance): void {
  const hum = humanoidOf(rig);
  if (!hum) return;
  tree.batch("Zastosuj postać do rigu", () => {
    const feet = rigFeet(rig);
    const ry = rigParts(rig).Torso?.vec3("Rotation")[1] ?? 0;
    if (hum.str("Character") !== template.id) tree.setProp(hum, "Character", template.id);
    placeParts(tree, rig, lookOfTemplate(template), template.num("Scale", 1), feet, ry);
  });
}

/** Odświeża rig po zmianie jego Postaci (kolory, ciało, skala) */
export function refreshRigsOf(tree: InstanceTree, template: Instance): number {
  let n = 0;
  for (const rig of allRigs(tree)) {
    if (humanoidOf(rig)!.str("Character") !== template.id) continue;
    applyTemplateToRig(tree, rig, template);
    n++;
  }
  return n;
}

// ---------- odwzorowanie na stary format ----------

const lua = (s: string) => s.replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ");

/** wymiary i położenie NPC-a ze starego formatu: obrys sześciu części; y = środek (stopy na dole) */
export function rigBox(rig: Instance): { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number } | undefined {
  const ps = Object.values(rigParts(rig)) as Instance[];
  if (!ps.length) return undefined;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of ps) {
    const [px, py, pz] = p.vec3("Position");
    const [sx, sy, sz] = p.vec3("Size");
    const a = Math.abs(((p.vec3("Rotation")[1] % 180) * Math.PI) / 180);
    const ex = (Math.abs(Math.cos(a)) * sx + Math.abs(Math.sin(a)) * sz) / 2;
    const ez = (Math.abs(Math.sin(a)) * sx + Math.abs(Math.cos(a)) * sz) / 2;
    x0 = Math.min(x0, px - ex); x1 = Math.max(x1, px + ex);
    y0 = Math.min(y0, py - sy / 2); y1 = Math.max(y1, py + sy / 2);
    z0 = Math.min(z0, pz - ez); z1 = Math.max(z1, pz + ez);
  }
  const torso = rigParts(rig).Torso ?? ps[0];
  const sy = r2(y1 - y0);
  return { x: r2((x0 + x1) / 2), y: r2(y0 + sy / 2), z: r2((z0 + z1) / 2), sx: r2(Math.max(1, x1 - x0)), sy, sz: r2(Math.max(1, z1 - z0)), ry: torso.vec3("Rotation")[1] };
}

/** NPC (klocek `npc`) z rigu - tak widzi go gra i serwer */
export function rigToNpcPart(tree: InstanceTree, rig: Instance): Part | undefined {
  const hum = humanoidOf(rig), box = rigBox(rig);
  if (!hum || !box) return undefined;
  const template = hum.str("Character") ? tree.get(hum.str("Character")) : undefined;
  const clip = (prop: string) => {
    const c = hum.str(prop) ? tree.get(hum.str(prop)) : undefined;
    return c && c.className === "AnimationClip" ? c : undefined;
  };
  const behavior = hum.str("Behavior", "dummy");
  const moving = behavior === "walk" || behavior === "patrol";
  const anim = (moving ? clip("WalkAnim") ?? clip("IdleAnim") : clip("IdleAnim")) ;
  const p: Part = {
    id: oid(rig), name: rig.name, shape: "box", kind: "npc", ...box, color: "#7fb8ff", transparency: 0, collide: false, material: "plastic",
  };
  if (template && template.className === "CharacterTemplate") p.characterId = oid(template);
  if (anim) p.animId = oid(anim);
  if (hum.num("Health", 100) > 0) {
    p.npcHp = hum.num("Health", 100);
    p.respawn = hum.num("RespawnTime", 5);
  }
  if (hum.str("DisplayName")) p.label = hum.str("DisplayName");
  return p;
}

/** punkty spaceru / patrolu: własne (Waypoints) albo wokół miejsca stania */
export function patrolPoints(hum: Instance, home: [number, number], seed: string): [number, number][] {
  const own = hum.get("Waypoints");
  if (Array.isArray(own)) {
    const pts = own.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]] as [number, number]);
    if (pts.length) return pts.slice(0, 30);
  }
  const r = Math.max(1, hum.num("PatrolRadius", 12));
  if (hum.str("Behavior") === "patrol") return [[home[0] + r, home[1] + r], [home[0] + r, home[1] - r], [home[0] - r, home[1] - r], [home[0] - r, home[1] + r]];
  // spacer: kilka punktów rozrzuconych w stałej kolejności (ziarno = id rigu, więc wynik jest powtarzalny)
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 5 }, () => {
    const a = rnd() * Math.PI * 2, d = r * (0.4 + 0.6 * rnd());
    return [r2(home[0] + Math.cos(a) * d), r2(home[1] + Math.sin(a) * d)] as [number, number];
  });
}

/** skrypt Lua spaceru / patrolu rigu (korzysta z npcStep, getPosition, npcAnimation gry) albo undefined dla stojących */
export function rigScript(tree: InstanceTree, rig: Instance): WorldScript | undefined {
  const hum = humanoidOf(rig), box = rigBox(rig);
  const behavior = hum?.str("Behavior", "dummy");
  if (!hum || !box || (behavior !== "walk" && behavior !== "patrol")) return undefined;
  const speed = hum.num("WalkSpeed", 8);
  if (speed <= 0) return undefined;
  const pts = patrolPoints(hum, [box.x, box.z], rig.id);
  const nameOf = (prop: string) => {
    const c = hum.str(prop) ? tree.get(hum.str(prop)) : undefined;
    return c && c.className === "AnimationClip" ? c.name : undefined;
  };
  const idle = nameOf("IdleAnim"), walk = nameOf("WalkAnim");
  const wait = behavior === "patrol" ? 1 : 3;
  const source = `-- Rig „${lua(rig.name)}” (${behavior}): skrypt powstaje z obiektu Humanoid - zmieniaj go we Właściwościach, nie tutaj
local NAZWA = "${lua(rig.name)}"
local SZYBKOSC = ${speed}
local TRASA = { ${pts.map((p) => `{ ${p[0]}, ${p[1]} }`).join(", ")} }
local IDLE = ${idle ? `"${lua(idle)}"` : "nil"}
local CHOD = ${walk ? `"${lua(walk)}"` : "nil"}
local cel = 1
local czeka = 0
local idzie = false
every(0.1, function()
  if czeka > 0 then czeka = czeka - 0.1 return end
  local x, _, z = getPosition(NAZWA)
  if not x then return end
  local c = TRASA[cel]
  if (x - c[1]) ^ 2 + (z - c[2]) ^ 2 < 2 then
    cel = cel % #TRASA + 1
    czeka = ${wait}
    if idzie then
      idzie = false
      if IDLE then npcAnimation(NAZWA, IDLE) end
    end
  else
    if not idzie then
      idzie = true
      if CHOD then npcAnimation(NAZWA, CHOD) end
    end
    npcStep(NAZWA, c[1], c[2], SZYBKOSC, 0.12)
  end
end)
`;
  return { id: "rig-" + oid(rig), name: `Ruch: ${rig.name}`.slice(0, 30), type: "lua", enabled: true, source };
}

/** wszystkie skrypty ruchu rigów w drzewie */
export function rigScripts(tree: InstanceTree): WorldScript[] {
  const out: WorldScript[] = [];
  for (const rig of allRigs(tree)) {
    const s = rigScript(tree, rig);
    if (s) out.push(s);
  }
  return out;
}

export { LIMB_JOINT };

/** Postać z pliku .pchar / starej gry (CharacterDef) -> obiekt Postać w ReplicatedStorage */
export function createTemplateFromDef(tree: InstanceTree, def: CharacterDef): Instance {
  const rs = tree.service("ReplicatedStorage");
  const look = (def.look ?? {}) as unknown as Partial<RigLook>;
  const props: Record<string, unknown> = { Name: freeName(rs, def.name || "Postać"), Scale: def.scale ?? 1 };
  for (const [k, prop] of TEMPLATE_PROPS) if (look[k] !== undefined) props[prop] = look[k];
  if (def.accessories?.length) props.Accessories = JSON.parse(JSON.stringify(def.accessories));
  if (def.model?.data) Object.assign(props, { ModelData: def.model.data, ModelScale: def.model.scale, ModelOffset: [def.model.x, def.model.y, def.model.z], ModelRotationY: def.model.ry, HideBody: def.model.hideBody });
  return tree.create("CharacterTemplate", rs, { props: props as never });
}

/** obiekt Animacja (AnimationClip) -> AnimDef (do podglądu i testów); klatki ze starego `Def`, gdy własnych nie ma */
export function animFromInst(i: Instance): AnimDef {
  const d = (i.get("Def") && typeof i.get("Def") === "object" && !Array.isArray(i.get("Def")) ? i.get("Def") : {}) as Record<string, unknown>;
  const keyframes = (i.isSet("Keyframes") ? i.get("Keyframes") : (d.keyframes ?? [])) as unknown as AnimDef["keyframes"];
  const a: AnimDef = {
    id: oid(i), name: i.name, duration: i.num("Duration", 1), loop: i.bool("Loop"), smooth: i.bool("Smooth", true), emote: i.bool("Emote"),
    keyframes: Array.isArray(keyframes) ? keyframes : [],
  };
  if (i.num("Speed", 1) !== 1) a.speed = i.num("Speed", 1);
  if (i.num("Priority", 2) !== 2) a.priority = i.num("Priority", 2);
  if (i.num("Weight", 1) < 1) a.weight = i.num("Weight", 1);
  const mask = i.get("Mask");
  if (Array.isArray(mask) && mask.length) a.mask = mask as AnimDef["mask"];
  return a;
}

/** animacja (AnimDef, np. z pliku .pgame) -> obiekt Animacja w ReplicatedStorage */
export function createClipFromDef(tree: InstanceTree, def: AnimDef): Instance {
  const rs = tree.service("ReplicatedStorage");
  const props: Record<string, unknown> = {
    Name: freeName(rs, def.name || "Animacja"), Duration: def.duration, Loop: def.loop, Smooth: def.smooth, Emote: def.emote,
    Speed: def.speed ?? 1, Priority: def.priority ?? 2, Weight: def.weight ?? 1, Mask: def.mask ?? [], Keyframes: JSON.parse(JSON.stringify(def.keyframes)),
  };
  if (def.bite !== undefined) props.Bite = def.bite;
  return tree.create("AnimationClip", rs, { props: props as never });
}

/**
 * Gra na skryptach z drzewa (gdy gra ma własne skrypty): skrypty ruchu rigów są w niej zwykłymi obiektami Script.
 * Wołane na kopii drzewa serwera tuż przed startem; zapis gry się nie zmienia.
 */
export function addRigScripts(tree: InstanceTree): number {
  const list = rigScripts(tree);
  for (const s of list) tree.create("Script", tree.service("ServerScriptService"), { props: { Name: s.name, Source: s.source } as never });
  return list.length;
}

/** wygląd z awatara gracza Predatora (Avatar z serwera) -> wygląd rigu; brakujące pola z domyślnego awatara */
export function lookOfAvatar(a: Partial<RigLook> | null | undefined): RigLook {
  const src = (a ?? {}) as Partial<RigLook>;
  const out = { ...DEFAULT_AVATAR, body: "classic" } as RigLook;
  for (const [k] of TEMPLATE_PROPS) {
    const v = src[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  if (!BODIES.some((b) => b.id === out.body)) out.body = "classic";
  return out;
}
