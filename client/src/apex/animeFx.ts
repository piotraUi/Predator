// Apex: efekty walki anime od serwera (wiadomość "afx", shared/animePack.ts AnimeFx) - smugi ruchu za lecącą postacią,
// fale uderzeniowe (płaski pierścień cząsteczek), trafienia (rozbłysk i iskry), przywołanie przedmiotu i znikanie postaci
// od stóp do głowy (ApexAvatar.dissolve + cząsteczki światła na linii cięcia). Bez krwi i bez migania całego ekranu:
// rozbłyski są małe i krótkie, a wstrząs kamery delikatny i tylko blisko trafienia.
import type { AnimeFx } from "../../../shared/animePack.ts";
import type { EmitterCfg } from "../../../shared/types.ts";
import type { Dissolve } from "./dissolve.ts";
import type { FxKind } from "./particles.ts";

export type V3 = [number, number, number];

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

export class AnimeFxPlayer {
  private trails = new Map<string, { c: string; last: V3 | null; acc: number }>();
  private fades = new Map<string, { t: number; secs: number }>();

  constructor(
    private fx: FxSink,
    private body: (sid: string) => FxBody | null,
    private shake: (k: number) => void,
    private eye: () => V3,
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
    }
  }

  update(dt: number) {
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

  /** gracz wyszedł z gry albo zmienił się świat */
  forget(sid: string) {
    this.trails.delete(sid);
    this.fades.delete(sid);
  }
}
