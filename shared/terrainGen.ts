// Generator krajobrazu dla asystenta AI: wzgórza, góry, wyspa, kanion, lawa. Ten sam format co teren malowany w Studiu.
import type { Terrain } from "./types.ts";
import { TERRAIN_LIMITS, TerrainGrid } from "./terrain.ts";

export const TERRAIN_STYLES = ["hills", "mountains", "island", "canyon", "lava", "flat"] as const;
export type TerrainStyle = (typeof TERRAIN_STYLES)[number];

export interface TerrainGenOptions {
  style: TerrainStyle;
  /** szerokość w kratkach */
  n?: number;
  cell?: number;
  /** największa wysokość */
  height?: number;
  seed?: number;
  /** poziom wody (brak = styl decyduje: wyspa ma morze) */
  water?: number;
  cx?: number;
  cz?: number;
}

/** deterministyczny szum wartościowy */
function noise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const value = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = smooth(x - xi), fy = smooth(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  /** szum o wielu skalach, wynik 0..1 */
  return (x: number, y: number, octaves = 4) => {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += value(x * f, y * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  };
}

const GRASS = 0, SAND = 1, ROCK = 2, SNOW = 3, DIRT = 4, LAVA = 5;

export function generateTerrain(o: TerrainGenOptions): Terrain {
  const L = TERRAIN_LIMITS;
  const n = Math.max(L.minN, Math.min(L.maxN, Math.round(o.n ?? 128)));
  const cell = Math.max(L.minCell, Math.min(L.maxCell, o.cell ?? 4));
  const top = Math.max(1, Math.min(L.maxHeight / 2, o.height ?? 40));
  const g = new TerrainGrid(n, cell, o.cx ?? 0, o.cz ?? 0);
  const nz = noise(Math.round(o.seed ?? 1));
  const style = o.style;
  const water = o.water ?? (style === "island" ? 2 : undefined);
  // wysokość wierzchołka (i, j) względem środka
  const at = (i: number, j: number) => {
    const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
    const r = Math.hypot(u, v);
    const s = 5 / (1 + n / 64);
    switch (style) {
      case "flat":
        return 0;
      case "hills":
        return Math.max(0, nz(i / n * s * 1.6, j / n * s * 1.6, 4) - 0.25) * top * 1.4;
      case "mountains": {
        const ridge = 1 - Math.abs(nz(i / n * s * 1.4, j / n * s * 1.4, 5) * 2 - 1);
        return Math.pow(ridge, 1.8) * top;
      }
      case "island": {
        const shore = Math.max(0, 1 - Math.pow(r / 0.95, 2.2));
        return (shore * (0.55 + nz(i / n * s * 2, j / n * s * 2, 4) * 0.9) - 0.12) * top - 3;
      }
      case "canyon": {
        const bend = (nz(i / n * s, 0.5, 2) - 0.5) * 0.9;
        const d = Math.abs(u - bend);
        const wall = Math.min(1, Math.pow(d / 0.28, 2));
        return top * 0.15 + (top * 0.85 * wall) * (0.8 + nz(i / n * s * 3, j / n * s * 3, 3) * 0.4) - top * 0.1;
      }
      case "lava":
        return nz(i / n * s * 1.8, j / n * s * 1.8, 4) * top * 0.9;
    }
  };
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) g.h[j * (n + 1) + i] = at(i, j);
  // materiały i woda według wysokości i nachylenia
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const h = (g.h[j * (n + 1) + i] + g.h[j * (n + 1) + i + 1] + g.h[(j + 1) * (n + 1) + i] + g.h[(j + 1) * (n + 1) + i + 1]) / 4;
      const slope = Math.max(Math.abs(g.h[j * (n + 1) + i + 1] - g.h[j * (n + 1) + i]), Math.abs(g.h[(j + 1) * (n + 1) + i] - g.h[j * (n + 1) + i])) / cell;
      const k = j * n + i;
      const rel = h / top;
      let m = GRASS;
      if (style === "canyon") m = slope > 0.9 || rel > 0.6 ? ROCK : DIRT;
      else if (style === "lava") m = rel < 0.28 ? LAVA : rel < 0.5 ? ROCK : DIRT;
      else if (water !== undefined && h < water + 1.2) m = SAND;
      else if (slope > 1.1 || rel > 0.55) m = ROCK;
      if (style === "mountains" && rel > 0.78) m = SNOW;
      g.m[k] = m;
      if (water !== undefined && h < water) g.w[k] = water;
    }
  return g.encode();
}
