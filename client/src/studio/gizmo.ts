// Strzałki Studia (przesuwanie, skalowanie, obrót) - własny kod: rysuje je Apex na wierzchu sceny,
// a klikanie i przeciąganie liczymy tu z promienia kursora (bez Babylona).
import { rotationMatrix } from "../../../shared/physics.ts";
import type { Part } from "../../../shared/types.ts";
import type { ApexRenderer } from "../apex/renderer.ts";
import { projectPoint, screenRay, type V3 } from "./picker.ts";
import type { StudioCamera } from "./studioCamera.ts";

export type GizmoTool = "select" | "move" | "scale" | "rotate";

export interface GizmoHost {
  canvas: HTMLCanvasElement;
  camera: StudioCamera;
  tool: () => GizmoTool;
  /** główny zaznaczony klocek (środek strzałek) */
  selected: () => Part | null;
  /** wszystkie zaznaczone klocki (z całymi modelami) */
  members: () => Part[];
  gridStep: () => number;
  rotStep: () => number;
  /** tuż przed pierwszą zmianą w przeciąganiu (zapis do cofania) */
  begin: () => void;
  /** klocek zmienił pola - odśwież widok */
  apply: (p: Part) => void;
  /** koniec przeciągania - zapis zmian i odświeżenie paneli */
  done: () => void;
}

type Handle = { kind: "move" | "scale" | "rotate"; axis: 0 | 1 | 2; sign: 1 | -1 };

const COLORS: [number, number, number][] = [
  [0.95, 0.27, 0.27],
  [0.3, 0.85, 0.3],
  [0.3, 0.52, 1],
];
const HOT: [number, number, number] = [1, 0.92, 0.3];
const RING_SEGMENTS = 56;

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** obrót z trzech osi lokalnych (w układzie świata), w formacie Apexa */
const basisRot = (x: V3, y: V3, z: V3) => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
const WORLD_AXES: V3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** macierz obrotu klocka (9 liczb, świat = m * lokalny) */
const partRot = (p: Part) => rotationMatrix(p.rx ?? 0, p.ry, p.rz ?? 0);
/** obrót o kąt (radiany) wokół osi świata */
const axisRot = (axis: 0 | 1 | 2, rad: number) => {
  const d = (rad * 180) / Math.PI;
  return rotationMatrix(axis === 0 ? d : 0, axis === 1 ? d : 0, axis === 2 ? d : 0);
};
const mulRot = (a: number[], b: number[]) => {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o;
};
/** kąty klocka (stopnie) z macierzy obrotu - odwrotność rotationMatrix (kolejność Ry * Rx * Rz) */
const eulerDeg = (m: number[]) => {
  const rx = Math.asin(Math.max(-1, Math.min(1, -m[5])));
  const lock = Math.abs(m[5]) > 0.9999999;
  const ry = lock ? Math.atan2(-m[6], m[0]) : Math.atan2(m[2], m[8]);
  const rz = lock ? 0 : Math.atan2(m[3], m[4]);
  const d = (r: number) => (Math.round((((((r * 180) / Math.PI) % 360) + 360) % 360) * 100) / 100) % 360;
  return { rx: d(rx), ry: d(ry), rz: d(rz) };
};

/** najmniejszy bok klocka przy skalowaniu */
export const minPartSize = (gridStep: number) => Math.max(0.2, Math.min(gridStep, 1));
/** rozmiar do 0.01 (bez śmieci po przecinku) */
export const cleanSize = (v: number) => Math.round(v * 100) / 100;

export class StudioGizmo {
  hidden = false;
  private hover: Handle | null = null;
  private drag: {
    h: Handle;
    pid: number;
    started: boolean;
    center: V3;
    axis: V3;
    s0: number;
    a0: number;
    size0: number;
    members: { p: Part; x: number; y: number; z: number; q: number[] }[];
  } | null = null;
  private off: (() => void)[] = [];

  constructor(private o: GizmoHost) {
    const c = o.canvas;
    // capture: strzałka ma pierwszeństwo przed zaznaczaniem, ramką i kamerą
    c.addEventListener("pointerdown", this.onDown, true);
    c.addEventListener("pointermove", this.onHover);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    this.off.push(() => {
      c.removeEventListener("pointerdown", this.onDown, true);
      c.removeEventListener("pointermove", this.onHover);
      window.removeEventListener("pointermove", this.onMove);
      window.removeEventListener("pointerup", this.onUp);
      window.removeEventListener("pointercancel", this.onUp);
    });
  }
  dispose() {
    this.off.forEach((f) => f());
  }
  /** czy trwa przeciąganie strzałki */
  get active() {
    return !!this.drag;
  }
  /** czy kursor jest nad strzałką */
  get hovered() {
    return !!this.hover || !!this.drag;
  }
  /** aktualne strzałki do narysowania/klikania: tylko gdy jest zaznaczenie i narzędzie je ma */
  private live() {
    const p = this.o.selected();
    const tool = this.o.tool();
    if (this.hidden || !p || (tool !== "move" && tool !== "scale" && tool !== "rotate")) return null;
    return { p, tool };
  }

  // ---------- geometria ----------
  private view() {
    const cam = this.o.camera;
    const e = cam.position, t = cam.target;
    return { eye: [e.x, e.y, e.z] as V3, target: [t.x, t.y, t.z] as V3, fov: cam.fov, w: this.o.canvas.clientWidth, h: this.o.canvas.clientHeight };
  }
  /** długość osi w jednostkach świata - zawsze mniej więcej tyle samo pikseli */
  private unit(center: V3) {
    const v = this.view();
    const f = norm(sub(v.target, v.eye));
    const dist = Math.max(0.5, dot(sub(center, v.eye), f));
    const px = matchMedia("(pointer: coarse)").matches ? 150 : 105;
    return (dist * 2 * Math.tan(v.fov / 2) * px) / Math.max(1, v.h);
  }
  private axes(p: Part, tool: GizmoTool): V3[] {
    // przesuwanie i skalowanie w osiach klocka, obrót w osiach świata (łatwiej zrozumieć)
    if (tool === "rotate") return WORLD_AXES;
    const m = rotationMatrix(p.rx ?? 0, p.ry, p.rz ?? 0);
    return [
      [m[0], m[3], m[6]],
      [m[1], m[4], m[7]],
      [m[2], m[5], m[8]],
    ];
  }
  private ringPoint(center: V3, axes: V3[], axis: number, r: number, k: number): V3 {
    const e1 = axes[(axis + 1) % 3], e2 = axes[(axis + 2) % 3];
    const a = (k / RING_SEGMENTS) * Math.PI * 2;
    return add(add(center, e1, Math.cos(a) * r), e2, Math.sin(a) * r);
  }

  /** uchwyt pod kursorem (px, py w pikselach płótna) */
  private pickHandle(px: number, py: number, coarse: boolean): Handle | null {
    const g = this.live();
    if (!g) return null;
    const v = this.view();
    const center: V3 = [g.p.x, g.p.y, g.p.z];
    const L = this.unit(center);
    const axes = this.axes(g.p, g.tool);
    const reach = coarse ? 26 : 12;
    const proj = (pt: V3) => projectPoint(v.eye, v.target, v.fov, v.w, v.h, pt);
    const segDist = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
      return Math.hypot(a.x + dx * t - px, a.y + dy * t - py);
    };
    let best: Handle | null = null;
    let bestD = reach;
    const c0 = proj(center);
    for (let i = 0; i < 3; i++) {
      if (g.tool === "rotate") {
        const r = L * 0.85;
        let prev = proj(this.ringPoint(center, axes, i, r, 0));
        for (let k = 1; k <= RING_SEGMENTS; k++) {
          const cur = proj(this.ringPoint(center, axes, i, r, k));
          if (prev.z > 0 && cur.z > 0) {
            const d = segDist(prev, cur);
            if (d < bestD) (bestD = d), (best = { kind: "rotate", axis: i as 0 | 1 | 2, sign: 1 });
          }
          prev = cur;
        }
      } else {
        for (const sign of g.tool === "scale" ? ([1, -1] as const) : ([1] as const)) {
          const end = proj(add(center, axes[i], sign * L));
          if (end.z <= 0 || c0.z <= 0) continue;
          const start = g.tool === "move" ? proj(add(center, axes[i], sign * L * 0.12)) : c0;
          // dla skalowania liczy się sam kwadracik na końcu (promień trafienia większy)
          const d = g.tool === "scale" ? Math.max(0, Math.hypot(end.x - px, end.y - py) - 6) : segDist(start, end);
          if (d < bestD) (bestD = d), (best = { kind: g.tool, axis: i as 0 | 1 | 2, sign });
        }
      }
    }
    return best;
  }

  /** gdzie na płótnie (px) jest uchwyt - do testów i podpowiedzi */
  handleScreen(kind: "move" | "scale" | "rotate", axis: number, sign = 1, k = 0): { x: number; y: number } | null {
    const p = this.o.selected();
    if (!p) return null;
    const v = this.view();
    const center: V3 = [p.x, p.y, p.z];
    const L = this.unit(center);
    const axes = this.axes(p, kind);
    const pt = kind === "rotate" ? this.ringPoint(center, axes, axis, L * 0.85, k) : add(center, axes[axis], sign * L * (kind === "move" ? 0.7 : 1));
    const r = projectPoint(v.eye, v.target, v.fov, v.w, v.h, pt);
    return r.z > 0 ? { x: r.x, y: r.y } : null;
  }

  // ---------- rysowanie ----------
  draw(rend: ApexRenderer) {
    const g = this.live();
    if (!g) return;
    const center: V3 = [g.p.x, g.p.y, g.p.z];
    const L = this.unit(center);
    const axes = this.axes(g.p, g.tool);
    const act = this.drag?.h ?? this.hover;
    const th = L * 0.03;
    const box = (rot: number[], pos: V3, size: V3, col: [number, number, number]) => rend.drawOverlayBox("box", rot, pos, size, col);
    for (let i = 0; i < 3; i++) {
      const ax = axes[i];
      const u = axes[(i + 1) % 3], w = axes[(i + 2) % 3];
      if (g.tool === "rotate") {
        const hot = act?.kind === "rotate" && act.axis === i;
        const col = hot ? HOT : COLORS[i];
        const r = L * 0.85;
        const seg = ((Math.PI * 2 * r) / RING_SEGMENTS) * 1.15;
        for (let k = 0; k < RING_SEGMENTS; k++) {
          const a = ((k + 0.5) / RING_SEGMENTS) * Math.PI * 2;
          const radial = add(scale(u, Math.cos(a)), w, Math.sin(a));
          const tangent = add(scale(u, -Math.sin(a)), w, Math.cos(a));
          const pos = add(center, radial, r);
          rend.drawOverlayBox("box", basisRot(tangent, radial, ax), pos, [seg, th * (hot ? 1.6 : 1.2), th * (hot ? 1.6 : 1.2)], col);
        }
        continue;
      }
      for (const sign of g.tool === "scale" ? [1, -1] : [1]) {
        const hot = act?.kind === g.tool && act.axis === i && act.sign === sign;
        const col = hot ? HOT : COLORS[i];
        const dir = scale(ax, sign);
        const rot = basisRot(u, dir, w);
        if (g.tool === "move") {
          box(rot, add(center, dir, L * 0.5), [th * (hot ? 1.7 : 1.3), L * 0.8, th * (hot ? 1.7 : 1.3)], col);
          rend.drawOverlayBox("cylinder", rot, add(center, dir, L * 0.93), [L * 0.13, L * 0.2, L * 0.13], col);
        } else {
          box(rot, add(center, dir, L * 0.5), [th * 0.7, L, th * 0.7], col);
          box(rot, add(center, dir, L), [L * 0.14, L * 0.14, L * 0.14], col);
        }
      }
    }
    // mała kulka w środku - pokazuje, gdzie jest zaznaczony klocek
    rend.drawOverlayBox("sphere", [1, 0, 0, 0, 1, 0, 0, 0, 1], center, [L * 0.09, L * 0.09, L * 0.09], [1, 1, 1]);
  }

  // ---------- myszka i dotyk ----------
  private local(e: PointerEvent) {
    const r = this.o.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private ray(x: number, y: number) {
    const v = this.view();
    return screenRay(v.eye, v.target, v.fov, v.w, v.h, x, y);
  }
  private onHover = (e: PointerEvent) => {
    if (this.drag) return;
    if (e.pointerType !== "mouse" || e.buttons !== 0) return this.setHover(null);
    const p = this.local(e);
    this.setHover(this.pickHandle(p.x, p.y, false));
  };
  private setHover(h: Handle | null) {
    this.hover = h;
    this.o.canvas.style.cursor = h ? "pointer" : "";
  }

  /** parametr s punktu osi (center + s * axis) najbliższego promieniu */
  private axisParam(ray: { o: V3; d: V3 }, center: V3, axis: V3): number | null {
    const w0 = sub(ray.o, center);
    const b = dot(ray.d, axis);
    const d = dot(ray.d, w0), e = dot(axis, w0);
    const den = 1 - b * b;
    if (den < 1e-3) return null;
    return (e - b * d) / den;
  }
  /** kąt kursora w płaszczyźnie obrotu (wokół osi axis) */
  private ringAngle(ray: { o: V3; d: V3 }, center: V3, axes: V3[], axis: number): number | null {
    const n = axes[axis];
    const den = dot(ray.d, n);
    if (Math.abs(den) < 1e-3) return null;
    const t = dot(sub(center, ray.o), n) / den;
    if (t < 0) return null;
    const v = sub(add(ray.o, ray.d, t), center);
    return Math.atan2(dot(v, axes[(axis + 2) % 3]), dot(v, axes[(axis + 1) % 3]));
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.pointerType === "mouse" && e.buttons !== 1)) return;
    const g = this.live();
    if (!g) return;
    const p = this.local(e);
    const h = this.pickHandle(p.x, p.y, e.pointerType !== "mouse");
    if (!h) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const center: V3 = [g.p.x, g.p.y, g.p.z];
    const axes = this.axes(g.p, g.tool);
    const ray = this.ray(p.x, p.y);
    const axis = axes[h.axis];
    const s0 = h.kind === "rotate" ? 0 : this.axisParam(ray, center, axis);
    const a0 = h.kind === "rotate" ? this.ringAngle(ray, center, axes, h.axis) : 0;
    if (s0 === null || a0 === null) return;
    try {
      this.o.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* bez przechwytywania też działa */
    }
    this.drag = {
      h,
      pid: e.pointerId,
      started: false,
      center,
      axis,
      s0,
      a0,
      size0: [g.p.sx, g.p.sy, g.p.sz][h.axis],
      members: this.o.members().map((m) => ({ p: m, x: m.x, y: m.y, z: m.z, q: partRot(m) })),
    };
    this.hover = h;
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pid) return;
    const sel = this.o.selected();
    if (!sel) return;
    const p = this.local(e);
    const ray = this.ray(p.x, p.y);
    const step = this.o.gridStep();
    const touched: Part[] = [];
    const change = () => {
      if (!d.started) {
        d.started = true;
        this.o.begin();
      }
    };
    if (d.h.kind === "move") {
      const s = this.axisParam(ray, d.center, d.axis);
      if (s === null) return;
      const delta = step > 0 ? Math.round((s - d.s0) / step) * step : s - d.s0;
      if (!delta && !d.started) return;
      change();
      for (const m of d.members) {
        m.p.x = round3(m.x + d.axis[0] * delta);
        m.p.y = round3(m.y + d.axis[1] * delta);
        m.p.z = round3(m.z + d.axis[2] * delta);
        touched.push(m.p);
      }
    } else if (d.h.kind === "scale") {
      const s = this.axisParam(ray, d.center, d.axis);
      if (s === null) return;
      // klocek rośnie na obie strony; krok siatki, nigdy cieńszy niż minimum
      const grow = (s - d.s0) * d.h.sign * 2;
      const snapped = step > 0 ? Math.round(grow / step) * step : grow;
      const size = cleanSize(Math.max(minPartSize(step), d.size0 + snapped));
      const key = (["sx", "sy", "sz"] as const)[d.h.axis];
      if (size === sel[key] && !d.started) return;
      change();
      sel[key] = size;
      touched.push(sel);
    } else {
      const axes = this.axes(sel, "rotate");
      const a = this.ringAngle(ray, d.center, axes, d.h.axis);
      if (a === null) return;
      const rs = (this.o.rotStep() * Math.PI) / 180;
      let da = a - d.a0;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (rs > 0) da = Math.round(da / rs) * rs;
      if (!da && !d.started) return;
      change();
      const dq = axisRot(d.h.axis, da);
      const pivot = d.center;
      for (const m of d.members) {
        const rel = sub([m.x, m.y, m.z], pivot);
        const pos = add(pivot, [dot([dq[0], dq[1], dq[2]], rel), dot([dq[3], dq[4], dq[5]], rel), dot([dq[6], dq[7], dq[8]], rel)]);
        Object.assign(m.p, { x: round3(pos[0]), y: round3(pos[1]), z: round3(pos[2]) }, eulerDeg(mulRot(dq, m.q)));
        if (!m.p.rx) delete m.p.rx;
        if (!m.p.rz) delete m.p.rz;
        touched.push(m.p);
      }
    }
    for (const t of touched) this.o.apply(t);
  };

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pid) return;
    this.drag = null;
    try {
      this.o.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* już puszczone */
    }
    if (d.started) this.o.done();
    if (e.pointerType !== "mouse") this.setHover(null);
  };
}

function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
