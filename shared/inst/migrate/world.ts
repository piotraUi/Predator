// Migracja ustawień świata: Workspace, Lighting, teren, świat z bloków, dźwięki, miejsca, StarterPlayer.
// Właściciel po fundamencie: pakiet 6.
import type { BlockWorldDef, Place3D, WorldSound, WorldData } from "../../types.ts";
import type { Instance } from "../instance.ts";
import { groupVolume, worldFxFromTree, worldFxToTree } from "./fx.ts";
import { mk, oid, type FromTree, type ToTree } from "./ctx.ts";

export function worldToTree(c: ToTree) {
  const w = c.world;
  const set = (svc: string, p: Record<string, unknown>) => {
    const n = c.svc(svc);
    n.p = { ...(n.p ?? {}), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as never;
  };
  if (w.genre) c.root.p = { Genre: w.genre };
  set("Workspace", {
    Gravity: w.gravity, Pvp: w.pvp, Gore: w.gore, GoreStyle: w.goreStyle,
    Grass: w.nature?.grass, TreeDensity: w.nature?.trees,
  });
  set("Lighting", {
    Brightness: w.light?.brightness, FogEnd: w.light?.fog, Flashlight: w.light?.flashlight, FlashlightFlicker: w.light?.flicker,
    SkyColor: w.skyColor, Skybox: w.skybox,
    ClockTime: w.atmosphere?.hour, DayLength: w.atmosphere?.cycle, Weather: w.atmosphere?.weather, Wind: w.atmosphere?.wind,
  });
  worldFxToTree(c, set);
  set("StarterPlayer", { CharacterTemplate: w.playerCharacter });
  const ws = c.svc("Workspace");
  if (w.terrain) {
    const t = w.terrain;
    (ws.k ??= []).push(mk("Terrain", c.claim("terrain").id, { N: t.n, Cell: t.cell, X: t.x, Z: t.z, Heights: t.h, Materials: t.m, Water: t.w }));
  }
  if (w.blocks) {
    const b = w.blocks;
    (ws.k ??= []).push(mk("BlockWorld", c.claim("blocks").id, { Sx: b.sx, Sy: b.sy, Sz: b.sz, BlockSize: b.size, Seed: b.seed, Gen: b.gen, Mode: b.mode, DayLength: b.day, Mobs: b.mobs, Caves: b.caves, Trees: b.trees, Edits: b.edits }));
  }
  for (const s of w.sounds ?? []) {
    const { id, attrs } = c.claim(s.id);
    (c.svc("SoundService").k ??= []).push(mk("Sound", id, { Name: s.name, SoundId: s.url, Volume: s.volume, Playing: s.playing, Looping: s.looping, PlaybackSpeed: s.speed, Credit: s.credit }, [], attrs));
  }
  for (const pl of w.places ?? []) {
    const { id, attrs } = c.claim(pl.id);
    (c.svc("Places").k ??= []).push(mk("Place", id, { Name: pl.name, SkyColor: pl.skyColor, Skybox: pl.skybox, GuiOnly: pl.gui }, [], attrs));
  }
  if (w.startPlace) set("Places", { StartPlace: w.startPlace });
}

export function worldFromTree(c: FromTree) {
  const { tree, out } = c;
  const ws = tree.service("Workspace");
  const lg = tree.service("Lighting");
  const root = tree.root;
  if (root.str("Genre")) out.genre = root.str("Genre");
  out.gravity = ws.num("Gravity", 196.2);
  out.pvp = ws.bool("Pvp", true);
  if (ws.bool("Gore")) {
    out.gore = true;
    if (ws.str("GoreStyle") === "realistic") out.goreStyle = "realistic";
  }
  const nature: NonNullable<WorldData["nature"]> = {};
  if (!ws.bool("Grass", true)) nature.grass = false;
  if (ws.num("TreeDensity") > 0) nature.trees = ws.num("TreeDensity");
  if (Object.keys(nature).length) out.nature = nature;
  out.light = { brightness: lg.num("Brightness", 1), fog: lg.num("FogEnd"), flashlight: lg.bool("Flashlight") };
  if (lg.bool("FlashlightFlicker")) out.light.flicker = true;
  out.skyColor = lg.str("SkyColor", "#8ec8ff");
  if (lg.str("Skybox")) out.skybox = lg.str("Skybox");
  const atm: NonNullable<WorldData["atmosphere"]> = {};
  if (lg.num("ClockTime", -1) >= 0) atm.hour = lg.num("ClockTime");
  if (lg.num("DayLength") > 0) atm.cycle = lg.num("DayLength");
  if (lg.str("Weather", "clear") !== "clear") atm.weather = lg.str("Weather") as never;
  if (lg.isSet("Wind")) atm.wind = lg.num("Wind");
  if (Object.keys(atm).length) out.atmosphere = atm;
  const pc = tree.service("StarterPlayer").str("CharacterTemplate");
  if (pc) out.playerCharacter = pc;

  const terrain = tree.findFirstChildWhichIsA(ws, "Terrain");
  if (terrain && terrain.num("N") > 0 && terrain.str("Heights")) {
    out.terrain = { n: terrain.num("N"), cell: terrain.num("Cell", 4), x: terrain.num("X"), z: terrain.num("Z"), h: terrain.str("Heights"), m: terrain.str("Materials") };
    if (terrain.str("Water")) out.terrain.w = terrain.str("Water");
  }
  const bw = tree.findFirstChildWhichIsA(ws, "BlockWorld");
  if (bw) {
    const b: BlockWorldDef = {
      sx: bw.num("Sx", 128), sy: bw.num("Sy", 48), sz: bw.num("Sz", 128), size: bw.num("BlockSize", 5), seed: bw.num("Seed", 1),
      gen: bw.str("Gen", "hills") as BlockWorldDef["gen"], mode: bw.str("Mode", "survival") as BlockWorldDef["mode"], day: bw.num("DayLength"),
      mobs: bw.bool("Mobs", true), caves: bw.bool("Caves", true), trees: bw.bool("Trees", true),
    };
    if (bw.str("Edits")) b.edits = bw.str("Edits");
    out.blocks = b;
  }
  // do starego formatu trafiają tylko dźwięki z SoundService (także w SoundGroup); dźwięk w klocku jest przestrzenny i zostaje w pełnym zapisie drzewa
  const globalSound = (s: Instance) => s.parent?.className === "SoundService" || (s.parent?.className === "SoundGroup" && s.parent.parent?.className === "SoundService");
  const sounds: WorldSound[] = tree.ofClass("Sound").filter(globalSound).map((s) => {
    const o: WorldSound = { id: oid(s), name: s.name, url: s.str("SoundId"), volume: Math.round(s.num("Volume", 0.8) * groupVolume(c, s) * 1000) / 1000 };
    if (s.bool("Playing")) o.playing = true;
    if (s.bool("Looping")) o.looping = true;
    if (s.num("PlaybackSpeed", 1) !== 1) o.speed = s.num("PlaybackSpeed", 1);
    if (s.str("Credit")) o.credit = s.str("Credit");
    return o;
  });
  if (sounds.length) out.sounds = sounds;
  const places: Place3D[] = tree.service("Places").children.filter((p) => p.className === "Place").map((p) => {
    const o: Place3D = { id: oid(p), name: p.name };
    if (p.str("SkyColor")) o.skyColor = p.str("SkyColor");
    if (p.str("Skybox")) o.skybox = p.str("Skybox");
    if (p.bool("GuiOnly")) o.gui = true;
    return o;
  });
  if (places.length) out.places = places;
  const sp = tree.service("Places").str("StartPlace");
  worldFxFromTree(c);
  if (sp) out.startPlace = tree.get(sp) ? oid(tree.get(sp)!) : sp;
}
