// Apex: efekty walki anime od serwera (wiadomość "afx", shared/animePack.ts AnimeFx) - smugi ruchu za lecącą postacią,
// fale uderzeniowe (płaski pierścień cząsteczek), trafienia (rozbłysk i iskry), przywołanie przedmiotu i znikanie postaci
// od stóp do głowy (ApexAvatar.dissolve + cząsteczki światła na linii cięcia). Bez krwi i bez migania całego ekranu:
// rozbłyski są małe i krótkie, a wstrząs kamery delikatny i tylko blisko trafienia.
import type { AnimeFx } from "../../../shared/animePack.ts";
import type { EmitterCfg } from "../../../shared/types.ts";
import type { Dissolve } from "./dissolve.ts";
import type { FxKind } from "./particles.ts";

export type V3 = [number, number, number];

const clamp = (v: unknown, a: number, b: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : a);

/** to, czego efekty potrzebują od cząsteczek (Particles.burst) */
export interface FxSink {
  burst(kind: FxKind, pos: V3, n?: number, dir?: V3, cfg?: EmitterCfg): void;
}

/** postać, przy której rysujemy efekt (ApexAvatar) */
export interface FxBody {
  x: number;
  y: number;
  z: number;
  scale: number;
  dissolve: Dissolve | null;
}

/** kierunki w poziomie rozłożone równo na okręgu (fala uderzeniowa) */
export function ringDirs(n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.cos(a), 0, Math.sin(a)]);
  }
  return out;
}

/** postęp znikania 0..1 po `elapsed` z `secs` sekund: wolny start, równy środek, miękki koniec */
export function dissolveProgress(elapsed: number, secs: number): number {
  if (secs <= 0) return 1;
  const t = Math.max(0, Math.min(1, elapsed / secs));
  return t * t * (3 - 2 * t);
}

/** siła wstrząsu kamery od trafienia w odległości `dist` (0 = daleko, bez wstrząsu) */
export function impactShake(dist: number, big: boolean): number {
  if (!big || dist > 25) return 0;
  return 1.2 * (1 - dist / 25);
}

const EDGE = "#9be7ff";
const LIGHT: EmitterCfg = { c0: "#ffffff", c1: "#7fd3ff", gravity: -0.6, speed: 0.6, spread: 0.6, life: 0.9, size: 0.7 };

/** położenie lecącego przedmiotu po łuku: u = 0..1 lotu, h = wysokość łuku nad prostą */
export function arcPoint(from: V3, to: V3, h: number, u: number): V3 {
  const k = Math.max(0, Math.min(1, u));
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k + h * 4 * k * (1 - k), from[2] + (to[2] - from[2]) * k];
}

/** drganie ziemi: siła wstrząsu kamery w odległości `dist` (delikatnie: najwyżej 0.5, słabnie z odległością i pod koniec) */
export function quakeShake(dist: number, r: number, left: number): number {
  if (dist >= r || left <= 0) return 0;
  return 0.5 * (1 - dist / r) * Math.min(1, left / 0.4);
}

/** rysowanie prostych brył efektów (renderer Apex: drawBox) */
export type FxBox = (shape: "box" | "sphere" | "cylinder", rot: number[], pos: V3, size: V3, color: [number, number, number], alpha: number, glow: boolean) => void;

const ID: number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export class AnimeFxPlayer {
  private trails = new Map<string, { c: string; last: V3 | null; acc: number }>();
  private fades = new Map<string, { t: number; secs: number }>();
  /** lecące mołotowy i kamienie */
  readonly flying: { item: "molotov" | "rock"; from: V3; to: V3; h: number; t: number; secs: number; spin: number }[] = [];
  /** płonące plamy, kratery i drgania ziemi - wszystko znika samo po swoim czasie */
  readonly fires: { at: V3; r: number; t: number; secs: number; acc: number }[] = [];
  readonly craters: { at: V3; r: number; t: number; secs: number }[] = [];
  readonly quakes: { x: number; z: number; r: number; t: number; secs: number; p: number }[] = [];

  constructor(
    private fx: FxSink,
    private body: (sid: string) => FxBody | null,
    private shake: (k: number) => void,
    private eye: () => V3,
    private opts: { banner?: (text: string, secs: number, color?: string) => void } = {},
  ) {}

  handle(m: AnimeFx) {
    if (!m || typeof m !== "object") return;
    switch (m.k) {
      case "trail":
        if (m.on) this.trails.set(m.sid, { c: m.c ?? "#ffffff", last: null, acc: 0 });
        else this.trails.delete(m.sid);
        break;
      case "wave": {
        const r = Math.max(1, Math.min(20, m.r ?? 6));
        const n = Math.round(14 + r * 2);
        const cfg: EmitterCfg = { c0: "#ffffff", c1: m.c ?? "#ffffff", speed: r / 6, spread: 0.05, gravity: 0, life: 0.8 };
        for (const d of ringDirs(n)) this.fx.burst("dust", [m.x + d[0] * 0.6, m.y, m.z + d[2] * 0.6], 1, d, cfg);
        this.fx.burst("magic", [m.x, m.y, m.z], 6, undefined, { c0: "#ffffff", c1: m.c ?? "#ffffff" });
        break;
      }
      case "impact": {
        const at: V3 = [m.x, m.y, m.z];
        this.fx.burst("flash", at, m.big ? 2 : 1);
        this.fx.burst("hit", at, m.big ? 16 : 7);
        if (m.big) this.fx.burst("sparks", at, 10);
        const e = this.eye();
        const k = impactShake(Math.hypot(e[0] - m.x, e[1] - m.y, e[2] - m.z), !!m.big);
        if (k > 0) this.shake(k);
        break;
      }
      case "summon": {
        const b = this.body(m.sid);
        if (b) this.fx.burst("magic", [b.x, b.y + 4.5 * b.scale, b.z], 22, undefined, { c0: "#ffffff", c1: m.c ?? "#ff1744" });
        break;
      }
      case "dissolve":
        this.fades.set(m.sid, { t: 0, secs: Math.max(0.5, Math.min(15, m.secs || 6)) });
        break;
      // ---- wielka walka: tylko wygląd, wszystko znika samo ----
      case "throw": {
        const ok = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
        if (!ok(m.from) || !ok(m.to) || this.flying.length > 40) break;
        this.flying.push({ item: m.item === "rock" ? "rock" : "molotov", from: m.from, to: m.to, h: clamp(m.h ?? 4, 0, 40), t: 0, secs: clamp(m.secs, 0.2, 3), spin: Math.random() * 6 });
        break;
      }
      case "fire":
        if (this.fires.length < 30) this.fires.push({ at: [m.x, m.y, m.z], r: clamp(m.r ?? 2, 0.5, 6), t: 0, secs: clamp(m.secs, 0.5, 8), acc: 0 });
        break;
      case "boom": {
        const at: V3 = [m.x, m.y, m.z];
        this.fx.burst("flash", at, m.big ? 2 : 1);
        this.fx.burst("fire", at, m.big ? 30 : 18);
        // dym mniejszy i krótszy niż zwykły (przy deszczu meteorytów duże kłęby zasłaniałyby cały ekran)
        this.fx.burst("smoke", at, m.big ? 10 : 6, undefined, { size: 0.7, life: 0.7 });
        this.fx.burst("sparks", at, 10);
        const e = this.eye();
        const k = Math.min(0.8, impactShake(Math.hypot(e[0] - m.x, e[1] - m.y, e[2] - m.z), true) * 0.6);
        if (k > 0) this.shake(k);
        break;
      }
      case "crater":
        if (this.craters.length < 30) this.craters.push({ at: [m.x, m.y, m.z], r: clamp(m.r, 0.5, 6), t: 0, secs: clamp(m.secs, 1, 12) });
        this.fx.burst("dust", [m.x, m.y + 0.3, m.z], 24, undefined, { c0: "#bcaaa4", c1: "#6d4c41", speed: 1.4, spread: 1, gravity: 0.4, life: 1.2, size: 1.4 });
        break;
      case "quake":
        if (this.quakes.length < 10) this.quakes.push({ x: m.x, z: m.z, r: clamp(m.r, 1, 200), t: 0, secs: clamp(m.secs, 0.2, 4), p: m.p === undefined ? 1 : clamp(m.p, 0, 3) });
        break;
      case "banner":
        if (typeof m.text === "string" && m.text.trim()) this.opts.banner?.(m.text.trim().slice(0, 40), clamp(m.secs, 0.5, 5), m.c);
        break;
    }
  }

  /** mołotowy i kamienie w locie, ślady po kamieniach (renderer rysuje je co klatkę) */
  draw(box: FxBox) {
    for (const f of this.flying) {
      const p = arcPoint(f.from, f.to, f.h, f.t / f.secs);
      const a = f.spin + f.t * 9;
      const rot = [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
      if (f.item === "rock") box("sphere", rot, p, [1.8, 1.5, 1.7], [0.36, 0.3, 0.27], 1, false);
      else {
        box("cylinder", rot, p, [0.45, 0.9, 0.45], [0.18, 0.49, 0.2], 0.85, false);
        const up = [rot[1] * 0.7, rot[4] * 0.7, rot[7] * 0.7];
        box("sphere", ID, [p[0] + up[0], p[1] + up[1], p[2] + up[2]], [0.4, 0.5, 0.4], [1, 0.43, 0], 1, true);
      }
    }
    for (const c of this.craters) {
      // ostatnie 2 s: blednie i znika
      const a = Math.min(1, (c.secs - c.t) / 2);
      box("cylinder", ID, [c.at[0], c.at[1] + 0.04, c.at[2]], [c.r * 2.3, 0.08, c.r * 2.3], [0.43, 0.3, 0.22], 0.85 * a, false);
      box("cylinder", ID, [c.at[0], c.at[1] + 0.07, c.at[2]], [c.r * 1.6, 0.08, c.r * 1.6], [0.12, 0.1, 0.09], 0.9 * a, false);
    }
  }

  update(dt: number) {
    this.updateBattle(dt);
    for (const [sid, tr] of this.trails) {
      const b = this.body(sid);
      if (!b) {
        this.trails.delete(sid);
        continue;
      }
      const at: V3 = [b.x, b.y + 2.4 * b.scale, b.z];
      if (tr.last) {
        const d = Math.hypot(at[0] - tr.last[0], at[1] - tr.last[1], at[2] - tr.last[2]);
        // tym gęściej, im szybciej leci; w miejscu - pojedyncze iskierki aury
        tr.acc += Math.min(6, d * 2.2) + dt * 3;
        while (tr.acc >= 1) {
          tr.acc -= 1;
          const f = Math.random();
          const p: V3 = [tr.last[0] + (at[0] - tr.last[0]) * f, tr.last[1] + (at[1] - tr.last[1]) * f, tr.last[2] + (at[2] - tr.last[2]) * f];
          this.fx.burst("magic", p, 1, undefined, { c0: "#ffffff", c1: tr.c, speed: 0.2, gravity: 0, life: 0.45, size: 0.8 });
        }
      }
      tr.last = at;
    }
    for (const [sid, f] of this.fades) {
      const b = this.body(sid);
      if (!b) {
        this.fades.delete(sid);
        continue;
      }
      f.t += dt;
      const k = dissolveProgress(f.t, f.secs);
      b.dissolve = { k, edge: EDGE };
      // cząsteczki światła unoszące się z linii cięcia
      if (k < 1 && Math.random() < 0.8) {
        const y = b.y + (k * 6.6 - 0.4) * b.scale;
        this.fx.burst("magic", [b.x + (Math.random() - 0.5) * 2 * b.scale, y, b.z + (Math.random() - 0.5) * b.scale], 2, undefined, LIGHT);
      }
    }
  }

  /** loty, ogień, kratery i drgania: postęp, cząsteczki i sprzątanie po czasie */
  private updateBattle(dt: number) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      const p = arcPoint(f.from, f.to, f.h, f.t / f.secs);
      if (f.item === "molotov") this.fx.burst("fire", [p[0], p[1] + 0.7, p[2]], 1, undefined, { life: 0.35, size: 0.6, speed: 0.2 });
      else if (Math.random() < 0.6) this.fx.burst("smoke", p, 1, undefined, { c0: "#8d6e63", c1: "#4e342e", life: 0.6, size: 1.2, speed: 0.2 });
      if (f.t >= f.secs) this.flying.splice(i, 1);
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t += dt;
      // płomienie słabną pod koniec
      const k = Math.min(1, (f.secs - f.t) / 1.5);
      f.acc += dt * 14 * k;
      while (f.acc >= 1) {
        f.acc -= 1;
        const a = Math.random() * Math.PI * 2, r = Math.random() * f.r;
        const at: V3 = [f.at[0] + Math.cos(a) * r, f.at[1] + 0.2, f.at[2] + Math.sin(a) * r];
        this.fx.burst(Math.random() < 0.75 ? "fire" : "smoke", at, 1);
      }
      if (f.t >= f.secs) this.fires.splice(i, 1);
    }
    for (let i = this.craters.length - 1; i >= 0; i--) if ((this.craters[i].t += dt) >= this.craters[i].secs) this.craters.splice(i, 1);
    if (this.quakes.length) {
      const e = this.eye();
      let k = 0;
      for (let i = this.quakes.length - 1; i >= 0; i--) {
        const q = this.quakes[i];
        q.t += dt;
        k = Math.max(k, quakeShake(Math.hypot(e[0] - q.x, e[2] - q.z), q.r, q.secs - q.t) * q.p);
        if (q.t >= q.secs) this.quakes.splice(i, 1);
      }
      if (k > 0) this.shake(k);
    }
  }

  /** gracz wyszedł z gry albo zmienił się świat */
  forget(sid: string) {
    this.trails.delete(sid);
    this.fades.delete(sid);
  }
}
