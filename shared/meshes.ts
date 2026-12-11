// Własne siatki klocków (Part.mesh -> WorldData.meshes): bryła w sześcianie -0.5..0.5, rozciągana
// do rozmiaru klocka. Kolizje i fizyka liczą się dalej jak dla klocka.
// p = base64 z int16 (x, y, z każdego wierzchołka), t = base64 z uint16 (po 3 na trójkąt,
// kolejność: (b-a)x(c-a) wskazuje na zewnątrz).
export interface PartMesh {
  p: string;
  t: string;
  /** kolory ścian jak w Union z Robloxa: kolejne trójkąty [kolor, ile] (brak = kolor klocka) */
  c?: [string, number][];
}

export const MAX_MESHES = 2000;
const MAX_MESH_CHARS = 600_000;
const SCALE = 65534;

const toBase64 = (a: Int16Array | Uint16Array) => {
  const b = new Uint8Array(a.buffer);
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const fromBase64 = (s: string) => {
  const raw = atob(s);
  const b = new Uint8Array(raw.length - (raw.length % 2));
  for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i);
  return b.buffer;
};

export function encodeMesh(points: [number, number, number][], tris: number[]): PartMesh {
  const p = new Int16Array(points.length * 3);
  points.forEach((v, i) => v.forEach((c, k) => (p[i * 3 + k] = Math.round(Math.max(-0.5, Math.min(0.5, c)) * SCALE))));
  return { p: toBase64(p), t: toBase64(Uint16Array.from(tris)) };
}

export function decodeMesh(m: PartMesh): { points: Float32Array; tris: Uint16Array } {
  const points = Float32Array.from(new Int16Array(fromBase64(m.p)), (v) => v / SCALE);
  const all = new Uint16Array(fromBase64(m.t));
  const count = points.length / 3;
  // trójkąty z indeksem spoza listy pomijamy
  const tris: number[] = [];
  for (let i = 0; i + 2 < all.length; i += 3) if (all[i] < count && all[i + 1] < count && all[i + 2] < count) tris.push(all[i], all[i + 1], all[i + 2]);
  return { points, tris: Uint16Array.from(tris) };
}

export const meshId = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) && v !== "__proto__" ? v : undefined);

export function sanitizeMeshes(raw: unknown): Record<string, PartMesh> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, PartMesh> = {};
  const b64 = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_MESH_CHARS && /^[A-Za-z0-9+/]*={0,2}$/.test(v) && v.length % 4 === 0;
  for (const [id, v] of Object.entries(raw).slice(0, MAX_MESHES)) {
    const m = v as Partial<PartMesh> | null;
    if (!meshId(id) || !m || !b64(m.p) || !b64(m.t)) continue;
    const colors = Array.isArray(m.c) && m.c.length <= 64 && m.c.every((g) => Array.isArray(g) && /^#[0-9a-fA-F]{6}$/.test(String(g[0])) && Number.isInteger(g[1]) && g[1] > 0);
    out[id] = { p: m.p, t: m.t, ...(colors ? { c: m.c!.map((g): [string, number] => [g[0], g[1]]) } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}
