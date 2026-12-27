// Uchwyty przesuwania, obracania i skalowania oraz przeciąganie po powierzchniach. Wszystko zmienia drzewo (setProp) wewnątrz
// jednego tree.begin / tree.end - jedno przeciągnięcie = jeden krok cofania. Rysuje Apex (drawOverlayBox), klikanie liczymy z promienia.
import type { Instance, InstanceTree } from "../../../../shared/inst/index.ts";
import type { ApexRenderer } from "../../apex/renderer.ts";
import { isBasePart, rotOf } from "./partData.ts";
import {
  add, angleDiff, applyRot, axisAngle, axisParam, boundsOf, cleanSize, dot, eulerDeg, len, mul, mulRot, projectPoint, ringAngle, rotateMember, roundV, scaleGroup, scaleResult, screenRay, snap,
  sub, surfaceSnapCenter, tidy, WORLD_AXES, IDENTITY, type Box, type Mat3, type V3, type View,
} from "./vmath.ts";

export type ToolId = "select" | "move" | "rotate" | "scale";
export type Space = "world" | "local";
export type PivotMode = "center" | "origin";

export interface GizmoHost {
  tree: InstanceTree;
  view(): View;
  tool(): string;
  space(): Space;
  pivot(): PivotMode;
  moveStep(): number;
  rotStep(): number;
  /** klocki do poruszania (zaznaczone obiekty rozwinięte do klocków) */
  members(): Instance[];
  primary(): Instance | null;
}

type Handle = { kind: "move" | "scale" | "rotate"; axis: 0 | 1 | 2; sign: 1 | -1 };

/** układ uchwytów: środek, osie, rozmiar „zaznaczenia” */
export interface Frame {
  center: V3;
  axes: V3[];
  rot: Mat3;
  size: V3;
  /** zaznaczony jest jeden klocek (skalowanie po jego osiach) */
  single: boolean;
}

type RGB = [number, number, number];
// ciemniejsze niż mają wyglądać: Apex rozjaśnia materiał nakładki (neon)
const COLORS: RGB[] = [
  [0.56, 0.04, 0.07],
  [0.05, 0.4, 0.1],
  [0.03, 0.2, 0.66],
];
const light = (c: RGB): RGB => [c[0] + (1 - c[0]) * 0.65, c[1] + (1 - c[1]) * 0.65, c[2] + (1 - c[2]) * 0.65];
const RING_SEGMENTS = 72;
const basisRot = (x: V3, y: V3, z: V3): Mat3 => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];

const boxOf = (i: Instance): Box => ({ pos: i.vec3("Position"), size: i.vec3("Size"), rot: rotOf(i) });

/** Układ uchwytów dla zbioru klocków (czysta funkcja - testowana). */
export function frameFor(members: Box[], primary: Box | null, tool: string, space: Space, pivot: PivotMode): Frame | null {
  if (!members.length) return null;
  const single = members.length === 1;
  const b = boundsOf(members)!;
  const first = primary ?? members[members.length - 1];
  const center = single ? members[0].pos : pivot === "origin" ? first.pos : b.center;
  const size: V3 = single ? members[0].size : b.size;
  let rot: Mat3 = IDENTITY;
  if (tool === "scale") rot = single ? members[0].rot : IDENTITY;
  else if (space === "local") rot = first.rot;
  const axes: V3[] = [0, 1, 2].map((i) => [rot[i], rot[3 + i], rot[6 + i]] as V3);
  return { center, axes, rot, size, single };
}

export class Gizmo {
  hidden = false;
  private hover: Handle | null = null;
  private frozen: Frame | null = null;
  private d: {
    h: Handle;
    started: boolean;
    /** wyświetlany układ (zmienia się w czasie przeciągania) */
    frame: Frame;
    /** układ ze startu przeciągania (do obliczeń) */
    c0: V3;
    size0: V3;
    s0: number;
    a0: number;
    items: { inst: Instance; pos: V3; size: V3; rot: Mat3 }[];
    label: string;
  } | null = null;

  constructor(private o: GizmoHost) {}

  get active() {
    return !!this.d;
  }
  get hovered() {
    return !!this.hover || !!this.d;
  }

  private live(): { frame: Frame; tool: "move" | "scale" | "rotate" } | null {
    const tool = this.o.tool();
    if (this.hidden || (tool !== "move" && tool !== "scale" && tool !== "rotate")) return null;
    if (this.d && this.frozen) return { frame: this.frozen, tool };
    const m = this.o.members();
    const prim = this.o.primary();
    const f = frameFor(m.map(boxOf), prim && isBasePart(prim) ? boxOf(prim) : null, tool, this.o.space(), this.o.pivot());
    return f ? { frame: f, tool } : null;
  }

  // ---------- geometria ----------
  /** długość osi w jednostkach świata - zawsze mniej więcej tyle samo pikseli */
  private unit(center: V3, coarse: boolean) {
    const v = this.o.view();
    const f = sub(v.target, v.eye);
    const fl = len(f) || 1;
    const dist = Math.max(0.5, dot(sub(center, v.eye), mul(f, 1 / fl)));
    return (dist * 2 * Math.tan(v.fov / 2) * (coarse ? 150 : 105)) / Math.max(1, v.h);
  }
  private reach(fr: Frame, axis: number, L: number, kind: "move" | "scale") {
    return fr.size[axis] / 2 + L * (kind === "scale" ? 0.2 : 0.12);
  }
  private ringRadius(fr: Frame, L: number) {
    return Math.min(L * 2.6, Math.max(L * 0.9, len(fr.size) * 0.55));
  }
  private ringPoint(fr: Frame, axis: number, r: number, k: number): V3 {
    const e1 = fr.axes[(axis + 1) % 3], e2 = fr.axes[(axis + 2) % 3];
    const a = (k / RING_SEGMENTS) * Math.PI * 2;
    return add(add(fr.center, e1, Math.cos(a) * r), e2, Math.sin(a) * r);
  }
  private coarse = false;

  /** uchwyt pod kursorem (px, py w pikselach płótna) */
  pickHandle(px: number, py: number, coarse: boolean): Handle | null {
    const g = this.live();
    if (!g) return null;
    const v = this.o.view();
    const fr = g.frame;
    const L = this.unit(fr.center, coarse);
    const reach = coarse ? 26 : 12;
    const proj = (pt: V3) => projectPoint(v, pt);
    const segDist = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
      return Math.hypot(a.x + dx * t - px, a.y + dy * t - py);
    };
    let best: Handle | null = null;
    let bestD = reach;
    const c0 = proj(fr.center);
    for (let i = 0; i < 3; i++) {
      if (g.tool === "rotate") {
        const r = this.ringRadius(fr, L);
        let prev = proj(this.ringPoint(fr, i, r, 0));
        for (let k = 1; k <= RING_SEGMENTS; k++) {
          const cur = proj(this.ringPoint(fr, i, r, k));
          if (prev.z > 0 && cur.z > 0) {
            const d = segDist(prev, cur);
            if (d < bestD) (bestD = d), (best = { kind: "rotate", axis: i as 0 | 1 | 2, sign: 1 });
          }
          prev = cur;
        }
      } else {
        for (const sign of [1, -1] as const) {
          const base = this.reach(fr, i, L, g.tool);
          const end = proj(add(fr.center, fr.axes[i], sign * (base + (g.tool === "move" ? L * 0.62 : 0))));
          if (end.z <= 0 || c0.z <= 0) continue;
          // dla skalowania liczy się sama kulka (promień trafienia większy)
          const d = g.tool === "scale" ? Math.max(0, Math.hypot(end.x - px, end.y - py) - 8) : segDist(proj(add(fr.center, fr.axes[i], sign * base)), end);
          if (d < bestD) (bestD = d), (best = { kind: g.tool, axis: i as 0 | 1 | 2, sign });
        }
      }
    }
    return best;
  }

  /** gdzie na płótnie jest uchwyt (do testów i podpowiedzi) */
  handleScreen(kind: "move" | "scale" | "rotate", axis: number, sign = 1, k = 0): { x: number; y: number } | null {
    const g = this.live();
    if (!g) return null;
    const fr = g.frame;
    const L = this.unit(fr.center, false);
    const pt = kind === "rotate" ? this.ringPoint(fr, axis, this.ringRadius(fr, L), k) : add(fr.center, fr.axes[axis], sign * (this.reach(fr, axis, L, kind) + (kind === "move" ? L * 0.45 : 0)));
    const r = projectPoint(this.o.view(), pt);
    return r.z > 0 ? { x: r.x, y: r.y } : null;
  }

  // ---------- rysowanie ----------
  draw(rend: ApexRenderer) {
    const g = this.live();
    if (!g) return;
    const fr = g.frame;
    const L = this.unit(fr.center, this.coarse);
    const act = this.d?.h ?? this.hover;
    const th = L * 0.032;
    for (let i = 0; i < 3; i++) {
      const ax = fr.axes[i];
      const u = fr.axes[(i + 1) % 3], w = fr.axes[(i + 2) % 3];
      if (g.tool === "rotate") {
        const hot = act?.kind === "rotate" && act.axis === i;
        const col = hot ? light(COLORS[i]) : COLORS[i];
        const r = this.ringRadius(fr, L);
        const seg = ((Math.PI * 2 * r) / RING_SEGMENTS) * 1.12;
        const t = th * (hot ? 1.8 : 1.1);
        for (let k = 0; k < RING_SEGMENTS; k++) {
          const a = ((k + 0.5) / RING_SEGMENTS) * Math.PI * 2;
          const radial = add(mul(u, Math.cos(a)), w, Math.sin(a));
          const tangent = add(mul(u, -Math.sin(a)), w, Math.cos(a));
          rend.drawOverlayBox("box", basisRot(tangent, radial, ax), add(fr.center, radial, r), [seg, t, t], col);
        }
        const knob = L * (hot ? 0.13 : 0.1);
        for (let k = 0; k < 4; k++) rend.drawOverlayBox("sphere", IDENTITY, this.ringPoint(fr, i, r, (k * RING_SEGMENTS) / 4), [knob, knob, knob], col);
        continue;
      }
      for (const sign of [1, -1]) {
        const hot = act?.kind === g.tool && act.axis === i && act.sign === sign;
        const col = hot ? light(COLORS[i]) : COLORS[i];
        const dir = mul(ax, sign);
        const rot = basisRot(u, dir, w);
        const base = this.reach(fr, i, L, g.tool);
        const half = fr.size[i] / 2;
        if (g.tool === "move") {
          const t = th * (hot ? 1.9 : 1.2);
          rend.drawOverlayBox("cylinder", rot, add(fr.center, dir, base + L * 0.2), [t, L * 0.4, t], col);
          // grot ze schodkowych walców = stożek
          const wide = L * (hot ? 0.21 : 0.17), slices = 7, tip = L * 0.28;
          for (let k = 0; k < slices; k++) {
            const d = wide * (1 - k / slices);
            rend.drawOverlayBox("cylinder", rot, add(fr.center, dir, base + L * 0.4 + (tip * (k + 0.5)) / slices), [d, (tip / slices) * 1.05, d], col);
          }
        } else {
          const ball = L * (hot ? 0.22 : 0.17);
          rend.drawOverlayBox("cylinder", rot, add(fr.center, dir, (half + base) / 2), [th * 0.8, Math.max(0.001, base - half), th * 0.8], col);
          rend.drawOverlayBox("sphere", rot, add(fr.center, dir, base), [ball, ball, ball], col);
        }
      }
    }
  }

  // ---------- wskaźnik ----------
  /** ruch kursora bez przycisku: podświetla uchwyt; zwraca true, gdy jest nad uchwytem */
  pointerHover(x: number, y: number, coarse: boolean): boolean {
    if (this.d) return true;
    this.coarse = coarse;
    this.hover = coarse ? null : this.pickHandle(x, y, false);
    return !!this.hover;
  }
  clearHover() {
    this.hover = null;
  }

  /** wciśnięcie: true = uchwyt złapany (wtedy widok nie zaznacza ani nie obraca kamery) */
  pointerDown(x: number, y: number, coarse: boolean): boolean {
    const g = this.live();
    if (!g) return false;
    this.coarse = coarse;
    const h = this.pickHandle(x, y, coarse);
    if (!h) return false;
    const fr = g.frame;
    const ray = screenRay(this.o.view(), x, y);
    const axis = fr.axes[h.axis];
    let s0: number | null = 0, a0: number | null = 0;
    if (h.kind === "rotate") a0 = ringAngle(ray, fr.center, axis, fr.axes[(h.axis + 1) % 3], fr.axes[(h.axis + 2) % 3]);
    else s0 = axisParam(ray, fr.center, axis);
    if (s0 === null || a0 === null) return false;
    const items = this.o.members().map((inst) => ({ inst, pos: inst.vec3("Position"), size: inst.vec3("Size"), rot: rotOf(inst) }));
    this.frozen = { ...fr, axes: fr.axes.map((a) => [...a] as V3) };
    this.d = { h, started: false, frame: this.frozen, c0: [...fr.center] as V3, size0: [...fr.size] as V3, s0, a0, items, label: "" };
    this.hover = h;
    return true;
  }

  /** przeciąganie; zwraca podpowiedź do pokazania przy kursorze (albo null) */
  pointerMove(x: number, y: number, mods: { ctrl: boolean; shift: boolean }): string | null {
    const d = this.d;
    if (!d) return null;
    const tree = this.o.tree;
    const fr = d.frame;
    const ray = screenRay(this.o.view(), x, y);
    const begin = (label: string) => {
      if (!d.started) {
        d.started = true;
        tree.begin(label);
      }
    };
    const axis = fr.axes[d.h.axis];
    const { c0, size0 } = d;
    if (d.h.kind === "move") {
      const s = axisParam(ray, c0, axis);
      if (s === null) return d.label || null;
      const step = this.o.moveStep();
      const delta = tidy(step > 0 ? Math.round((s - d.s0) / step) * step : s - d.s0);
      if (!delta && !d.started) return null;
      begin("Przesuń");
      for (const m of d.items) tree.setProp(m.inst, "Position", roundV(add(m.pos, axis, delta)));
      fr.center = add(c0, axis, delta);
      return (d.label = (delta > 0 ? "+" : "") + cleanSize(delta));
    }
    if (d.h.kind === "scale") {
      const s = axisParam(ray, c0, axis);
      if (s === null) return d.label || null;
      const step = this.o.moveStep();
      const r = scaleResult(size0, d.h.axis, d.h.sign, (s - d.s0) * d.h.sign, step, mods.ctrl, mods.shift);
      if (fr.single) {
        const m = d.items[0];
        if (!m) return null;
        const same = r.size.every((v, i) => v === m.size[i]);
        if (same && !d.started) return null;
        begin("Skaluj");
        tree.setProp(m.inst, "Size", r.size);
        tree.setProp(m.inst, "Position", roundV(add(m.pos, axis, r.shift)));
        fr.center = add(c0, axis, r.shift);
        fr.size = r.size;
        return (d.label = r.size.join(" × "));
      }
      const i = d.h.axis, k = r.size[i] / size0[i];
      if (k === 1 && !d.started) return null;
      begin("Skaluj");
      const anchor = add(c0, axis, mods.ctrl ? 0 : (-d.h.sign * size0[i]) / 2);
      const res = scaleGroup(d.items.map((m) => ({ pos: m.pos, size: m.size })), k, anchor);
      d.items.forEach((m, n) => {
        tree.setProp(m.inst, "Size", res.out[n].size);
        tree.setProp(m.inst, "Position", res.out[n].pos);
      });
      fr.center = add(anchor, sub(c0, anchor), res.k);
      fr.size = mul(size0, res.k);
      return (d.label = size0.map((v) => cleanSize(v * res.k)).join(" × "));
    }
    // obrót
    const a = ringAngle(ray, c0, axis, fr.axes[(d.h.axis + 1) % 3], fr.axes[(d.h.axis + 2) % 3]);
    if (a === null) return d.label || null;
    const rs = (this.o.rotStep() * Math.PI) / 180;
    let da = angleDiff(a, d.a0);
    if (rs > 0) da = Math.round(da / rs) * rs;
    if (!da && !d.started) return null;
    begin("Obróć");
    const dq = axisAngle(axis, da);
    for (const m of d.items) {
      const r = rotateMember(m.pos, m.rot, dq, c0);
      tree.setProp(m.inst, "Position", r.pos);
      tree.setProp(m.inst, "Rotation", r.deg);
    }
    return (d.label = Math.round((da * 180) / Math.PI) + "°");
  }

  pointerUp() {
    const d = this.d;
    this.d = null;
    this.frozen = null;
    if (d?.started) this.o.tree.end();
  }
  /** przerwanie (np. zamknięcie widoku w trakcie przeciągania) */
  cancel() {
    this.pointerUp();
  }
}

// ---------- przeciąganie klocka po powierzchniach (jak w Robloxie: łap za klocek i ciągnij) ----------
export interface SurfaceHit {
  point: V3;
  normal: V3;
}
export class SurfaceDrag {
  private started = false;
  private items: { inst: Instance; pos: V3 }[];
  private box: ReturnType<typeof boundsOf>;
  private grab: V3;
  private c0: V3;
  private planeY: number;

  constructor(private tree: InstanceTree, members: Instance[], grabPoint: V3, private step: () => number, private cast: (ray: { o: V3; d: V3 }) => SurfaceHit | null, private useSurface: () => boolean) {
    this.items = members.map((inst) => ({ inst, pos: inst.vec3("Position") }));
    this.box = boundsOf(members.map(boxOf));
    this.c0 = this.box ? this.box.center : [0, 0, 0];
    this.grab = sub(this.c0, grabPoint);
    this.planeY = grabPoint[1];
  }
  get moved() {
    return this.started;
  }

  update(ray: { o: V3; d: V3 }): string | null {
    if (!this.box) return null;
    const step = this.step();
    const hit = this.useSurface() ? this.cast(ray) : null;
    let c: V3;
    if (hit) c = surfaceSnapCenter(hit.point, hit.normal, mul(this.box.size, 0.5), this.grab, step);
    else {
      // bez powierzchni pod kursorem: poziomo na wysokości chwytu
      const t = ray.d[1] !== 0 ? (this.planeY - ray.o[1]) / ray.d[1] : -1;
      if (!(t > 0 && t < 5000)) return null;
      const p = add(ray.o, ray.d, t);
      c = add(p, this.grab);
      c = [snap(c[0], step), this.c0[1], snap(c[2], step)];
    }
    const delta = sub(c, this.c0);
    if (!this.started && len(delta) < 1e-4) return null;
    if (!this.started) {
      this.started = true;
      this.tree.begin("Przesuń");
    }
    for (const m of this.items) this.tree.setProp(m.inst, "Position", roundV(add(m.pos, delta)));
    return `${delta[0] >= 0 ? "+" : ""}${cleanSize(delta[0])}, ${delta[1] >= 0 ? "+" : ""}${cleanSize(delta[1])}, ${delta[2] >= 0 ? "+" : ""}${cleanSize(delta[2])}`;
  }
  end() {
    if (this.started) this.tree.end();
    this.started = false;
  }
}

export { eulerDeg, mulRot, applyRot, WORLD_AXES };
