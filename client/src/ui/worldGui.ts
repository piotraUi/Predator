// GUI w świecie: tabliczka nad klockiem (billboard) i GUI na ścianie klocka (surface).
// Elementy to zwykły DOM nad obrazem gry: ściana dostaje przekształcenie perspektywiczne CSS.
import type { GuiDef } from "../../../shared/gui.ts";
import type { GuiNode } from "../../../shared/guiTree.ts";
import { rotationMatrix } from "../../../shared/physics.ts";
import type { Part } from "../../../shared/types.ts";
import { h } from "./dom.ts";
import { GuiTreeView, type TreeViewEvents } from "./guiTreeView.ts";

type V = [number, number, number];
/** najwięcej GUI w świecie naraz (najbliższe gracza) */
const MAX_SHOWN = 16;

export interface WorldGuiHost {
  trees(): { gui: GuiDef; nodes: GuiNode[] }[];
  events(gui: GuiDef): TreeViewEvents;
  part(id: string): Part | undefined;
}

export interface WorldCamera {
  eye: V;
  /** punkt świata na ekranie (null = za kamerą) */
  project(p: V): [number, number] | null;
  /** czy coś (poza klockiem skip) zasłania punkt */
  blocked(to: V, skip: string): boolean;
}

// lokalne osie ściany: normalna, w prawo i w dół (patrząc na ścianę z zewnątrz); przód klocka to -z
const FACES: Record<string, [V, V, V]> = {
  Front: [[0, 0, -1], [1, 0, 0], [0, -1, 0]],
  Back: [[0, 0, 1], [-1, 0, 0], [0, -1, 0]],
  Right: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  Left: [[-1, 0, 0], [0, 0, -1], [0, -1, 0]],
  Top: [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  Bottom: [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
};

/** macierz CSS przekształcająca prostokąt w x h w czworokąt (lewy górny, prawy górny, prawy dolny, lewy dolny) */
export function quadMatrix(w: number, h: number, q: [number, number][]): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const i = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + i * x3;
  const d = y1 - y0 + g * y1, e = y3 - y0 + i * y3;
  return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${i / h},0,0,1,0,${x0},${y0},0,1)`;
}

export class WorldGuiLayer {
  readonly el = h("div", { class: "gui-tree world-gui" });
  private shown = new Map<string, { box: HTMLElement; view: GuiTreeView; key: string }>();

  constructor(parent: HTMLElement, private host: WorldGuiHost) {
    // pod HUD-em gry i pod GUI ekranu
    this.el.style.zIndex = "0";
    const canvas = parent.querySelector(":scope > canvas");
    if (canvas) canvas.after(this.el);
    else parent.append(this.el);
  }

  update(cam: WorldCamera) {
    const list = this.host
      .trees()
      .flatMap((t) => {
        const part = this.host.part(t.gui.world!.part);
        if (!part) return [];
        const dist = Math.hypot(part.x - cam.eye[0], part.y - cam.eye[1], part.z - cam.eye[2]);
        const max = t.gui.world!.maxDistance || (t.gui.world!.type === "billboard" ? 200 : 120);
        return dist <= max ? [{ ...t, part, dist }] : [];
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, MAX_SHOWN);
    const used = new Set<string>();
    for (const { gui, nodes, part, dist } of list) {
      const place = gui.world!.type === "billboard" ? this.billboard(gui, part, cam) : this.surface(gui, part, cam);
      if (!place) continue;
      used.add(gui.id);
      let s = this.shown.get(gui.id);
      if (!s) {
        const box = h("div", { style: "position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none" });
        this.el.append(box);
        this.shown.set(gui.id, (s = { box, view: new GuiTreeView(box, this.host.events(gui)), key: "" }));
      }
      s.box.style.width = place.w + "px";
      s.box.style.height = place.h + "px";
      s.box.style.transform = place.transform;
      s.box.style.zIndex = String(Math.max(0, 100000 - Math.round(dist * 10)));
      const key = `${Math.round(place.w)}x${Math.round(place.h)}|` + JSON.stringify(nodes.map((n) => n.props));
      if (key !== s.key) {
        s.key = key;
        s.view.render(nodes, place.w, place.h, place.k);
      }
    }
    for (const [id, s] of this.shown)
      if (!used.has(id)) {
        s.box.remove();
        this.shown.delete(id);
      }
  }

  private billboard(gui: GuiDef, part: Part, cam: WorldCamera) {
    const w = gui.world!;
    const centre: V = [part.x, part.y + (w.up ?? 0), part.z];
    if (!w.alwaysOnTop && cam.blocked(centre, part.id)) return null;
    const at = cam.project(centre);
    const above = cam.project([centre[0], centre[1] + 1, centre[2]]);
    if (!at || !above) return null;
    const stud = Math.hypot(above[0] - at[0], above[1] - at[1]);
    const size = w.size ?? { sw: 4, ow: 0, sh: 1, oh: 0 };
    // rozmiar liczony co 4 px, żeby nie układać od nowa przy każdym drgnięciu kamery
    const width = Math.round((size.sw * stud + size.ow) / 4) * 4;
    const height = Math.round((size.sh * stud + size.oh) / 4) * 4;
    if (width < 8 || height < 4 || width > 4000) return null;
    return { w: width, h: height, k: 1, transform: `translate(${at[0] - width / 2}px, ${at[1] - height / 2}px)` };
  }

  private surface(gui: GuiDef, part: Part, cam: WorldCamera) {
    const w = gui.world!;
    const m = rotationMatrix(part.rx ?? 0, part.ry, part.rz ?? 0);
    const turn = (v: V): V => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
    const [n, r, d] = FACES[w.face ?? "Front"];
    const half: V = [part.sx / 2, part.sy / 2, part.sz / 2];
    const length = (a: V) => Math.abs(a[0]) * part.sx + Math.abs(a[1]) * part.sy + Math.abs(a[2]) * part.sz;
    const corner = (right: number, down: number): V => {
      const local = [0, 1, 2].map((i) => (n[i] + r[i] * right + d[i] * down) * half[i]) as V;
      const world = turn(local);
      return [part.x + world[0], part.y + world[1], part.z + world[2]];
    };
    const normal = turn(n);
    const centre = corner(0, 0);
    if (normal[0] * (cam.eye[0] - centre[0]) + normal[1] * (cam.eye[1] - centre[1]) + normal[2] * (cam.eye[2] - centre[2]) <= 0) return null;
    if (cam.blocked([centre[0] + normal[0] * 0.2, centre[1] + normal[1] * 0.2, centre[2] + normal[2] * 0.2], part.id)) return null;
    const quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].map((p) => cam.project(p));
    if (quad.some((p) => !p)) return null;
    const ppu = w.ppu ?? 50;
    const width = Math.max(1, Math.min(2000, length(r) * ppu));
    const height = Math.max(1, Math.min(2000, length(d) * ppu));
    return { w: width, h: height, k: 1, transform: quadMatrix(width, height, quad as [number, number][]) };
  }

  dispose() {
    this.el.remove();
  }
}
