// Szablony światów i walidacja danych świata.
import { meshId, sanitizeMeshes } from "./meshes.ts";
import { sanitizeGuis } from "./gui.ts";
import { sanitizePlaces } from "./places.ts";
import { sanitizeWorld2D } from "./world2d.ts";
import { sanitizeTerrain } from "./terrain.ts";
import { voxelConfig } from "./voxel.ts";
import { TOOL_MODELS, TOOL_TEMPLATES } from "./tools.ts";
import { DEFAULT_AVATAR } from "./catalog.ts";
import { findSkybox } from "./skybox.ts";
import { filterChat } from "./chatFilter.ts";
import { isLibraryMusicUrl } from "./music.ts";
import type {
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
  ToolType,
  WorldData,
  WorldScript,
  WorldLight,
  Atmosphere,
  Nature,
  EmitterCfg,
  WeatherId,
  WorldSound,
} from "./types.ts";
import { PART_EMITTERS, PART_TEXTURES, WEATHERS } from "./types.ts";
import type { GuiFace, PartGui } from "./types.ts";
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

/** Przykładowy tor przeszkód z przykładowymi skryptami - tworzony przy pierwszym uruchomieniu serwera */
export function demoObby(): WorldData {
  const parts: Part[] = [baseplate(), spawnPart(0, 0)];
  const colors = ["#e74c3c", "#f39c12", "#f1c40f", "#2ecc71", "#3498db", "#9b59b6"];
  let z = -10;
  let y = 1;
  for (let i = 0; i < 12; i++) {
    const x = Math.sin(i * 0.9) * 6;
    parts.push(makePart({ name: "Skok" + (i + 1), x, y, z, sx: 4, sy: 1, sz: 4, color: colors[i % colors.length] }));
    z -= 9;
    y += 2;
  }
  // lawa pod skokami
  parts.push(
    makePart({ name: "Lawa", kind: "kill", x: 0, y: 0.1, z: -60, sx: 40, sy: 0.2, sz: 110, color: "#ff4d00", material: "neon" }),
  );
  parts.push(makePart({ name: "Trampolina", kind: "bounce", x: 12, y: 0.5, z: 8, sx: 6, sy: 1, sz: 6, color: "#ff66cc" }));
  parts.push(
    makePart({ name: "Meta", x: 0, y: y, z: z - 4, sx: 14, sy: 1, sz: 14, color: "#ffd700", material: "neon" }),
  );
  parts.push(makePart({ name: "Kolorek", shape: "sphere", x: -12, y: 3, z: 8, sx: 5, sy: 5, sz: 5, color: "#00c3ff" }));
  const scripts: WorldScript[] = [
    {
      id: newId(),
      name: "Powitanie i meta",
      type: "lua",
      enabled: true,
      source: `-- Przykładowy skrypt w Lua. Działa na serwerze!
onPlayerJoin(function(player)
  say("Witaj " .. playerName(player) .. "! Dojdź do złotej mety!")
end)

onTouch("Meta", function(player)
  if getScore(player) == 0 then
    addScore(player, 1)
    say(playerName(player) .. " ukończył tor! 🏆")
    teleport(player, 0, 5, 0)
  end
end)
`,
    },
    {
      id: newId(),
      name: "Tęczowa kula",
      type: "lua",
      enabled: true,
      source: `-- Kula co sekundę zmienia kolor
local colors = {"#ff0000", "#ff8800", "#ffff00", "#00ff00", "#0088ff", "#aa00ff"}
local i = 1
every(1, function()
  setColor("Kolorek", colors[i])
  i = i % #colors + 1
end)
`,
    },
  ];
  return { parts, scripts, skyColor: "#8ec8ff", skybox: "day", gravity: 196.2, tools: [], pvp: false, characters: [], animations: [] };
}

/** Nowe narzędzie z szablonu */
export function makeTool(templateName: string, over: Partial<ToolDef> = {}): ToolDef {
  const t = TOOL_TEMPLATES.find((x) => x.name === templateName) ?? TOOL_TEMPLATES[0];
  return { ...t, id: newId(), ...over };
}

/** Przykładowa arena z bronią - miecz i pistolet od startu, reszta do podniesienia */
export function demoArena(): WorldData {
  const sword = makeTool("Miecz", { starter: true });
  const pistol = makeTool("Pistolet", { starter: true });
  const rifle = makeTool("Karabin");
  const hammer = makeTool("Młot");
  const medkit = makeTool("Apteczka");
  const coffee = makeTool("Kawa");
  const parts: Part[] = [
    makePart({ name: "Podłoże", x: 0, y: -0.5, z: 0, sx: 512, sy: 1, sz: 512, color: "#6b7a8f" }),
    makePart({ name: "Arena", x: 0, y: 0.25, z: 0, sx: 120, sy: 0.5, sz: 120, color: "#c2b280" }),
  ];
  // spawny w rogach
  for (const [x, z] of [[-50, -50], [50, -50], [-50, 50], [50, 50]]) parts.push(spawnPart(x, z));
  // mury dookoła
  const wall = (x: number, z: number, sx: number, sz: number) =>
    parts.push(makePart({ name: "Mur", x, y: 6, z, sx, sy: 12, sz, color: "#8d6e63" }));
  wall(0, -61, 124, 2);
  wall(0, 61, 124, 2);
  wall(-61, 0, 2, 120);
  wall(61, 0, 2, 120);
  // osłony
  const covers: [number, number, number, number][] = [
    [-20, -10, 8, 2], [20, 10, 8, 2], [-10, 25, 2, 8], [10, -25, 2, 8], [0, 0, 6, 6],
  ];
  for (const [x, z, sx, sz] of covers) parts.push(makePart({ name: "Osłona", x, y: 3, z, sx, sy: 6, sz, color: "#607d8b" }));
  // wieża z rampą
  parts.push(makePart({ name: "Wieża", x: 0, y: 6.5 + 0.5, z: 0, sx: 10, sy: 1, sz: 10, color: "#455a64" }));
  parts.push(makePart({ name: "Rampa", shape: "wedge", x: 0, y: 3.5, z: 12, sx: 6, sy: 7, sz: 14, ry: 180, color: "#546e7a" }));
  // narzędzia do podniesienia
  const pad = (tool: ToolDef, x: number, z: number, y = 0.7) =>
    parts.push(makePart({ name: "Narzędzie " + tool.name, kind: "pickup", toolId: tool.id, x, y, z, sx: 3, sy: 0.4, sz: 3, color: "#ffd24a", material: "neon", collide: false }));
  pad(rifle, 0, 0, 7.7);
  pad(hammer, -40, 0);
  pad(medkit, 40, 0);
  pad(coffee, 0, -40);
  pad(medkit, 0, 40);
  const scripts: WorldScript[] = [
    {
      id: newId(),
      name: "Punkty za pokonanie",
      type: "lua",
      enabled: true,
      source: `-- Za każde pokonanie przeciwnika dostajesz punkt
onPlayerJoin(function(player)
  tell(player, "Arena! Masz miecz i pistolet (klawisze 1 i 2). Na złotych polach leżą kolejne bronie.")
end)

onDied(function(player, killer)
  if killer ~= "" then
    addScore(killer, 1)
  end
end)
`,
    },
  ];
  return { parts, scripts, skyColor: "#ffb57a", skybox: "sunset", gravity: 196.2, tools: [sword, pistol, rifle, hammer, medkit, coffee], pvp: true, characters: [], animations: [] };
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

const sanitizePartLight = (l: Record<string, unknown>) => ({
  color: typeof l.color === "string" && COLOR_RE.test(l.color) ? l.color : "#ffffff",
  range: num(l.range, 1, 120, 12),
  brightness: num(l.brightness, 0, 10, 1),
});

export function sanitizeWorld(input: unknown): WorldData {
  const w = (input ?? {}) as Record<string, unknown>;
  if (w.mode === "html") return sanitizeHtmlWorld(w);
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
      ...(typeof p.texture === "string" && PART_TEXTURES.some((t) => t.id === p.texture) ? { texture: p.texture } : {}),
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
        ? { click: { text: filterChat(str((p.click as Record<string, unknown>).text, 40, "")), distance: num((p.click as Record<string, unknown>).distance, 2, 64, 12) } }
        : {}),
      ...(p.light && typeof p.light === "object" ? { light: sanitizePartLight(p.light as Record<string, unknown>) } : {}),
      ...(p.kind === "npc" && typeof p.npcHp === "number" && p.npcHp > 0 ? { npcHp: num(p.npcHp, 1, 100000, 100), respawn: num(p.respawn, 0, 600, 5) } : {}),
      ...(p.dynamic === true && p.kind !== "water" && p.kind !== "seat" ? { dynamic: true, bounce: num(p.bounce, 0, 1, 0.3) } : {}),
      ...(p.kind === "seat" && VEHICLE_TYPES.includes(p.vehicle as VehicleType) ? { vehicle: p.vehicle as VehicleType } : {}),
      ...(p.kind === "seat" && p.breakable === true ? { breakable: true } : {}),
      ...(p.shred === true ? { shred: true } : {}),
      ...(p.destructible === true ? { destructible: true } : {}),
      ...(Array.isArray(p.piston) && p.piston.length === 3 ? { piston: p.piston.map((n) => num(n, -60, 60, 0)) as [number, number, number] } : {}),
      ...(typeof p.label === "string" && p.label.trim() ? { label: filterChat(p.label.trim().slice(0, MAX_LABEL)) } : {}),
      ...(p.gui && typeof p.gui === "object" ? sanitizePartGui(p.gui as Record<string, unknown>) : {}),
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
  const tools: ToolDef[] = rawTools.map((raw) => {
    const t = (raw ?? {}) as Record<string, unknown>;
    return {
      id: str(t.id, 40, newId()) || newId(),
      name: str(t.name, 30, "Narzędzie").trim() || "Narzędzie",
      type: TOOL_TYPES.includes(t.type as ToolType) ? (t.type as ToolType) : "custom",
      model: (t.model as string) in TOOL_MODELS ? (t.model as ToolModel) : "sword",
      color: typeof t.color === "string" && COLOR_RE.test(t.color) ? t.color : "#c9d1d9",
      damage: num(t.damage, 0, 100, 10),
      range: num(t.range, 1, 500, 8),
      cooldown: num(t.cooldown, 0.1, 30, 1),
      heal: num(t.heal, 0, 100, 0),
      boost: num(t.boost, 0, 30, 0),
      starter: t.starter === true,
    };
  });
  const characters = (Array.isArray(w.characters) ? w.characters.slice(0, MAX_CHARACTERS) : []).map(sanitizeCharacter);
  // łączny rozmiar modeli 3D w jednej grze jest ograniczony
  let modelChars = 0;
  for (const c of characters) {
    if (!c.model) continue;
    modelChars += c.model.data.length;
    if (modelChars > MAX_TOTAL_MODEL_CHARS) delete c.model;
  }
  const animations = (Array.isArray(w.animations) ? w.animations.slice(0, MAX_ANIMATIONS) : []).map(sanitizeAnimation);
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
    ...(w.mode === "2d" ? { mode: "2d" as const, world2d: sanitizeWorld2D(w.world2d) } : {}),
    ...(places ? { places } : {}),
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
      return { t: num(k.t, 0, duration, 0), pose: { joints, y: num(pose.y, -10, 10, 0) } };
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
/** dźwięk w danych gry: maks. ok. 3 MB (data URL) */
export const MAX_SOUND_CHARS = 4_200_000;
const SOUND_URL_RE = /^(data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+|\/game-assets\/[A-Za-z0-9_./-]+)$/;
/** dźwięk z linku: tylko https, bez spacji i znaków sterujących (każdy gracz pobiera plik sam z tego adresu) */
export const MAX_SOUND_LINK = 600;
export const isSoundLink = (u: string) => u.length <= MAX_SOUND_LINK && /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s"'<>\\]*)?$/.test(u);

/** dźwięki, muzyka i światło gry 3D */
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
    if (total > MAX_SOUND_CHARS * 3) break;
    const name = str(s.name, 40, "").trim();
    if (!name) continue;
    const snd: WorldSound = { id: str(s.id, 40, newId()) || newId(), name, url, volume: num(s.volume, 0, 1, 0.8) };
    if (s.playing === true) snd.playing = true;
    if (s.looping === true) snd.looping = true;
    const speed = num(s.speed, 0.25, 4, 1);
    if (speed !== 1) snd.speed = speed;
    const credit = str(s.credit, 120, "").trim();
    if (credit) snd.credit = credit;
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
