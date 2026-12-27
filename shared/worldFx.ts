// Studio 3D v2 -> Apex: dodatkowe pola WorldData (Part.beams / trails / decals / spots / click / checkpoint / teleport, WorldData.fx)
// i ich czyszczenie (sanitizeWorld). Pola są dodatkowe: stare gry ich nie mają i działają tak samo jak dawniej.
import type { PartBeam, PartDecal, PartFace, PartSpot, PartTrail, WorldFx } from "./types.ts";
import { PART_TEXTURES } from "./types.ts";

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FACES: PartFace[] = ["front", "back", "left", "right", "top", "bottom"];
/** najwięcej takich dodatków na jednym klocku (reszta jest odrzucana) */
export const MAX_BEAMS = 4;
export const MAX_TRAILS = 2;
export const MAX_DECALS = 6;
export const MAX_SPOTS = 3;
/** najwięcej naraz rysowanych w jednej klatce (najbliższe gracza) - budżet wydajności Apex */
export const BUDGET = { beams: 24, trails: 12, decals: 96, spots: 6, trailSamples: 24 } as const;

const n = (v: unknown, lo: number, hi: number, def: number) => {
  const x = typeof v === "number" && Number.isFinite(v) ? v : def;
  return Math.min(hi, Math.max(lo, x));
};
const color = (v: unknown, def: string) => (typeof v === "string" && COLOR_RE.test(v) ? v : def);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const vec = (v: unknown, lim = 5000): [number, number, number] | undefined =>
  Array.isArray(v) && v.length >= 3 ? [n(v[0], -lim, lim, 0), n(v[1], -lim, lim, 0), n(v[2], -lim, lim, 0)] : undefined;
const face = (v: unknown): PartFace => (FACES.includes(v as PartFace) ? (v as PartFace) : "front");
const imgOk = (v: unknown): v is string => typeof v === "string" && (PART_TEXTURES.some((t) => t.id === v) || /^img:[a-z0-9]{1,16}$/i.test(v));
const r2 = (x: number) => Math.round(x * 100) / 100;

export function sanitizeBeams(raw: unknown): PartBeam[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PartBeam[] = [];
  for (const r of raw.slice(0, MAX_BEAMS)) {
    const b = rec(r);
    const a = vec(b?.a), c = vec(b?.b);
    if (!b || !a || !c) continue;
    const o: PartBeam = { a, b: c, color: color(b.color, "#7ad7ff"), w0: r2(n(b.w0, 0, 50, 0.5)), w1: r2(n(b.w1, 0, 50, 0.5)) };
    if (typeof b.to === "string" && b.to) o.to = b.to.slice(0, 40);
    const n0 = vec(b.n0, 1), n1 = vec(b.n1, 1);
    if (n0) o.n0 = n0;
    if (n1) o.n1 = n1;
    if (typeof b.transparency === "number" && b.transparency > 0) o.transparency = r2(n(b.transparency, 0, 1, 0));
    const glow = typeof b.glow === "number" ? r2(n(b.glow, 0, 1, 1)) : 1;
    if (glow !== 1) o.glow = glow;
    if (typeof b.segments === "number" && b.segments !== 10) o.segments = Math.round(n(b.segments, 1, 100, 10));
    if (typeof b.c0 === "number" && b.c0) o.c0 = r2(n(b.c0, -50, 50, 0));
    if (typeof b.c1 === "number" && b.c1) o.c1 = r2(n(b.c1, -50, 50, 0));
    out.push(o);
  }
  return out.length ? out : undefined;
}

export function sanitizeTrails(raw: unknown): PartTrail[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PartTrail[] = [];
  for (const r of raw.slice(0, MAX_TRAILS)) {
    const t = rec(r);
    const a = vec(t?.a), b = vec(t?.b);
    if (!t || !a || !b) continue;
    const o: PartTrail = { a, b, color: color(t.color, "#ffffff"), life: r2(n(t.life, 0.1, 10, 1)) };
    if (typeof t.transparency === "number" && t.transparency > 0) o.transparency = r2(n(t.transparency, 0, 1, 0));
    if (typeof t.glow === "number" && t.glow > 0) o.glow = r2(n(t.glow, 0, 1, 0));
    if (typeof t.minLength === "number" && t.minLength !== 0.1) o.minLength = r2(n(t.minLength, 0.01, 10, 0.1));
    out.push(o);
  }
  return out.length ? out : undefined;
}

export function sanitizeDecals(raw: unknown): PartDecal[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PartDecal[] = [];
  for (const r of raw.slice(0, MAX_DECALS)) {
    const d = rec(r);
    if (!d || !imgOk(d.img)) continue;
    const o: PartDecal = { img: d.img, face: face(d.face) };
    if (typeof d.color === "string" && COLOR_RE.test(d.color) && d.color.toLowerCase() !== "#ffffff") o.color = d.color;
    if (typeof d.transparency === "number" && d.transparency > 0) o.transparency = r2(n(d.transparency, 0, 1, 0));
    if (Array.isArray(d.tile) && d.tile.length >= 2) o.tile = [r2(n(d.tile[0], 0.1, 512, 4)), r2(n(d.tile[1], 0.1, 512, 4))];
    out.push(o);
  }
  return out.length ? out : undefined;
}

export function sanitizeSpots(raw: unknown): PartSpot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PartSpot[] = [];
  for (const r of raw.slice(0, MAX_SPOTS)) {
    const s = rec(r);
    if (!s) continue;
    const o: PartSpot = {
      color: color(s.color, "#ffffff"), range: r2(n(s.range, 1, 200, 30)), brightness: r2(n(s.brightness, 0, 10, 2)),
      angle: r2(n(s.angle, 1, 180, 45)), face: face(s.face),
    };
    if (s.surface === true) o.surface = true;
    if (s.shadow === true) o.shadow = true;
    out.push(o);
  }
  return out.length ? out : undefined;
}

export function sanitizeTeleport(raw: unknown): { to?: string; place?: string } | undefined {
  const t = rec(raw);
  if (!t) return undefined;
  const o: { to?: string; place?: string } = {};
  if (typeof t.to === "string" && t.to) o.to = t.to.slice(0, 40);
  if (typeof t.place === "string" && t.place) o.place = t.place.slice(0, 40);
  return o.to || o.place ? o : undefined;
}

export function sanitizeFx(raw: unknown): WorldFx | undefined {
  const f = rec(raw);
  if (!f) return undefined;
  const o: WorldFx = {};
  if (typeof f.ambient === "string" && COLOR_RE.test(f.ambient)) o.ambient = f.ambient;
  if (typeof f.outdoorAmbient === "string" && COLOR_RE.test(f.outdoorAmbient)) o.outdoorAmbient = f.outdoorAmbient;
  if (typeof f.exposure === "number" && f.exposure) o.exposure = r2(n(f.exposure, -3, 3, 0));
  if (typeof f.fogColor === "string" && COLOR_RE.test(f.fogColor)) o.fogColor = f.fogColor;
  if (typeof f.fogStart === "number" && f.fogStart > 0) o.fogStart = n(f.fogStart, 0, 2000, 0);
  if (typeof f.sunSize === "number" && f.sunSize !== 1) o.sunSize = r2(n(f.sunSize, 0, 5, 1));
  if (typeof f.stars === "number" && f.stars !== 1) o.stars = r2(n(f.stars, 0, 2, 1));
  const a = rec(f.atmosphere);
  if (a) o.atmosphere = { density: r2(n(a.density, 0, 1, 0.3)), offset: r2(n(a.offset, 0, 1, 0)), color: color(a.color, "#c7d4e8"), decay: color(a.decay, "#6a7a99"), haze: r2(n(a.haze, 0, 10, 0)) };
  const b = rec(f.bloom);
  if (b) o.bloom = { intensity: r2(n(b.intensity, 0, 3, 0.6)), size: r2(n(b.size, 0, 100, 24)), threshold: r2(n(b.threshold, 0, 4, 0.9)) };
  const cc = rec(f.colorCorrection);
  if (cc) o.colorCorrection = { brightness: r2(n(cc.brightness, -1, 1, 0)), contrast: r2(n(cc.contrast, -1, 1, 0)), saturation: r2(n(cc.saturation, -1, 1, 0)), tint: color(cc.tint, "#ffffff") };
  const sr = rec(f.sunRays);
  if (sr) o.sunRays = { intensity: r2(n(sr.intensity, 0, 1, 0.25)), spread: r2(n(sr.spread, 0, 1, 1)) };
  const d = rec(f.dof);
  if (d) o.dof = { focusDistance: r2(n(d.focusDistance, 0, 500, 20)), inFocusRadius: r2(n(d.inFocusRadius, 0, 500, 30)), farIntensity: r2(n(d.farIntensity, 0, 1, 0.5)) };
  return Object.keys(o).length ? o : undefined;
}

/** kolor #rrggbb -> [r, g, b] 0..1 */
export function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0xffffff;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
