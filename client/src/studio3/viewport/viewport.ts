// Widok 3D Studia (Apex): kamera, klikanie i zaznaczanie, uchwyty, rysunki pomocnicze i usługa `viewport`.
// Cała edycja idzie przez drzewo (setProp w jednym tree.begin/end = jeden krok cofania); widok niczego nie trzyma poza kamerą.
import { rayPart } from "../../../../shared/pick.ts";
import { type Instance } from "../../../../shared/inst/index.ts";
import { ApexRenderer } from "../../apex/renderer.ts";
import { Particles } from "../../apex/particles.ts";
import { TIERS, detectTier } from "../../apex/quality.ts";
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import type { PanelHost } from "../registry.ts";
import type { CameraState } from "../services.ts";
import { CameraTween, ViewCamera } from "./camera.ts";
import { Gizmo, SurfaceDrag, type PivotMode, type Space, type SurfaceHit } from "./gizmo.ts";
import { GridDecal, LabelDecals, drawBoxEdges, type RGB } from "./overlay.ts";
import { clickChain, isBasePart, isOnStage, membersOf, partsIn, pickFromChain, rotOf } from "./partData.ts";
import { SceneSync, type Entry } from "./sceneSync.ts";
import { ViewportFx } from "./fxSync.ts";
import { injectStyle } from "./style.ts";
import { createToolbar } from "./toolbar.ts";
import { SETTINGS, type CameraBookmark, type ViewportServiceEx } from "./types.ts";
import { IDENTITY, add, boundsOf, boxFaceNormal, inRect, len, mul, projectPoint, rayHitsSphere, screenRay, sub, type Box, type V3, type View } from "./vmath.ts";

const FLY_KEYS: Record<string, V3> = {
  KeyW: [1, 0, 0],
  KeyS: [-1, 0, 0],
  KeyD: [0, 1, 0],
  KeyA: [0, -1, 0],
  KeyE: [0, 0, 1],
  KeyQ: [0, 0, -1],
};
const DRAG_PX = 4;
const SEL_PRIMARY: RGB = [0.3, 0.68, 1];
const SEL_OTHER: RGB = [0.62, 0.84, 1];
const HOVER: RGB = [1, 1, 1];

type Mode = "none" | "gizmo" | "press" | "surface" | "marquee" | "look" | "orbit" | "pan" | "pinch" | "terrain";

export class ViewportView implements ViewportServiceEx {
  ready = false;
  readonly cam = new ViewCamera();
  private tween = new CameraTween(this.cam);
  private root = h("div", { class: "s3v" });
  private canvas = h("canvas", { class: "s3v-canvas", tabindex: "0" });
  private marquee = h("div", { class: "s3v-marquee" });
  private tip = h("div", { class: "s3v-label" });
  private rend!: ApexRenderer;
  private fx = new Particles();
  private sync!: SceneSync;
  private vfx!: ViewportFx;
  private grid!: GridDecal;
  private labels!: LabelDecals;
  private gizmo!: Gizmo;
  private toolbar?: ReturnType<typeof createToolbar>;
  private raf = 0;
  private last = performance.now();
  private size_ = "";
  private cw = 1;
  private ch = 1;
  private helpersHidden = false;
  private off: (() => void)[] = [];

  // wejście
  private mode: Mode = "none";
  private ptrs = new Map<number, { x: number; y: number; type: string }>();
  private down = { x: 0, y: 0, moved: false, button: 0 };
  private press: { entry: Entry; wasSelected: boolean; shift: boolean } | null = null;
  private surface: SurfaceDrag | null = null;
  private keys = new Set<string>();
  private looking = false;
  private pinch = { d: 0, x: 0, y: 0 };
  private hoverId = "";
  private cursorPos: { x: number; y: number } | null = null;
  private lastSnap = "";
  private lastSave = 0;

  // pamięć podręczna zaznaczenia
  private selVer = 0;
  private structVer = 0;
  private memberKey = "";
  private memberList: Instance[] = [];
  private selBoxKey = "";
  private selBoxes: { box: Box; primary: boolean }[] = [];
  private hoverKey = "";
  private hoverBox: Box | null = null;

  constructor(private ctx: StudioContext, private host: PanelHost) {
    injectStyle();
    this.root.classList.toggle("s3v-phone", ctx.env.phone);
    host.el.append(this.root);
    this.root.append(this.canvas);
    this.off.push(
      ctx.bus.on("env", (e) => this.root.classList.toggle("s3v-phone", e.phone)),
    );
    try {
      this.rend = new ApexRenderer(this.canvas);
    } catch (e) {
      console.warn("Studio 3D: Apex niedostępny", e);
      this.canvas.remove();
      this.root.append(h("div", { class: "s3v-msg" }, "Ta przeglądarka nie obsługuje WebGL2, więc widoku 3D nie da się pokazać."));
      return;
    }
    this.rend.setQuality(TIERS[detectTier(this.rend.gl).start], true);
    this.sync = new SceneSync(ctx.tree, this.rend, this.fx);
    this.vfx = new ViewportFx(ctx.tree, this.rend, (id) => this.sync.entries.get(id));
    this.grid = new GridDecal(this.rend);
    this.labels = new LabelDecals(this.rend);
    this.gizmo = new Gizmo({
      tree: ctx.tree,
      view: () => this.view(),
      tool: () => ctx.tools.active,
      space: () => this.space,
      pivot: () => this.pivotMode,
      moveStep: () => this.moveStep,
      rotStep: () => this.rotStep,
      members: () => this.members(),
      primary: () => ctx.selection.primary ?? null,
    });
    this.toolbar = createToolbar(ctx, this);
    this.root.append(this.marquee, this.tip, this.toolbar.el, h("div", { class: "s3v-hint" }, ctx.env.touch ? "1 palec: kamera / zaznaczanie · 2 palce: przybliżanie i przesuwanie" : "PPM: rozglądanie + WASD QE · Alt+LPM: orbita · ŚPM: przesuwanie · F: skup"));
    this.marquee.hidden = true;
    this.tip.hidden = true;

    // kamera z poprzedniej sesji
    const saved = ctx.settings.get<CameraState | null>(SETTINGS.camera, null);
    if (saved?.eye && saved.target) this.cam.load(saved);
    else this.frameWhenReady = true;

    this.bind();
    this.off.push(
      ctx.selection.onChange(() => this.selVer++),
      ctx.tree.on((ev) => {
        if (ev.t === "create" || ev.t === "destroy" || ev.t === "move") this.structVer++;
      }),
      ctx.bus.on("request:focus", (e) => this.focus(e.ids)),
    );
    this.ready = true;
    this.raf = requestAnimationFrame(this.tick);
  }
  private frameWhenReady = false;

  // ---------- ustawienia ----------
  private get<T>(key: string, def: T): T {
    return this.ctx.settings.get<T>(key, def);
  }
  get snapOn() {
    return this.get(SETTINGS.snap, true);
  }
  get moveStep() {
    return this.snapOn ? Math.max(0, this.get(SETTINGS.moveStep, 1)) : 0;
  }
  get rotStep() {
    return this.snapOn ? Math.max(0, this.get(SETTINGS.rotStep, 15)) : 0;
  }
  get space(): Space {
    return this.get<Space>(SETTINGS.space, "world");
  }
  get pivotMode(): PivotMode {
    return this.get<PivotMode>(SETTINGS.pivot, "center");
  }
  private get speed() {
    return Math.max(2, Math.min(600, this.get(SETTINGS.speed, 50)));
  }

  // ---------- widok i promienie ----------
  view(): View {
    return { eye: this.cam.eye, target: this.cam.pivot, fov: this.cam.fov, w: this.cw, h: this.ch };
  }
  private rayAt(x: number, y: number) {
    return screenRay(this.view(), x, y);
  }
  private local(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---------- zaznaczenie -> klocki ----------
  members(): Instance[] {
    const key = this.selVer + "|" + this.structVer;
    if (key !== this.memberKey) {
      this.memberKey = key;
      this.memberList = membersOf(this.ctx.tree, this.ctx.selection.instances).filter((p) => isOnStage(this.ctx.tree, p));
    }
    return this.memberList;
  }

  // ---------- trafienia ----------
  /** najbliższy klocek pod promieniem (bez zablokowanych, jeśli skipLocked) i najbliższy teren */
  private cast(ray: { o: V3; d: V3 }, opt: { skipLocked?: boolean; skip?: Set<string> } = {}): { entry: Entry | null; t: number; point: V3 } | null {
    let best: { entry: Entry | null; t: number; point: V3 } | null = null;
    let bestT = 5000;
    const [ox, oy, oz] = ray.o, [dx, dy, dz] = ray.d;
    for (const e of this.sync.entries.values()) {
      if (opt.skipLocked && e.part.locked) continue;
      if (opt.skip?.has(e.inst.id)) continue;
      if (!rayHitsSphere(ray.o, ray.d, [e.part.x, e.part.y, e.part.z], e.radius, bestT)) continue;
      const t = rayPart(e.part, ox, oy, oz, dx, dy, dz);
      if (t !== null && t < bestT) {
        bestT = t;
        best = { entry: e, t, point: [ox + dx * t, oy + dy * t, oz + dz * t] };
      }
    }
    const g = this.sync.terrain;
    if (g) {
      const t = g.raycast(ox, oy, oz, dx, dy, dz, bestT);
      if (t !== null && t < bestT) best = { entry: null, t, point: [ox + dx * t, oy + dy * t, oz + dz * t] };
    }
    return best;
  }
  private surfaceCast = (skip: Set<string>) => (ray: { o: V3; d: V3 }): SurfaceHit | null => {
    const hit = this.cast(ray, { skip });
    if (!hit) return null;
    const normal: V3 = hit.entry ? boxFaceNormal([hit.entry.part.x, hit.entry.part.y, hit.entry.part.z], [hit.entry.part.sx, hit.entry.part.sy, hit.entry.part.sz], hit.entry.rot, hit.point) : [0, 1, 0];
    return { point: hit.point, normal };
  };

  // ---------- usługa viewport ----------
  getCamera(): CameraState {
    return this.cam.snapshot();
  }
  setCamera(c: CameraState, animate = false) {
    if (!animate) {
      this.tween.cancel();
      this.cam.load(c);
      return;
    }
    const t = new ViewCamera();
    t.load(c);
    this.tween.start({ pivot: t.pivot, yaw: t.yaw, pitch: t.pitch, dist: t.dist });
  }
  pick(x: number, y: number): string | undefined {
    if (!this.ready) return undefined;
    return this.cast(this.rayAt(x, y), { skipLocked: true })?.entry?.inst.id;
  }
  groundPoint(x: number, y: number): V3 | undefined {
    if (!this.ready) return undefined;
    const ray = this.rayAt(x, y);
    const hit = this.cast(ray);
    if (hit) return hit.point;
    if (ray.d[1] < -1e-4) {
      const t = -ray.o[1] / ray.d[1];
      if (t > 0 && t < 5000) return add(ray.o, ray.d, t);
    }
    return undefined;
  }
  surfaceAt(x: number, y: number) {
    if (!this.ready) return undefined;
    const hit = this.cast(this.rayAt(x, y));
    if (!hit) {
      const p = this.groundPoint(x, y);
      return p ? { point: p, normal: [0, 1, 0] as V3 } : undefined;
    }
    const normal: V3 = hit.entry ? boxFaceNormal([hit.entry.part.x, hit.entry.part.y, hit.entry.part.z], [hit.entry.part.sx, hit.entry.part.sy, hit.entry.part.sz], hit.entry.rot, hit.point) : [0, 1, 0];
    return { point: hit.point, normal, id: hit.entry?.inst.id };
  }
  size() {
    return { w: this.cw, h: this.ch };
  }
  setHelpersHidden(hidden: boolean) {
    this.helpersHidden = hidden;
  }
  setOverlay(name: "grid" | "bounds" | "lights" | "names", on: boolean) {
    this.ctx.settings.set(SETTINGS[name], on);
  }

  /** ramka obejmująca wskazane obiekty (klocki w środku modeli); brak klocków = null */
  private boundsFor(ids: readonly string[]) {
    const parts: Instance[] = [];
    for (const id of ids) {
      const i = this.ctx.tree.get(id);
      if (!i) continue;
      // światło / cząsteczki / połączenia: klocek-rodzic
      const base = !isBasePart(i) && !i.children.length && i.parent && isBasePart(i.parent) ? i.parent : i;
      partsIn(this.ctx.tree, base, parts);
    }
    const boxes = parts.filter((p) => isOnStage(this.ctx.tree, p)).map((p) => ({ pos: p.vec3("Position"), size: p.vec3("Size"), rot: rotOf(p) }));
    return boundsOf(boxes);
  }
  focus(ids?: readonly string[]) {
    if (!this.ready) return;
    const list = ids ?? this.ctx.selection.list;
    const b = list.length ? this.boundsFor(list) : null;
    if (!b) {
      if (!ids) this.frameAll();
      return;
    }
    this.frameBox(b.center, len(b.size) / 2);
  }
  private frameBox(center: V3, radius: number) {
    const t = new ViewCamera();
    t.fov = this.cam.fov;
    t.yaw = this.cam.yaw;
    t.pitch = this.cam.pitch;
    t.frame(center, radius);
    this.tween.start({ pivot: t.pivot, yaw: t.yaw, pitch: t.pitch, dist: t.dist });
  }
  frameAll() {
    if (!this.ready) return;
    const boxes: Box[] = [];
    for (const e of this.sync.entries.values()) boxes.push({ pos: [e.part.x, e.part.y, e.part.z], size: [e.part.sx, e.part.sy, e.part.sz], rot: e.rot });
    const g = this.sync.terrain;
    if (g) boxes.push({ pos: [g.cx, 0, g.cz], size: [g.size, 20, g.size], rot: IDENTITY });
    const b = boundsOf(boxes);
    if (b) this.frameBox(b.center, Math.min(len(b.size) / 2, 1500));
  }
  bookmarks(): CameraBookmark[] {
    return this.get<CameraBookmark[]>(SETTINGS.bookmarks, []);
  }
  addBookmark(name?: string): CameraBookmark {
    const list = [...this.bookmarks()];
    const b: CameraBookmark = { name: name || `Widok ${list.length + 1}`, ...this.getCamera() };
    list.push(b);
    this.ctx.settings.set(SETTINGS.bookmarks, list);
    return b;
  }
  gotoBookmark(index: number) {
    const b = this.bookmarks()[index];
    if (b) this.setCamera(b, true);
  }
  removeBookmark(index: number) {
    const list = this.bookmarks().filter((_, i) => i !== index);
    this.ctx.settings.set(SETTINGS.bookmarks, list);
  }
  async screenshot(width = 640, height = 360): Promise<string> {
    if (!this.ready) return "";
    const out = h("canvas", { width: String(width), height: String(height) });
    const g = out.getContext("2d")!;
    const was = this.helpersHidden;
    this.helpersHidden = true;
    try {
      // Apex rysuje w proporcjach miniaturki; płótno WebGL kopiujemy w tym samym zadaniu, w którym zostało narysowane
      this.sync.flush(performance.now(), 0);
      this.rend.resize(width, height, 1);
      const saveW = this.cw, saveH = this.ch;
      this.cw = width;
      this.ch = height;
      this.drawScene(0);
      g.drawImage(this.canvas, 0, 0, width, height);
      this.cw = saveW;
      this.ch = saveH;
    } finally {
      this.helpersHidden = was;
      this.size_ = "";
      this.fit();
    }
    return out.toDataURL("image/jpeg", 0.85);
  }

  // ---------- zaznaczanie: kliknięcie, ramka ----------
  private isSelected = (i: Instance) => this.ctx.selection.has(i.id);
  private selectEntry(entry: Entry | null, mods: { shift: boolean }, dive = false) {
    const sel = this.ctx.selection;
    if (!entry) {
      if (!mods.shift) sel.clear();
      return;
    }
    const chain = clickChain(entry.inst);
    const target = dive ? pickFromChain(chain, this.isSelected, false) : chain[0];
    if (mods.shift) sel.toggle(target);
    else sel.set([target]);
  }
  selectInRect(x0: number, y0: number, x1: number, y1: number, addTo = false): string[] {
    if (!this.ready) return [];
    const v = this.view();
    const r = { x0, y0, x1, y1 };
    const found = new Map<string, Instance>();
    for (const e of this.sync.entries.values()) {
      if (e.part.locked) continue;
      const p = projectPoint(v, [e.part.x, e.part.y, e.part.z]);
      if (p.z <= 0 || !inRect(p.x, p.y, r)) continue;
      const t = clickChain(e.inst)[0];
      found.set(t.id, t);
    }
    const ids = [...found.keys()];
    if (addTo) this.ctx.selection.add(...ids);
    else this.ctx.selection.set(ids);
    return ids;
  }

  // ---------- zdarzenia ----------
  private bind() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, ev: K | string, fn: (e: never) => void, opt?: AddEventListenerOptions | boolean) => {
      el.addEventListener(ev, fn as EventListener, opt);
      this.off.push(() => el.removeEventListener(ev, fn as EventListener, opt));
    };
    on(c, "contextmenu", (e: Event) => e.preventDefault());
    on(c, "pointerdown", (e: PointerEvent) => this.onDown(e));
    on(c, "pointermove", (e: PointerEvent) => this.onMove(e));
    on(c, "pointerup", (e: PointerEvent) => this.onUp(e));
    on(c, "pointercancel", (e: PointerEvent) => this.onUp(e));
    on(c, "pointerleave", () => {
      this.hoverId = "";
      this.cursorPos = null;
      this.gizmo.clearHover();
    });
    on(c, "wheel", (e: WheelEvent) => this.onWheel(e), { passive: false });
    on(c, "dblclick", (e: MouseEvent) => this.onDouble(e));
    on(window, "keydown", (e: KeyboardEvent) => this.onKey(e, true), true);
    on(window, "keyup", (e: KeyboardEvent) => this.onKey(e, false), true);
    on(window, "blur", () => this.keys.clear());
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    this.shiftDown = e.shiftKey;
    if (!FLY_KEYS[e.code]) return;
    if (!down) {
      this.keys.delete(e.code);
      return;
    }
    if (!this.looking) return;
    this.keys.add(e.code);
    // klawisze lotu nie mogą jednocześnie przełączać narzędzi (Q, W, E, R)
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private endDrags() {
    if (this.mode === "terrain") this.ctx.service("terrain")?.endStroke();
    this.gizmo.cancel();
    this.surface?.end();
    this.surface = null;
    this.press = null;
    this.marquee.hidden = true;
    this.tip.hidden = true;
  }

  private onDown(e: PointerEvent) {
    this.canvas.focus({ preventScroll: true });
    const p = this.local(e);
    this.ptrs.set(e.pointerId, { x: p.x, y: p.y, type: e.pointerType });
    this.tween.cancel();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* bez przechwytywania też działa */
    }
    this.down = { x: p.x, y: p.y, moved: false, button: e.button };
    const touch = e.pointerType === "touch";
    if (touch && this.ptrs.size >= 2) {
      this.endDrags();
      this.mode = "pinch";
      this.pinch = this.pinchState();
      return;
    }
    const mods = { shift: e.shiftKey || e.ctrlKey || e.metaKey };
    if (e.button === 2) {
      this.mode = "look";
      this.looking = true;
      return;
    }
    if (e.button === 1) {
      e.preventDefault();
      this.mode = "pan";
      return;
    }
    if (e.button !== 0) return;
    if (e.altKey) {
      this.mode = "orbit";
      return;
    }
    if (this.gizmo.pointerDown(p.x, p.y, touch)) {
      this.mode = "gizmo";
      return;
    }
    if (this.ctx.tools.active === "terrain" && !e.altKey) {
      const svc = this.ctx.service("terrain");
      if (svc) {
        this.mode = "terrain";
        svc.beginStroke();
        this.strokeAtCursor(p.x, p.y);
        return;
      }
    }
    const hit = this.cast(this.rayAt(p.x, p.y), { skipLocked: true });
    const entry = hit?.entry ?? null;
    if (entry) {
      const chain = clickChain(entry.inst);
      const within = chain.some((i) => this.ctx.selection.has(i.id)) || this.ctx.selection.has(entry.inst.id);
      if (!within) this.selectEntry(entry, mods);
      this.press = { entry, wasSelected: within, shift: mods.shift };
      this.mode = "press";
      return;
    }
    // puste miejsce: myszą - ramka zaznaczenia, palcem - kamera
    this.press = null;
    this.mode = touch ? "orbit" : "marquee";
    if (this.mode === "marquee") this.shiftHeld = mods.shift;
  }
  private shiftHeld = false;

  private pinchState() {
    const a = [...this.ptrs.values()];
    if (a.length < 2) return { d: 0, x: 0, y: 0 };
    return { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 };
  }

  private onMove(e: PointerEvent) {
    const p = this.local(e);
    const prev = this.ptrs.get(e.pointerId);
    const dx = prev ? p.x - prev.x : 0, dy = prev ? p.y - prev.y : 0;
    if (prev) {
      prev.x = p.x;
      prev.y = p.y;
    }
    this.cursorPos = p;
    const dist = Math.hypot(p.x - this.down.x, p.y - this.down.y);
    if (this.mode !== "none" && dist > DRAG_PX) this.down.moved = true;
    switch (this.mode) {
      case "none": {
        // ruch bez wciśniętego przycisku: podświetlenie uchwytu i klocka pod kursorem
        if (e.pointerType === "mouse") {
          const onHandle = this.gizmo.pointerHover(p.x, p.y, false);
          this.canvas.style.cursor = onHandle ? "pointer" : "";
          this.hoverId = onHandle ? "" : this.hoverTarget(p.x, p.y);
        }
        break;
      }
      case "terrain":
        this.strokeAtCursor(p.x, p.y);
        break;
      case "gizmo": {
        const t = this.gizmo.pointerMove(p.x, p.y, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
        this.showTip(t, e);
        break;
      }
      case "press": {
        if (!this.down.moved || !this.press) break;
        const tool = this.ctx.tools.active;
        const touch = e.pointerType === "touch";
        if (tool === "select" || tool === "move") {
          this.startSurfaceDrag(p.x, p.y);
        } else if (touch) {
          this.mode = "orbit";
          this.press = null;
        }
        break;
      }
      case "surface": {
        if (!this.surface) break;
        const t = this.surface.update(this.rayAt(p.x, p.y));
        this.showTip(t, e);
        break;
      }
      case "marquee": {
        if (!this.down.moved) break;
        const x0 = Math.min(this.down.x, p.x), y0 = Math.min(this.down.y, p.y);
        this.marquee.hidden = false;
        Object.assign(this.marquee.style, { left: x0 + "px", top: y0 + "px", width: Math.abs(p.x - this.down.x) + "px", height: Math.abs(p.y - this.down.y) + "px" });
        break;
      }
      case "look":
        this.cam.lookAround(dx, dy);
        break;
      case "orbit":
        this.cam.orbit(dx, dy);
        break;
      case "pan":
        this.cam.pan(dx, dy, this.ch);
        break;
      case "pinch": {
        const s = this.pinchState();
        if (this.pinch.d > 0 && s.d > 0) this.cam.zoom(this.pinch.d / s.d);
        this.cam.pan(s.x - this.pinch.x, s.y - this.pinch.y, this.ch);
        this.pinch = s;
        break;
      }
    }
  }

  /** pędzel terenu w punkcie pod kursorem (tylko trafienie w teren albo w podłoże y = 0) */
  private strokeAtCursor(x: number, y: number) {
    const hit = this.cast(this.rayAt(x, y));
    const pt = hit && !hit.entry ? hit.point : this.groundPoint(x, y);
    if (pt) this.ctx.service("terrain")?.strokeAt(pt[0], pt[2]);
  }

  private startSurfaceDrag(x: number, y: number) {
    const press = this.press!;
    const members = this.members();
    if (!members.length) {
      this.mode = "none";
      return;
    }
    const grab = this.cast(this.rayAt(this.down.x, this.down.y), { skipLocked: true })?.point ?? [press.entry.part.x, press.entry.part.y, press.entry.part.z];
    const skip = new Set(members.map((m) => m.id));
    this.surface = new SurfaceDrag(this.ctx.tree, members, grab, () => this.moveStep, this.surfaceCast(skip), () => this.get(SETTINGS.surface, true));
    this.mode = "surface";
    this.surface.update(this.rayAt(x, y));
  }

  private onUp(e: PointerEvent) {
    const p = this.local(e);
    const wasMode = this.mode;
    this.ptrs.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* już puszczone */
    }
    if (wasMode === "pinch") {
      if (this.ptrs.size < 2) this.mode = "none";
      this.pinch = this.pinchState();
      return;
    }
    switch (wasMode) {
      case "terrain":
        this.ctx.service("terrain")?.endStroke();
        break;
      case "gizmo":
        this.gizmo.pointerUp();
        break;
      case "surface":
        this.surface?.end();
        this.surface = null;
        break;
      case "press": {
        const pr = this.press;
        if (pr && !this.down.moved && pr.wasSelected) {
          // kliknięcie w zaznaczony obiekt: Shift/Ctrl odznacza, bez nich zostaje tylko on
          const chain = clickChain(pr.entry.inst);
          if (pr.shift) this.ctx.selection.toggle(chain.find((i) => this.ctx.selection.has(i.id)) ?? chain[0]);
          else this.ctx.selection.set([chain[0]]);
        }
        break;
      }
      case "marquee":
        if (this.down.moved) this.selectInRect(this.down.x, this.down.y, p.x, p.y, this.shiftHeld);
        else if (!this.shiftHeld) this.ctx.selection.clear();
        break;
      case "orbit":
        // stuknięcie palcem w puste miejsce odznacza, w klocek zaznacza
        if (!this.down.moved && e.pointerType === "touch" && e.button === 0) {
          const hit = this.cast(this.rayAt(p.x, p.y), { skipLocked: true });
          this.selectEntry(hit?.entry ?? null, { shift: false });
        }
        break;
      case "look":
        this.looking = false;
        this.keys.clear();
        break;
    }
    this.press = null;
    this.mode = "none";
    this.marquee.hidden = true;
    this.tip.hidden = true;
    this.canvas.style.cursor = "";
    this.saveCamera();
  }

  private onDouble(e: MouseEvent) {
    if (e.button !== 0 || this.gizmo.hovered) return;
    const p = this.local(e);
    const hit = this.cast(this.rayAt(p.x, p.y), { skipLocked: true });
    if (hit?.entry) this.selectEntry(hit.entry, { shift: false }, true);
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const notches = Math.max(-5, Math.min(5, e.deltaY / (e.deltaMode === 1 ? 3 : 100)));
    if (this.looking) {
      // w trakcie lotu kółko zmienia prędkość kamery
      this.ctx.settings.set(SETTINGS.speed, Math.round(Math.max(2, Math.min(600, this.speed * Math.exp(-notches * 0.15)))));
      return;
    }
    this.tween.cancel();
    this.cam.zoom(Math.exp(notches * 0.12));
    this.saveCamera();
  }

  private hoverTarget(x: number, y: number): string {
    const hit = this.cast(this.rayAt(x, y), { skipLocked: true });
    return hit?.entry ? clickChain(hit.entry.inst)[0].id : "";
  }

  private showTip(text: string | null, e: PointerEvent) {
    if (!text) {
      this.tip.hidden = true;
      return;
    }
    const r = this.root.getBoundingClientRect();
    this.tip.textContent = text;
    this.tip.style.left = e.clientX - r.left + 18 + "px";
    this.tip.style.top = e.clientY - r.top + 18 + "px";
    this.tip.hidden = false;
  }

  private saveCamera() {
    const now = performance.now();
    if (now - this.lastSave < 400) return;
    const s = this.cam.snapshot();
    const sig = s.eye.map((n) => n.toFixed(1)).join() + s.target.map((n) => n.toFixed(1)).join();
    if (sig === this.lastSnap) return;
    this.lastSnap = sig;
    this.lastSave = now;
    this.ctx.settings.set(SETTINGS.camera, s);
  }

  // ---------- klatka ----------
  private fit() {
    const w = this.canvas.clientWidth, hgt = this.canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const key = `${w}x${hgt}x${dpr}`;
    if (!w || !hgt || key === this.size_) return;
    this.size_ = key;
    this.cw = w;
    this.ch = hgt;
    this.rend.resize(w, hgt, dpr);
  }

  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    if (document.hidden || !this.host.visible()) return;
    this.fit();
    if (this.cw < 2) return;
    this.tween.tick(dt);
    if (this.looking && this.keys.size) {
      const input: V3 = [0, 0, 0];
      for (const k of this.keys) {
        const v = FLY_KEYS[k];
        if (v) {
          input[0] += v[0];
          input[1] += v[1];
          input[2] += v[2];
        }
      }
      this.cam.fly(dt, input, this.speed * (this.shiftDown ? 3 : 1));
      this.tween.cancel();
    }
    this.drawScene(dt);
    // wpisy klocków powstają przy pierwszej klatce synchronizacji - dopiero wtedy da się pokazać całą scenę
    if (this.frameWhenReady) {
      this.frameWhenReady = false;
      this.frameAll();
    }
    this.saveCameraSoon();
  };
  private shiftDown = false;
  private saveCameraSoon() {
    if (this.mode === "look" || this.tween.running) this.saveCamera();
  }

  private edges(box: Box, color: RGB, onTop = false, thick = 1) {
    drawBoxEdges(this.rend, box, this.cam.eye, color, onTop, thick);
  }

  private drawScene(dt: number) {
    const rend = this.rend, eye = this.cam.eye, pivot = this.cam.pivot;
    this.sync.focusX = pivot[0];
    this.sync.focusZ = pivot[2];
    this.sync.flush(performance.now(), dt);
    this.sync.addLights(eye);
    this.vfx.frame(eye, performance.now(), dt);
    this.fx.update(dt);
    this.fx.draw(rend);
    if (!this.helpersHidden) this.drawHelpers(eye);
    rend.followShadows(pivot);
    rend.time += dt;
    rend.render({ eye, target: pivot, fov: this.cam.fov, near: this.cam.near, far: this.cam.far });
  }

  private drawHelpers(eye: V3) {
    const tree = this.ctx.tree;
    if (this.get(SETTINGS.grid, true)) this.grid.draw(this.cam.pivot, this.moveStep || 4, this.cam.dist);

    // zaznaczenie: ramki na wierzchu sceny
    const key = this.selVer + "|" + this.sync.version + "|" + this.structVer;
    if (key !== this.selBoxKey) {
      this.selBoxKey = key;
      this.selBoxes = [];
      const prim = this.ctx.selection.primary;
      for (const i of this.ctx.selection.instances) {
        const b = this.boxOfInstance(i);
        if (b) this.selBoxes.push({ box: b, primary: i === prim });
      }
    }
    for (const s of this.selBoxes) this.edges(s.box, s.primary ? SEL_PRIMARY : SEL_OTHER, true, 1.25);

    // podświetlenie pod kursorem
    if (this.hoverId && this.mode === "none" && !this.ctx.selection.has(this.hoverId)) {
      const hk = this.hoverId + "|" + this.sync.version + "|" + this.structVer;
      if (hk !== this.hoverKey) {
        this.hoverKey = hk;
        const i = tree.get(this.hoverId);
        this.hoverBox = i ? this.boxOfInstance(i) : null;
      }
      if (this.hoverBox) this.edges(this.hoverBox, HOVER, true, 0.8);
    }

    // przełączniki widoku
    if (this.get(SETTINGS.bounds, false)) this.drawModelBounds(eye);
    const wire = this.get(SETTINGS.wire, false), collide = this.get(SETTINGS.collide, false);
    if (wire || collide) this.drawPartEdges(eye, wire, collide);
    if (this.get(SETTINGS.lights, false)) this.drawLights();
    if (this.get(SETTINGS.names, false)) this.drawNames(eye);

    this.gizmo.draw(this.rend);
  }

  /** ramka obiektu: klocek = jego pudełko, Model / Folder = pudełko obejmujące klocki w środku */
  private boxOfInstance(i: Instance): Box | null {
    const tree = this.ctx.tree;
    if (isBasePart(i)) {
      return isOnStage(tree, i) ? { pos: i.vec3("Position"), size: i.vec3("Size"), rot: rotOf(i) } : null;
    }
    const parts = partsIn(tree, i).filter((p) => isOnStage(tree, p));
    if (!parts.length) {
      // światło, cząsteczki, połączenie: ramka klocka-rodzica
      const par = i.parent;
      return par && isBasePart(par) && isOnStage(tree, par) ? { pos: par.vec3("Position"), size: par.vec3("Size"), rot: rotOf(par) } : null;
    }
    const b = boundsOf(parts.map((p) => ({ pos: p.vec3("Position"), size: p.vec3("Size"), rot: rotOf(p) })));
    return b ? { pos: b.center, size: b.size, rot: IDENTITY } : null;
  }

  private nearest(eye: V3, cap: number, maxDist: number): Entry[] {
    const list: { e: Entry; d: number }[] = [];
    for (const e of this.sync.entries.values()) {
      const d = Math.hypot(e.part.x - eye[0], e.part.y - eye[1], e.part.z - eye[2]);
      if (d - e.radius < maxDist) list.push({ e, d });
    }
    if (list.length > cap) list.sort((a, b) => a.d - b.d);
    return list.slice(0, cap).map((x) => x.e);
  }
  private drawPartEdges(eye: V3, wire: boolean, collide: boolean) {
    for (const e of this.nearest(eye, 500, 400)) {
      const box: Box = { pos: [e.part.x, e.part.y, e.part.z], size: [e.part.sx, e.part.sy, e.part.sz], rot: e.rot };
      const color: RGB = collide ? (e.part.collide ? [0.2, 0.9, 0.35] : [1, 0.35, 0.25]) : [0.75, 0.85, 1];
      this.edges(box, color, false, wire && !collide ? 0.5 : 0.7);
    }
  }
  private drawModelBounds(eye: V3) {
    const tree = this.ctx.tree;
    let n = 0;
    for (const m of tree.ofClass("Model", tree.service("Workspace"))) {
      const b = this.boxOfInstance(m);
      if (!b || Math.hypot(b.pos[0] - eye[0], b.pos[1] - eye[1], b.pos[2] - eye[2]) > 600) continue;
      this.edges(b, [1, 0.8, 0.3], false, 1.1);
      if (++n > 300) break;
    }
  }
  private drawLights() {
    const sel = this.ctx.selection;
    const all = this.sync.entries.size < 20000;
    for (const e of this.sync.entries.values()) {
      if (!e.light) continue;
      const pos: V3 = [e.part.x, e.part.y, e.part.z];
      this.rend.drawOverlayBox("sphere", IDENTITY, pos, [0.8, 0.8, 0.8], [1, 0.95, 0.5], 1);
      const picked = sel.has(e.inst.id) || e.inst.children.some((c) => sel.has(c.id));
      if (picked || all) this.rend.drawBox("sphere", IDENTITY, pos, [e.light.range * 2, e.light.range * 2, e.light.range * 2], [1, 0.95, 0.5], picked ? 0.1 : 0.04);
    }
  }
  private drawNames(eye: V3) {
    for (const e of this.nearest(eye, 120, 140)) this.labels.draw(e.inst.name, [e.part.x, e.part.y + e.part.sy / 2 + 1.2, e.part.z], eye);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.ready) {
      this.endDrags();
      this.off.splice(0).forEach((f) => f());
      this.toolbar?.dispose();
      this.sync.dispose();
      this.vfx.dispose();
      this.grid.dispose();
      this.labels.dispose();
      this.rend.dispose();
    } else this.off.splice(0).forEach((f) => f());
    this.root.remove();
  }
}
