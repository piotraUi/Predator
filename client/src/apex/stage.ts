// Mała scena 3D na silniku Apex dla ekranów spoza gry (awatar, edytory, ekran przerwy):
// płótno, pętla rysowania, dopasowanie rozmiaru i obracanie kamery myszką / palcem.
import { settings } from "../settings.ts";
import { detectTier, TIERS } from "./quality.ts";
import { ApexRenderer, type Look } from "./renderer.ts";
import type { V3 } from "./math.ts";

export interface Orbit {
  alpha: number;
  beta: number;
  radius: number;
  target: V3;
  min: number;
  max: number;
}

/** pozycja kamery krążącej wokół celu (kąty jak w ArcRotateCamera) */
export function orbitEye(o: Pick<Orbit, "alpha" | "beta" | "radius" | "target">): V3 {
  const s = Math.sin(o.beta);
  return [o.target[0] + o.radius * Math.cos(o.alpha) * s, o.target[1] + o.radius * Math.cos(o.beta), o.target[2] + o.radius * Math.sin(o.alpha) * s];
}

/** obracanie przeciąganiem, przybliżanie kółkiem i szczypaniem; krótkie kliknięcie = `tap` (punkt 0..1) */
export function orbitControls(canvas: HTMLCanvasElement, o: Orbit, tap?: (nx: number, ny: number) => void) {
  const pointers = new Map<number, { x: number; y: number; sx: number; sy: number }>();
  const zoom = (k: number) => (o.radius = Math.min(o.max, Math.max(o.min, o.radius * k)));
  const spread = () => {
    const [p, q] = [...pointers.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const before = pointers.size === 2 ? spread() : 0;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      o.alpha -= dx * 0.008;
      o.beta = Math.min(Math.PI - 0.15, Math.max(0.15, o.beta - dy * 0.008));
    } else if (before) {
      const after = spread();
      if (after) zoom(before / after);
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (!p || !tap || Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 6) return;
    const r = canvas.getBoundingClientRect();
    tap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.08 : 0.93);
    },
    { passive: false },
  );
}

/**
 * Uruchamia pętlę rysowania na płótnie. `setup` przygotowuje scenę i zwraca funkcję, która rysuje klocki
 * jednej klatki i oddaje kamerę. Rzuca wyjątek, gdy przeglądarka nie ma WebGL2.
 */
export function apexStage(canvas: HTMLCanvasElement, setup: (r: ApexRenderer) => (dt: number) => Look) {
  const r = new ApexRenderer(canvas);
  // jakość jak w grze: z ustawień, a w trybie auto według karty (słabsza nie dostaje SSAO ani MSAA)
  const tier = TIERS[settings.quality === "auto" ? detectTier(r.gl).start : settings.quality];
  r.setQuality(tier, settings.apexBloom);
  const frame = setup(r);
  let raf = 0;
  let last = performance.now();
  let look: Look | null = null;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    r.resize(w, h, Math.min(tier.dprCap, window.devicePixelRatio || 1) * tier.renderScale);
    r.time += dt;
    look = frame(dt);
    r.render(look);
  };
  raf = requestAnimationFrame(loop);
  return {
    /** promień od kamery przez punkt płótna (0..1) */
    pickRay(nx: number, ny: number): { origin: V3; dir: V3 } | null {
      return look && { origin: look.eye, dir: r.ray(nx, ny, look.eye) };
    },
    dispose() {
      cancelAnimationFrame(raf);
      r.dispose();
    },
  };
}
