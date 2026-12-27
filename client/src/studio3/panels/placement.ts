// Gdzie postawić nowy obiekt: wysokość podłoża pod punktem, wolne miejsce obok innych klocków, środek zestawu klocków. Czysta logika (bez DOM).
import { isA, type Instance, type InstanceTree } from "../../../../shared/inst/index.ts";

export interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  bottom: number;
}

/** obrys klocka z obrotem wokół Y zaokrąglonym do prostokąta osiowego */
export function boxOf(i: Instance): Box {
  const [px, py, pz] = i.vec3("Position");
  const [sx, sy, sz] = i.vec3("Size");
  const ry = Math.abs(i.vec3("Rotation")[1]) % 180;
  const a = (ry * Math.PI) / 180;
  const ex = (Math.abs(Math.cos(a)) * sx + Math.abs(Math.sin(a)) * sz) / 2;
  const ez = (Math.abs(Math.sin(a)) * sx + Math.abs(Math.cos(a)) * sz) / 2;
  return { x0: px - ex, x1: px + ex, z0: pz - ez, z1: pz + ez, top: py + sy / 2, bottom: py - sy / 2 };
}

/** wszystkie klocki w świecie (pomija GUI, magazyny i inne miejsca niż Workspace) */
export function worldBoxes(tree: InstanceTree, skip?: (i: Instance) => boolean): Box[] {
  const out: Box[] = [];
  const walk = (i: Instance) => {
    if (isA(i.className, "BasePart") && !(skip?.(i) ?? false)) out.push(boxOf(i));
    for (const c of i.children) walk(c);
  };
  walk(tree.service("Workspace"));
  return out;
}

/** wysokość górnej powierzchni pod punktem (x, z); brak klocka = 0 */
export function groundTop(boxes: readonly Box[], x: number, z: number, fromY = Infinity): number {
  let best: number | undefined;
  for (const b of boxes) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || b.top > fromY) continue;
    if (best === undefined || b.top > best) best = b.top;
  }
  return best ?? 0;
}

export interface Extent {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Znajduje wolne miejsce obok istniejących klocków (pierścieniami wokół (cx, cz)). Podłogi i duże płaskie klocki nie przeszkadzają. */
export function freeSpot(boxes: readonly Box[], ext: Extent, cx: number, cz: number): { x: number; z: number } {
  const blockers = boxes.filter((b) => !(b.top - b.bottom <= 1.2 && (b.x1 - b.x0) * (b.z1 - b.z0) > 150));
  const hits = (x: number, z: number) => blockers.some((e) => x + ext.x0 < e.x1 + 1 && x + ext.x1 > e.x0 - 1 && z + ext.z0 < e.z1 + 1 && z + ext.z1 > e.z0 - 1);
  const step = Math.max(4, Math.ceil(Math.max(ext.x1 - ext.x0, ext.z1 - ext.z0)) + 2);
  const snap = (n: number) => Math.round(n);
  for (let ring = 0; ring <= 8; ring++)
    for (let a = 0; a < (ring ? 8 : 1); a++) {
      const x = snap(cx + Math.round(Math.cos((a * Math.PI) / 4)) * ring * step);
      const z = snap(cz + Math.round(Math.sin((a * Math.PI) / 4)) * ring * step);
      if (!hits(x, z)) return { x, z };
    }
  return { x: snap(cx), z: snap(cz) };
}

/** obrys zestawu części (x, z, sx, sz, ry) względem punktu wstawienia */
export function extentOf(parts: readonly { x?: number; z?: number; sx?: number; sz?: number; ry?: number }[]): Extent {
  const ext: Extent = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const p of parts) {
    const a = (((p.ry ?? 0) % 180) * Math.PI) / 180;
    const sx = p.sx ?? 1, sz = p.sz ?? 1;
    const ex = (Math.abs(Math.cos(a)) * sx + Math.abs(Math.sin(a)) * sz) / 2;
    const ez = (Math.abs(Math.sin(a)) * sx + Math.abs(Math.cos(a)) * sz) / 2;
    ext.x0 = Math.min(ext.x0, (p.x ?? 0) - ex);
    ext.x1 = Math.max(ext.x1, (p.x ?? 0) + ex);
    ext.z0 = Math.min(ext.z0, (p.z ?? 0) - ez);
    ext.z1 = Math.max(ext.z1, (p.z ?? 0) + ez);
  }
  return Number.isFinite(ext.x0) ? ext : { x0: -1, x1: 1, z0: -1, z1: 1 };
}

export const round1 = (n: number) => Math.round(n * 100) / 100;
