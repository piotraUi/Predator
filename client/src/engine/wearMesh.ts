// Gładkie modele włosów, czapek i dodatków (z Blendera, art/avatar/) - wspólne dla Babylona i Apexa.
// Dane (wearData.ts) są doczytywane w tle; dopóki ich nie ma, awatary mają stare klockowe dodatki.
// Włosy i czapki mają początek układu w środku głowy, plecy i szyja - w środku tułowia.
import { inflateSync } from "fflate";
import type { WearPartMeta } from "./wearData.ts";

/** jak czapka obchodzi się z włosami: none = całe, cover = schowane pod czapką, band = przyklepane pod opaską, full = bez włosów */
export type WearCut = "none" | "cover" | "band" | "full";

export interface WearPart {
  /** klucz siatki (do współdzielenia między postaciami) */
  key: string;
  /** "#rrggbb" albo "hair" = kolor włosów gracza */
  color: string;
  alpha: number;
  emissive: boolean;
  /** część ruchoma (śmigło, płomień, aureola): punkt obrotu; wierzchołki są względem niego */
  spin: [number, number, number] | null;
  positions: Float32Array;
  normals: Float32Array;
  /** u = jasność (do paska cieniowania), v = 0.5 */
  uvs: Float32Array;
  indices: Uint16Array;
}

/** wymiary fryzury po przycięciu - do dopasowania dodatków na głowie */
export interface WearFit {
  top: number;
  base: number;
  side: number;
}
const BALD_FIT: WearFit = { top: 0.6, base: 0.6, side: 0.6 };

let data: { meta: Record<string, WearPartMeta[]>; bin: Uint8Array } | null = null;
let loading: Promise<boolean> | null = null;

export const wearReady = () => !!data;

export function loadWear(): Promise<boolean> {
  loading ??= import("./wearData.ts").then(
    (m) => {
      const raw = atob(m.WEAR_DATA);
      const packed = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) packed[i] = raw.charCodeAt(i);
      data = { meta: m.WEAR_META, bin: inflateSync(packed) };
      return true;
    },
    (e) => {
      console.warn("Nie udało się wczytać modeli dodatków", e);
      loading = null;
      return false;
    },
  );
  return loading;
}

function decode(m: WearPartMeta, key: string): WearPart {
  const bin = data!.bin;
  const [vo, n] = m.v;
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), uvs = new Float32Array(n * 2);
  let at = vo;
  for (let k = 0; k < 3; k++) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = (v + (bin[at + i] | (bin[at + n + i] << 8))) & 0xffff;
      positions[i * 3 + k] = ((v << 16) >> 16) / 1024;
    }
    at += n * 2;
  }
  for (let k = 0; k < 4; k++) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = (v + bin[at + i]) & 0xff;
      if (k < 3) normals[i * 3 + k] = ((v << 24) >> 24) / 127;
      else {
        uvs[i * 2] = v / 255;
        uvs[i * 2 + 1] = 0.5;
      }
    }
    at += n;
  }
  const [io, count] = m.i;
  const indices = new Uint16Array(count);
  let v = 0;
  for (let i = 0; i < count; i++) {
    v = (v + (bin[io + i] | (bin[io + count + i] << 8))) & 0xffff;
    indices[i] = v;
  }
  return { key, color: m.c, alpha: m.a ?? 1, emissive: !!m.e, spin: m.s ?? null, positions, normals, uvs, indices };
}

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
/** ściśnięcie: do `knee` bez zmian, dalej proporcjonalnie (obły kształt zostaje obły), nigdy ponad `lim` */
const soft = (v: number, knee: number, k: number, lim: number) => {
  const a = Math.abs(v);
  return a <= knee ? v : Math.sign(v) * Math.min(lim, knee + (a - knee) * k);
};

/** przycina / przyklepuje włosy pod czapkę */
function trim(p: WearPart, cut: "cover" | "band"): WearPart {
  const src = p.positions;
  const pos = src.slice();
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (cut === "cover") {
      const t = smooth((y - 0.16) / 0.14);
      if (t > 0) {
        // wnętrze korony czapki: zaokrąglony kwadrat
        const r = Math.pow(Math.pow(Math.abs(x) / 0.688, 7) + Math.pow(Math.abs(z) / 0.688, 7), 1 / 7);
        if (r > 1) {
          x += (x / r - x) * t;
          z += (z / r - z) * t;
        }
        y = Math.min(y, 0.34);
      }
    } else {
      if (y > 0.7) y = soft(y, 0.66, 0.68, 1.12);
      const t = smooth((y + 0.5) / 0.3);
      x += (soft(x, 0.66, 0.74, 0.9) - x) * t;
      z += (soft(z, 0.68, 0.74, 0.96) - z) * t;
    }
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
  }
  let indices = p.indices;
  if (cut === "cover") {
    const keep: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (Math.min(src[a * 3 + 1], src[b * 3 + 1], src[c * 3 + 1]) < 0.33) keep.push(a, b, c);
    }
    indices = Uint16Array.from(keep);
  }
  return { ...p, positions: pos, indices };
}

function measure(parts: WearPart[]): WearFit {
  const fit = { ...BALD_FIT };
  for (const p of parts) {
    const v = p.positions;
    for (let i = 0; i < v.length; i += 3) {
      const x = Math.abs(v[i]), y = v[i + 1], z = v[i + 2];
      if (x < 0.45 && Math.abs(z) < 0.45) fit.top = Math.max(fit.top, y);
      if (x < 0.5 && Math.abs(z) < 0.3) fit.base = Math.max(fit.base, y);
      if (y > 0.1 && y < 0.5 && z > -0.5 && z < 0.3) fit.side = Math.max(fit.side, x);
    }
  }
  return fit;
}

const cache = new Map<string, { parts: WearPart[]; fit: WearFit } | null>();

/** model przedmiotu: id = "hair:hair-bob", "hat:cap", "back:jetpack", "neck:tie"; null = brak danych */
export function wearModel(id: string, cut: "none" | "cover" | "band" = "none"): { parts: WearPart[]; fit: WearFit } | null {
  if (!data) return null;
  const key = `${id}:${cut}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    const meta = Object.prototype.hasOwnProperty.call(data.meta, id) ? data.meta[id] : null;
    if (!meta) hit = null;
    else {
      let parts = meta.map((m, i) => decode(m, `${key}:${i}`));
      if (cut !== "none") parts = parts.map((p) => trim(p, cut)).filter((p) => p.indices.length);
      hit = { parts, fit: id.startsWith("hair:") ? measure(parts) : BALD_FIT };
    }
    cache.set(key, hit);
  }
  return hit;
}

const HALOS = new Set(["halo", "ltd-galaxyhalo"]);
/** czapki stojące na czubku: nie rozciągamy ich, tylko stawiamy wyżej */
const PERCH = new Set(["party", "tophat", "crown", "predatorcrown", "ltd-icecrown", "icecream"]);
/** `style` to wynik hatHairCut: czapki-dodatki ("none") też przyklepują włosy, żeby opaski nie ginęły w fryzurze */
export function wearCut(hat: string | undefined | null, style: "none" | "cover" | "full"): WearCut {
  return style === "none" && hat && hat !== "none" && !HALOS.has(hat) ? "band" : style;
}

/** dopasowanie czapki do fryzury: skala względem środka głowy i przesunięcie w górę */
export function hatPlace(hat: string, style: "none" | "cover" | "full", fit: WearFit): { sx: number; sy: number; dy: number } {
  if (HALOS.has(hat)) return { sx: 1, sy: 1, dy: Math.max(0, fit.top - 0.7) };
  if (style !== "none" || fit === BALD_FIT || fit.base <= 0.6) return { sx: 1, sy: 1, dy: 0 };
  const sx = Math.max(1, Math.min(1.3, (fit.side + 0.01) / 0.655)), sy = Math.max(1, Math.min(1.38, fit.base / 0.65));
  if (PERCH.has(hat)) return { sx: Math.min(1.14, sx), sy: 1, dy: Math.max(0, fit.base - 0.66) };
  return { sx, sy, dy: 0 };
}

export const BALD_WEAR: WearFit = BALD_FIT;

let ramp: HTMLCanvasElement | null = null;
/** pasek cieniowania: u = 0 ciemny zakamarek, u = 1 pełny kolor */
export function shadeRamp(): HTMLCanvasElement {
  if (ramp) return ramp;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 4;
  const ctx = c.getContext("2d")!;
  for (let x = 0; x < 256; x++) {
    const v = Math.round(255 * Math.min(1, 0.36 + 0.72 * (x / 255)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 4);
  }
  return (ramp = c);
}

/** kolor części (włosy w kolorze gracza są lekko rozjaśniane, bo pasek cieniowania je przyciemnia) */
export function partColor(p: WearPart, hairColor: string): [number, number, number] {
  const tint = p.color === "hair";
  const hex = tint ? (/^#[0-9a-fA-F]{6}$/.test(hairColor) ? hairColor : "#4a2f1b") : p.color;
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => (tint ? Math.min(1, (v / 255) * 1.14 + 0.018) : v / 255);
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
}

if (typeof window !== "undefined") void loadWear();
