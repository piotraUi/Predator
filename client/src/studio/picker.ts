// Klikanie w widoku Studia: promień z kursora (bez silnika) i szukanie klocka pod nim.
import { pickRay, type PickHit } from "../../../shared/pick.ts";
import type { TerrainGrid } from "../../../shared/terrain.ts";
import type { Part } from "../../../shared/types.ts";

export type V3 = [number, number, number];

/** Promień z punktu płótna (px, py w pikselach CSS). Układ jak w Apexie i Babylonie: lewoskrętny, Y w górę. */
export function screenRay(eye: V3, target: V3, fov: number, width: number, height: number, px: number, py: number): { o: V3; d: V3 } {
  const f = norm([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  // prawo = góra x przód (układ lewoskrętny); przy patrzeniu pionowo bierzemy dowolną oś
  let r = cross([0, 1, 0], f);
  if (Math.hypot(r[0], r[1], r[2]) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  const u = cross(f, r);
  const k = Math.tan(fov / 2);
  const nx = ((px / Math.max(1, width)) * 2 - 1) * k * (width / Math.max(1, height));
  const ny = (1 - (py / Math.max(1, height)) * 2) * k;
  return { o: eye, d: norm([f[0] + r[0] * nx + u[0] * ny, f[1] + r[1] * nx + u[1] * ny, f[2] + r[2] * nx + u[2] * ny]) };
}

/** rzut punktu świata na płótno (px, py w pikselach CSS; z = odległość wzdłuż kierunku patrzenia, <= 0 = za kamerą) */
export function projectPoint(eye: V3, target: V3, fov: number, width: number, height: number, p: V3): { x: number; y: number; z: number } {
  const f = norm([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  let r = cross([0, 1, 0], f);
  if (Math.hypot(r[0], r[1], r[2]) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  const u = cross(f, r);
  const v: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const z = dot(v, f);
  const k = Math.tan(fov / 2);
  const nx = dot(v, r) / (z * k * (width / Math.max(1, height)));
  const ny = dot(v, u) / (z * k);
  return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height, z };
}

/** klocek pod kursorem (bez schowanych i zablokowanych; przezroczyste i bez kolizji są klikalne, teren nie) */
export function partUnderRay(parts: Iterable<Part>, ray: { o: V3; d: V3 }, skip: (p: Part) => boolean): Part | null {
  return pickRay(parts, ray.o[0], ray.o[1], ray.o[2], ray.d[0], ray.d[1], ray.d[2], { skip, maxDist: 5000 })?.part ?? null;
}

/** pierwsza powierzchnia (klocek albo teren) pod punktem, patrząc z góry */
export function groundBelow(parts: Iterable<Part>, terrain: TerrainGrid | null, x: number, z: number, fromY: number, skip?: (p: Part) => boolean): PickHit | null {
  return pickRay(parts, x, fromY, z, 0, -1, 0, { skip, terrain, maxDist: 5000 });
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
