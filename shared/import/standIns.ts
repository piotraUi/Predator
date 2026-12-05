// Własne zamienniki siatek, których nie ma w pliku (SpecialMesh z pliku, MeshPart bez bryły):
// proste bryły zbudowane z kodu, dobrane po nazwie. Wszystko w sześcianie -0.5..0.5.
import type { Point } from "./hulls.ts";

export interface Shape {
  points: Point[];
  tris: number[];
}

type V = Point;
const shape = (): Shape => ({ points: [], tris: [] });

/** czworokąt a-b-c-d; (b-a)x(c-a) ma wskazywać na zewnątrz */
function quad(s: Shape, a: V, b: V, c: V, d: V) {
  const i = s.points.length;
  s.points.push(a, b, c, d);
  s.tris.push(i, i + 1, i + 2, i, i + 2, i + 3);
}

/** powierzchnia z siatki punktów f(u, v), u i v w 0..1 */
function surface(s: Shape, nu: number, nv: number, f: (u: number, v: number) => V) {
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) quad(s, f(i / nu, j / nv), f((i + 1) / nu, j / nv), f((i + 1) / nu, (j + 1) / nv), f(i / nu, (j + 1) / nv));
}

/** kolejność ścian poprawiona tak, by patrzyły od środka bryły (dla brył wypukłych) */
function outward(s: Shape, tris: number, centre: V) {
  for (let t = tris; t < s.tris.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => s.points[s.tris[t + k]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = n[0] * (a[0] + b[0] + c[0] - 3 * centre[0]) + n[1] * (a[1] + b[1] + c[1] - 3 * centre[1]) + n[2] * (a[2] + b[2] + c[2] - 3 * centre[2]);
    if (out < 0) [s.tris[t + 1], s.tris[t + 2]] = [s.tris[t + 2], s.tris[t + 1]];
  }
}

function box(s: Shape, [x, y, z]: V, [w, h, d]: V) {
  const start = s.tris.length;
  const c = (i: number): V => [x + (i & 1 ? w : -w) / 2, y + (i & 2 ? h : -h) / 2, z + (i & 4 ? d : -d) / 2];
  for (const [a, b, e, f] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) quad(s, c(a), c(b), c(e), c(f));
  outward(s, start, [x, y, z]);
}

/** elipsoida (część od szerokości geograficznej `from` do bieguna górnego) */
function blob(s: Shape, [x, y, z]: V, [w, h, d]: V, from = -0.5, power = 1) {
  const start = s.tris.length;
  // power < 1 spłaszcza ściany: bryła zbliża się do zaokrąglonego pudełka
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** power;
  surface(s, 14, 8, (u, v) => {
    const a = u * Math.PI * 2, b = (from + v * (0.5 - from)) * Math.PI;
    return [x + (bend(Math.cos(a)) * bend(Math.cos(b)) * w) / 2, y + (bend(Math.sin(b)) * h) / 2, z + (bend(Math.sin(a)) * bend(Math.cos(b)) * d) / 2];
  });
  outward(s, start, [x, y, z]);
}

/** walec / stożek wzdłuż osi (0 = x, 1 = y, 2 = z) */
function tube(s: Shape, centre: V, axis: 0 | 1 | 2, length: number, r0: number, r1 = r0) {
  const start = s.tris.length;
  const at = (u: number, r: number, end: number): V => {
    const p: V = [...centre];
    p[axis] += end * length;
    p[(axis + 1) % 3] += Math.cos(u * Math.PI * 2) * r;
    p[(axis + 2) % 3] += Math.sin(u * Math.PI * 2) * r;
    return p;
  };
  surface(s, 12, 1, (u, v) => at(u, r0 + (r1 - r0) * v, v - 0.5));
  surface(s, 12, 1, (u, v) => at(u, r0 * v, -0.5));
  surface(s, 12, 1, (u, v) => at(u, r1 * v, 0.5));
  outward(s, start, centre);
}

/** wąż wzdłuż krzywej path(t), t w 0..1 (pierścienie, sprężyny, łuki) */
function sweep(s: Shape, steps: number, r: number, path: (t: number) => V) {
  for (let i = 0; i < steps; i++) {
    const a = path(i / steps), b = path((i + 1) / steps);
    const mid: V = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const side: V = Math.abs(d[1] / len) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let e: V = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
    const el = Math.hypot(...e) || 1;
    e = [e[0] / el, e[1] / el, e[2] / el];
    const f: V = [(d[1] * e[2] - d[2] * e[1]) / len, (d[2] * e[0] - d[0] * e[2]) / len, (d[0] * e[1] - d[1] * e[0]) / len];
    const start = s.tris.length;
    const ring = (p: V, u: number): V => {
      const c = Math.cos(u * Math.PI * 2) * r, n = Math.sin(u * Math.PI * 2) * r;
      return [p[0] + e[0] * c + f[0] * n, p[1] + e[1] * c + f[1] * n, p[2] + e[2] * c + f[2] * n];
    };
    for (let k = 0; k < 6; k++) quad(s, ring(a, k / 6), ring(a, (k + 1) / 6), ring(b, (k + 1) / 6), ring(b, k / 6));
    outward(s, start, mid);
  }
}

const TAU = Math.PI * 2;

/** broń z lufą wzdłuż -z; potem obracana na najdłuższy bok klocka */
function gun(s: Shape) {
  box(s, [0, 0.12, 0.05], [0.8, 0.34, 0.5]);
  tube(s, [0, 0.18, -0.33], 2, 0.34, 0.14);
  box(s, [0, -0.2, 0.18], [0.55, 0.5, 0.12]);
  box(s, [0, -0.17, -0.02], [0.45, 0.4, 0.1]);
  box(s, [0, 0.07, 0.4], [0.6, 0.3, 0.2]);
  box(s, [0, 0.37, -0.02], [0.25, 0.16, 0.24]);
}

const RULES: [RegExp, string, (s: Shape) => void][] = [
  [/glasses|shades/i, "okulary", (s) => {
    for (const x of [-0.26, 0.26]) box(s, [x, 0, -0.4], [0.4, 0.7, 0.15]);
    box(s, [0, 0.2, -0.4], [0.14, 0.14, 0.12]);
    for (const x of [-0.47, 0.47]) box(s, [x, 0.2, 0.03], [0.06, 0.14, 0.9]);
  }],
  [/headphone/i, "słuchawki", (s) => {
    sweep(s, 14, 0.05, (t) => [Math.cos(t * Math.PI) * 0.43, Math.sin(t * Math.PI) * 0.43, 0]);
    for (const x of [-0.39, 0.39]) tube(s, [x, -0.1, 0], 0, 0.2, 0.24);
  }],
  [/hair/i, "włosy", (s) => {
    blob(s, [0, 0.05, 0], [1, 0.9, 1], 0.02);
    box(s, [0, -0.15, 0.4], [0.84, 0.6, 0.18]);
    for (const x of [-0.42, 0.42]) box(s, [x, -0.05, 0.1], [0.14, 0.4, 0.6]);
  }],
  [/bucket|[a-z]*hat|cap\b|camerahead/i, "czapka", (s) => {
    tube(s, [0, 0.1, 0], 1, 0.75, 0.34, 0.27);
    tube(s, [0, -0.32, 0], 1, 0.1, 0.5);
  }],
  [/chain|necklace/i, "łańcuch", (s) => sweep(s, 24, 0.06, (t) => [Math.cos(t * TAU) * 0.43, Math.sin(t * TAU) * 0.2, Math.sin(t * TAU) * 0.43])],
  [/coil/i, "sprężyna", (s) => {
    tube(s, [0, -0.38, 0], 1, 0.24, 0.12);
    sweep(s, 60, 0.07, (t) => [Math.cos(t * TAU * 5) * 0.4, -0.25 + t * 0.68, Math.sin(t * TAU * 5) * 0.4]);
  }],
  [/carpet/i, "dywan", (s) => {
    for (let i = 0; i < 10; i++) box(s, [0, Math.sin((i / 10) * TAU * 1.5) * 0.3, -0.45 + i * 0.1], [1, 0.3, 0.1]);
  }],
  [/ears/i, "uszy", (s) => {
    for (const x of [-0.3, 0.3]) tube(s, [x, 0, 0], 1, 1, 0.2, 0.02);
  }],
  [/cape/i, "peleryna", (s) => {
    for (let i = 0; i < 6; i++) box(s, [0, 0.42 - i * 0.17, 0.2 + i * 0.05], [0.6 + i * 0.07, 0.17, 0.08]);
    for (const x of [-0.36, 0.36]) blob(s, [x, 0.38, -0.05], [0.28, 0.24, 0.6]);
  }],
  [/award/i, "medal", (s) => {
    tube(s, [0, 0, 0], 2, 0.3, 0.45);
    blob(s, [0, 0, -0.2], [0.4, 0.4, 0.4]);
  }],
  [/axe/i, "siekiera", (s) => {
    box(s, [0, -0.05, 0], [0.18, 0.9, 0.12]);
    box(s, [0, 0.32, -0.22], [0.14, 0.34, 0.5]);
  }],
  [/katana|sword/i, "miecze", (s) => {
    for (const side of [-1, 1]) sweep(s, 10, 0.04, (t) => [side * (t - 0.5) * 0.9, (t - 0.5) * 0.9, side * 0.1]);
  }],
  [/XM1404|Glock|Magnum|AK-47|Shotgun|tommy|sniper|laser gun|\bgun\b|MP5K|portal gun|\/Mag\b/i, "broń", gun],
  [/head\b|\bpet\b|sphere|bulb/i, "kula", (s) => blob(s, [0, 0, 0], [1, 1, 1])],
  // części ciała, zbroje i przebrania: zaokrąglone pudełko
  [/morph|sonic|character|\brig\b|boots|shoe|piotrek|(left|right) ?(upper|lower)? ?(arm|leg|foot|hand|thigh)|torso|przebranie|outline/i, "zaokrąglone ciało", (s) => blob(s, [0, 0, 0], [1, 1, 1], -0.5, 0.35)],
];

/** zamiennik dla klocka o ścieżce w pliku i rozmiarze; null = nie wiemy, co to (zostaje klocek) */
export function standIn(path: string, size: V): { kind: string; shape: Shape } | null {
  // najpierw nazwa samego elementu i jego rodzica, potem cała ścieżka
  const near = path.split("/").slice(-2).join("/");
  const rule = RULES.find(([re]) => re.test(near)) ?? RULES.find(([re]) => re.test(path));
  if (!rule) return null;
  const s = shape();
  rule[2](s);
  // broń leży wzdłuż najdłuższego poziomego boku
  if (rule[1] === "broń" && size[0] > size[2]) s.points = s.points.map(([x, y, z]) => [-z, y, x]);
  s.points = s.points.map((p) => p.map((c) => Math.max(-0.5, Math.min(0.5, c))) as V);
  return { kind: rule[1], shape: s };
}
