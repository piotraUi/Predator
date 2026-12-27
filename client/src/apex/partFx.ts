// Apex (oba silniki: WebGL2 i WebGPU): efekty przypięte do klocków ze Studia 3D v2 - wiązki (Beam), smugi (Trail), naklejki i wzory (Decal, Texture),
// reflektory i światła ścian (SpotLight, SurfaceLight). Wszystko rysujemy wspólnym interfejsem renderera (drawBox, drawDecal, addLight),
// więc działa tak samo w WebGL2 i WebGPU. Budżety (shared/worldFx.ts BUDGET): liczba wiązek, smug, naklejek i świateł w klatce jest ograniczona,
// a to, co daleko albo poza ekranem, nie jest rysowane. Stare gry nie mają tych pól, więc nic się w nich nie zmienia.
import type { Part, PartBeam, PartDecal, PartSpot, PartTrail } from "../../../shared/types.ts";
import { BUDGET, hexRgb } from "../../../shared/worldFx.ts";
import { faceFrame } from "./surfaceGui.ts";
import { lookRot, type V3 } from "./math.ts";
import type { DynLight } from "./renderer.ts";

/** to, czego potrzebujemy od renderera (WebGL2 i WebGPU mają to samo) */
export interface FxRenderer {
  drawBox(shape: string, rot: number[], pos: V3, size: V3, color: [number, number, number], alpha?: number, material?: number): void;
  drawDecal(tex: WebGLTexture, rot: number[], pos: V3, w: number, h: number): void;
  makeTexture(canvas: HTMLCanvasElement, repeat?: boolean): WebGLTexture;
  deleteTexture(t: WebGLTexture): void;
  texFor(id: string): WebGLTexture | null;
  inView(x: number, y: number, z: number, r: number, maxDist: number): boolean;
}

/** wartości MAT z renderer.ts (nie importujemy go, żeby moduł dało się testować bez DOM) */
const MAT_PLASTIC = 0;
const MAT_NEON = 1;

export interface FxFrame {
  eye: V3;
  now: number;
  dt: number;
  /** wszystkie klocki gry po id */
  parts: Map<string, Part>;
  /** pokazywane położenie klocka (z tweenem) i jego obrót */
  pos(p: Part): V3;
  rot(p: Part): number[];
  /** dalej niż to nie rysujemy */
  maxDist: number;
}

// ---------- czysta matematyka (testy: partFx.test.ts) ----------

/** punkt w układzie klocka -> świat (rot: macierz 3x3 po wierszach, kolumny = osie klocka) */
export function toWorld(rot: number[], pos: V3, v: V3): V3 {
  return [pos[0] + rot[0] * v[0] + rot[1] * v[1] + rot[2] * v[2], pos[1] + rot[3] * v[0] + rot[4] * v[1] + rot[5] * v[2], pos[2] + rot[6] * v[0] + rot[7] * v[1] + rot[8] * v[2]];
}
/** kierunek (bez przesunięcia) w układzie klocka -> świat */
export function dirToWorld(rot: number[], v: V3): V3 {
  return [rot[0] * v[0] + rot[1] * v[1] + rot[2] * v[2], rot[3] * v[0] + rot[4] * v[1] + rot[5] * v[2], rot[6] * v[0] + rot[7] * v[1] + rot[8] * v[2]];
}

/** punkt krzywej Beziera trzeciego stopnia */
function bezier(p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]];
}

/** punkty wiązki od początku do końca; wygięcie (CurveSize) idzie wzdłuż osi punktów zaczepienia */
export function beamPoints(a: V3, b: V3, n0: V3 | undefined, c0: number, n1: V3 | undefined, c1: number, segments: number): V3[] {
  const k = Math.max(1, Math.min(segments, 24));
  const curved = (n0 && c0) || (n1 && c1);
  const n = curved ? k : Math.min(k, 8);
  const p1: V3 = n0 ? [a[0] + n0[0] * c0, a[1] + n0[1] * c0, a[2] + n0[2] * c0] : a;
  const p2: V3 = n1 ? [b[0] + n1[0] * c1, b[1] + n1[1] * c1, b[2] + n1[2] * c1] : b;
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) out.push(curved ? bezier(a, p1, p2, b, i / n) : [a[0] + (b[0] - a[0]) * (i / n), a[1] + (b[1] - a[1]) * (i / n), a[2] + (b[2] - a[2]) * (i / n)]);
  return out;
}

export interface Seg {
  pos: V3;
  rot: number[];
  size: V3;
  /** 0..1 wzdłuż wiązki (do zwężania i zanikania) */
  t: number;
}

/** odcinki wiązki (cienkie prostopadłościany) z szerokością zmieniającą się od w0 do w1 */
export function beamSegments(points: V3[], w0: number, w1: number): Seg[] {
  const out: Seg[] = [];
  const n = points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[i + 1];
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-4) continue;
    const t = (i + 0.5) / n;
    const w = Math.max(0.02, w0 + (w1 - w0) * t);
    out.push({ pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: lookRot(d), size: [w, w, len * 1.02], t });
  }
  return out;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a: V3): V3 => {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** pasek smugi między dwiema parami punktów (poprzednia i następna próbka): płaski prostopadłościan */
export function trailQuad(a0: V3, b0: V3, a1: V3, b1: V3): { pos: V3; rot: number[]; size: V3 } | null {
  const w0 = sub(b0, a0), w1 = sub(b1, a1);
  const w: V3 = [(w0[0] + w1[0]) / 2, (w0[1] + w1[1]) / 2, (w0[2] + w1[2]) / 2];
  const m0: V3 = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2, (a0[2] + b0[2]) / 2];
  const m1: V3 = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2, (a1[2] + b1[2]) / 2];
  const d = sub(m1, m0);
  const lw = len3(w), ld = len3(d);
  if (lw < 1e-4 || ld < 1e-4) return null;
  const x = nrm(w);
  let n = crs(d, x);
  if (len3(n) < 1e-3 * ld) return null;
  n = nrm(n);
  const z = nrm(crs(x, n)); // prostopadła do x i n, wzdłuż kierunku ruchu
  const zz: V3 = z[0] * d[0] + z[1] * d[1] + z[2] * d[2] < 0 ? [-z[0], -z[1], -z[2]] : z;
  // macierz po wierszach; kolumny = osie x, n, z
  return { pos: [(m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2, (m0[2] + m1[2]) / 2], rot: [x[0], n[0], zz[0], x[1], n[1], zz[1], x[2], n[2], zz[2]], size: [lw, 0.04, ld * 1.05] };
}

/** historia punktów smugi: dodaje próbkę, gdy punkt przesunął się o `minLength`; stare (starsze niż `life`) znikają */
export class TrailHistory {
  samples: { t: number; a: V3; b: V3 }[] = [];
  push(now: number, a: V3, b: V3, minLength: number, life: number) {
    const last = this.samples[this.samples.length - 1];
    if (!last || len3(sub(a, last.a)) >= minLength || len3(sub(b, last.b)) >= minLength) {
      this.samples.push({ t: now, a, b });
      if (this.samples.length > BUDGET.trailSamples) this.samples.shift();
    }
    while (this.samples.length && now - this.samples[0].t > life * 1000) this.samples.shift();
  }
}

/** reflektor / światło ściany -> światło dla renderera (kierunek wzdłuż normalnej ściany klocka) */
export function spotToLight(p: Part, s: PartSpot, rot: number[], pos: V3): DynLight {
  const f = faceFrame(p, s.face, rot, pos, 0.05);
  const c = hexRgb(s.color);
  // Roblox: Angle to pełny kąt stożka; silnik podaje połowę w radianach (największy sensowny stożek ~80 stopni)
  const half = Math.min((s.angle / 2) * (Math.PI / 180), 1.4);
  return { pos: f.center, color: c, intensity: s.brightness * (s.surface ? 0.8 : 1), range: s.range, dir: f.normal, cone: Math.max(0.05, half) };
}

// ---------- rysowanie ----------

interface DecalTex { key: string; tex: WebGLTexture | null; own: boolean }

function tintedCanvas(src: HTMLCanvasElement, d: PartDecal, aspect: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = Math.max(64, Math.min(1024, Math.round(512 / Math.max(0.1, aspect))));
  const x = c.getContext("2d")!;
  // powtarzany wzór (Texture): tyle kafelków, ile mieści się w ścianie (najwyżej 8 w każdą stronę)
  const tu = d.tile ? Math.max(1, Math.min(8, Math.round(d.tile[0]))) : 1;
  const tv = d.tile ? Math.max(1, Math.min(8, Math.round(d.tile[1]))) : 1;
  const paint = () => {
    const w = c.width / tu, h = c.height / tv;
    for (let i = 0; i < tu; i++) for (let j = 0; j < tv; j++) x.drawImage(src, i * w, j * h, w, h);
  };
  x.globalAlpha = 1 - (d.transparency ?? 0);
  paint();
  if (d.color) {
    // odcień: mnożenie kolorem, potem przywrócenie przezroczystości z oryginału
    x.globalAlpha = 1;
    x.globalCompositeOperation = "multiply";
    x.fillStyle = d.color;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = "destination-in";
    x.globalAlpha = 1 - (d.transparency ?? 0);
    paint();
  }
  return c;
}

export class PartFx {
  private beamParts = new Set<string>();
  private trailParts = new Set<string>();
  private decalParts = new Set<string>();
  private spotParts = new Set<string>();
  private trails = new Map<string, TrailHistory[]>();
  private decalTex = new Map<string, DecalTex>();
  private seenDecals = new Set<string>();
  /** do statystyk i testów: ile rzeczy narysowano w ostatniej klatce */
  stats = { beams: 0, trails: 0, decals: 0, spots: 0 };

  constructor(private r: FxRenderer) {}

  /** czy gra ma w ogóle jakiekolwiek takie efekty (szybkie wyjście dla starych gier) */
  get active() {
    return this.beamParts.size + this.trailParts.size + this.decalParts.size + this.spotParts.size > 0;
  }

  set(p: Part) {
    const mark = (set: Set<string>, on: boolean) => (on ? set.add(p.id) : set.delete(p.id));
    mark(this.beamParts, !!p.beams?.length);
    mark(this.trailParts, !!p.trails?.length);
    mark(this.decalParts, !!p.decals?.length);
    mark(this.spotParts, !!p.spots?.length);
    if (!p.trails?.length) this.trails.delete(p.id);
  }

  remove(id: string) {
    this.beamParts.delete(id);
    this.trailParts.delete(id);
    this.decalParts.delete(id);
    this.spotParts.delete(id);
    this.trails.delete(id);
  }

  /** światła reflektorów w pobliżu (do wspólnej listy świateł); posortowane przez wywołującego */
  spotLights(f: FxFrame): { d2: number; light: DynLight }[] {
    const out: { d2: number; light: DynLight }[] = [];
    if (!this.spotParts.size) return out;
    for (const id of this.spotParts) {
      const p = f.parts.get(id);
      if (!p) {
        this.remove(id);
        continue;
      }
      if (p.transparency >= 0.999) continue;
      const pos = f.pos(p);
      const d2 = (pos[0] - f.eye[0]) ** 2 + (pos[1] - f.eye[1]) ** 2 + (pos[2] - f.eye[2]) ** 2;
      if (d2 > 160 * 160) continue;
      const rot = f.rot(p);
      for (const s of p.spots ?? []) if (s.brightness > 0) out.push({ d2, light: spotToLight(p, s, rot, pos) });
    }
    out.sort((a, b) => a.d2 - b.d2);
    return out.slice(0, BUDGET.spots);
  }

  /** wiązki, smugi i naklejki - raz na klatkę, przed renderer.render */
  draw(f: FxFrame) {
    this.stats = { beams: 0, trails: 0, decals: 0, spots: 0 };
    if (!this.beamParts.size && !this.trailParts.size && !this.decalParts.size) return;
    this.drawBeams(f);
    this.drawTrails(f);
    this.drawDecals(f);
    this.endDecals();
  }

  private dist(f: FxFrame, v: V3) {
    return Math.hypot(v[0] - f.eye[0], v[1] - f.eye[1], v[2] - f.eye[2]);
  }

  private drawBeams(f: FxFrame) {
    // najbliższe najpierw, ale tylko BUDGET.beams naraz
    const list: { p: Part; b: PartBeam; a: V3; e: V3; d: number }[] = [];
    for (const id of this.beamParts) {
      const p = f.parts.get(id);
      if (!p) {
        this.remove(id);
        continue;
      }
      const pos = f.pos(p), rot = f.rot(p);
      for (const b of p.beams ?? []) {
        const to = b.to ? f.parts.get(b.to) : p;
        if (!to) continue;
        const a = toWorld(rot, pos, b.a);
        const e = to === p ? toWorld(rot, pos, b.b) : toWorld(f.rot(to), f.pos(to), b.b);
        const mid: V3 = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2];
        const radius = len3(sub(e, a)) / 2 + Math.max(b.w0, b.w1) + Math.abs(b.c0 ?? 0) + Math.abs(b.c1 ?? 0);
        if (!this.r.inView(mid[0], mid[1], mid[2], radius, f.maxDist)) continue;
        list.push({ p, b, a, e, d: this.dist(f, mid) });
      }
    }
    list.sort((x, y) => x.d - y.d);
    for (const it of list.slice(0, BUDGET.beams)) {
      const { b } = it;
      const rot = f.rot(it.p), toPart = b.to ? f.parts.get(b.to) : it.p;
      const n0 = b.n0 ? dirToWorld(rot, b.n0) : undefined;
      const n1 = b.n1 ? dirToWorld(toPart ? f.rot(toPart) : rot, b.n1) : undefined;
      // ciężkie wygięcia i długie wiązki rysujemy z mniejszą liczbą odcinków, gdy są daleko
      const seg = it.d > 80 ? Math.min(b.segments ?? 10, 6) : b.segments ?? 10;
      const pts = beamPoints(it.a, it.e, n0, b.c0 ?? 0, n1, b.c1 ?? 0, seg);
      const col = hexRgb(b.color);
      const glow = b.glow ?? 1;
      const alpha = 1 - (b.transparency ?? 0);
      for (const s of beamSegments(pts, b.w0, b.w1)) this.r.drawBox("box", s.rot, s.pos, s.size, col, alpha, glow >= 0.5 ? MAT_NEON : MAT_PLASTIC);
      this.stats.beams++;
    }
  }

  private drawTrails(f: FxFrame) {
    let drawn = 0;
    for (const id of this.trailParts) {
      const p = f.parts.get(id);
      if (!p) {
        this.remove(id);
        continue;
      }
      const defs = p.trails ?? [];
      let hist = this.trails.get(id);
      if (!hist || hist.length !== defs.length) this.trails.set(id, (hist = defs.map(() => new TrailHistory())));
      const pos = f.pos(p), rot = f.rot(p);
      // smuga rośnie tylko, gdy klocek jest blisko gracza (daleko nie opłaca się liczyć)
      const near = this.dist(f, pos) < f.maxDist;
      for (let i = 0; i < defs.length; i++) {
        const t: PartTrail = defs[i], h = hist[i];
        if (near) h.push(f.now, toWorld(rot, pos, t.a), toWorld(rot, pos, t.b), t.minLength ?? 0.1, t.life);
        else h.samples.length = 0;
        if (h.samples.length < 2 || drawn >= BUDGET.trails) continue;
        const col = hexRgb(t.color);
        for (let k = 1; k < h.samples.length; k++) {
          const s0 = h.samples[k - 1], s1 = h.samples[k];
          const q = trailQuad(s0.a, s0.b, s1.a, s1.b);
          if (!q) continue;
          const age = Math.min(1, (f.now - s1.t) / (t.life * 1000));
          const alpha = (1 - (t.transparency ?? 0)) * (1 - age) * 0.9;
          if (alpha < 0.02) continue;
          this.r.drawBox("box", q.rot, q.pos, q.size, col, alpha, (t.glow ?? 0) >= 0.5 ? MAT_NEON : MAT_PLASTIC);
        }
        drawn++;
        this.stats.trails++;
      }
    }
  }

  private drawDecals(f: FxFrame) {
    let drawn = 0;
    for (const id of this.decalParts) {
      const p = f.parts.get(id);
      if (!p) {
        this.remove(id);
        continue;
      }
      if (p.transparency >= 0.999 || drawn >= BUDGET.decals) continue;
      const pos = f.pos(p);
      if (!this.r.inView(pos[0], pos[1], pos[2], Math.max(p.sx, p.sy, p.sz) / 2 + 1, Math.min(f.maxDist, 150))) continue;
      const rot = f.rot(p);
      (p.decals ?? []).forEach((d, i) => {
        const fr = faceFrame(p, d.face, rot, pos, 0.03 + i * 0.006);
        if (fr.w < 0.05 || fr.h < 0.05) return;
        const key = `${id}#${i}`;
        const tex = this.decalTexture(key, d, fr.w / fr.h);
        if (!tex) return;
        this.seenDecals.add(key);
        this.r.drawDecal(tex, fr.m, fr.center, fr.w, fr.h);
        drawn++;
        this.stats.decals++;
      });
    }
  }

  private decalTexture(key: string, d: PartDecal, aspect: number): WebGLTexture | null {
    // bez odcienia, przezroczystości i kafelków wystarczy wspólna tekstura wzoru
    const plain = !d.color && !d.transparency && !d.tile;
    if (plain) return this.r.texFor(d.img);
    const ck = JSON.stringify([d, Math.round(aspect * 10)]);
    const got = this.decalTex.get(key);
    if (got && got.key === ck && got.tex) return got.tex;
    // własny obraz może jeszcze się wczytywać: próbujemy dopiero co jakiś czas
    const src = this.canvasFor(d.img);
    if (!src) return got?.tex ?? null;
    if (got?.tex) this.r.deleteTexture(got.tex);
    const tex = this.r.makeTexture(tintedCanvas(src, d, aspect), false);
    this.decalTex.set(key, { key: ck, tex, own: true });
    return tex;
  }

  /** tymczasowy hak do testów i przeglądarki: źródło obrazu wzoru */
  canvasFor: (id: string) => HTMLCanvasElement | null = () => null;

  private endDecals() {
    for (const [k, d] of this.decalTex)
      if (!this.seenDecals.has(k)) {
        if (d.tex) this.r.deleteTexture(d.tex);
        this.decalTex.delete(k);
      }
    this.seenDecals.clear();
  }

  dispose() {
    for (const d of this.decalTex.values()) if (d.tex) this.r.deleteTexture(d.tex);
    this.decalTex.clear();
  }
}
