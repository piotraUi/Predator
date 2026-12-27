// Swobodna kamera Studia: lot (WASD), rozglądanie, orbita wokół punktu, przesuwanie, zbliżanie i skupianie na obiektach.
// Stan: punkt zainteresowania (pivot), kierunek (yaw, pitch) i odległość (dist). Oko = pivot - kierunek * dist.
// Czysta logika (bez DOM) - testowana w camera.test.ts.
import { add, mul, norm, sub, type V3, viewBasis } from "./vmath.ts";

export interface CameraSnapshot {
  eye: V3;
  target: V3;
  /** stopnie */
  fov?: number;
}

export const MIN_DIST = 0.5;
export const MAX_DIST = 4000;
const PITCH_LIMIT = (89 * Math.PI) / 180;

export class ViewCamera {
  pivot: V3 = [40, 25, 60];
  /** obrót poziomy: 0 = patrzy w +Z, rośnie w stronę +X */
  yaw = Math.atan2(-40, -60);
  /** w górę dodatni */
  pitch = -0.38;
  dist = 70;
  /** pionowy kąt widzenia (radiany) */
  fov = (70 * Math.PI) / 180;
  near = 0.3;
  far = 4000;

  forward(): V3 {
    const cp = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
  }
  get eye(): V3 {
    return sub(this.pivot, mul(this.forward(), this.dist));
  }
  basis() {
    return viewBasis(this.eye, this.pivot);
  }
  /** prawo i góra kamery (świat lewoskrętny) */
  private right(): V3 {
    const f = this.forward();
    return norm([f[2], 0, -f[0]]);
  }
  private up(): V3 {
    const f = this.forward();
    const r = this.right();
    return [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  }

  private clampPitch() {
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));
  }

  /** rozglądanie się w miejscu (prawy przycisk): oko stoi, obraca się kierunek */
  lookAround(dx: number, dy: number, radPerPx = 0.0042) {
    const eye = this.eye;
    this.yaw += dx * radPerPx;
    this.pitch -= dy * radPerPx;
    this.clampPitch();
    this.pivot = add(eye, this.forward(), this.dist);
  }
  /** orbita wokół punktu zainteresowania (Alt + lewy przycisk, jeden palec) */
  orbit(dx: number, dy: number, radPerPx = 0.0075) {
    this.yaw += dx * radPerPx;
    this.pitch -= dy * radPerPx;
    this.clampPitch();
  }
  /** przesuwanie widoku o piksele ekranu (środkowy przycisk, dwa palce): świat idzie za kursorem */
  pan(dx: number, dy: number, canvasH: number) {
    const wpp = (2 * this.dist * Math.tan(this.fov / 2)) / Math.max(1, canvasH);
    this.pivot = add(add(this.pivot, this.right(), -dx * wpp), this.up(), dy * wpp);
  }
  /** zbliżanie (kółko, szczypanie): factor < 1 przybliża. Punkt zainteresowania stoi w miejscu. */
  zoom(factor: number) {
    this.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, this.dist * factor));
  }
  /** jazda do przodu / do tyłu o `amount` jednostek (gdy punkt zainteresowania jest blisko, kamera go „przepycha”) */
  dolly(amount: number) {
    const eye = add(this.eye, this.forward(), amount);
    this.pivot = add(eye, this.forward(), this.dist);
  }
  /** lot: wejście w układzie kamery (przód, prawo, góra) od -1 do 1, prędkość w jednostkach na sekundę */
  fly(dt: number, input: V3, speed: number) {
    const move = add(add(mul(this.forward(), input[0]), this.right(), input[1]), [0, 1, 0], input[2]);
    this.pivot = add(this.pivot, move, speed * dt);
  }

  /** ustawia kamerę tak, by obejmowała kulę (środek, promień); kierunek patrzenia zostaje */
  frame(center: V3, radius: number) {
    const r = Math.max(0.5, radius);
    this.pivot = [center[0], center[1], center[2]];
    // kula mieści się w pionowym i poziomym polu widzenia (przyjmujemy proporcje 16:9 jako najgorszy przypadek)
    const half = Math.min(this.fov / 2, Math.atan(Math.tan(this.fov / 2) * (16 / 9)));
    this.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, (r / Math.sin(half)) * 1.1));
  }

  snapshot(): CameraSnapshot {
    return { eye: this.eye, target: [...this.pivot] as V3, fov: (this.fov * 180) / Math.PI };
  }
  /** ustawia z oka i celu (zakładki, setCamera) */
  load(c: CameraSnapshot) {
    const d = sub(c.target, c.eye);
    const dist = Math.hypot(d[0], d[1], d[2]);
    this.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, dist || 10));
    const f = dist > 1e-6 ? mul(d, 1 / dist) : this.forward();
    this.yaw = Math.atan2(f[0], f[2]);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, f[1])));
    this.clampPitch();
    this.pivot = [c.target[0], c.target[1], c.target[2]];
    if (c.fov && c.fov > 5 && c.fov < 170) this.fov = (c.fov * Math.PI) / 180;
  }
}

/** płynny przelot kamery między dwoma stanami */
export class CameraTween {
  private from: { pivot: V3; yaw: number; pitch: number; dist: number } | null = null;
  private to: { pivot: V3; yaw: number; pitch: number; dist: number } | null = null;
  private t = 1;
  constructor(private cam: ViewCamera, private seconds = 0.35) {}
  get running() {
    return this.t < 1;
  }
  start(target: { pivot: V3; yaw: number; pitch: number; dist: number }) {
    const c = this.cam;
    this.from = { pivot: [...c.pivot] as V3, yaw: c.yaw, pitch: c.pitch, dist: c.dist };
    // obrót najkrótszą drogą
    let yaw = target.yaw;
    while (yaw - c.yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw - c.yaw < -Math.PI) yaw += Math.PI * 2;
    this.to = { ...target, yaw };
    this.t = 0;
  }
  cancel() {
    this.t = 1;
  }
  tick(dt: number) {
    if (this.t >= 1 || !this.from || !this.to) return;
    this.t = Math.min(1, this.t + dt / this.seconds);
    const k = 1 - Math.pow(1 - this.t, 3);
    const c = this.cam, a = this.from, b = this.to;
    c.pivot = [a.pivot[0] + (b.pivot[0] - a.pivot[0]) * k, a.pivot[1] + (b.pivot[1] - a.pivot[1]) * k, a.pivot[2] + (b.pivot[2] - a.pivot[2]) * k];
    c.yaw = a.yaw + (b.yaw - a.yaw) * k;
    c.pitch = a.pitch + (b.pitch - a.pitch) * k;
    c.dist = a.dist + (b.dist - a.dist) * k;
  }
}
