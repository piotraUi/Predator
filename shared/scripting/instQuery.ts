// Zapytania o świat z drzewa obiektów: promień, obszar, drogi. Klocki z drzewa (BasePart) zamieniane na stare `Part`
// i trzymane w siatce kolizji z physics.ts, więc trafienia są takie same jak w grze (kształty, obroty).
import { CollisionWorld, raycastParts, rotationMatrix, sdf, surfaceNormal, type Box } from "../physics.ts";
import { makePart } from "../world.ts";
import type { Part, PartShape } from "../types.ts";
import type { Instance, InstanceTree } from "../inst/instance.ts";
import { findPath, type Point } from "./pathfind.ts";

const GEOMETRY_PROPS = new Set(["Position", "Rotation", "Size", "Shape", "CanCollide", "Transparency", "Name"]);
export const isGeometryProp = (name: string) => GEOMETRY_PROPS.has(name);

/** Obiekt BasePart -> stary Part (do kolizji i do synchronizacji z grą). null = to nie jest klocek świata. */
export function partFromInstance(inst: Instance): Part | null {
  if (!inst.isA("BasePart")) return null;
  const pos = inst.vec3("Position"), size = inst.vec3("Size"), rot = inst.vec3("Rotation");
  return makePart({
    id: inst.id,
    name: inst.name,
    shape: inst.str("Shape", "box") as PartShape,
    x: pos[0], y: pos[1], z: pos[2],
    sx: size[0], sy: size[1], sz: size[2],
    rx: rot[0], ry: rot[1], rz: rot[2],
    color: inst.str("Color", "#a3a2a5"),
    transparency: inst.num("Transparency"),
    collide: inst.bool("CanCollide", true),
    dynamic: !inst.bool("Anchored", true),
  });
}

export interface RayHit {
  id: string;
  dist: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
}

/** czy obiekt jest w świecie aktywnego miejsca: pod Workspace (główna mapa) albo pod Place o id `place` */
export function inWorldScope(tree: InstanceTree, inst: Instance, place: string | undefined): boolean {
  const chain = tree.ancestors(inst);
  const svc = chain.find((a) => a.parent === tree.root);
  if (!svc) return false;
  if (place === undefined) return svc.className === "Workspace" && !chain.some((a) => a.className === "Place");
  return svc.className === "Places" && chain.some((a) => a.className === "Place" && a.id === place);
}

/** Świat do zapytań (promień, obszar, droga) zbudowany z drzewa i odświeżany po zmianach. */
export class QueryWorld {
  readonly world = new CollisionWorld();
  private dirty = new Set<string>();
  private all = true;
  private canCollide = new Map<string, boolean>();

  constructor(private tree: InstanceTree, private place?: string) {}

  /** klocek zmienił się albo został dodany / usunięty */
  touch(id: string) {
    this.dirty.add(id);
  }
  invalidateAll() {
    this.all = true;
  }

  refresh() {
    if (this.all) {
      this.all = false;
      this.dirty.clear();
      for (const id of [...this.canCollide.keys()]) this.world.remove(id);
      this.canCollide.clear();
      for (const i of this.tree.ofClass("BasePart")) this.add(i);
      return;
    }
    if (!this.dirty.size) return;
    for (const id of this.dirty) {
      this.world.remove(id);
      this.canCollide.delete(id);
      const i = this.tree.get(id);
      if (i) this.add(i);
    }
    this.dirty.clear();
  }

  private add(i: Instance) {
    if (!i.isA("BasePart") || !inWorldScope(this.tree, i, this.place)) return;
    const p = partFromInstance(i);
    if (!p) return;
    // promień trafia we wszystko, co da się "zapytać" (jak CanQuery): przezroczystość i CanCollide nie wyłączają trafienia
    this.canCollide.set(i.id, p.collide);
    this.world.set({ ...p, collide: true, transparency: 0 });
  }

  /** `ignore` = id (po rozwinięciu potomków); only = trafiaj tylko w nie */
  raycast(o: [number, number, number], dir: [number, number, number], ignore: Set<string>, only: boolean, respectCanCollide = false): RayHit | null {
    this.refresh();
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len < 1e-6) return null;
    const max = Math.min(len, 2000);
    const ux = dir[0] / len, uy = dir[1] / len, uz = dir[2] / len;
    const hit = raycastParts(this.world, o[0], o[1], o[2], ux, uy, uz, max, (p) => ignore.has(p.id) !== only || (respectCanCollide && this.canCollide.get(p.id) === false));
    if (!hit) return null;
    const at = [o[0] + ux * hit.dist, o[1] + uy * hit.dist, o[2] + uz * hit.dist];
    const box = this.world.get(hit.part.id);
    const n = box ? surfaceNormal(box, at[0], at[1], at[2]) : [-ux, -uy, -uz];
    return { id: hit.part.id, dist: hit.dist, x: at[0], y: at[1], z: at[2], nx: n[0], ny: n[1], nz: n[2] };
  }

  private candidates(minX: number, maxX: number, minZ: number, maxZ: number): Box[] {
    this.refresh();
    return [...this.world.query(minX, maxX, minZ, maxZ)];
  }

  private keep(b: Box, ignore: Set<string>, only: boolean, respect: boolean) {
    return ignore.has(b.part.id) === only && !(respect && this.canCollide.get(b.part.id) === false);
  }

  /** klocki zachodzące na pudełko o środku c, rozmiarze s i obrocie (stopnie X, Y, Z) */
  overlapBox(c: [number, number, number], rotDeg: [number, number, number], s: [number, number, number], ignore: Set<string>, only: boolean, respect = false): string[] {
    const m = rotationMatrix(rotDeg[0], rotDeg[1], rotDeg[2]);
    const hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2;
    const ex = Math.abs(m[0]) * hx + Math.abs(m[1]) * hy + Math.abs(m[2]) * hz;
    const ez = Math.abs(m[6]) * hx + Math.abs(m[7]) * hy + Math.abs(m[8]) * hz;
    const out: string[] = [];
    for (const b of this.candidates(c[0] - ex, c[0] + ex, c[2] - ez, c[2] + ez)) {
      if (!this.keep(b, ignore, only, respect)) continue;
      if (obbOverlap(c, m, [hx, hy, hz], [b.part.x, b.part.y, b.part.z], b.m, [b.hx, b.hy, b.hz])) out.push(b.part.id);
    }
    return out.slice(0, 2000);
  }

  /** klocki w kuli (odległość od powierzchni kształtu <= r) */
  overlapRadius(c: [number, number, number], r: number, ignore: Set<string>, only: boolean, respect = false): string[] {
    const out: string[] = [];
    for (const b of this.candidates(c[0] - r, c[0] + r, c[2] - r, c[2] + r)) {
      if (!this.keep(b, ignore, only, respect)) continue;
      if (b.maxY < c[1] - r || b.minY > c[1] + r) continue;
      if (sdf(b, c[0], c[1], c[2]) <= r) out.push(b.part.id);
    }
    return out.slice(0, 2000);
  }

  /** klocki zachodzące na klocek o danym id (bez niego) */
  touching(id: string): string[] {
    this.refresh();
    const me = this.world.get(id);
    if (!me) return [];
    const out: string[] = [];
    for (const b of this.candidates(me.minX, me.maxX, me.minZ, me.maxZ)) {
      if (b.part.id === id) continue;
      if (obbOverlap([me.part.x, me.part.y, me.part.z], me.m, [me.hx, me.hy, me.hz], [b.part.x, b.part.y, b.part.z], b.m, [b.hx, b.hy, b.hz], 0.02)) out.push(b.part.id);
    }
    return out.slice(0, 2000);
  }

  /** granice klocków (obwiednie osiowe) pod danym obiektem: [min xyz, max xyz] albo null */
  bounds(root: Instance): [number, number, number, number, number, number] | null {
    this.refresh();
    let r: [number, number, number, number, number, number] | null = null;
    const visit = (i: Instance) => {
      const b = this.world.get(i.id);
      if (b) r = r ? [Math.min(r[0], b.minX), Math.min(r[1], b.minY), Math.min(r[2], b.minZ), Math.max(r[3], b.maxX), Math.max(r[4], b.maxY), Math.max(r[5], b.maxZ)] : [b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ];
      i.children.forEach(visit);
    };
    visit(root);
    return r;
  }

  path(from: Point, to: Point): Point[] | null {
    this.refresh();
    return findPath(this.world, from, to);
  }
}

/** czy dwa obrócone prostopadłościany zachodzą na siebie (SAT, 15 osi); m = macierz 3x3 lokalny -> świat wierszami */
export function obbOverlap(ca: number[], ma: number[], ha: number[], cb: number[], mb: number[], hb: number[], pad = 0): boolean {
  // osie lokalne = kolumny macierzy (m[row*3+col]): kolumna j = (m[j], m[3+j], m[6+j])
  const A = [0, 1, 2].map((j) => [ma[j], ma[3 + j], ma[6 + j]]);
  const B = [0, 1, 2].map((j) => [mb[j], mb[3 + j], mb[6 + j]]);
  const d = [cb[0] - ca[0], cb[1] - ca[1], cb[2] - ca[2]];
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const sep = (axis: number[]) => {
    const l = Math.hypot(axis[0], axis[1], axis[2]);
    if (l < 1e-6) return false;
    const n = [axis[0] / l, axis[1] / l, axis[2] / l];
    const ra = ha[0] * Math.abs(dot(n, A[0])) + ha[1] * Math.abs(dot(n, A[1])) + ha[2] * Math.abs(dot(n, A[2]));
    const rb = hb[0] * Math.abs(dot(n, B[0])) + hb[1] * Math.abs(dot(n, B[1])) + hb[2] * Math.abs(dot(n, B[2]));
    return Math.abs(dot(n, d)) > ra + rb + pad;
  };
  for (const a of A) if (sep(a)) return false;
  for (const b of B) if (sep(b)) return false;
  for (const a of A) for (const b of B) if (sep([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])) return false;
  return true;
}
