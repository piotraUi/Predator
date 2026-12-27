// Szablony światów i walidacja danych świata.
import { sanitizeTreeFile } from "./inst/serialize.ts";
import { meshId, sanitizeMeshes } from "./meshes.ts";
import { sanitizeGuis } from "./gui.ts";
import { sanitizePlaces } from "./places.ts";
import { sanitizeWorld2D } from "./world2d.ts";
import { MAX_WN_PACK_CHARS } from "./wnGame.ts";
import { sanitizeTerrain } from "./terrain.ts";
import { voxelConfig } from "./voxel.ts";
import { ITEM_PRESETS, MAX_TOOL_PARTS, TOOL_MODELS, TOOL_PART_LIMIT, TOOL_TEMPLATES } from "./tools.ts";
import { TOOL_ANIM_IDS } from "./toolAnim.ts";
import { DEFAULT_AVATAR } from "./catalog.ts";
import { findSkybox } from "./skybox.ts";
import { filterChat } from "./chatFilter.ts";
import { isVideoId } from "./video.ts";
import { isLibraryMusicUrl } from "./music.ts";
import type {
  PartClick,
  PartLink,
  BadgeDef,
  BlockWorldDef,
  Accessory,
  AnimDef,
  Avatar,
  CharacterDef,
  Joint,
  JointRot,
  Part,
  PartKind,
  PartShape,
  ToolDef,
  ToolModel,
  ToolPart,
  ToolType,
  ToolUseAnim,
  WorldData,
  WorldScript,
  WorldLight,
  Atmosphere,
  Nature,
  EmitterCfg,
  WeatherId,
  WorldSound,
} from "./types.ts";
import { sanitizeBeams, sanitizeDecals, sanitizeFx, sanitizeSpots, sanitizeTeleport, sanitizeTrails } from "./worldFx.ts";
import { FACE_EXPRS, KEY_EASES, PART_EMITTERS, PART_TEXTURES, WEATHERS, type FaceExprId, type KeyEase, type Pose } from "./types.ts";
import { DEFAULT_BODY, isBodyId, LIMB_JOINTS } from "./rig.ts";
import type { GuiFace, PartGui, PartScreen } from "./types.ts";
import { findGenre, VEHICLE_TYPES, type VehicleType, JOINTS, MAX_BADGE_REWARD, MAX_PRODUCT_PRICE, type ProductDef } from "./types.ts";

/** praktycznie bez limitu - ogranicza tylko rozmiar zapisu gry (60 MB) i pamięć urządzenia */
export const MAX_PARTS = 1_000_000;
/** najdłuższy napis nad klockiem */
export const MAX_LABEL = 60;
export const MAX_SCRIPTS = 50;
export const MAX_SCRIPT_LEN = 50_000;
export const MAX_TOOLS = 30;
export const MAX_CHARACTERS = 20;
export const MAX_ANIMATIONS = 50;
export const MAX_KEYFRAMES = 120;
export const MAX_ACCESSORIES = 40;
/** maks. rozmiar modelu .glb zapisanego w grze (jako tekst base64) */
export const MAX_MODEL_CHARS = 8_000_000;
export const MAX_TOTAL_MODEL_CHARS = 30_000_000;
export const WORLD_LIMIT = 2000;

let counter = 0;
export const newId = () => Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 6);

export function makePart(p: Partial<Part>): Part {
  return {
    id: newId(),
    name: "Klocek",
    shape: "box",
    kind: "normal",
    x: 0, y: 0.5, z: 0,
    sx: 4, sy: 1, sz: 2,
    ry: 0,
    color: "#a3a2a5",
    transparency: 0,
    collide: true,
    material: "plastic",
    ...p,
  };
}

export function baseplate(): Part {
  return makePart({ name: "Podłoże", x: 0, y: -0.5, z: 0, sx: 512, sy: 1, sz: 512, color: "#5b9a3c" });
}

export function spawnPart(x = 0, z = 0): Part {
  return makePart({ name: "Spawn", kind: "spawn", x, y: 0.5, z, sx: 6, sy: 1, sz: 6, color: "#6e6e78" });
}

/** Pusty świat dla nowej gry */
export function emptyWorld(): WorldData {
  return { parts: [baseplate(), spawnPart()], scripts: [], skyColor: "#8ec8ff", skybox: "day", gravity: 196.2, tools: [], pvp: true, characters: [], animations: [] };
}

/** Nowe narzędzie z szablonu (broń, apteczka...) albo gotowego przedmiotu z części (Cola, Popcorn, Burger) */
export function makeTool(templateName: string, over: Partial<ToolDef> = {}): ToolDef {
  const t = [...TOOL_TEMPLATES, ...ITEM_PRESETS].find((x) => x.name === templateName) ?? TOOL_TEMPLATES[0];
  return { ...structuredClone(t), id: newId(), ...over };
}

const SHAPES: PartShape[] = ["box", "sphere", "cylinder", "wedge", "cornerwedge", "truss"];
const KINDS: PartKind[] = ["normal", "spawn", "kill", "bounce", "pickup", "npc", "water", "seat"];
const TOOL_TYPES: ToolType[] = ["melee", "ranged", "heal", "boost", "custom"];
const MATERIALS = ["plastic", "neon", "glass", "metal"] as const;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const num = (v: unknown, min: number, max: number, def: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : def;
  return Math.min(max, Math.max(min, n));
};
/** kąt w stopniach: 0..360, z dokładnością do 0.01° */
const angle = (v: unknown) => {
  const a = typeof v === "number" && Number.isFinite(v) ? v : 0;
  const r = Math.round((((a % 360) + 360) % 360) * 100) / 100;
  return r >= 360 ? 0 : r;
};
const str = (v: unknown, max: number, def: string) => (typeof v === "string" ? v.slice(0, max) : def);

/** Czyści dane świata przesłane przez klienta - nie ufamy niczemu z zewnątrz. */
/** maksymalny rozmiar gry HTML (znaki) - obrazki i dźwięki mogą być w środku jako data: */
export const MAX_HTML_CHARS = 3_000_000;

/** gra HTML: tylko kod strony i opis, reszta pusta */
function sanitizeHtmlWorld(w: Record<string, unknown>): WorldData {
  const base = sanitizeWorld({ ...w, mode: "3d", html: undefined, blocks: undefined, terrain: undefined, parts: [], scripts: [], places: [], guis: [], tools: [], characters: [], animations: [], products: [] });
  return {
    ...base,
    mode: "html",
    html: typeof w.html === "string" ? w.html.slice(0, MAX_HTML_CHARS) : "",
    // gry HTML nie mają odznak ze skryptów, sklepu ani innych funkcji silnika
    badges: [],
  };
}

/** gra Waternelo: tylko paczka projektu (limit rozmiaru; poprawność sprawdza serwer przy zapisie) */
function sanitizeWnWorld(w: Record<string, unknown>): WorldData {
  const base = sanitizeWorld({ ...w, mode: "3d", html: undefined, wn: undefined, blocks: undefined, terrain: undefined, parts: [], scripts: [], places: [], guis: [], tools: [], characters: [], animations: [], products: [] });
  const pack = (w.wn as { pack?: unknown } | undefined)?.pack;
  return { ...base, mode: "wn", wn: { pack: typeof pack === "string" && pack.length <= MAX_WN_PACK_CHARS ? pack : "" }, badges: sanitizeBadges(w.badges) };
}

const sanitizePartLight = (l: Record<string, unknown>) => ({
  color: typeof l.color === "string" && COLOR_RE.test(l.color) ? l.color : "#ffffff",
  range: num(l.range, 1, 120, 12),
  brightness: num(l.brightness, 0, 10, 1),
  ...(l.shadow === true ? { shadow: true } : {}),
});

export function sanitizeWorld(input: unknown): WorldData {
  const w = (input ?? {}) as Record<string, unknown>;
  if (w.mode === "html") return sanitizeHtmlWorld(w);
  if (w.mode === "wn") return sanitizeWnWorld(w);
  const places = w.mode === "2d" ? undefined : sanitizePlaces(w.places);
  const placeIds = new Set((places ?? []).map((p) => p.id));
  const rawParts = Array.isArray(w.parts) ? w.parts.slice(0, MAX_PARTS) : [];
  const sanitizePart = (raw: unknown, depth = 0): Part => {
    const p = (raw ?? {}) as Record<string, unknown>;
    return {
      id: str(p.id, 40, newId()) || newId(),
      name: str(p.name, 40, "Klocek") || "Klocek",
      shape: SHAPES.includes(p.shape as PartShape) ? (p.shape as PartShape) : "box",
      kind: KINDS.includes(p.kind as PartKind) ? (p.kind as PartKind) : "normal",
      x: num(p.x, -WORLD_LIMIT, WORLD_LIMIT, 0),
      y: num(p.y, -500, WORLD_LIMIT, 0),
      z: num(p.z, -WORLD_LIMIT, WORLD_LIMIT, 0),
      sx: num(p.sx, 0.1, 2048, 4),
      sy: num(p.sy, 0.1, 2048, 1),
      sz: num(p.sz, 0.1, 2048, 2),
      ry: angle(p.ry),
      ...(angle(p.rx) ? { rx: angle(p.rx) } : {}),
      ...(angle(p.rz) ? { rz: angle(p.rz) } : {}),
      color: typeof p.color === "string" && COLOR_RE.test(p.color) ? p.color : "#a3a2a5",
      transparency: num(p.transparency, 0, 1, 0),
      // w wodzie się pływa - nigdy nie jest twarda
      collide: p.collide !== false && p.kind !== "water",
      material: MATERIALS.includes(p.material as (typeof MATERIALS)[number])
        ? (p.material as Part["material"])
        : "plastic",
      ...(PART_EMITTERS.some((e) => e.id === p.emitter) ? { emitter: p.emitter as Part["emitter"] } : {}),
      ...(PART_EMITTERS.some((e) => e.id === p.emitter) && sanitizeEmitterCfg(p.emitterCfg) ? { emitterCfg: sanitizeEmitterCfg(p.emitterCfg) } : {}),
      ...(typeof p.texture === "string" && (PART_TEXTURES.some((t) => t.id === p.texture) || /^img:[a-z0-9]{1,16}$/i.test(p.texture)) ? { texture: p.texture } : {}),
      ...(p.kind === "pickup" && typeof p.toolId === "string" ? { toolId: p.toolId.slice(0, 40) } : {}),
      ...(p.kind === "npc" && typeof p.characterId === "string" ? { characterId: p.characterId.slice(0, 40) } : {}),
      ...(typeof p.animId === "string" && p.animId ? { animId: p.animId.slice(0, 40) } : {}),
      ...(typeof p.group === "string" && p.group ? { group: p.group.slice(0, 40) } : {}),
      ...(p.spin === true ? { spin: true } : {}),
      ...(meshId(p.mesh) ? { mesh: meshId(p.mesh) } : {}),
      ...(meshId(p.mesh) && p.exactMesh === true ? { exactMesh: true } : {}),
      ...(p.negate === true ? { negate: true } : {}),
      ...(p.usePartColor === true ? { usePartColor: true } : {}),
      ...(Array.isArray(p.union) && depth < 3 ? { union: p.union.slice(0, 100).map((part) => sanitizePart(part, depth + 1)) } : {}),
      ...(p.click && typeof p.click === "object"
        ? { click: sanitizeClick(p.click as Record<string, unknown>) }
        : {}),
      ...((b) => (b ? { beams: b } : {}))(sanitizeBeams(p.beams)),
      ...((b) => (b ? { trails: b } : {}))(sanitizeTrails(p.trails)),
      ...((b) => (b ? { decals: b } : {}))(sanitizeDecals(p.decals)),
      ...((b) => (b ? { spots: b } : {}))(sanitizeSpots(p.spots)),
      ...(typeof p.checkpoint === "number" && Number.isFinite(p.checkpoint) ? { checkpoint: Math.round(num(p.checkpoint, 0, 9999, 0)) } : {}),
      ...((t) => (t ? { teleport: t } : {}))(sanitizeTeleport(p.teleport)),
      ...(p.light && typeof p.light === "object" ? { light: sanitizePartLight(p.light as Record<string, unknown>) } : {}),
      ...(p.kind === "npc" && typeof p.npcHp === "number" && p.npcHp > 0 ? { npcHp: num(p.npcHp, 1, 100000, 100), respawn: num(p.respawn, 0, 600, 5) } : {}),
      ...(p.dynamic === true && p.kind !== "water" && p.kind !== "seat" ? { dynamic: true, bounce: num(p.bounce, 0, 1, 0.3) } : {}),
      ...(p.kind === "seat" && VEHICLE_TYPES.includes(p.vehicle as VehicleType) ? { vehicle: p.vehicle as VehicleType } : {}),
      ...(p.kind === "seat" && p.breakable === true ? { breakable: true } : {}),
      ...(typeof p.friction === "number" && Number.isFinite(p.friction) ? { friction: num(p.friction, 0, 2, 0.5) } : {}),
      ...(typeof p.density === "number" && Number.isFinite(p.density) ? { density: num(p.density, 0.05, 30, 0.7) } : {}),
      ...(typeof p.cgroup === "number" && p.cgroup >= 1 && p.cgroup <= 15 ? { cgroup: Math.round(p.cgroup) } : {}),
      ...(typeof p.reflect === "number" && p.reflect > 0 ? { reflect: num(p.reflect, 0, 1, 0) } : {}),
      ...(p.canTouch === false ? { canTouch: false } : {}),
      ...(p.shred === true ? { shred: true } : {}),
      ...((l) => (l ? { link: l } : {}))(sanitizeLink(p.link)),
      ...(p.destructible === true ? { destructible: true } : {}),
      ...(Array.isArray(p.piston) && p.piston.length === 3 ? { piston: p.piston.map((n) => num(n, -60, 60, 0)) as [number, number, number] } : {}),
      ...(typeof p.label === "string" && p.label.trim() ? { label: filterChat(p.label.trim().slice(0, MAX_LABEL)) } : {}),
      ...(p.gui && typeof p.gui === "object" ? sanitizePartGui(p.gui as Record<string, unknown>) : {}),
      ...(p.screen && typeof p.screen === "object" ? sanitizePartScreen(p.screen as Record<string, unknown>) : {}),
      // klocek-ekran włączany kliknięciem dostaje podpowiedź do klikania (jeśli twórca nie dał własnej)
      ...((p.screen as Record<string, unknown> | undefined)?.onClick === true && isVideoId((p.screen as Record<string, unknown>).video) && !(p.click && typeof p.click === "object") ? { click: { text: "Włącz film 🎬", distance: 16 } } : {}),
      ...(p.locked === true ? { locked: true } : {}),
      ...(typeof p.place === "string" && placeIds.has(p.place) ? { place: p.place } : {}),
    };
  };
  const parts: Part[] = rawParts.map((raw) => sanitizePart(raw));
  const rawScripts = Array.isArray(w.scripts) ? w.scripts.slice(0, MAX_SCRIPTS) : [];
  const scripts: WorldScript[] = rawScripts.map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return {
      id: str(s.id, 40, newId()) || newId(),
      name: str(s.name, 40, "Skrypt") || "Skrypt",
      type: s.type === "blocks" ? "blocks" : "lua",
      source: str(s.source, MAX_SCRIPT_LEN, ""),
      blocks: s.type === "blocks" ? s.blocks : undefined,
      enabled: s.enabled !== false,
      ...(typeof s.place === "string" && (s.place === "*" || placeIds.has(s.place)) ? { place: s.place } : {}),
      ...(s.side === "client" ? { side: "client" as const } : {}),
      ...(typeof s.parent === "string" && s.parent ? { parent: s.parent.slice(0, 60) } : {}),
    };
  });
  const rawTools = Array.isArray(w.tools) ? w.tools.slice(0, MAX_TOOLS) : [];
  const tools: ToolDef[] = rawTools.map(sanitizeTool);
  const characters = (Array.isArray(w.characters) ? w.characters.slice(0, MAX_CHARACTERS) : []).map(sanitizeCharacter);
  // łączny rozmiar modeli 3D w jednej grze jest ograniczony
  let modelChars = 0;
  for (const c of characters) {
    if (!c.model) continue;
    modelChars += c.model.data.length;
    if (modelChars > MAX_TOTAL_MODEL_CHARS) delete c.model;
  }
  const animations = (Array.isArray(w.animations) ? w.animations.slice(0, MAX_ANIMATIONS) : []).map(sanitizeAnimation);
  // własny ruch użycia przedmiotu musi wskazywać animację tej gry (inaczej gra gotowy ruch `anim`)
  for (const t of tools) if (t.useAnim && !animations.some((a) => a.id === t.useAnim)) delete t.useAnim;
  const playerCharacter =
    typeof w.playerCharacter === "string" && characters.some((c) => c.id === w.playerCharacter) ? w.playerCharacter : undefined;
  return {
    parts,
    scripts,
    tools,
    characters,
    animations,
    ...(playerCharacter ? { playerCharacter } : {}),
    ...(sanitizeMeshes(w.meshes) ? { meshes: sanitizeMeshes(w.meshes) } : {}),
    ...((t) => (t ? { textures: t } : {}))(sanitizeTextures(w.textures)),
    pvp: w.pvp !== false,
    skyColor: typeof w.skyColor === "string" && COLOR_RE.test(w.skyColor) ? w.skyColor : "#8ec8ff",
    ...(typeof w.skybox === "string" && findSkybox(w.skybox) ? { skybox: findSkybox(w.skybox)!.id } : {}),
    gravity: num(w.gravity, 10, 500, 196.2),
    badges: sanitizeBadges(w.badges),
    ...(typeof w.genre === "string" && findGenre(w.genre) ? { genre: w.genre } : {}),
    ...(w.terrain && w.mode !== "2d" ? (() => {
      const terrain = sanitizeTerrain(w.terrain);
      return terrain ? { terrain } : {};
    })() : {}),
    ...(w.blocks && typeof w.blocks === "object" && w.mode !== "2d"
      ? (() => {
          const b = w.blocks as Record<string, unknown>;
          // zmiany twórcy: base64 (po 4 bajty), najwyżej ~2 MB
          const edits = typeof b.edits === "string" && b.edits.length <= 2_800_000 && /^[A-Za-z0-9+/=]*$/.test(b.edits) ? b.edits : undefined;
          return { blocks: voxelConfig({ ...(b as Partial<BlockWorldDef>), edits }) };
        })()
      : {}),
    ...(Array.isArray(w.products) && w.products.length ? { products: sanitizeProducts(w.products) } : {}),
    ...sanitizeAudioLight(w),
    ...((f) => (f ? { fx: f } : {}))(sanitizeFx(w.fx)),
    ...(w.mode === "2d" ? { mode: "2d" as const, world2d: sanitizeWorld2D(w.world2d) } : {}),
    ...(places ? { places } : {}),
    ...(w.studio3 && w.mode !== "2d" ? ((t) => (t ? { studio3: t } : {}))(sanitizeTreeFile(w.studio3)) : {}),
    ...(typeof w.startPlace === "string" && placeIds.has(w.startPlace) ? { startPlace: w.startPlace } : {}),
    ...(() => {
      const guis = sanitizeGuis(w.guis);
      if (!guis) return {};
      // napisy w GUI przechodzą przez filtr przekleństw (jak napisy nad klockami)
      for (const g of guis) {
        for (const e of g.elements) if (e.text) e.text = filterChat(e.text) || "";
        for (const n of g.tree ?? []) for (const k of ["Text", "PlaceholderText"]) if (typeof n.props[k] === "string" && n.props[k]) n.props[k] = filterChat(n.props[k] as string) || "";
      }
      // GUI przypisane do usuniętego poziomu / miejsca - widoczne wszędzie (inaczej nigdy by się nie pokazało)
      const wheres = new Set(w.mode === "2d" ? [] : ["main", ...placeIds]);
      if (w.mode === "2d") for (const l of (w.world2d as { levels?: { id?: unknown }[] } | undefined)?.levels ?? []) if (typeof l?.id === "string") wheres.add(l.id);
      for (const g of guis) if (g.where && !wheres.has(g.where)) delete g.where;
      return { guis };
    })(),
  };
}

const color = (v: unknown, def: string) => (typeof v === "string" && COLOR_RE.test(v) ? v : def);

/** najwięcej użyć przedmiotu zużywalnego */
export const MAX_TOOL_USES = 999;
const TOOL_PART_SHAPES: PartShape[] = ["box", "sphere", "cylinder", "wedge"];

/** Narzędzie z niezaufanego źródła: znane pola w granicach, własny model z części (Tool z klocków) najwyżej MAX_TOOL_PARTS części */
export function sanitizeTool(raw: unknown): ToolDef {
  const t = (raw ?? {}) as Record<string, unknown>;
  const L = TOOL_PART_LIMIT;
  const parts: ToolPart[] = (Array.isArray(t.parts) ? t.parts.slice(0, MAX_TOOL_PARTS) : []).map((r) => {
    const p = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const name = str(p.name, 30, "").trim();
    const rx = num(p.rx, -360, 360, 0), ry = num(p.ry, -360, 360, 0), rz = num(p.rz, -360, 360, 0);
    const tr = num(p.transparency, 0, 0.95, 0);
    // jedzenie: lewa dłoń, kęs nr (znika po tylu użyciach), maleje z gryzami, widoczne tylko w części ruchu [od, do]
    const bite = typeof p.bite === "number" && Number.isFinite(p.bite) && p.bite >= 1 ? Math.min(MAX_TOOL_USES, Math.round(p.bite)) : 0;
    const during = Array.isArray(p.during) && p.during.length === 2 ? [num(p.during[0], 0, 1, 0), num(p.during[1], 0, 1, 1)] : null;
    return {
      ...(name ? { name } : {}),
      shape: TOOL_PART_SHAPES.includes(p.shape as PartShape) ? (p.shape as PartShape) : "box",
      x: num(p.x, -L, L, 0), y: num(p.y, -L, L, 0), z: num(p.z, -L, L, 0),
      sx: num(p.sx, 0.02, L, 0.5), sy: num(p.sy, 0.02, L, 0.5), sz: num(p.sz, 0.02, L, 0.5),
      ...(rx ? { rx } : {}), ...(ry ? { ry } : {}), ...(rz ? { rz } : {}),
      color: color(p.color, "#a3a2a5"),
      material: MATERIALS.includes(p.material as (typeof MATERIALS)[number]) ? (p.material as Part["material"]) : "plastic",
      ...(tr ? { transparency: tr } : {}),
      ...(meshId(p.mesh) ? { mesh: meshId(p.mesh) } : {}),
      ...(p.hand === "left" ? { hand: "left" as const } : {}),
      ...(bite ? { bite } : {}),
      ...(p.shrink === true ? { shrink: true } : {}),
      ...(during && during[0] < during[1] ? { during: during as [number, number] } : {}),
    };
  });
  // własny ruch użycia: id animacji świata (sprawdzane w sanitizeWorld)
  const useAnim = typeof t.useAnim === "string" && /^[\w-]{1,40}$/.test(t.useAnim) ? t.useAnim : undefined;
  const tip = Array.isArray(t.tip) && t.tip.length === 3 ? (t.tip.map((v) => num(v, -L, L, 0)) as [number, number, number]) : undefined;
  const anim = TOOL_ANIM_IDS.includes(t.anim as ToolUseAnim) && t.anim !== "auto" ? (t.anim as ToolUseAnim) : undefined;
  const uses = typeof t.uses === "number" && Number.isFinite(t.uses) && t.uses >= 1 ? Math.min(MAX_TOOL_USES, Math.round(t.uses)) : undefined;
  // ikona: krótki tekst (emoji), bez znaków sterujących i nawiasów kątowych
  const icon = typeof t.icon === "string" ? [...t.icon.replace(/[\u0000-\u001f<>&"']/g, "").trim()].slice(0, 4).join("") : "";
  return {
    id: str(t.id, 40, newId()) || newId(),
    name: str(t.name, 30, "Narzędzie").trim() || "Narzędzie",
    type: TOOL_TYPES.includes(t.type as ToolType) ? (t.type as ToolType) : "custom",
    model: typeof t.model === "string" && Object.hasOwn(TOOL_MODELS, t.model) ? (t.model as ToolModel) : "sword",
    color: typeof t.color === "string" && COLOR_RE.test(t.color) ? t.color : "#c9d1d9",
    damage: num(t.damage, 0, 100, 10),
    range: num(t.range, 1, 500, 8),
    cooldown: num(t.cooldown, 0.1, 30, 1),
    heal: num(t.heal, 0, 100, 0),
    boost: num(t.boost, 0, 30, 0),
    starter: t.starter === true,
    ...(parts.length ? { parts } : {}),
    ...(tip ? { tip } : {}),
    ...(anim ? { anim } : {}),
    ...(useAnim ? { useAnim } : {}),
    ...(uses ? { uses } : {}),
    ...(icon ? { icon } : {}),
  };
}

const MODEL_RE = /^data:(model\/gltf-binary|model\/gltf\+json|application\/octet-stream|application\/json);base64,[A-Za-z0-9+/=]+$/;

export function sanitizeLook(input: unknown): Avatar {
  const a = (input ?? {}) as Record<string, unknown>;
  return {
    head: color(a.head, DEFAULT_AVATAR.head),
    torso: color(a.torso, DEFAULT_AVATAR.torso),
    arms: color(a.arms, DEFAULT_AVATAR.arms),
    legs: color(a.legs, DEFAULT_AVATAR.legs),
    hair: str(a.hair, 30, "none") || "none",
    hairColor: color(a.hairColor, DEFAULT_AVATAR.hairColor),
    hat: str(a.hat, 20, "none") || "none",
    face: str(a.face, 20, "smile") || "smile",
    shirt: str(a.shirt, 30, "none") || "none",
    pants: str(a.pants, 30, "none") || "none",
    back: str(a.back, 30, "none") || "none",
    neck: str(a.neck, 30, "none") || "none",
    acc: str(a.acc, 30, "none") || "none",
    // typ ciała tylko, gdy inny niż zwykły (stare zapisy się nie zmieniają)
    ...(isBodyId(a.body) && a.body !== DEFAULT_BODY ? { body: a.body } : {}),
  };
}

export function sanitizeCharacter(input: unknown): CharacterDef {
  const c = (input ?? {}) as Record<string, unknown>;
  const accessories: Accessory[] = (Array.isArray(c.accessories) ? c.accessories.slice(0, MAX_ACCESSORIES) : []).map((raw) => {
    const a = (raw ?? {}) as Record<string, unknown>;
    return {
      id: str(a.id, 40, newId()) || newId(),
      joint: JOINTS.includes(a.joint as Joint) ? (a.joint as Joint) : "head",
      shape: SHAPES.includes(a.shape as PartShape) ? (a.shape as PartShape) : "box",
      color: color(a.color, "#888888"),
      material: MATERIALS.includes(a.material as (typeof MATERIALS)[number]) ? (a.material as Part["material"]) : "plastic",
      x: num(a.x, -20, 20, 0), y: num(a.y, -20, 20, 0), z: num(a.z, -20, 20, 0),
      sx: num(a.sx, 0.05, 20, 1), sy: num(a.sy, 0.05, 20, 1), sz: num(a.sz, 0.05, 20, 1),
      rx: num(a.rx, -360, 360, 0), ry: num(a.ry, -360, 360, 0), rz: num(a.rz, -360, 360, 0),
    };
  });
  const m = c.model as Record<string, unknown> | undefined;
  const model =
    m && typeof m.data === "string" && m.data.length <= MAX_MODEL_CHARS && MODEL_RE.test(m.data)
      ? {
          data: m.data,
          scale: num(m.scale, 0.001, 100, 1),
          x: num(m.x, -20, 20, 0), y: num(m.y, -20, 20, 0), z: num(m.z, -20, 20, 0),
          ry: num(m.ry, -360, 360, 0),
          hideBody: m.hideBody !== false,
        }
      : undefined;
  return {
    id: str(c.id, 40, newId()) || newId(),
    name: str(c.name, 30, "Postać").trim() || "Postać",
    look: sanitizeLook(c.look),
    scale: num(c.scale, 0.3, 3, 1),
    accessories,
    ...(model ? { model } : {}),
  };
}

const rot = (v: unknown): JointRot | undefined =>
  Array.isArray(v) && v.length === 3 ? [num(v[0], -360, 360, 0), num(v[1], -360, 360, 0), num(v[2], -360, 360, 0)] : undefined;

export const MAX_TEXTURES = 12;
export const MAX_TEXTURE_CHARS = 150_000;
/** własne obrazy klocków: tylko małe data URL-e png / jpeg / webp */
export function sanitizeTextures(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(raw).slice(0, MAX_TEXTURES)) {
    if (!/^[a-z0-9]{1,16}$/i.test(id) || typeof v !== "string" || v.length > MAX_TEXTURE_CHARS) continue;
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)) out[id] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

export function sanitizeAnimation(input: unknown): AnimDef {
  const a = (input ?? {}) as Record<string, unknown>;
  const duration = num(a.duration, 0.1, 60, 1);
  const keyframes = (Array.isArray(a.keyframes) ? a.keyframes.slice(0, MAX_KEYFRAMES) : [])
    .map((raw) => {
      const k = (raw ?? {}) as Record<string, unknown>;
      const pose = (k.pose ?? {}) as Record<string, unknown>;
      const src = (pose.joints ?? {}) as Record<string, unknown>;
      const joints: Partial<Record<Joint, JointRot>> = {};
      for (const j of JOINTS) {
        const r = rot(src[j]);
        if (r) joints[j] = r;
      }
      const out: Pose = { joints, y: num(pose.y, -10, 10, 0) };
      // łokcie i kolana (stopnie) i mina twarzy - tylko gdy są (stare animacje zostają bez zmian)
      const bendSrc = (pose.bend ?? {}) as Record<string, unknown>;
      const bend: NonNullable<Pose["bend"]> = {};
      for (const j of LIMB_JOINTS) if (typeof bendSrc[j] === "number" && Number.isFinite(bendSrc[j])) bend[j] = Math.round(num(bendSrc[j], -10, 150, 0) * 10) / 10;
      if (Object.keys(bend).length) out.bend = bend;
      if (FACE_EXPRS.includes(pose.face as FaceExprId)) out.face = pose.face as FaceExprId;
      // ruch użycia przedmiotu: obroty przedmiotów (stopnie) i sięganie (0-1)
      const item = rot(pose.item), itemL = rot(pose.itemL);
      if (item) out.item = item;
      if (itemL) out.itemL = itemL;
      const rs = (pose.reach ?? {}) as Record<string, unknown>;
      const reach: NonNullable<Pose["reach"]> = {};
      for (const r of ["mouth", "pick", "hold"] as const) if (typeof rs[r] === "number" && Number.isFinite(rs[r])) reach[r] = Math.round(num(rs[r], 0, 1, 0) * 100) / 100;
      for (const r of ["mouthAt", "pickAt"] as const) {
        const v = rs[r];
        if (Array.isArray(v) && v.length === 3) reach[r] = v.map((x) => Math.round(num(x, -3, 3, 0) * 100) / 100) as [number, number, number];
      }
      if (Object.keys(reach).length) out.reach = reach;
      return { t: num(k.t, 0, duration, 0), pose: out, ...(KEY_EASES.includes(k.ease as KeyEase) ? { ease: k.ease as KeyEase } : {}) };
    })
    .sort((x, y) => x.t - y.t);
  return {
    id: str(a.id, 40, newId()) || newId(),
    name: str(a.name, 30, "Animacja").trim() || "Animacja",
    duration,
    loop: a.loop === true,
    smooth: a.smooth !== false,
    emote: a.emote === true,
    keyframes,
    ...(typeof a.priority === "number" && Number.isFinite(a.priority) && Math.round(a.priority) !== 2 ? { priority: num(Math.round(a.priority), 0, 3, 2) } : {}),
    ...(typeof a.speed === "number" && a.speed !== 1 ? { speed: num(a.speed, 0.25, 4, 1) } : {}),
    ...(typeof a.weight === "number" && a.weight < 1 ? { weight: num(a.weight, 0, 1, 1) } : {}),
    ...(Array.isArray(a.mask) && a.mask.length ? { mask: JOINTS.filter((j) => (a.mask as unknown[]).includes(j)) } : {}),
    ...(typeof a.bite === "number" && Number.isFinite(a.bite) ? { bite: num(a.bite, 0, duration, duration / 2) } : {}),
  };
}

export const MAX_BADGES = 30;

export function sanitizeBadges(input: unknown): BadgeDef[] {
  const out: BadgeDef[] = [];
  for (const raw of Array.isArray(input) ? input.slice(0, MAX_BADGES) : []) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const name = str(b.name, 40, "").trim();
    if (!name) continue;
    out.push({
      id: str(b.id, 40, newId()) || newId(),
      name,
      description: str(b.description, 200, ""),
      icon: [...str(b.icon, 16, "🏅")].slice(0, 2).join("") || "🏅",
      trigger: b.trigger === "join" ? "join" : "script",
      reward: Math.round(num(b.reward, 0, MAX_BADGE_REWARD, 0)),
    });
  }
  return out;
}

export const MAX_PRODUCTS = 30;
export function sanitizeProducts(input: unknown): ProductDef[] {
  const out: ProductDef[] = [];
  const ids = new Set<string>();
  for (const raw of Array.isArray(input) ? input.slice(0, MAX_PRODUCTS) : []) {
    const p = (raw ?? {}) as Record<string, unknown>;
    const name = str(p.name, 40, "").trim();
    if (!name) continue;
    let id = str(p.id, 40, "").replace(/[^A-Za-z0-9_-]/g, "") || newId();
    if (ids.has(id)) id = newId();
    ids.add(id);
    out.push({
      id,
      name,
      description: str(p.description, 200, ""),
      icon: [...str(p.icon, 16, "🛍️")].slice(0, 2).join("") || "🛍️",
      price: Math.round(num(p.price, 1, MAX_PRODUCT_PRICE, 10)),
      kind: p.kind === "item" ? "item" : "pass",
    });
  }
  return out;
}

/** Odznaka, którą dostaje każda nowa gra */
export const welcomeBadge = (): BadgeDef => ({ id: newId(), name: "Witaj w grze!", description: "Za pierwsze wejście do gry", icon: "👋", trigger: "join", reward: 5 });

export const MAX_SOUNDS = 30;
/** dźwięk w danych gry: maks. 15 MB pliku (data URL base64 jest o 1/3 dłuższy) */
export const MAX_SOUND_BYTES = 15 * 1024 * 1024;
export const MAX_SOUND_CHARS = Math.ceil((MAX_SOUND_BYTES * 4) / 3) + 100;
/** wszystkie dźwięki gry razem (znaki data URL) - mieści się w limicie zapisu gry (60 MB) */
export const MAX_SOUNDS_TOTAL_CHARS = 40_000_000;
const SOUND_URL_RE = /^(data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+|\/game-assets\/[A-Za-z0-9_./-]+)$/;
/** dźwięk z linku: tylko https, bez spacji i znaków sterujących (każdy gracz pobiera plik sam z tego adresu) */
export const MAX_SOUND_LINK = 600;
export const isSoundLink = (u: string) => u.length <= MAX_SOUND_LINK && /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s"'<>\\]*)?$/.test(u);

/** klocek do kliknięcia / podpowiedź „Naciśnij E” (ClickDetector, ProximityPrompt): pola prompt, hold, key, obj, los - patrz PartClick */
export function sanitizeClick(c: Record<string, unknown>): PartClick {
  const out: PartClick = { text: filterChat(str(c.text, 40, "")), distance: num(c.distance, 2, 64, 12) };
  if (c.prompt === true) out.prompt = true;
  if (typeof c.hold === "number" && c.hold > 0) out.hold = num(c.hold, 0, 10, 0);
  if (typeof c.key === "string" && /^[A-Za-z0-9]$/.test(c.key)) out.key = c.key.toUpperCase();
  if (typeof c.obj === "string" && c.obj) out.obj = filterChat(str(c.obj, 40, ""));
  if (c.los === true) out.los = true;
  return out;
}

/** dźwięki, muzyka i światło gry 3D */
const LINK_TYPES = ["weld", "hinge", "ball", "rope", "spring", "rod", "prismatic", "servo", "motor"] as const;
function sanitizeLink(v: unknown): PartLink | null {
  if (!v || typeof v !== "object") return null;
  const l = v as Record<string, unknown>;
  const type = LINK_TYPES.find((t) => t === l.type);
  const to = str(l.to, 60, "");
  if (!type || !to) return null;
  const vec = (a: unknown): [number, number, number] | undefined =>
    Array.isArray(a) && a.length >= 3 ? [num(a[0], -5000, 5000, 0), num(a[1], -5000, 5000, 0), num(a[2], -5000, 5000, 0)] : undefined;
  const opt = (k: string, lo: number, hi: number) => (typeof l[k] === "number" && Number.isFinite(l[k]) ? { [k]: num(l[k], lo, hi, 0) } : {});
  return { type, to, ...(vec(l.pivot) ? { pivot: vec(l.pivot) } : {}), ...(vec(l.axis) ? { axis: vec(l.axis) } : {}), ...opt("length", 0.1, 500), ...opt("stiffness", 0, 100000), ...opt("damping", 0, 10000), ...opt("speed", -3600, 3600), ...opt("min", -5000, 5000), ...opt("max", -5000, 5000), ...opt("target", -360, 360) };
}

export function sanitizeAudioLight(w: Record<string, unknown>): Pick<WorldData, "sounds" | "music" | "light" | "atmosphere" | "nature" | "gore" | "goreStyle"> {
  const out: Pick<WorldData, "sounds" | "music" | "light" | "atmosphere" | "nature" | "gore" | "goreStyle"> = {};
  const sounds: WorldSound[] = [];
  let total = 0;
  for (const raw of Array.isArray(w.sounds) ? w.sounds.slice(0, MAX_SOUNDS) : []) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const url = typeof s.url === "string" ? s.url : "";
    const link = isSoundLink(url);
    if (url.length > MAX_SOUND_CHARS || !(link || SOUND_URL_RE.test(url) || isLibraryMusicUrl(url))) continue;
    if (!link) total += url.length;
    if (total > MAX_SOUNDS_TOTAL_CHARS) break;
    const name = str(s.name, 40, "").trim();
    if (!name) continue;
    const snd: WorldSound = { id: str(s.id, 40, newId()) || newId(), name, url, volume: num(s.volume, 0, 1, 0.8) };
    if (s.playing === true) snd.playing = true;
    if (s.looping === true) snd.looping = true;
    const speed = num(s.speed, 0.25, 4, 1);
    if (speed !== 1) snd.speed = speed;
    const credit = str(s.credit, 120, "").trim();
    if (credit) snd.credit = credit;
    if (typeof s.at === "string" && s.at) {
      snd.at = s.at.slice(0, 40);
      snd.near = Math.round(num(s.near, 0, 1000, 10) * 100) / 100;
      snd.far = Math.round(num(s.far, 1, 5000, 80) * 100) / 100;
    }
    sounds.push(snd);
  }
  // stara „muzyka w tle” to teraz dźwięk, który gra od razu i w pętli
  if (typeof w.music === "string") {
    const m = sounds.find((x) => x.name === w.music);
    if (m && m.playing === undefined) {
      m.playing = true;
      m.looping = true;
    }
  }
  if (sounds.length) out.sounds = sounds;
  if (w.light && typeof w.light === "object") {
    const l = w.light as Record<string, unknown>;
    const light: WorldLight = { brightness: num(l.brightness, 0.02, 1.5, 1), fog: num(l.fog, 0, 2000, 0), flashlight: l.flashlight === true };
    if (l.flicker === true && light.flashlight) light.flicker = true;
    if (light.brightness !== 1 || light.fog || light.flashlight) out.light = light;
  }
  const atm = sanitizeAtmosphere(w.atmosphere);
  if (atm) out.atmosphere = atm;
  if (w.gore === true) out.gore = true;
  if (w.gore === true && w.goreStyle === "realistic") out.goreStyle = "realistic";
  const nat = sanitizeNature(w.nature);
  if (nat) out.nature = nat;
  return out;
}

/** pora dnia i pogoda: tylko to, co różni się od domyślnych wartości */
export function sanitizeAtmosphere(raw: unknown): Atmosphere | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const a = raw as Record<string, unknown>;
  const out: Atmosphere = {};
  if (typeof a.hour === "number" && Number.isFinite(a.hour)) out.hour = num(a.hour, 0, 24, 12);
  if (typeof a.cycle === "number" && a.cycle > 0) out.cycle = num(a.cycle, 20, 7200, 600);
  if (typeof a.weather === "string" && (WEATHERS as readonly string[]).includes(a.weather) && a.weather !== "clear") out.weather = a.weather as WeatherId;
  if (typeof a.wind === "number") out.wind = num(a.wind, 0, 1, 0.15);
  return Object.keys(out).length ? out : undefined;
}

/** trawa i drzewa: tylko to, co różni się od domyślnych wartości */
export function sanitizeNature(raw: unknown): Nature | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const a = raw as Record<string, unknown>;
  const out: Nature = {};
  if (a.grass === false) out.grass = false;
  if (typeof a.trees === "number" && a.trees > 0) out.trees = num(a.trees, 0, 1, 0);
  return Object.keys(out).length ? out : undefined;
}

/** ustawienia cząsteczek: kolory i mnożniki z ograniczonymi zakresami */
export function sanitizeEmitterCfg(raw: unknown): EmitterCfg | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const a = raw as Record<string, unknown>;
  const out: EmitterCfg = {};
  if (typeof a.c0 === "string" && COLOR_RE.test(a.c0)) out.c0 = a.c0;
  if (typeof a.c1 === "string" && COLOR_RE.test(a.c1)) out.c1 = a.c1;
  const mul = (k: "size" | "speed" | "life" | "rate", lo: number, hi: number) => {
    const v = a[k];
    if (typeof v === "number" && Number.isFinite(v) && Math.abs(v - 1) > 0.01) out[k] = num(v, lo, hi, 1);
  };
  mul("size", 0.2, 5); mul("speed", 0.1, 5); mul("life", 0.2, 4); mul("rate", 0.1, 5);
  if (typeof a.gravity === "number" && Number.isFinite(a.gravity) && Math.abs(a.gravity - 1) > 0.01) out.gravity = num(a.gravity, -3, 3, 1);
  if (typeof a.spread === "number" && Number.isFinite(a.spread) && Math.abs(a.spread - 1) > 0.01) out.spread = num(a.spread, 0, 2.5, 1);
  return Object.keys(out).length ? out : undefined;
}

export const GUI_FACES = ["front", "back", "left", "right", "top", "bottom"] as const;
export const MAX_GUI_TEXT = 200;
export const MAX_GUI_IMAGE = 600;
/** ten sam wymóg co dla dźwięku: adres https bez spacji i znaków sterujących */
export const isImageLink = (u: string) => u.length <= MAX_GUI_IMAGE && isSoundLink(u);

/** napis / obraz na ścianie klocka; pusty (bez napisu, obrazu i tła) = brak */
function sanitizePartGui(g: Record<string, unknown>): { gui?: PartGui } {
  const text = typeof g.text === "string" ? filterChat(g.text.trim().slice(0, MAX_GUI_TEXT)) : "";
  const image = typeof g.image === "string" && isImageLink(g.image.trim()) ? g.image.trim() : "";
  const bg = typeof g.bg === "string" && COLOR_RE.test(g.bg) ? g.bg : "";
  if (!text && !image && !bg) return {};
  const face = (GUI_FACES as readonly string[]).includes(g.face as string) ? (g.face as GuiFace) : "front";
  return {
    gui: {
      face,
      ...(text ? { text } : {}),
      textColor: color(g.textColor, "#ffffff"),
      textSize: num(g.textSize, 5, 100, 20),
      ...(bg ? { bg } : {}),
      ...(image ? { image } : {}),
    },
  };
}

/** ekran na film (Part.screen): ściana, zasięg dźwięku i głośność */
function sanitizePartScreen(s: Record<string, unknown>): { screen: PartScreen } {
  const face = (GUI_FACES as readonly string[]).includes(s.face as string) ? (s.face as GuiFace) : "front";
  return {
    screen: {
      face,
      ...(typeof s.range === "number" ? { range: num(s.range, 5, 500, 60) } : {}),
      ...(typeof s.volume === "number" ? { volume: num(s.volume, 0, 1, 1) } : {}),
      ...(isVideoId(s.video) ? { video: s.video } : {}),
      ...(s.onClick === true && isVideoId(s.video) ? { onClick: true } : {}),
    },
  };
}
