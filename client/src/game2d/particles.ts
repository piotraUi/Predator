// Cząsteczki 2D (ogień, iskry, okruchy skały, dym) - stała pula w tablicach liczb, bez tworzenia
// obiektów w każdej klatce, więc tysiące cząsteczek nie przycinają gry. Rysowane jako małe kwadraty
// (pixel art); ogień i iskry dodają światło (tryb "lighter"), więc razem świecą jak płomień.
import type { Camera2D } from "./render.ts";

export const PK = {
  /** ogień: kolor od białego przez żółty i pomarańczowy do fioletu, rośnie i zwalnia */
  Fire: 0,
  /** iskra / gwiazdka: jasna, spada, świeci */
  Spark: 1,
  /** okruch skały w kolorze bloku: spada, nie świeci */
  Debris: 2,
  /** dym: ciemny, unosi się */
  Smoke: 3,
} as const;
export type PK = (typeof PK)[keyof typeof PK];

const FIRE_RAMP = ["#fffbe6", "#fff4c0", "#ffe27a", "#ffd34d", "#ffb83a", "#ff9a2e", "#ff7a1f", "#f2502a", "#d6286a", "#a01c8a", "#5c1670", "#2a0d40"];

export interface Emit {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  /** rozrzut prędkości (px/s) */
  spread?: number;
  life?: number;
  size?: number;
  color?: string;
  kind?: PK;
  n?: number;
}

export class Particles {
  readonly max: number;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  private kind: Uint8Array;
  private color: (string | null)[];
  private n = 0;

  constructor(max = 3500) {
    this.max = max;
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.color = new Array(max).fill(null);
  }

  get count() {
    return this.n;
  }

  emit(e: Emit) {
    const count = e.n ?? 1;
    const spread = e.spread ?? 20;
    for (let k = 0; k < count; k++) {
      // pełna pula: nadpisujemy losową starą cząsteczkę (efekt dalej wygląda dobrze)
      const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
      const a = Math.random() * Math.PI * 2, r = Math.random() * spread;
      this.x[i] = e.x;
      this.y[i] = e.y;
      this.vx[i] = (e.vx ?? 0) + Math.cos(a) * r;
      this.vy[i] = (e.vy ?? 0) + Math.sin(a) * r;
      this.age[i] = 0;
      this.life[i] = (e.life ?? 0.6) * (0.6 + Math.random() * 0.8);
      this.size[i] = (e.size ?? 2) * (0.7 + Math.random() * 0.6);
      this.kind[i] = e.kind ?? PK.Fire;
      this.color[i] = e.color ?? null;
    }
  }

  update(dt: number) {
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        // usuwanie: ostatnia cząsteczka na miejsce tej
        const j = --this.n;
        this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
        this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.size[i] = this.size[j];
        this.kind[i] = this.kind[j]; this.color[i] = this.color[j];
        continue;
      }
      const k = this.kind[i];
      if (k === PK.Fire) {
        const drag = Math.exp(-dt * 3.2);
        this.vx[i] *= drag;
        this.vy[i] = this.vy[i] * drag - 40 * dt;
      } else if (k === PK.Spark) {
        this.vx[i] *= Math.exp(-dt * 1.5);
        this.vy[i] += 260 * dt;
      } else if (k === PK.Debris) {
        this.vx[i] *= Math.exp(-dt * 0.8);
        this.vy[i] += 520 * dt;
      } else {
        this.vx[i] *= Math.exp(-dt * 2);
        this.vy[i] = this.vy[i] * Math.exp(-dt * 2) - 18 * dt;
      }
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      i++;
    }
  }

  /** layer: "solid" = okruchy i dym (przed ciemnością), "glow" = ogień i iskry (po ciemności, świecą) */
  draw(ctx: CanvasRenderingContext2D, W: number, H: number, cam: Camera2D, layer: "solid" | "glow") {
    const s = cam.scale;
    const glow = layer === "glow";
    ctx.save();
    if (glow) ctx.globalCompositeOperation = "lighter";
    const x0 = cam.x - W / s / 2 - 10, y0 = cam.y - H / s / 2 - 10, x1 = cam.x + W / s / 2 + 10, y1 = cam.y + H / s / 2 + 10;
    for (let i = 0; i < this.n; i++) {
      const k = this.kind[i];
      if ((k === PK.Fire || k === PK.Spark) !== glow) continue;
      const x = this.x[i], y = this.y[i];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const t = this.age[i] / this.life[i];
      let size = this.size[i];
      if (k === PK.Fire) {
        size *= 1 + t * 2.4;
        ctx.fillStyle = FIRE_RAMP[Math.min(FIRE_RAMP.length - 1, Math.floor(t * FIRE_RAMP.length))];
        ctx.globalAlpha = t < 0.7 ? 0.9 : (1 - t) * 3;
      } else if (k === PK.Spark) {
        ctx.fillStyle = this.color[i] ?? "#e8fbff";
        ctx.globalAlpha = 1 - t * t;
      } else if (k === PK.Debris) {
        ctx.fillStyle = this.color[i] ?? "#888";
        ctx.globalAlpha = 1 - t * t;
      } else {
        size *= 1 + t * 2;
        ctx.fillStyle = this.color[i] ?? "#1a1424";
        ctx.globalAlpha = 0.5 * (1 - t);
      }
      const px = Math.max(1, Math.round(size * s));
      ctx.fillRect(Math.round((x - cam.x) * s + W / 2 - px / 2), Math.round((y - cam.y) * s + H / 2 - px / 2), px, px);
    }
    ctx.restore();
  }

  clear() {
    this.n = 0;
  }
}
