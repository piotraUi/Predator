// Czysta matematyka widoku 3D (bez DOM i WebGL): wektory, obroty, promień z kursora, rzut na ekran, przyciąganie, skalowanie.
// Układ jak w Apexie: lewoskrętny, Y w górę. Obrót klocka = Ry * Rx * Rz (stopnie X, Y, Z jak właściwość Rotation).
import { rotationMatrix } from "../../../../shared/physics.ts";

export type V3 = [number, number, number];
/** macierz obrotu 3x3, wierszami (świat = m * lokalny) */
export type Mat3 = number[];

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const round3 = (v: number) => Math.round(v * 1000) / 1000;
export const roundV = (a: V3): V3 => [round3(a[0]), round3(a[1]), round3(a[2])];
export const WORLD_AXES: V3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// ---------- obroty ----------
/** macierz klocka z kątów Rotation (stopnie X, Y, Z) */
export const rotFromDeg = (r: readonly number[]): Mat3 => rotationMatrix(r[0] ?? 0, r[1] ?? 0, r[2] ?? 0);
export const mulRot = (a: Mat3, b: Mat3): Mat3 => {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o;
};
export const applyRot = (m: Mat3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const applyRotT = (m: Mat3, v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
/** oś lokalna i (0 = X, 1 = Y, 2 = Z) w układzie świata */
export const rotAxis = (m: Mat3, i: number): V3 => [m[i], m[3 + i], m[6 + i]];
/** obrót o kąt (radiany) wokół dowolnej osi (Rodrigues) */
export function axisAngle(axis: V3, rad: number): Mat3 {
  const [x, y, z] = norm(axis);
  const c = Math.cos(rad), s = Math.sin(rad), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
/** kąty klocka (stopnie) z macierzy - odwrotność rotationMatrix (kolejność Ry * Rx * Rz) */
export function eulerDeg(m: Mat3): V3 {
  const rx = Math.asin(Math.max(-1, Math.min(1, -m[5])));
  const lock = Math.abs(m[5]) > 0.9999999;
  const ry = lock ? Math.atan2(-m[6], m[0]) : Math.atan2(m[2], m[8]);
  const rz = lock ? 0 : Math.atan2(m[3], m[4]);
  const d = (r: number) => {
    const deg = Math.round((((((r * 180) / Math.PI) % 360) + 360) % 360) * 100) / 100;
    return deg % 360;
  };
  return [d(rx), d(ry), d(rz)];
}

// ---------- kamera: promień i rzut ----------
export interface View {
  eye: V3;
  target: V3;
  /** pionowy kąt widzenia w radianach */
  fov: number;
  w: number;
  h: number;
}
export function viewBasis(eye: V3, target: V3): { f: V3; r: V3; u: V3 } {
  const f = norm(sub(target, eye));
  let r = cross([0, 1, 0], f);
  if (len(r) < 1e-6) r = [1, 0, 0];
  r = norm(r);
  return { f, r, u: cross(f, r) };
}
/** promień z punktu płótna (px, py w pikselach CSS) */
export function screenRay(v: View, px: number, py: number): { o: V3; d: V3 } {
  const { f, r, u } = viewBasis(v.eye, v.target);
  const k = Math.tan(v.fov / 2);
  const nx = ((px / Math.max(1, v.w)) * 2 - 1) * k * (v.w / Math.max(1, v.h));
  const ny = (1 - (py / Math.max(1, v.h)) * 2) * k;
  return { o: v.eye, d: norm([f[0] + r[0] * nx + u[0] * ny, f[1] + r[1] * nx + u[1] * ny, f[2] + r[2] * nx + u[2] * ny]) };
}
/** rzut punktu świata na płótno (z = odległość wzdłuż patrzenia; <= 0 = za kamerą) */
export function projectPoint(v: View, p: V3): { x: number; y: number; z: number } {
  const { f, r, u } = viewBasis(v.eye, v.target);
  const d = sub(p, v.eye);
  const z = dot(d, f);
  const k = Math.tan(v.fov / 2);
  const nx = dot(d, r) / (z * k * (v.w / Math.max(1, v.h)));
  const ny = dot(d, u) / (z * k);
  return { x: ((nx + 1) / 2) * v.w, y: ((1 - ny) / 2) * v.h, z };
}
/** ile jednostek świata mieści jeden piksel ekranu w danej odległości od kamery */
export const worldPerPixel = (fov: number, dist: number, h: number) => (2 * dist * Math.tan(fov / 2)) / Math.max(1, h);

// ---------- przyciąganie ----------
export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);
export const snapV = (v: V3, step: number): V3 => [snap(v[0], step), snap(v[1], step), snap(v[2], step)];
/** czyści śmieci po przecinku po przyciąganiu */
export const tidy = (v: number) => Math.round(v * 1e4) / 1e4;

/** promień z płaszczyzną (punkt p0, normalna n): odległość wzdłuż promienia albo null */
export function rayPlane(o: V3, d: V3, p0: V3, n: V3): number | null {
  const den = dot(d, n);
  if (Math.abs(den) < 1e-6) return null;
  const t = dot(sub(p0, o), n) / den;
  return t >= 0 ? t : null;
}
/** parametr s punktu osi (center + s * axis) najbliższego promieniowi (null = promień równoległy do osi) */
export function axisParam(ray: { o: V3; d: V3 }, center: V3, axis: V3): number | null {
  const w0 = sub(ray.o, center);
  const b = dot(ray.d, axis);
  const d = dot(ray.d, w0), e = dot(axis, w0);
  const den = 1 - b * b;
  if (den < 1e-3) return null;
  return (e - b * d) / den;
}
/** kąt kursora w płaszczyźnie obrotu wokół osi `normal` (bazy e1, e2 prostopadłe do niej) */
export function ringAngle(ray: { o: V3; d: V3 }, center: V3, normal: V3, e1: V3, e2: V3): number | null {
  const t = rayPlane(ray.o, ray.d, center, normal);
  if (t === null) return null;
  const v = sub(add(ray.o, ray.d, t), center);
  return Math.atan2(dot(v, e2), dot(v, e1));
}
/** najkrótsza różnica kątów (radiany) w zakresie (-pi, pi] */
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** połowa rozpiętości prostopadłościanu (rozmiar `size`, obrót `rot`) wzdłuż kierunku n - do stawiania ściany na powierzchni */
export function supportExtent(n: V3, rot: Mat3, size: V3): number {
  let s = 0;
  for (let i = 0; i < 3; i++) s += Math.abs(dot(n, rotAxis(rot, i))) * (size[i] / 2);
  return s;
}

/** Przyciąganie do powierzchni: grupa (pudełko `half` równo z osiami) leży na ścianie o normalnej `n` w punkcie `hit`.
 *  `grab` = środek grupy minus punkt chwycenia (przy starcie przeciągania), żeby klocek nie skakał pod kursor. */
export function surfaceSnapCenter(hit: V3, n: V3, half: V3, grab: V3, step: number): V3 {
  const ext = Math.abs(n[0]) * half[0] + Math.abs(n[1]) * half[1] + Math.abs(n[2]) * half[2];
  const along = dot(grab, n);
  const tangent = sub(grab, mul(n, along));
  const c = add(add(hit, tangent), n, ext);
  // oś główna normalnej zostaje (leży na powierzchni), pozostałe osie idą po siatce
  const major = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
  const out: V3 = [c[0], c[1], c[2]];
  for (let i = 0; i < 3; i++) if (i !== major) out[i] = snap(out[i], step);
  return out;
}

// ---------- bryły i trafienia ----------
export interface Box {
  pos: V3;
  size: V3;
  rot: Mat3;
}
/** pudełko równo z osiami świata obejmujące wszystkie bryły (razem z obróconymi) */
export function boundsOf(boxes: Iterable<Box>): { center: V3; size: V3; min: V3; max: V3 } | null {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (const b of boxes) {
    any = true;
    for (let i = 0; i < 3; i++) {
      const half = (Math.abs(b.rot[i * 3] * b.size[0]) + Math.abs(b.rot[i * 3 + 1] * b.size[1]) + Math.abs(b.rot[i * 3 + 2] * b.size[2])) / 2;
      lo[i] = Math.min(lo[i], b.pos[i] - half);
      hi[i] = Math.max(hi[i], b.pos[i] + half);
    }
  }
  if (!any) return null;
  return { center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], min: lo, max: hi };
}
/** czy promień (kierunek znormalizowany) trafia kulę - szybkie odrzucanie przed dokładnym testem */
export function rayHitsSphere(o: V3, d: V3, c: V3, r: number, maxDist = Infinity): boolean {
  const oc = sub(c, o);
  const t = dot(oc, d);
  if (t < -r || t > maxDist + r) return false;
  const q = dot(oc, oc) - t * t;
  return q <= r * r;
}
/** normalna ściany prostopadłościanu (obrócona do świata) najbliższej punktowi trafienia */
export function boxFaceNormal(pos: V3, size: V3, rot: Mat3, hit: V3): V3 {
  const local = applyRotT(rot, sub(hit, pos));
  let best = 0, bestV = -1, sign = 1;
  for (let i = 0; i < 3; i++) {
    const v = Math.abs(local[i]) / Math.max(1e-6, size[i] / 2);
    if (v > bestV) (bestV = v), (best = i), (sign = local[i] >= 0 ? 1 : -1);
  }
  return mul(rotAxis(rot, best), sign);
}
/** punkt leży w prostokącie zaznaczenia (px) */
export const inRect = (x: number, y: number, r: { x0: number; y0: number; x1: number; y1: number }) => x >= Math.min(r.x0, r.x1) && x <= Math.max(r.x0, r.x1) && y >= Math.min(r.y0, r.y1) && y <= Math.max(r.y0, r.y1);

// ---------- skalowanie ----------
/** najmniejszy bok klocka przy skalowaniu */
export const minPartSize = (gridStep: number) => Math.max(0.2, Math.min(gridStep, 1));
/** rozmiar do 0.01 (bez śmieci po przecinku) */
export const cleanSize = (v: number) => Math.round(v * 100) / 100;

/**
 * Skalowanie jak w Roblox Studio: ciągnięta ściana się przesuwa, a przeciwna stoi w miejscu.
 * `both` (Ctrl) - rośnie na obie strony, `uniform` (Shift) - z zachowaniem proporcji.
 * `drag` to ruch kursora na zewnątrz ciągniętej ściany; `shift` to przesunięcie środka wzdłuż osi (ze znakiem strony).
 */
export function scaleResult(size: V3, axis: 0 | 1 | 2, sign: 1 | -1, drag: number, step: number, both = false, uniform = false): { size: V3; shift: number } {
  const grow = both ? drag * 2 : drag;
  const snapped = step > 0 ? Math.round(grow / step) * step : grow;
  const min = minPartSize(step);
  const next: V3 = [size[0], size[1], size[2]];
  next[axis] = cleanSize(Math.max(Math.min(min, size[axis]), size[axis] + snapped));
  if (uniform) {
    const k = next[axis] / size[axis];
    for (let i = 0; i < 3; i++) if (i !== axis) next[i] = cleanSize(Math.max(Math.min(min, size[i]), size[i] * k));
  }
  return { size: next, shift: both ? 0 : ((next[axis] - size[axis]) / 2) * sign };
}

export interface Placed {
  pos: V3;
  size: V3;
}
/** skalowanie grupy we wszystkie strony o k względem `anchor` (jak Model:ScaleTo); zwraca nowe położenia i rozmiary oraz użyte k */
export function scaleGroup(items: Placed[], k: number, anchor: V3): { k: number; out: Placed[] } {
  const smallest = Math.min(...items.flatMap((i) => i.size));
  const kk = Math.max(k, Math.min(1, 0.05 / Math.max(1e-6, smallest)));
  return {
    k: kk,
    out: items.map((i) => ({
      pos: roundV([anchor[0] + (i.pos[0] - anchor[0]) * kk, anchor[1] + (i.pos[1] - anchor[1]) * kk, anchor[2] + (i.pos[2] - anchor[2]) * kk]),
      size: roundV([i.size[0] * kk, i.size[1] * kk, i.size[2] * kk]),
    })),
  };
}

/** Obrót grupy o `dq` wokół `pivot`: nowe położenie i kąty każdego członka */
export function rotateMember(pos: V3, rot: Mat3, dq: Mat3, pivot: V3): { pos: V3; deg: V3 } {
  const p = add(pivot, applyRot(dq, sub(pos, pivot)));
  return { pos: roundV(p), deg: eulerDeg(mulRot(dq, rot)) };
}
