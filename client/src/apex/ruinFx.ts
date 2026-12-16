// Apex: koniec świata w wielkiej walce (shared/sim/worldRuin.ts) - to, co widać i słychać u gracza.
// Zniszczenia mapy (gruz, kawałki podłóg, lawa, kratery, zawalone budynki) przychodzą jako zwykłe zmiany klocków;
// tutaj są: piekielne i pękające niebo (nakładka silnika: setSkyOverride), żar i popiół w powietrzu, płonące miejsca,
// meteoryty z kręgiem ostrzegawczym, pioruny z błyskiem nieba, fale uderzeniowe, spadające kawałki nieba, drgania kamery
// i dźwięki. Ilość cząsteczek zależy od jakości grafiki (telefony: mniej), a wszystko gaśnie samo po końcu walki.
import { cleanRuin, RUIN_OFF, skyCurve, type RuinState } from "../../../shared/ruin.ts";
import type { AnimeFx } from "../../../shared/animePack.ts";
import { arcPoint, type FxBox, type FxSink, type V3 } from "./animeFx.ts";
import { lookRot, rotY } from "./math.ts";
import type { RuinSound } from "../game/ruinSfx.ts";
import type { RuinOverlay } from "../game/ruinOverlay.ts";

export interface RuinHost {
  fx: FxSink;
  /** nakładka nieba silnika (k = piekło, rift = pęknięcia) */
  sky(k: number, rift: number): void;
  /** błysk nieba */
  flash(v: number): void;
  shake(k: number): void;
  eye(): V3;
  /** 0.3 (słaby telefon) .. 1.2 (ultra) - ile cząsteczek i kawałków */
  scale(): number;
  sfx?: RuinSound | null;
  overlay?: RuinOverlay | null;
}

/** płynne dojście do celu (wykładniczo, `rate` na sekundę) */
export const toward = (cur: number, goal: number, rate: number, dt: number) => cur + (goal - cur) * Math.min(1, rate * dt);

/** łamana pioruna z nieba do ziemi: `n` odcinków, losowe odchylenia (malejące przy ziemi) */
export function boltPath(top: V3, ground: V3, n = 10, rand: () => number = Math.random): V3[] {
  const pts: V3[] = [top];
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const j = 7 * (1 - k * 0.7);
    pts.push([top[0] + (ground[0] - top[0]) * k + (rand() - 0.5) * j, top[1] + (ground[1] - top[1]) * k, top[2] + (ground[2] - top[2]) * k + (rand() - 0.5) * j]);
  }
  pts.push(ground);
  return pts;
}

/** siła wstrząsu od fali / wybuchu w odległości `d` (r = zasięg) - mocniej niż drobne trafienia, ale z limitem */
export const blastShake = (d: number, r: number, power = 1.6) => (d >= r ? 0 : Math.min(2.2, power * (1 - d / r)));

interface Meteor { from: V3; to: V3; secs: number; t: number; r: number }
interface Bolt { pts: V3[]; t: number; life: number }
interface Shock { x: number; y: number; z: number; r: number; t: number; life: number; c: [number, number, number] }
interface Shard { p: V3; v: V3; a: number; spin: number; s: V3 }

const hex3 = (h: string | undefined, d: [number, number, number]): [number, number, number] => {
  const m = h && /^#([0-9a-f]{6})$/i.exec(h);
  if (!m) return d;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const EMBER = { c0: "#ffd27a", c1: "#ff3d00", gravity: -0.12, speed: 0.35, spread: 1, life: 2.4, size: 0.22 };
const ASH = { c0: "#4a4040", c1: "#1c1616", gravity: 0.08, speed: 0.3, spread: 1, life: 3, size: 0.35 };
const FIRE_BIG = { size: 1.4, life: 1.1 };
// dym rośnie z czasem (spec "smoke") - małe i krótkie, żeby nie zasłaniał całego ekranu przy wielu pożarach
const SMOKE_TRAIL = { c0: "#3a2a22", c1: "#120c0a", size: 0.7, life: 0.8, speed: 0.4 };
const SMOKE_FIRE = { c0: "#4a4444", c1: "#8a8484", size: 0.6, life: 1.1 };
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export class RuinFx {
  /** stan od serwera */
  target: RuinState = { ...RUIN_OFF, fires: [] };
  /** to, co teraz widać (płynnie dochodzi do celu) */
  readonly cur = { sky: 0, rift: 0, embers: 0, rumble: 0 };
  readonly meteors: Meteor[] = [];
  readonly bolts: Bolt[] = [];
  readonly shocks: Shock[] = [];
  readonly shards: Shard[] = [];
  private emberAcc = 0;
  private fireAcc = 0;
  private shardAcc = 0;

  constructor(private h: RuinHost) {}

  /** coś się dzieje (do pomijania pracy, gdy walki nie ma) */
  get active() {
    return this.target.on || this.cur.sky > 0.002 || this.cur.rift > 0.002 || this.meteors.length + this.bolts.length + this.shocks.length + this.shards.length > 0;
  }

  /** wiadomość "ruin" od serwera */
  state(m: unknown) {
    this.target = cleanRuin(m);
    if (!this.target.on) {
      // świat wraca: meteoryty i pioruny w locie znikają, niebo jaśnieje (płynnie)
      this.meteors.length = 0;
      this.bolts.length = 0;
    }
  }

  /** efekty końca świata z "afx"; false = to nie nasz efekt (obsłuży AnimeFxPlayer) */
  handle(m: AnimeFx): boolean {
    if (!m || typeof m !== "object") return false;
    const e = this.h.eye();
    const dist = (x: number, y: number, z: number) => Math.hypot(e[0] - x, e[1] - y, e[2] - z);
    switch (m.k) {
      case "meteor": {
        if (this.meteors.length >= 12) return true;
        const ok = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
        if (!ok(m.from) || !ok(m.to)) return true;
        const secs = Math.max(0.3, Math.min(4, Number(m.secs) || 1.5));
        this.meteors.push({ from: m.from, to: m.to, secs, t: 0, r: Math.max(1, Math.min(14, Number(m.r) || 4)) });
        this.h.sfx?.meteor(secs, dist(...m.to));
        return true;
      }
      case "bolt": {
        if (![m.x, m.y, m.z].every(Number.isFinite)) return true;
        const g: V3 = [m.x, m.y, m.z];
        const top: V3 = [m.x + (Math.random() - 0.5) * 30, m.y + 170, m.z + (Math.random() - 0.5) * 30];
        if (this.bolts.length < 6) this.bolts.push({ pts: boltPath(top, g), t: 0, life: 0.45 });
        this.h.flash(0.9);
        this.h.sfx?.thunder(dist(m.x, m.y, m.z));
        this.h.fx.burst("sparks", [m.x, m.y + 0.5, m.z], Math.round(16 * this.h.scale()));
        return true;
      }
      case "shock": {
        if (![m.x, m.y, m.z, m.r].every(Number.isFinite)) return true;
        const r = Math.max(2, Math.min(90, m.r));
        if (this.shocks.length < 8) this.shocks.push({ x: m.x, y: m.y, z: m.z, r, t: 0, life: 0.6 + r / 60, c: hex3(m.c, [1, 0.6, 0.25]) });
        const d = Math.hypot(e[0] - m.x, e[2] - m.z);
        const k = blastShake(d, r * 1.6);
        if (k > 0) this.h.shake(k);
        if (k > 0.3) this.h.overlay?.kick(k);
        this.h.sfx?.shock(d);
        return true;
      }
      case "skycrack":
        this.h.flash(0.5);
        this.h.shake(0.6);
        this.h.sfx?.skyCrack();
        return true;
      case "boom":
        // obraz robi AnimeFxPlayer - tu tylko dźwięk
        this.h.sfx?.boom(dist(m.x, m.y, m.z), !!m.big);
        return false;
      default:
        return false;
    }
  }

  update(dt: number) {
    const t = this.target, c = this.cur;
    // niebo czerwienieje powoli, a po końcu walki wraca trochę szybciej
    const rate = t.on ? 0.5 : 0.9;
    c.sky = toward(c.sky, t.on ? t.sky : 0, rate, dt);
    c.rift = toward(c.rift, t.on ? t.rift : 0, rate * 1.4, dt);
    c.embers = toward(c.embers, t.on ? t.embers : 0, 0.8, dt);
    c.rumble = toward(c.rumble, t.on ? t.rumble : 0, 1.5, dt);
    // poniżej progu "active" = dokładnie zero (nakładka nieba się wyłącza, nic nie zostaje)
    for (const k of ["sky", "rift", "embers", "rumble"] as const) if (c[k] < 0.002) c[k] = 0;
    this.h.sky(skyCurve(c.sky), c.rift);
    this.h.overlay?.set(c.sky, c.rift, c.rumble);
    if (c.rumble > 0.01) this.h.shake(c.rumble * 0.35);
    const e = this.h.eye();
    const sc = Math.max(0.2, Math.min(1.3, this.h.scale()));
    // żar i popiół wokół kamery
    if (c.embers > 0.01) {
      this.emberAcc += dt * 70 * c.embers * sc;
      while (this.emberAcc >= 1) {
        this.emberAcc -= 1;
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 26;
        const p: V3 = [e[0] + Math.cos(a) * r, e[1] - 6 + Math.random() * 20, e[2] + Math.sin(a) * r];
        this.h.fx.burst("fire", p, 1, undefined, Math.random() < 0.6 ? EMBER : ASH);
      }
    }
    // płonące miejsca (najbliższe gęściej, dalekie rzadko)
    let fireNear = 0;
    if (t.on && t.fires.length) {
      this.fireAcc += dt * 34 * sc;
      const n = Math.floor(this.fireAcc);
      this.fireAcc -= n;
      for (let i = 0; i < n; i++) {
        const f = t.fires[Math.floor(Math.random() * t.fires.length)];
        const d = Math.hypot(f[0] - e[0], f[2] - e[2]);
        if (d > 220 || (d > 90 && Math.random() < 0.6)) continue;
        const a = Math.random() * Math.PI * 2, rr = Math.random() * f[3];
        const at: V3 = [f[0] + Math.cos(a) * rr, f[1] + 0.2, f[2] + Math.sin(a) * rr];
        const big = Math.random() < 0.25;
        if (Math.random() < 0.9) this.h.fx.burst("fire", at, 1, undefined, big ? FIRE_BIG : undefined);
        else this.h.fx.burst("smoke", at, 1, undefined, SMOKE_FIRE);
      }
      for (const f of t.fires) fireNear = Math.max(fireNear, 1 - Math.hypot(f[0] - e[0], f[1] - e[1], f[2] - e[2]) / 30);
    }
    this.h.sfx?.ambient(c.rumble * 0.8 + c.sky * 0.15, Math.max(0, fireNear));
    // meteoryty: ognisty ogon w locie
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      const p = arcPoint(m.from, m.to, 0, m.t / m.secs);
      this.h.fx.burst("fire", p, Math.max(1, Math.round(3 * sc)), undefined, { size: 1.6, life: 0.6, speed: 0.4 });
      if (Math.random() < 0.35 * sc) this.h.fx.burst("smoke", p, 1, undefined, SMOKE_TRAIL);
      if (m.t >= m.secs) this.meteors.splice(i, 1);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) if ((this.bolts[i].t += dt) >= this.bolts[i].life) this.bolts.splice(i, 1);
    for (let i = this.shocks.length - 1; i >= 0; i--) if ((this.shocks[i].t += dt) >= this.shocks[i].life) this.shocks.splice(i, 1);
    // kawałki pękniętego nieba spadają (z daleka, nad horyzontem)
    if (c.rift > 0.55) {
      this.shardAcc += dt * 0.9 * c.rift * sc;
      while (this.shardAcc >= 1 && this.shards.length < 8) {
        this.shardAcc -= 1;
        const a = Math.random() * Math.PI * 2, r = 70 + Math.random() * 120;
        const s = 3 + Math.random() * 7;
        this.shards.push({ p: [e[0] + Math.cos(a) * r, e[1] + 140 + Math.random() * 60, e[2] + Math.sin(a) * r], v: [(Math.random() - 0.5) * 6, -28 - Math.random() * 20, (Math.random() - 0.5) * 6], a: Math.random() * 6, spin: (Math.random() - 0.5) * 3, s: [s, s * 0.15, s * (0.5 + Math.random() * 0.6)] });
      }
      this.shardAcc = Math.min(this.shardAcc, 1);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.p[0] += s.v[0] * dt;
      s.p[1] += s.v[1] * dt;
      s.p[2] += s.v[2] * dt;
      s.a += s.spin * dt;
      if (Math.random() < 0.5 * sc) this.h.fx.burst("fire", s.p, 1, undefined, { size: 1.2, life: 0.7 });
      if (s.p[1] < e[1] - 60 || (!t.on && c.rift < 0.05)) this.shards.splice(i, 1);
    }
  }

  draw(box: FxBox) {
    const now = performance.now() / 1000;
    for (const m of this.meteors) {
      const p = arcPoint(m.from, m.to, 0, m.t / m.secs);
      const a = now * 5;
      box("sphere", [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1], p, [2.6, 2.4, 2.5], [0.32, 0.16, 0.1], 1, false);
      box("sphere", ID, p, [3.2, 3.2, 3.2], [1, 0.42, 0.08], 0.55, true);
      // krąg ostrzegawczy w miejscu upadku: pulsuje coraz szybciej
      const k = m.t / m.secs;
      const pulse = 0.35 + 0.3 * Math.abs(Math.sin(now * (6 + k * 14)));
      box("cylinder", ID, [m.to[0], m.to[1] + 0.12, m.to[2]], [m.r * 2, 0.06, m.r * 2], [1, 0.08, 0.02], pulse * 0.6, true);
      box("cylinder", ID, [m.to[0], m.to[1] + 0.14, m.to[2]], [m.r * 2 * k, 0.07, m.r * 2 * k], [1, 0.35, 0.05], 0.55, true);
    }
    for (const b of this.bolts) {
      const on = b.t < 0.08 || (b.t > 0.16 && b.t < 0.3);
      if (!on) continue;
      for (let i = 0; i + 1 < b.pts.length; i++) {
        const a = b.pts[i], c = b.pts[i + 1];
        const d: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const len = Math.hypot(d[0], d[1], d[2]);
        const mid: V3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
        const rot = lookRot(d);
        box("box", rot, mid, [0.35, 0.35, len], [1, 0.9, 0.75], 1, true);
        box("box", rot, mid, [1.2, 1.2, len], [1, 0.25, 0.05], 0.4, true);
      }
    }
    for (const s of this.shocks) {
      const k = s.t / s.life;
      const rr = s.r * (0.1 + 0.9 * (1 - (1 - k) * (1 - k)));
      const n = 28;
      const seg = ((Math.PI * 2 * rr) / n) * 1.05;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        box("box", rotY(-a), [s.x + Math.cos(a) * rr, s.y + 0.6, s.z + Math.sin(a) * rr], [0.7, 1.2 * (1 - k) + 0.2, seg], s.c, 0.75 * (1 - k), true);
      }
    }
    for (const s of this.shards) box("box", rotY(s.a), s.p, s.s, [0.55, 0.08, 0.02], 0.95, true);
  }
}
