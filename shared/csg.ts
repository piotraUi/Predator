// Union i Negate jak w Robloxie: łączenie i wycinanie brył (CSG na drzewach BSP).
// Wynik to siatka (shared/meshes.ts) i jeden klocek, który ją nosi; części źródłowe zostają w `union`, żeby dało się rozłączyć.
import { decodeMesh, encodeMesh, type PartMesh } from "./meshes.ts";
import { rotationMatrix } from "./physics.ts";
import type { Part } from "./types.ts";

type V = [number, number, number];
interface Plane { n: V; w: number }
interface Poly { v: V[]; plane: Plane; color?: string }

const EPS = 1e-4;
/** więcej ścian w jednej operacji policzyłoby się za długo */
const MAX_POLYS = 6000;

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function poly(v: V[]): Poly | null {
  const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
  const len = Math.hypot(...n);
  if (len < 1e-9) return null;
  const unit: V = [n[0] / len, n[1] / len, n[2] / len];
  return { v, plane: { n: unit, w: dot(unit, v[0]) } };
}
const flip = (p: Poly): Poly => ({ color: p.color, v: [...p.v].reverse(), plane: { n: [-p.plane.n[0], -p.plane.n[1], -p.plane.n[2]], w: -p.plane.w } });

/** dzieli wielokąt płaszczyzną na kawałki przed i za nią */
function split(plane: Plane, p: Poly, coFront: Poly[], coBack: Poly[], front: Poly[], back: Poly[]) {
  let kind = 0;
  const kinds = p.v.map((v) => {
    const t = dot(plane.n, v) - plane.w;
    const k = t < -EPS ? 2 : t > EPS ? 1 : 0;
    kind |= k;
    return k;
  });
  if (kind === 0) (dot(plane.n, p.plane.n) > 0 ? coFront : coBack).push(p);
  else if (kind === 1) front.push(p);
  else if (kind === 2) back.push(p);
  else {
    const f: V[] = [], b: V[] = [];
    for (let i = 0; i < p.v.length; i++) {
      const j = (i + 1) % p.v.length;
      const a = p.v[i], c = p.v[j];
      if (kinds[i] !== 2) f.push(a);
      if (kinds[i] !== 1) b.push(a);
      if ((kinds[i] | kinds[j]) === 3) {
        const t = (plane.w - dot(plane.n, a)) / dot(plane.n, sub(c, a));
        const m: V = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
        f.push(m);
        b.push(m);
      }
    }
    if (f.length >= 3) front.push({ v: f, plane: p.plane, color: p.color });
    if (b.length >= 3) back.push({ v: b, plane: p.plane, color: p.color });
  }
}

class Node {
  plane: Plane | null = null;
  front: Node | null = null;
  back: Node | null = null;
  polys: Poly[] = [];

  constructor(list?: Poly[]) {
    if (list?.length) this.build(list);
  }
  build(list: Poly[]) {
    this.plane ??= list[Math.floor(list.length / 2)].plane;
    const front: Poly[] = [], back: Poly[] = [];
    for (const p of list) split(this.plane, p, this.polys, this.polys, front, back);
    if (front.length) (this.front ??= new Node()).build(front);
    if (back.length) (this.back ??= new Node()).build(back);
  }
  invert() {
    this.polys = this.polys.map(flip);
    if (this.plane) this.plane = { n: [-this.plane.n[0], -this.plane.n[1], -this.plane.n[2]], w: -this.plane.w };
    this.front?.invert();
    this.back?.invert();
    [this.front, this.back] = [this.back, this.front];
  }
  /** wyrzuca z listy to, co leży wewnątrz tej bryły */
  clip(list: Poly[]): Poly[] {
    if (!this.plane) return [...list];
    let front: Poly[] = [], back: Poly[] = [];
    for (const p of list) split(this.plane, p, front, back, front, back);
    if (this.front) front = this.front.clip(front);
    back = this.back ? this.back.clip(back) : [];
    return front.concat(back);
  }
  clipTo(other: Node) {
    this.polys = other.clip(this.polys);
    this.front?.clipTo(other);
    this.back?.clipTo(other);
  }
  all(): Poly[] {
    return this.polys.concat(this.front?.all() ?? [], this.back?.all() ?? []);
  }
}

function union(a: Poly[], b: Poly[]): Poly[] {
  const x = new Node(a), y = new Node(b);
  x.clipTo(y);
  y.clipTo(x);
  y.invert();
  y.clipTo(x);
  y.invert();
  x.build(y.all());
  return x.all();
}
function subtract(a: Poly[], b: Poly[]): Poly[] {
  const x = new Node(a), y = new Node(b);
  x.invert();
  x.clipTo(y);
  y.clipTo(x);
  y.invert();
  y.clipTo(x);
  y.invert();
  x.build(y.all());
  x.invert();
  return x.all();
}

// ---------- kształty klocków ----------

/** ściany kształtu w układzie klocka (sześcian -0.5..0.5), normalne na zewnątrz */
function unitFaces(shape: Part["shape"]): V[][] {
  const h = 0.5;
  const faces: V[][] = [];
  if (shape === "cylinder" || shape === "sphere") {
    const N = shape === "sphere" ? 14 : 20;
    const rings = shape === "sphere" ? 8 : 1;
    const ring = (i: number): V[] => {
      const lat = shape === "sphere" ? -Math.PI / 2 + (i * Math.PI) / rings : 0;
      const r = shape === "sphere" ? h * Math.cos(lat) : h;
      const y = shape === "sphere" ? h * Math.sin(lat) : i === 0 ? -h : h;
      return Array.from({ length: N }, (_, k): V => [r * Math.cos((k / N) * 2 * Math.PI), y, r * Math.sin((k / N) * 2 * Math.PI)]);
    };
    for (let i = 0; i < rings; i++) {
      const a = ring(i), b = ring(i + 1);
      for (let k = 0; k < N; k++) {
        const j = (k + 1) % N;
        if (shape === "sphere" && i === 0) faces.push([a[k], b[k], b[j]]);
        else if (shape === "sphere" && i === rings - 1) faces.push([a[k], b[k], a[j]]);
        else faces.push([a[k], b[k], b[j], a[j]]);
      }
    }
    if (shape === "cylinder") faces.push(ring(0), ring(1).reverse());
    return faces;
  }
  const [a, b, c, d]: V[] = [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]];
  const [e, f, g, i]: V[] = [[-h, h, -h], [h, h, -h], [h, h, h], [-h, h, h]];
  if (shape === "wedge") return [[a, b, c, d], [d, c, g, i], [a, i, g, b], [a, d, i], [b, g, c]];
  if (shape === "cornerwedge") return [[a, b, c, d], [b, g, c], [d, c, g], [a, g, b], [a, d, g]];
  return [[a, b, c, d], [e, i, g, f], [a, e, f, b], [d, c, g, i], [a, d, i, e], [b, f, g, c]];
}

function partPolys(p: Part, meshes: Record<string, PartMesh>): Poly[] {
  let faces: V[][];
  // kolor każdej ściany: klocka, a przy łączeniu gotowego Uniona - jego własne
  const colors: string[] = [];
  const custom = p.mesh ? meshes[p.mesh] : undefined;
  if (custom) {
    const { points, tris } = decodeMesh(custom);
    const at = (i: number): V => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    faces = [];
    for (let t = 0; t < tris.length; t += 3) faces.push([at(tris[t]), at(tris[t + 1]), at(tris[t + 2])]);
    if (custom.c && !p.usePartColor) for (const [color, count] of custom.c) for (let i = 0; i < count; i++) colors.push(color);
  } else faces = unitFaces(p.shape);
  const m = rotationMatrix(p.rx ?? 0, p.ry, p.rz ?? 0);
  const world = ([x, y, z]: V): V => {
    const [lx, ly, lz] = [x * p.sx, y * p.sy, z * p.sz];
    return [p.x + m[0] * lx + m[1] * ly + m[2] * lz, p.y + m[3] * lx + m[4] * ly + m[5] * lz, p.z + m[6] * lx + m[7] * ly + m[8] * lz];
  };
  const out: Poly[] = [];
  faces.forEach((f, i) => {
    const made = poly(f.map(world));
    if (made) out.push({ ...made, color: colors[i] ?? p.color });
  });
  return out;
}

export interface UnionResult {
  part: Part;
  mesh: PartMesh;
}

/**
 * Łączy `add`, wycina `negate`. Zwraca klocek z siatką (id siatki = id klocka z przodu "u") albo rzuca błędem po polsku.
 */
export function makeUnion(add: Part[], negate: Part[], meshes: Record<string, PartMesh>, id: string): UnionResult {
  if (add.length === 0) throw new Error("do połączenia potrzebny jest co najmniej jeden klocek, który nie wycina");
  if (add.length + negate.length < 2) throw new Error("zaznacz co najmniej dwa klocki");
  let polys = partPolys(add[0], meshes);
  const check = () => {
    if (polys.length > MAX_POLYS) throw new Error("za skomplikowany kształt - połącz mniej klocków naraz");
  };
  for (const p of add.slice(1)) (check(), (polys = union(polys, partPolys(p, meshes))));
  for (const p of negate) (check(), (polys = subtract(polys, partPolys(p, meshes))));
  if (polys.length === 0) throw new Error("po wycięciu nic nie zostało");

  const min: V = [Infinity, Infinity, Infinity], max: V = [-Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const v of p.v) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], v[k])), (max[k] = Math.max(max[k], v[k]));
  const size = [0, 1, 2].map((k) => Math.max(0.1, max[k] - min[k]));
  const mid = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);

  const points: V[] = [];
  const index = new Map<string, number>();
  const vertex = (v: V) => {
    const n = [0, 1, 2].map((k) => (v[k] - mid[k]) / size[k]) as V;
    const key = n.map((c) => Math.round(c * 20000)).join();
    let i = index.get(key);
    if (i === undefined) {
      index.set(key, (i = points.length));
      points.push(n);
    }
    return i;
  };
  const tris: number[] = [];
  const groups: [string, number][] = [];
  // trójkąty jednego koloru obok siebie
  for (const p of [...polys].sort((a, b) => a.color!.localeCompare(b.color!))) {
    const ids = p.v.map(vertex);
    for (let k = 1; k + 1 < ids.length; k++) {
      const [a, b, c] = [ids[0], ids[k], ids[k + 1]];
      if (a === b || b === c || a === c) continue;
      tris.push(a, b, c);
      if (groups.at(-1)?.[0] === p.color) groups.at(-1)![1]++;
      else groups.push([p.color!, 1]);
    }
  }
  if (points.length > 65000 || tris.length > 100_000) throw new Error("za skomplikowany kształt - połącz mniej klocków naraz");

  const round = (v: number) => Math.round(v * 1000) / 1000;
  const first = add[0];
  const source = [...add, ...negate.map((p) => ({ ...p, negate: true }))].map((p) => ({ ...p, x: round(p.x - mid[0]), y: round(p.y - mid[1]), z: round(p.z - mid[2]) }));
  const part: Part = {
    ...first,
    id,
    name: "Union",
    shape: "box",
    x: round(mid[0]), y: round(mid[1]), z: round(mid[2]),
    sx: round(size[0]), sy: round(size[1]), sz: round(size[2]),
    ry: 0,
    mesh: id,
    exactMesh: true,
    union: source,
  };
  delete part.rx;
  delete part.rz;
  delete part.negate;
  delete part.group;
  delete part.usePartColor;
  const mesh = encodeMesh(points, tris);
  if (groups.length > 1 && groups.length <= 64) mesh.c = groups;
  else if (groups.length === 1) part.color = groups[0][0];
  return { part, mesh };
}

/** rozłącza union: oddaje części źródłowe w miejscu (i obrocie w poziomie), w którym teraz stoi */
export function separateUnion(u: Part, newId: () => string): Part[] {
  const yaw = (u.ry * Math.PI) / 180;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (u.union ?? []).map((p) => ({ ...p, id: newId(), x: u.x + p.x * c + p.z * s, y: u.y + p.y, z: u.z - p.x * s + p.z * c, ry: p.ry + u.ry }));
}
