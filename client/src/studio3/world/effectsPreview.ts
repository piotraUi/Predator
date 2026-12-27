// Podgląd cząsteczek w panelu Efekty: uproszczona symulacja 2D (widok z boku) według tych samych wzorów i mnożników, co Apex.
// Dokładny wygląd daje silnik Apex w widoku 3D; tu chodzi o szybki podgląd zmian suwaków.
import type { Instance } from "../../../../shared/inst/index.ts";
import type { EmitterCfg } from "../../../../shared/types.ts";

interface Spec { life: [number, number]; speed: [number, number]; spread: number; size: [number, number]; grow: number; c0: string; c1: string; alpha: number; grav: number; rate: number; swirl?: number }
export const PREVIEW_SPECS: Record<string, Spec> = {
  fire: { life: [0.5, 1], speed: [2, 5], spread: 0.25, size: [0.9, 1.5], grow: 0.15, c0: "#ff9d1c", c1: "#c81e00", alpha: 0.75, grav: -4, rate: 26 },
  smoke: { life: [1.6, 2.8], speed: [1.5, 3.5], spread: 0.3, size: [0.8, 1.4], grow: 3.2, c0: "#6e6e72", c1: "#c8c8cc", alpha: 0.55, grav: -2, rate: 9 },
  sparks: { life: [0.4, 0.9], speed: [8, 20], spread: 1, size: [0.18, 0.32], grow: 0.2, c0: "#fff2a8", c1: "#ff8c1a", alpha: 1, grav: 40, rate: 14 },
  magic: { life: [0.9, 1.6], speed: [1, 3], spread: 0.7, size: [0.35, 0.6], grow: 0.3, c0: "#b388ff", c1: "#4cc9f0", alpha: 0.95, grav: -1.5, rate: 18, swirl: 3.5 },
  dust: { life: [0.6, 1.1], speed: [1.5, 4], spread: 1, size: [0.5, 0.9], grow: 2.2, c0: "#b9a789", c1: "#d8cdb8", alpha: 0.5, grav: 0, rate: 8 },
  splash: { life: [0.45, 0.85], speed: [5, 11], spread: 0.55, size: [0.3, 0.5], grow: 0.3, c0: "#e8f6ff", c1: "#7fc4f0", alpha: 0.8, grav: 38, rate: 18 },
};

export interface PreviewParams { preset: string; cfg: EmitterCfg }

/** parametry podglądu z obiektu ParticleEmitter / Fire / Smoke / Sparkles */
export function previewParams(i: Instance): PreviewParams {
  const cfg: EmitterCfg = {};
  if (i.str("ColorStart")) cfg.c0 = i.str("ColorStart");
  if (i.str("ColorEnd")) cfg.c1 = i.str("ColorEnd");
  for (const [prop, key] of [["Size", "size"], ["Speed", "speed"], ["Life", "life"], ["Rate", "rate"], ["Gravity", "gravity"], ["Spread", "spread"]] as const) cfg[key] = i.num(prop, 1);
  return { preset: i.str("Preset", "fire"), cfg };
}

interface Dot { x: number; y: number; vx: number; vy: number; age: number; life: number; s0: number; s1: number; c0: string; c1: string; a: number }

/** deterministyczny generator (powtarzalne testy) */
const lcg = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

export class PreviewSim {
  dots: Dot[] = [];
  private acc = 0;
  private rand: () => number;
  constructor(public params: PreviewParams, seed = 1) {
    this.rand = lcg(seed);
  }
  step(dt: number) {
    const sp = PREVIEW_SPECS[this.params.preset] ?? PREVIEW_SPECS.fire;
    const c = this.params.cfg;
    this.acc += sp.rate * (c.rate ?? 1) * dt;
    while (this.acc >= 1 && this.dots.length < 600) {
      this.acc -= 1;
      const r = this.rand;
      const life = (sp.life[0] + r() * (sp.life[1] - sp.life[0])) * (c.life ?? 1);
      const speed = (sp.speed[0] + r() * (sp.speed[1] - sp.speed[0])) * (c.speed ?? 1);
      const ang = (r() - 0.5) * Math.PI * Math.min(1.6, sp.spread * (c.spread ?? 1));
      const s0 = (sp.size[0] + r() * (sp.size[1] - sp.size[0])) * (c.size ?? 1);
      this.dots.push({ x: 0, y: 0, vx: Math.sin(ang) * speed, vy: Math.cos(ang) * speed, age: 0, life, s0, s1: s0 * (1 + sp.grow * life), c0: c.c0 ?? sp.c0, c1: c.c1 ?? sp.c1, a: sp.alpha });
    }
    const g = sp.grav * (c.gravity ?? 1);
    for (let i = this.dots.length - 1; i >= 0; i--) {
      const d = this.dots[i];
      d.age += dt;
      if (d.age >= d.life) {
        this.dots[i] = this.dots[this.dots.length - 1];
        this.dots.pop();
        continue;
      }
      d.vy -= g * dt;
      d.vx *= Math.exp(-0.8 * dt);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
  }
}

const hex = (c: string) => [parseInt(c.slice(1, 3), 16) || 0, parseInt(c.slice(3, 5), 16) || 0, parseInt(c.slice(5, 7), 16) || 0];
export function dotColor(d: Dot): string {
  const t = d.age / d.life, a = hex(d.c0), b = hex(d.c1);
  const alpha = d.a * Math.min(1, t * 8) * (1 - t * t);
  return `rgba(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)},${Math.max(0, alpha).toFixed(3)})`;
}

/** rysuje punkty na kanwie 2D (środek dołu = źródło) */
export function drawPreview(ctx: CanvasRenderingContext2D, w: number, h: number, sim: PreviewSim) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#14161c";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#2a2d38";
  ctx.fillRect(w / 2 - 22, h - 14, 44, 6);
  const scale = h / 14;
  for (const d of sim.dots) {
    const t = d.age / d.life;
    const r = Math.max(1, (d.s0 + (d.s1 - d.s0) * t) * scale * 0.5);
    ctx.fillStyle = dotColor(d);
    ctx.beginPath();
    ctx.arc(w / 2 + d.x * scale, h - 14 - d.y * scale, r, 0, Math.PI * 2);
    ctx.fill();
  }
}
