// Własna kamera Studia (orbita wokół punktu): to samo, co robiła ArcRotateCamera z Babylona, ale sterowana tu.
// Środkowy przycisk przesuwa widok, kółko przybliża, palec obraca, dwa palce przesuwają i przybliżają.
// Prawy przycisk (rozglądanie) i lot WASD są w studio.ts - korzystają z tych samych pól (target, alpha, beta, radius).
import { Vec3 as Vector3 } from "./vec.ts";
import { ROBLOX_FOV } from "../engine/camera.ts";
import { settings } from "../settings.ts";

/** stopnie obrotu na piksel (myszka jest w studio.ts, tu dotyk) */
const TOUCH_DEG_PER_PX = 0.45;
/** o ile procent zmienia się odległość przy jednym "kliknięciu" kółka */
const WHEEL_PERCENT = 0.1;

export class StudioCamera {
  /** punkt, na który patrzymy (można go zmieniać w miejscu, np. lot WASD) */
  target = new Vector3(0, 0, 0);
  /** obrót poziomy i pionowy (0 = z góry) wokół target, jak w ArcRotateCamera */
  alpha = -Math.PI / 2 + 0.6;
  private _beta = 1;
  private _radius = 60;
  /** pionowy kąt widzenia */
  fov = ROBLOX_FOV;
  minZ = 0.3;
  maxZ = 3000;
  lowerRadiusLimit = 3;
  upperRadiusLimit = 600;

  get beta() {
    return this._beta;
  }
  set beta(v: number) {
    this._beta = Math.min(Math.PI - 0.01, Math.max(0.01, v));
  }
  get radius() {
    return this._radius;
  }
  set radius(v: number) {
    this._radius = Math.min(this.upperRadiusLimit, Math.max(this.lowerRadiusLimit, v));
  }
  /** gdzie stoi kamera */
  get position() {
    const r = this._radius, b = this._beta;
    return new Vector3(this.target.x + r * Math.cos(this.alpha) * Math.sin(b), this.target.y + r * Math.cos(b), this.target.z + r * Math.sin(this.alpha) * Math.sin(b));
  }
  get globalPosition() {
    return this.position;
  }
  setTarget(v: { x: number; y: number; z: number }) {
    this.target.set(v.x, v.y, v.z);
  }
  /** kierunek patrzenia, prawo i góra kamery (świat lewoskrętny, Y w górę) */
  basis() {
    const p = this.position;
    const f = this.target.subtract(p).normalize();
    let r = Vector3.Cross(Vector3.Up(), f);
    if (r.lengthSquared() < 1e-8) r = new Vector3(1, 0, 0);
    r.normalize();
    return { f, r, u: Vector3.Cross(f, r) };
  }
  /** przesuwa widok o piksele ekranu (świat "chwytany" kursorem) */
  pan(dx: number, dy: number, canvasHeight: number) {
    const wpp = (2 * this._radius * Math.tan(this.fov / 2)) / Math.max(1, canvasHeight);
    const { r, u } = this.basis();
    this.target.addInPlace(r.scale(-dx * wpp)).addInPlace(u.scale(dy * wpp));
  }
  /** obrót o piksele ekranu; mnożnik czułości i odwrócenie osi z ustawień */
  orbit(dx: number, dy: number, degPerPx: number) {
    const k = (degPerPx * settings.sensitivity * Math.PI) / 180;
    this.alpha -= dx * k;
    this.beta -= dy * k * (settings.invertY ? -1 : 1);
  }
  zoom(factor: number) {
    this.radius = this._radius * factor;
  }

  /** myszka i dotyk na płótnie; zwraca funkcję odłączającą */
  attach(canvas: HTMLCanvasElement, opts: { locked?: () => boolean } = {}): () => void {
    const ptrs = new Map<number, { x: number; y: number }>();
    let panning: number | null = null;
    let moved = 0;
    const centroid = () => {
      const a = [...ptrs.values()];
      return { x: a.reduce((s, p) => s + p.x, 0) / a.length, y: a.reduce((s, p) => s + p.y, 0) / a.length, d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 };
    };
    let last = { x: 0, y: 0, d: 0 };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        if (e.button !== 1) return;
        e.preventDefault(); // bez przewijania środkowym
        panning = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) moved = 0;
      last = centroid();
    };
    const onMove = (e: PointerEvent) => {
      if (panning === e.pointerId) {
        this.pan(e.movementX, e.movementY, canvas.clientHeight);
        return;
      }
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (opts.locked?.()) {
        last = centroid();
        return;
      }
      const c = centroid();
      if (ptrs.size === 1) {
        moved += Math.hypot(c.x - last.x, c.y - last.y);
        // krótkie stuknięcie palcem nie ma ruszać widokiem
        if (moved > 4) this.orbit(c.x - last.x, c.y - last.y, TOUCH_DEG_PER_PX);
      } else if (ptrs.size >= 2) {
        this.pan(c.x - last.x, c.y - last.y, canvas.clientHeight);
        if (last.d > 0 && c.d > 0) this.zoom(last.d / c.d);
      }
      last = c;
    };
    const onUp = (e: PointerEvent) => {
      if (panning === e.pointerId) panning = null;
      if (ptrs.delete(e.pointerId) && ptrs.size) last = centroid();
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const notches = Math.max(-5, Math.min(5, e.deltaY / (e.deltaMode === 1 ? 3 : 100)));
      this.zoom(Math.exp(notches * WHEEL_PERCENT));
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    const noMenu = (e: Event) => e.preventDefault();
    canvas.addEventListener("contextmenu", noMenu);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", noMenu);
    };
  }
}
