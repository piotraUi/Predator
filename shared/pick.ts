// Klikanie w widoku Studia: promień przeciw klockom (bez silnika graficznego).
// Każdy kształt to wypukła bryła, więc trafienie to przedział [wejście, wyjście] wzdłuż promienia.
import { rotationMatrix } from "./physics.ts";
import type { TerrainGrid } from "./terrain.ts";
import type { Part } from "./types.ts";

/** Odległość do wejścia promienia w klocek (kierunek znormalizowany) albo null. Gdy początek jest w środku: null. */
export function rayPart(p: Part, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number | null {
  const hit = rayPartSpan(p, ox, oy, oz, dx, dy, dz);
  return hit && hit[0] >= 0 ? hit[0] : null;
}

/** [wejście, wyjście] promienia w klocku (wejście może być ujemne, gdy początek jest w środku) */
export function rayPartSpan(p: Part, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): [number, number] | null {
  const m = rotationMatrix(p.rx ?? 0, p.ry, p.rz ?? 0);
  const rx = ox - p.x, ry = oy - p.y, rz = oz - p.z;
  // do układu klocka (macierz odwrotna = transponowana)
  const o = [m[0] * rx + m[3] * ry + m[6] * rz, m[1] * rx + m[4] * ry + m[7] * rz, m[2] * rx + m[5] * ry + m[8] * rz];
  const d = [m[0] * dx + m[3] * dy + m[6] * dz, m[1] * dx + m[4] * dy + m[7] * dz, m[2] * dx + m[5] * dy + m[8] * dz];
  const h = [p.sx / 2, p.sy / 2, p.sz / 2];
  let t0 = -Infinity, t1 = Infinity;
  /** odcina przedział półprzestrzenią a*x + b*y + c*z <= k (w układzie klocka) */
  const cut = (a: number, b: number, c: number, k: number) => {
    const den = a * d[0] + b * d[1] + c * d[2];
    const num = k - (a * o[0] + b * o[1] + c * o[2]);
    if (Math.abs(den) < 1e-12) return num >= 0;
    const t = num / den;
    if (den > 0) t1 = Math.min(t1, t);
    else t0 = Math.max(t0, t);
    return t0 <= t1;
  };
  if (p.shape === "sphere" || p.shape === "cylinder") {
    // elipsoida / walec o osi Y: skalujemy promień do jednostkowej kuli / walca
    const sx = o[0] / h[0], sz = o[2] / h[2], vx = d[0] / h[0], vz = d[2] / h[2];
    const sy = o[1] / h[1], vy = d[1] / h[1];
    const sphere = p.shape === "sphere";
    const a = vx * vx + vz * vz + (sphere ? vy * vy : 0);
    const b = sx * vx + sz * vz + (sphere ? sy * vy : 0);
    const c = sx * sx + sz * sz + (sphere ? sy * sy : 0) - 1;
    if (a < 1e-12) {
      if (c > 0) return null;
    } else {
      const disc = b * b - a * c;
      if (disc < 0) return null;
      const r = Math.sqrt(disc);
      t0 = (-b - r) / a;
      t1 = (-b + r) / a;
    }
    if (!sphere && !cut(0, 1, 0, h[1]) ) return null;
    if (!sphere && !cut(0, -1, 0, h[1])) return null;
  } else {
    for (let i = 0; i < 3; i++) {
      const v: [number, number, number] = [0, 0, 0];
      v[i] = 1;
      if (!cut(v[0], v[1], v[2], h[i])) return null;
      v[i] = -1;
      if (!cut(v[0], v[1], v[2], h[i])) return null;
    }
    // klin wznosi się w stronę +z, narożny też w stronę +x (jak w fizyce)
    if (p.shape === "wedge" || p.shape === "cornerwedge") if (!cut(0, h[2], -h[1], 0)) return null;
    if (p.shape === "cornerwedge") if (!cut(-h[1], h[0], 0, 0)) return null;
  }
  return t0 <= t1 && t1 >= 0 ? [t0, t1] : null;
}

export interface PickOptions {
  /** klocki do pominięcia (schowane, zablokowane, własne) */
  skip?: (p: Part) => boolean;
  /** teren też jest trafiany (hit.part === null) */
  terrain?: TerrainGrid | null;
  maxDist?: number;
}

export interface PickHit {
  /** null = trafiony teren */
  part: Part | null;
  dist: number;
  point: [number, number, number];
}

/** Najbliższe trafienie promienia (kierunek znormalizowany). Teren i przezroczyste klocki też się liczą. */
export function pickRay(parts: Iterable<Part>, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, opt: PickOptions = {}): PickHit | null {
  let best: PickHit | null = null;
  let bestT = opt.maxDist ?? Infinity;
  const at = (t: number): [number, number, number] => [ox + dx * t, oy + dy * t, oz + dz * t];
  for (const p of parts) {
    if (opt.skip?.(p)) continue;
    const t = rayPart(p, ox, oy, oz, dx, dy, dz);
    if (t !== null && t < bestT) {
      bestT = t;
      best = { part: p, dist: t, point: at(t) };
    }
  }
  if (opt.terrain) {
    const t = opt.terrain.raycast(ox, oy, oz, dx, dy, dz, Number.isFinite(bestT) ? bestT : 5000);
    if (t !== null && t < bestT) best = { part: null, dist: t, point: at(t) };
  }
  return best;
}

/** Wysokość pierwszej powierzchni pod punktem (x, z) patrząc z góry (albo null) */
export function surfaceBelow(parts: Iterable<Part>, x: number, z: number, fromY: number, opt: PickOptions = {}): number | null {
  const hit = pickRay(parts, x, fromY, z, 0, -1, 0, opt);
  return hit ? hit.point[1] : null;
}
