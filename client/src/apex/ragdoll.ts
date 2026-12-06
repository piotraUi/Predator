// Apex: ragdoll po śmierci. Tułów to bryła sztywna (kładzie się płasko na ziemi), a głowa, ręce i nogi są przegubowe:
// każda kończyna ma stały punkt obrotu na tułowiu (bark, biodro, szyja), a jej drugi koniec to cząstka Verleta - wahadło
// z grawitacją, tarciem o ziemię i ograniczeniem zgięcia stawu. Dzięki temu kończyny wiszą, wymachują i opadają jak u prawdziwej szmacianej lalki.
import type { V3 } from "./math.ts";

export type Piece = "torso" | "head" | "la" | "ra" | "ll" | "rl";
export interface RagPiece {
  p: V3;
  /** obrót 3x3 (wiersze) */
  R: number[];
}

const GRAV = 170;
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** obrót wektorem obrotu (kąt = długość) przez wzór Rodriguesa, przemnożony przez R z lewej strony */
function spin(R: number[], w: V3, dt: number): number[] {
  const a = Math.hypot(w[0], w[1], w[2]) * dt;
  if (a < 1e-6) return R;
  const k: V3 = [w[0] / (a / dt), w[1] / (a / dt), w[2] / (a / dt)];
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  const Q = [
    t * k[0] * k[0] + c, t * k[0] * k[1] - s * k[2], t * k[0] * k[2] + s * k[1],
    t * k[0] * k[1] + s * k[2], t * k[1] * k[1] + c, t * k[1] * k[2] - s * k[0],
    t * k[0] * k[2] - s * k[1], t * k[1] * k[2] + s * k[0], t * k[2] * k[2] + c,
  ];
  const o = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let m = 0; m < 3; m++) o[i * 3 + j] += Q[i * 3 + m] * R[m * 3 + j];
  return o;
}

interface Limb {
  /** punkt obrotu w układzie tułowia (jednostki postaci), kierunek spoczynkowy, długość i maks. zgięcie */
  pivot: V3;
  rest: V3;
  len: number;
  maxAng: number;
  head: boolean;
  /** promień kapsuły (jednostki postaci) - do zderzeń kończyn ze sobą i z tułowiem */
  radius: number;
  tip: V3;
  prev: V3;
}

export class Ragdoll {
  pieces: Record<Piece, RagPiece>;
  age = 0;
  private tv: V3 = [0, 0, 0];
  private tw: V3 = [0, 0, 0];
  private limbs: Record<Exclude<Piece, "torso">, Limb>;
  private half: V3;

  constructor(origin: V3, ry: number, private s: number, private ground: (x: number, z: number) => number) {
    const c = Math.cos(ry), sn = Math.sin(ry);
    const R = [c, 0, sn, 0, 1, 0, -sn, 0, c];
    const loc = (v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
    const center: V3 = [origin[0], origin[1] + 3 * s, origin[2]];
    this.half = [1 * s, 1 * s, 0.5 * s];
    const mk = (pivot: V3, rest: V3, len: number, maxAng: number, head = false): Limb => {
      const pv = loc(pivot), rv = loc(rest);
      const tip: V3 = [center[0] + (pv[0] + rv[0] * len) * s, center[1] + (pv[1] + rv[1] * len) * s, center[2] + (pv[2] + rv[2] * len) * s];
      return { pivot, rest, len, maxAng, head, radius: head ? 0.55 : 0.47, tip, prev: [...tip] as V3 };
    };
    this.limbs = {
      head: mk([0, 1, 0], [0, 1, 0], 0.65, 0.95, true),
      la: mk([-1.5, 1, 0], [0, -1, 0], 2, 2.3),
      ra: mk([1.5, 1, 0], [0, -1, 0], 2, 2.3),
      ll: mk([-0.5, -1, 0], [0, -1, 0], 2, 1.5),
      rl: mk([0.5, -1, 0], [0, -1, 0], 2, 1.5),
    };
    this.pieces = {
      torso: { p: center, R: R.slice() },
      head: { p: [0, 0, 0], R: R.slice() },
      la: { p: [0, 0, 0], R: R.slice() },
      ra: { p: [0, 0, 0], R: R.slice() },
      ll: { p: [0, 0, 0], R: R.slice() },
      rl: { p: [0, 0, 0], R: R.slice() },
    };
    // impuls: wyrzut w górę i w bok, obrót tułowia; kończyny dostają ten sam pęd (cząstki Verleta trzymają go w "prev")
    this.tv = [(Math.random() - 0.5) * 12, 10 + Math.random() * 5, (Math.random() - 0.5) * 12];
    this.tw = [(Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6];
    for (const l of Object.values(this.limbs)) {
      const dt = 1 / 60;
      l.prev = [l.tip[0] - this.tv[0] * dt, l.tip[1] - this.tv[1] * dt, l.tip[2] - this.tv[2] * dt];
    }
    this.sync();
  }

  /** obrót tułowia: oś lokalna -> świat */
  private toWorld(v: V3): V3 {
    const R = this.pieces.torso.R;
    return [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  }
  private pivotWorld(l: Limb): V3 {
    const t = this.pieces.torso.p, w = this.toWorld(l.pivot), s = this.s;
    return [t[0] + w[0] * s, t[1] + w[1] * s, t[2] + w[2] * s];
  }

  /** zapisuje środki i obroty kończyn z położenia cząstek */
  private sync() {
    const torso = this.pieces.torso;
    const tx: V3 = this.toWorld([1, 0, 0]);
    for (const [name, l] of Object.entries(this.limbs) as [Exclude<Piece, "torso">, Limb][]) {
      const pv = this.pivotWorld(l);
      const d = norm([l.tip[0] - pv[0], l.tip[1] - pv[1], l.tip[2] - pv[2]]);
      // oś Y bryły: głowa - w stronę od szyi; ręce i nogi - w stronę stawu (od końca kończyny do punktu obrotu)
      const y: V3 = l.head ? d : [-d[0], -d[1], -d[2]];
      let x: V3 = [tx[0] - y[0] * dot(tx, y), tx[1] - y[1] * dot(tx, y), tx[2] - y[2] * dot(tx, y)];
      if (Math.hypot(x[0], x[1], x[2]) < 1e-4) x = this.toWorld([0, 0, 1]);
      x = norm(x);
      const z = cross(x, y);
      const piece = this.pieces[name];
      piece.R = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
      const len = l.len * this.s;
      piece.p = l.head ? [l.tip[0], l.tip[1], l.tip[2]] : [pv[0] + d[0] * len * 0.5, pv[1] + d[1] * len * 0.5, pv[2] + d[2] * len * 0.5];
    }
    void torso;
  }

  step(dt: number) {
    dt = Math.min(dt, 0.05);
    this.age += dt;
    const n = 3, h = dt / n;
    const torso = this.pieces.torso;
    const [hx, hy, hz] = this.half;
    for (let it = 0; it < n; it++) {
      // --- tułów: bryła sztywna, rogi odbijają się od ziemi i obracają ją tak, żeby leżała płasko ---
      this.tv[1] -= GRAV * h;
      torso.p[0] += this.tv[0] * h; torso.p[1] += this.tv[1] * h; torso.p[2] += this.tv[2] * h;
      const R = torso.R;
      const g = this.ground(torso.p[0], torso.p[2]);
      let contact = false;
      for (let c = 0; c < 8; c++) {
        const lx = c & 1 ? hx : -hx, ly = c & 2 ? hy : -hy, lz = c & 4 ? hz : -hz;
        const rx = R[0] * lx + R[1] * ly + R[2] * lz, ry = R[3] * lx + R[4] * ly + R[5] * lz, rz = R[6] * lx + R[7] * ly + R[8] * lz;
        const depth = g - (torso.p[1] + ry);
        if (depth > 0) {
          contact = true;
          torso.p[1] += depth * 0.35;
          if (this.tv[1] < 0) this.tv[1] *= 0.55;
          this.tw[0] -= rz * depth * 10 * h * 60;
          this.tw[2] += rx * depth * 10 * h * 60;
        }
      }
      if (contact) {
        const f = Math.pow(0.04, h);
        this.tv[0] *= f; this.tv[2] *= f;
        const fw = Math.pow(0.12, h);
        this.tw[0] *= fw; this.tw[1] *= fw; this.tw[2] *= fw;
      }
      torso.R = spin(torso.R, this.tw, h);
      const damp = Math.pow(this.age > 1.8 ? 0.15 : 0.9, h);
      this.tw[0] *= damp; this.tw[1] *= damp; this.tw[2] *= damp;

      // --- kończyny: wahadła z punktem obrotu na tułowiu ---
      const s = this.s;
      for (const l of Object.values(this.limbs)) {
        const pv = this.pivotWorld(l);
        const len = l.len * s;
        // verlet: pęd z poprzedniego kroku, grawitacja, lekkie tłumienie
        const nx = l.tip[0] + (l.tip[0] - l.prev[0]) * 0.985;
        const ny = l.tip[1] + (l.tip[1] - l.prev[1]) * 0.985 - GRAV * h * h;
        const nz = l.tip[2] + (l.tip[2] - l.prev[2]) * 0.985;
        l.prev = [l.tip[0], l.tip[1], l.tip[2]];
        l.tip = [nx, ny, nz];
        // ziemia: koniec kończyny nie wchodzi pod podłoże, tarcie wyhamowuje poślizg
        const gg = this.ground(l.tip[0], l.tip[2]) + 0.35 * s;
        if (l.tip[1] < gg) {
          l.tip[1] = gg;
          l.prev[0] += (l.tip[0] - l.prev[0]) * 0.35;
          l.prev[2] += (l.tip[2] - l.prev[2]) * 0.35;
          l.prev[1] = l.tip[1];
        }
        this.constrain(l);
      }
      // kończyny nie przenikają przez siebie ani przez tułów; korekty pozycji nie zmieniają pędu (inaczej kończyny drgają)
      const vel = Object.values(this.limbs).map((l) => [l.tip[0] - l.prev[0], l.tip[1] - l.prev[1], l.tip[2] - l.prev[2]]);
      for (let k = 0; k < 8; k++) {
        this.collide();
        for (const l of Object.values(this.limbs)) {
          this.constrain(l);
          const gg = this.ground(l.tip[0], l.tip[2]) + 0.35 * s;
          if (l.tip[1] < gg) l.tip[1] = gg;
        }
      }
      Object.values(this.limbs).forEach((l, i) => {
        // pęd sprzed korekt, ale bez składowej w dół, gdy koniec leży na ziemi
        const onGround = l.tip[1] <= this.ground(l.tip[0], l.tip[2]) + 0.35 * s + 1e-3;
        l.prev = [l.tip[0] - vel[i][0], l.tip[1] - (onGround ? Math.max(0, vel[i][1]) : vel[i][1]), l.tip[2] - vel[i][2]];
      });
    }
    this.sync();
  }

  /** twarda długość kończyny i limit zgięcia stawu */
  private constrain(l: Limb) {
    const s = this.s;
    const pv = this.pivotWorld(l);
    const len = l.len * s;
    let d = norm([l.tip[0] - pv[0], l.tip[1] - pv[1], l.tip[2] - pv[2]]);
    // limit zgięcia stawu względem kierunku spoczynkowego (w układzie tułowia)
    const rest = norm(this.toWorld(l.rest));
    const cosA = dot(d, rest);
    const cosMax = Math.cos(l.maxAng);
    if (cosA < cosMax) {
      const perp = norm([d[0] - rest[0] * cosA, d[1] - rest[1] * cosA, d[2] - rest[2] * cosA]);
      const sinMax = Math.sin(l.maxAng);
      d = norm([rest[0] * cosMax + perp[0] * sinMax, rest[1] * cosMax + perp[1] * sinMax, rest[2] * cosMax + perp[2] * sinMax]);
    }
    l.tip = [pv[0] + d[0] * len, pv[1] + d[1] * len, pv[2] + d[2] * len];
  }

  /** przesuwa koniec kończyny o amount w kierunku n, ale tylko wzdłuż okręgu wokół stawu (długość kończyny jest stała), bez nabierania pędu */
  private nudge(l: Limb, pv: V3, n: V3, amount: number) {
    const ax = norm([l.tip[0] - pv[0], l.tip[1] - pv[1], l.tip[2] - pv[2]]);
    const along = dot(n, ax);
    const t: V3 = [n[0] - ax[0] * along, n[1] - ax[1] * along, n[2] - ax[2] * along];
    const m = Math.hypot(t[0], t[1], t[2]);
    if (m < 0.05) return;
    const k = amount / Math.max(m, 0.3);
    for (let i = 0; i < 3; i++) {
      l.tip[i] += t[i] * k;
      l.prev[i] += t[i] * k;
    }
  }

  /** punkt na kończynie: t = 0 (staw) ... 1 (koniec) */
  private at(l: Limb, pv: V3, t: number): V3 {
    return [pv[0] + (l.tip[0] - pv[0]) * t, pv[1] + (l.tip[1] - pv[1]) * t, pv[2] + (l.tip[2] - pv[2]) * t];
  }

  /** odpycha kończyny od siebie (kapsuły) i od tułowia (pudełko) - przesuwa końce, bo stawy są przyczepione do tułowia */
  private collide() {
    const s = this.s;
    const list = Object.values(this.limbs);
    const pvs = list.map((l) => this.pivotWorld(l));
    // kończyna z kończyną
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a], B = list[b];
        const [ts, tu] = closestParams(pvs[a], A.tip, pvs[b], B.tip);
        const ca = this.at(A, pvs[a], ts), cb = this.at(B, pvs[b], tu);
        const dv: V3 = [ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]];
        const dist = Math.hypot(dv[0], dv[1], dv[2]);
        const pen = (A.radius + B.radius) * s - dist;
        if (pen <= 0) continue;
        // blisko siebie kierunek odpychania jest przypadkowy - wtedy odpychamy od siebie stawy (kończyny rozchodzą się jak na zawiasach)
        let n: V3 = dist > 0.2 * s ? [dv[0] / dist, dv[1] / dist, dv[2] / dist] : [pvs[a][0] - pvs[b][0], pvs[a][1] - pvs[b][1], pvs[a][2] - pvs[b][2]];
        if (Math.hypot(n[0], n[1], n[2]) < 1e-5) n = this.toWorld([-1, 0, 0]);
        n = norm(n);
        const ka = Math.min(3, 0.5 / Math.max(ts, 0.2)), kb = Math.min(3, 0.5 / Math.max(tu, 0.2));
        this.nudge(A, pvs[a], n, pen * ka);
        this.nudge(B, pvs[b], [-n[0], -n[1], -n[2]], pen * kb);
      }
    // kończyna z tułowiem
    const T = this.pieces.torso;
    const R = T.R;
    const [hx, hy, hz] = [1, 1, 0.5];
    for (let a = 0; a < list.length; a++) {
      const l = list[a];
      const r = l.radius;
      for (const t of [0.5, 0.75, 1]) {
        const p = this.at(l, pvs[a], t);
        const d: V3 = [(p[0] - T.p[0]) / s, (p[1] - T.p[1]) / s, (p[2] - T.p[2]) / s];
        // do układu tułowia (R jest ortogonalna: transpozycja)
        const lc: V3 = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
        const px = hx + r - Math.abs(lc[0]), py = hy + r - Math.abs(lc[1]), pz = hz + r - Math.abs(lc[2]);
        if (px <= 0 || py <= 0 || pz <= 0) continue;
        const axis = pz <= px && pz <= py ? 2 : px <= py ? 0 : 1;
        const depth = [px, py, pz][axis];
        const sign = lc[axis] >= 0 ? 1 : -1;
        const w = this.toWorld([axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0]);
        const k = Math.min(3, 1 / t);
        for (let i = 0; i < 3; i++) {
          l.tip[i] += w[i] * depth * s * k;
          l.prev[i] += w[i] * depth * s * k;
        }
      }
    }
  }
}

/** parametry najbliższych punktów dwóch odcinków p1-q1 i p2-q2 (0..1) */
function closestParams(p1: V3, q1: V3, p2: V3, q2: V3): [number, number] {
  const d1: V3 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]];
  const d2: V3 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
  const r: V3 = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  if (a < 1e-9 || e < 1e-9) return [0, 0];
  const c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let sp = den > 1e-9 ? clamp((b * f - c * e) / den) : 0;
  let tp = (b * sp + f) / e;
  if (tp < 0) {
    tp = 0;
    sp = clamp(-c / a);
  } else if (tp > 1) {
    tp = 1;
    sp = clamp((b - c) / a);
  }
  return [sp, tp];
}
