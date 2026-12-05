// Geometria kolizji zapisana w pliku .rbxlx (CSGPHS 8): wypukłe bryły dla unii i MeshPartów.
// Po rozpakowaniu zstd: liczby [bryły, wierzchołki, trójkąty, maxW, maxT, 0, bity, bajty łączności,
// bajty wierzchołków], pudełko otaczające, łączność, wierzchołki (po kolei bryłami).
// Łączności nie czytamy: ściany każdej bryły to jej otoczka wypukła.

export type Point = [number, number, number];
export interface Hull {
  /** indeksy do listy wierzchołków, po 3 na trójkąt, widziane z zewnątrz: (b-a)x(c-a) na zewnątrz */
  tris: number[];
  volume: number;
  /** ile wierzchołków nie trafiło na otoczkę (w dobrej bryle: 0) */
  unused: number;
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** otoczka wypukła punktów pts[from..to) (metoda przyrostowa); null, gdy punkty leżą na płaszczyźnie */
export function convexHull(pts: Point[], from = 0, to = pts.length, eps = 1e-5): Hull | null {
  if (to - from < 4) return null;
  const far = (score: (p: Point) => number) => {
    let best = -1, at = from;
    for (let i = from; i < to; i++) {
      const s = score(pts[i]);
      if (s > best) (best = s), (at = i);
    }
    return { at, best };
  };
  const a = from;
  const b = far((p) => dot(sub(p, pts[a]), sub(p, pts[a])));
  const ab = sub(pts[b.at], pts[a]);
  const c = far((p) => Math.hypot(...cross(ab, sub(p, pts[a]))));
  const n = cross(ab, sub(pts[c.at], pts[a]));
  const len = Math.hypot(...n);
  if (len < eps * eps) return null;
  const d = far((p) => Math.abs(dot(n, sub(p, pts[a]))) / len);
  if (d.best < eps) return null;
  const seed = [a, b.at, c.at, d.at];
  const inner = [0, 1, 2].map((k) => seed.reduce((s, i) => s + pts[i][k], 0) / 4) as Point;
  const face = (i: number, j: number, k: number) => {
    let nn = cross(sub(pts[j], pts[i]), sub(pts[k], pts[i]));
    if (dot(nn, sub(pts[i], inner)) < 0) ([j, k] = [k, j]), (nn = [-nn[0], -nn[1], -nn[2]]);
    const l = Math.hypot(...nn) || 1;
    return { v: [i, j, k], n: [nn[0] / l, nn[1] / l, nn[2] / l] as Point };
  };
  let faces = [face(seed[0], seed[1], seed[2]), face(seed[0], seed[1], seed[3]), face(seed[0], seed[2], seed[3]), face(seed[1], seed[2], seed[3])];
  for (let p = from; p < to; p++) {
    if (seed.includes(p)) continue;
    const seen = faces.filter((f) => dot(f.n, sub(pts[p], pts[f.v[0]])) > eps);
    if (!seen.length) continue;
    const edges = new Set(seen.flatMap((f) => [0, 1, 2].map((i) => f.v[i] + ">" + f.v[(i + 1) % 3])));
    faces = faces.filter((f) => !seen.includes(f));
    for (const e of edges) {
      const [i, j] = e.split(">").map(Number);
      if (!edges.has(j + ">" + i)) faces.push(face(i, j, p));
    }
  }
  let volume = 0;
  for (const f of faces) volume += dot(sub(pts[f.v[0]], inner), cross(sub(pts[f.v[1]], inner), sub(pts[f.v[2]], inner))) / 6;
  const tris = faces.flatMap((f) => f.v);
  return { tris, volume: Math.abs(volume), unused: to - from - new Set(tris).size };
}

/** dzieli listę wierzchołków na `count` kolejnych brył: najmniejsza łączna objętość */
export function splitHulls(pts: Point[], count: number, maxSize: number): Hull[] {
  const n = pts.length;
  if (count <= 1) {
    const h = convexHull(pts);
    return h ? [h] : [];
  }
  const cache = new Map<number, Hull | null>();
  const hullAt = (from: number, to: number) => {
    const key = from * 100000 + to;
    let h = cache.get(key);
    if (h === undefined) cache.set(key, (h = convexHull(pts, from, to)));
    return h;
  };
  const max = Math.max(4, maxSize);
  // best[k][i] = najmniejsza objętość dla pierwszych i wierzchołków w k bryłach
  let prev = new Float64Array(n + 1).fill(Infinity);
  prev[0] = 0;
  const back: Int32Array[] = [];
  for (let k = 1; k <= count; k++) {
    const next = new Float64Array(n + 1).fill(Infinity);
    const from = new Int32Array(n + 1);
    const lo = Math.max(k * 4, n - (count - k) * max);
    const hi = Math.min(k * max, n - (count - k) * 4);
    for (let i = lo; i <= hi; i++)
      for (let size = 4; size <= max && size <= i; size++) {
        const j = i - size;
        if (prev[j] >= next[i]) continue;
        const h = hullAt(j, i);
        if (!h) continue;
        // bryła z wierzchołkami w środku to prawie na pewno zły podział
        const cost = prev[j] + h.volume + h.unused;
        if (cost < next[i]) (next[i] = cost), (from[i] = j);
      }
    back.push(from);
    prev = next;
  }
  if (!Number.isFinite(prev[n])) return [];
  const out: Hull[] = [];
  for (let k = count, i = n; k > 0; k--) {
    const j = back[k - 1][i];
    out.push(hullAt(j, i)!);
    i = j;
  }
  return out.reverse();
}

export interface CollisionMesh {
  points: Point[];
  /** pudełko otaczające z pliku */
  min: Point;
  max: Point;
  count: number;
  maxVerts: number;
}

/** rozpakowane dane CSGPHS (już po zstd) */
export function parseHullData(d: Uint8Array): CollisionMesh | null {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  if (d.length < 60) return null;
  const [count, verts, , maxVerts, , , , linkBytes, vertBytes] = Array.from({ length: 9 }, (_, i) => v.getUint32(i * 4, true));
  const start = 60 + linkBytes;
  if (!count || vertBytes !== verts * 12 || start + vertBytes !== d.length) return null;
  const at = (o: number): Point => [v.getFloat32(o, true), v.getFloat32(o + 4, true), v.getFloat32(o + 8, true)];
  return { count, maxVerts, min: at(36), max: at(48), points: Array.from({ length: verts }, (_, i) => at(start + i * 12)) };
}
