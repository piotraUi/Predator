// Import modeli .obj (np. z Blendera) do siatek klocków (shared/meshes.ts) - razem z kolorami:
// materiały z pliku .mtl (usemtl + Kd) albo kolory wierzchołków (`v x y z r g b`). Trójkąty są grupowane po kolorze
// (PartMesh.c, najwyżej MAX_MESH_COLORS grup), więc model wygląda jak w Blenderze bez tekstur.
import { encodeMesh, type PartMesh } from "../meshes.ts";

type V = [number, number, number];

export interface ImportedMesh {
  mesh: PartMesh;
  /** proporcje modelu: największy wymiar = 1 */
  size: V;
  /** prawdziwe wymiary modelu w jednostkach pliku */
  span: V;
  /** ile trójkątów */
  tris: number;
}

/** tyle kolorów najwyżej mieści siatka (sanitizeMeshes) */
export const MAX_MESH_COLORS = 64;
const MAX_POINTS = 65000;
const MAX_TRIS = 150_000;

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
const toHex = (c: V) => "#" + c.map(hex2).join("");
const linearToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
/** kolor liniowy 0-1 (glTF baseColorFactor, Kd z Blendera) -> #rrggbb */
export const linearToHex = (c: V) => toHex(c.map(linearToSrgb) as V);
const rgbOf = (hex: string): V => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as V;

/** Kolory materiałów z pliku .mtl (Kd). Blender zapisuje Kd liniowo, więc dla jego plików wracamy do sRGB - kolor jak w próbniku. */
export function parseMtl(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const linear = /^#\s*Blender/im.test(text);
  let cur = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("newmtl ")) cur = line.slice(7).trim();
    else if (cur && /^Kd\s/.test(line)) {
      const v = line.split(/\s+/).slice(1, 4).map(Number);
      if (v.length === 3 && v.every(Number.isFinite)) out[cur] = toHex((linear ? v.map(linearToSrgb) : v) as V);
    }
  }
  return out;
}

/** do MAX_MESH_COLORS grup: najrzadsze kolory dołączają do najbliższego z zostających */
function limitColors(counts: Map<string, number>): Map<string, string> {
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const keep = sorted.slice(0, MAX_MESH_COLORS);
  const map = new Map<string, string>();
  for (const c of keep) map.set(c, c);
  for (const c of sorted.slice(MAX_MESH_COLORS)) {
    const [r, g, b] = rgbOf(c);
    let best = keep[0], d = Infinity;
    for (const k of keep) {
      const [r2, g2, b2] = rgbOf(k);
      const dd = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
      if (dd < d) (d = dd), (best = k);
    }
    map.set(c, best);
  }
  return map;
}

export function packMesh(points: V[], tris: number[], colors?: (string | undefined)[]): ImportedMesh {
  if (!tris.length) throw new Error("w pliku nie ma żadnych ścian");
  if (points.length > MAX_POINTS || tris.length / 3 > MAX_TRIS) throw new Error("model ma za dużo ścian - uprość go (np. w Blenderze: Decimate)");
  const min: V = [Infinity, Infinity, Infinity], max: V = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], p[k])), (max[k] = Math.max(max[k], p[k]));
  const span = [0, 1, 2].map((k) => max[k] - min[k] || 1e-3) as V;
  const big = Math.max(...span);
  const unit = points.map((p) => p.map((c, k) => (c - (min[k] + max[k]) / 2) / span[k]) as V);
  const size = span.map((s) => s / big) as V;
  const n = tris.length / 3;
  if (!colors || colors.every((c) => !c)) return { mesh: encodeMesh(unit, tris), size, span, tris: n };
  // trójkąty posortowane po kolorze: [kolor, ile] w kolejności pierwszego wystąpienia
  const counts = new Map<string, number>();
  const col = colors.map((c) => c ?? "#a3a2a5");
  for (const c of col) counts.set(c, (counts.get(c) ?? 0) + 1);
  const merged = limitColors(counts);
  const order: string[] = [];
  const groups = new Map<string, number[]>();
  for (let t = 0; t < n; t++) {
    const c = merged.get(col[t])!;
    let g = groups.get(c);
    if (!g) groups.set(c, (g = [])), order.push(c);
    g.push(tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]);
  }
  const sortedTris = order.flatMap((c) => groups.get(c)!);
  const mesh = encodeMesh(unit, sortedTris);
  // jeden kolor na cały model = zwykła siatka w kolorze klocka nie wystarczy - zostawiamy kolor z pliku
  mesh.c = order.map((c): [string, number] => [c, groups.get(c)!.length / 3]);
  return { mesh, size, span, tris: n };
}

/**
 * Plik .obj -> siatka gry. `mtl` = treść pliku .mtl (kolory materiałów); bez niego działają kolory wierzchołków.
 * OBJ jest prawoskrętny (Y w górę, przód -Z): odbijamy z i odwracamy kolejność wierzchołków (przód modelu z Blendera = -Z w grze).
 */
export function parseObj(text: string, mtl?: string): ImportedMesh {
  const mats = mtl ? parseMtl(mtl) : {};
  const points: V[] = [];
  const vcol: (V | undefined)[] = [];
  const tris: number[] = [];
  const colors: (string | undefined)[] = [];
  let material: string | undefined;
  for (const line of text.split("\n")) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === "v") {
      points.push([Number(rest[0]) || 0, Number(rest[1]) || 0, -(Number(rest[2]) || 0)]);
      const c = rest.length >= 6 ? (rest.slice(3, 6).map(Number) as V) : undefined;
      vcol.push(c && c.every(Number.isFinite) ? c : undefined);
    } else if (kind === "usemtl") material = mats[rest.join(" ")];
    else if (kind === "f") {
      const ids = rest.map((r) => {
        const i = parseInt(r, 10);
        return i < 0 ? points.length + i : i - 1;
      });
      if (ids.length < 3 || ids.some((i) => !(i >= 0 && i < points.length))) continue;
      for (let k = 1; k + 1 < ids.length; k++) {
        const tri = [ids[0], ids[k + 1], ids[k]];
        tris.push(...tri);
        let c = material;
        if (!c && tri.every((i) => vcol[i])) c = toHex([0, 1, 2].map((ch) => tri.reduce((s, i) => s + vcol[i]![ch], 0) / 3) as V);
        colors.push(c);
      }
    }
  }
  return packMesh(points, tris, colors);
}
