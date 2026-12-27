// Migracja efektów dla Apex: Beam, Trail, Decal / Texture, SpotLight, SurfaceLight, PointLight.Shadows, Checkpoint, Teleporter,
// dźwięk w klocku oraz Lighting (dodatki), Sky, Atmosphere i efekty obrazu -> dodatkowe pola WorldData (shared/worldFx.ts).
// Apex nie czyta drzewa (docs/studio3d-v2.md, rozdział 15): czyta tylko to, co tu wpisujemy do `out`.
import type { Part, PartBeam, PartDecal, PartSpot, PartTrail, WorldData, WorldFx, WorldSound } from "../../types.ts";
import { PART_TEXTURES } from "../../types.ts";
import { rotationMatrix } from "../../physics.ts";
import type { Instance, NodeJSON } from "../instance.ts";
import { mk, oid, type FromTree, type ToTree } from "./ctx.ts";

type V3 = [number, number, number];
const r3 = (v: number[]): V3 => [Math.round(v[0] * 1000) / 1000, Math.round(v[1] * 1000) / 1000, Math.round(v[2] * 1000) / 1000];
const imgOk = (s: string) => PART_TEXTURES.some((t) => t.id === s) || /^img:[a-z0-9]{1,16}$/i.test(s);
const hex = (s: string) => s.toLowerCase();

/** punkt zaczepienia: klocek-właściciel i położenie w układzie klocka */
function attachmentOf(c: FromTree, id: string): { part: Instance; pos: V3; axis: V3 } | undefined {
  const a = id ? c.tree.get(id) : undefined;
  if (!a || a.className !== "Attachment" || !a.parent || !a.parent.isA("BasePart")) return undefined;
  const m = rotationMatrix(...a.vec3("Rotation"));
  return { part: a.parent, pos: r3(a.vec3("Position")), axis: r3([m[1], m[4], m[7]]) };
}

/** efekty przypięte do klocków: wypełnia pola Part.beams / trails / decals / spots / checkpoint / teleport / light.shadow */
export function partFxFromTree(c: FromTree, parts: Part[]) {
  const { tree } = c;
  const byId = new Map(parts.map((p) => [p.id, p]));
  const owner = (i: Instance | null | undefined) => (i && i.isA("BasePart") ? byId.get(oid(i)) : undefined);
  for (const b of tree.ofClass("Beam")) {
    if (!b.bool("Enabled", true)) continue;
    const a0 = attachmentOf(c, b.str("Attachment0")), a1 = attachmentOf(c, b.str("Attachment1"));
    if (!a0 || !a1) continue;
    const p = owner(a0.part);
    if (!p) continue;
    const beam: PartBeam = { a: a0.pos, b: a1.pos, color: b.str("Color", "#7ad7ff"), w0: b.num("Width0", 0.5), w1: b.num("Width1", 0.5) };
    const to = owner(a1.part);
    if (to && to !== p) beam.to = to.id;
    if (b.num("Transparency") > 0) beam.transparency = b.num("Transparency");
    if (b.num("LightEmission", 1) !== 1) beam.glow = b.num("LightEmission", 1);
    if (b.num("Segments", 10) !== 10) beam.segments = b.num("Segments", 10);
    if (b.num("CurveSize0")) (beam.c0 = b.num("CurveSize0"), (beam.n0 = a0.axis));
    if (b.num("CurveSize1")) (beam.c1 = b.num("CurveSize1"), (beam.n1 = a1.axis));
    (p.beams ??= []).push(beam);
  }
  for (const t of tree.ofClass("Trail")) {
    if (!t.bool("Enabled", true)) continue;
    const a0 = attachmentOf(c, t.str("Attachment0")), a1 = attachmentOf(c, t.str("Attachment1"));
    const p = a0 && owner(a0.part);
    if (!a0 || !a1 || !p) continue;
    const tr: PartTrail = { a: a0.pos, b: a1.part === a0.part ? a1.pos : a0.pos, color: t.str("Color", "#ffffff"), life: t.num("Lifetime", 1) };
    if (t.num("Transparency") > 0) tr.transparency = t.num("Transparency");
    if (t.num("LightEmission") > 0) tr.glow = t.num("LightEmission");
    if (t.num("MinLength", 0.1) !== 0.1) tr.minLength = t.num("MinLength", 0.1);
    (p.trails ??= []).push(tr);
  }
  for (const d of tree.ofClass("Decal")) {
    const p = owner(d.parent);
    if (!p) continue;
    const img = d.str("Texture");
    if (!imgOk(img)) {
      if (img) c.warn(`Naklejka „${d.name}”: obraz „${img.slice(0, 40)}” nie jest wzorem ani img:<id> - w grze jej nie będzie`);
      continue;
    }
    const dec: PartDecal = { img, face: d.str("Face", "front") as PartDecal["face"] };
    if (hex(d.str("Color3", "#ffffff")) !== "#ffffff") dec.color = d.str("Color3");
    if (d.num("Transparency") > 0) dec.transparency = d.num("Transparency");
    if (d.isA("Texture")) dec.tile = [d.num("StudsPerTileU", 4), d.num("StudsPerTileV", 4)];
    (p.decals ??= []).push(dec);
  }
  for (const s of [...tree.ofClass("SpotLight"), ...tree.ofClass("SurfaceLight")]) {
    const p = owner(s.parent);
    if (!p) continue;
    const spot: PartSpot = { color: s.str("Color", "#ffffff"), range: s.num("Range", 30), brightness: s.num("Brightness", 2), angle: s.num("Angle", 45), face: s.str("Face", "front") as PartSpot["face"] };
    if (s.className === "SurfaceLight") (spot.surface = true, (spot.range = s.num("Range", 16)), (spot.brightness = s.num("Brightness", 1)), (spot.angle = s.num("Angle", 90)));
    if (s.bool("Shadows")) spot.shadow = true;
    (p.spots ??= []).push(spot);
  }
  for (const l of tree.ofClass("PointLight")) {
    const p = owner(l.parent);
    if (p?.light && l.bool("Shadows")) p.light.shadow = true;
  }
  for (const k of tree.ofClass("Checkpoint")) {
    const p = owner(k);
    if (p) p.checkpoint = k.num("Order", 1);
  }
  for (const k of tree.ofClass("Teleporter")) {
    const p = owner(k);
    if (!p) continue;
    const t: NonNullable<Part["teleport"]> = {};
    const dest = k.str("Destination") ? tree.get(k.str("Destination")) : undefined;
    if (dest) t.to = oid(dest);
    const place = k.str("DestinationPlace") ? tree.get(k.str("DestinationPlace")) : undefined;
    if (place) t.place = oid(place);
    if (t.to || t.place) p.teleport = t;
  }
}

/** dźwięki z klocków (Sound w klocku): przestrzenne, głośność mnożona przez SoundGroup */
export function spatialSoundsFromTree(c: FromTree, parts: Part[]): WorldSound[] {
  const ids = new Set(parts.map((p) => p.id));
  const out: WorldSound[] = [];
  for (const s of c.tree.ofClass("Sound")) {
    const host = s.parent;
    if (!host || !host.isA("BasePart") || !ids.has(oid(host)) || !s.str("SoundId")) continue;
    const grp = s.str("SoundGroup") ? c.tree.get(s.str("SoundGroup")) : undefined;
    const k = grp && grp.className === "SoundGroup" ? grp.num("Volume", 1) : 1;
    const snd: WorldSound = { id: oid(s), name: s.name, url: s.str("SoundId"), volume: Math.round(s.num("Volume", 0.8) * k * 1000) / 1000, at: oid(host), near: s.num("RollOffMinDistance", 10), far: s.num("RollOffMaxDistance", 80) };
    if (s.bool("Playing")) snd.playing = true;
    if (s.bool("Looping")) snd.looping = true;
    if (s.num("PlaybackSpeed", 1) !== 1) snd.speed = s.num("PlaybackSpeed", 1);
    if (s.str("Credit")) snd.credit = s.str("Credit");
    out.push(snd);
  }
  return out;
}

/** głośność dźwięku z SoundService przemnożona przez jego SoundGroup (grupa działa tylko w drzewie) */
export function groupVolume(c: FromTree, s: Instance): number {
  const grp = s.str("SoundGroup") ? c.tree.get(s.str("SoundGroup")) : undefined;
  const parentGrp = s.parent?.className === "SoundGroup" ? s.parent : undefined;
  let k = 1;
  if (grp && grp.className === "SoundGroup") k *= grp.num("Volume", 1);
  if (parentGrp) k *= parentGrp.num("Volume", 1);
  return k;
}

const DEFAULTS = { Ambient: "#707070", OutdoorAmbient: "#808080" };

/** Lighting (dodatki), Sky, Atmosphere i efekty obrazu -> WorldData.fx (+ niebo z klasy Sky nadpisuje Lighting.Skybox) */
export function worldFxFromTree(c: FromTree) {
  const { tree, out } = c;
  const lg = tree.service("Lighting");
  const fx: WorldFx = {};
  if (hex(lg.str("Ambient", DEFAULTS.Ambient)) !== DEFAULTS.Ambient) fx.ambient = lg.str("Ambient");
  if (hex(lg.str("OutdoorAmbient", DEFAULTS.OutdoorAmbient)) !== DEFAULTS.OutdoorAmbient) fx.outdoorAmbient = lg.str("OutdoorAmbient");
  if (lg.num("ExposureCompensation")) fx.exposure = lg.num("ExposureCompensation");
  if (lg.isSet("FogColor") && hex(lg.str("FogColor")) !== "#c0c0c0") fx.fogColor = lg.str("FogColor");
  if (lg.num("FogStart") > 0) fx.fogStart = lg.num("FogStart");
  if (lg.num("SunSize", 1) !== 1) fx.sunSize = lg.num("SunSize", 1);
  const on = (cls: string) => tree.ofClass(cls).find((e) => e.parent === lg && e.bool("Enabled", true));
  const sky = on("Sky");
  if (sky) {
    if (sky.str("Skybox")) out.skybox = sky.str("Skybox");
    if (sky.isSet("Color")) out.skyColor = sky.str("Color");
    if (sky.num("StarCount", 3000) !== 3000) fx.stars = sky.num("StarCount", 3000) / 3000;
  }
  const at = on("Atmosphere");
  if (at) fx.atmosphere = { density: at.num("Density", 0.3), offset: at.num("Offset"), color: at.str("Color", "#c7d4e8"), decay: at.str("Decay", "#6a7a99"), haze: at.num("Haze") };
  const bl = on("BloomEffect");
  if (bl) fx.bloom = { intensity: bl.num("Intensity", 0.6), size: bl.num("Size", 24), threshold: bl.num("Threshold", 0.9) };
  const cc = on("ColorCorrectionEffect");
  if (cc) fx.colorCorrection = { brightness: cc.num("Brightness"), contrast: cc.num("Contrast"), saturation: cc.num("Saturation"), tint: cc.str("TintColor", "#ffffff") };
  const sr = on("SunRaysEffect");
  if (sr) fx.sunRays = { intensity: sr.num("Intensity", 0.25), spread: sr.num("Spread", 1) };
  const dof = on("DepthOfFieldEffect");
  if (dof) fx.dof = { focusDistance: dof.num("FocusDistance", 20), inFocusRadius: dof.num("InFocusRadius", 30), farIntensity: dof.num("FarIntensity", 0.5) };
  if (Object.keys(fx).length) (out as WorldData).fx = fx;
}

/** WorldData.fx -> Lighting i efekty (zapis gry otwarty w nowym Studiu bez pola studio3) */
export function worldFxToTree(c: ToTree, set: (svc: string, p: Record<string, unknown>) => void) {
  const f = c.world.fx;
  if (!f) return;
  set("Lighting", { Ambient: f.ambient, OutdoorAmbient: f.outdoorAmbient, ExposureCompensation: f.exposure, FogColor: f.fogColor, FogStart: f.fogStart, SunSize: f.sunSize });
  const lg = c.svc("Lighting");
  const add = (cls: string, p: Record<string, unknown>) => (lg.k ??= []).push(mk(cls, c.claim("fx:" + cls).id, p) as NodeJSON);
  if (f.stars !== undefined) add("Sky", { StarCount: Math.round(f.stars * 3000) });
  if (f.atmosphere) add("Atmosphere", { Density: f.atmosphere.density, Offset: f.atmosphere.offset, Color: f.atmosphere.color, Decay: f.atmosphere.decay, Haze: f.atmosphere.haze });
  if (f.bloom) add("BloomEffect", { Intensity: f.bloom.intensity, Size: f.bloom.size, Threshold: f.bloom.threshold });
  if (f.colorCorrection) add("ColorCorrectionEffect", { Brightness: f.colorCorrection.brightness, Contrast: f.colorCorrection.contrast, Saturation: f.colorCorrection.saturation, TintColor: f.colorCorrection.tint });
  if (f.sunRays) add("SunRaysEffect", { Intensity: f.sunRays.intensity, Spread: f.sunRays.spread });
  if (f.dof) add("DepthOfFieldEffect", { FocusDistance: f.dof.focusDistance, InFocusRadius: f.dof.inFocusRadius, FarIntensity: f.dof.farIntensity });
}
