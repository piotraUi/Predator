// Rysunki pomocnicze na scenie: ramki (krawędzie prostopadłościanu), siatka na ziemi, tabliczki z nazwami.
import { apply3, lookRot } from "../../apex/math.ts";
import { MAT, type ApexRenderer } from "../../apex/renderer.ts";
import type { Box, Mat3, V3 } from "./vmath.ts";

export type RGB = [number, number, number];

/** 12 krawędzi prostopadłościanu jako cienkie świecące listwy; grubość rośnie z odległością. onTop = na wierzchu całej sceny. */
export function drawBoxEdges(rend: ApexRenderer, b: Box, eye: V3, color: RGB, onTop = false, thick = 1) {
  const t = Math.max(0.03, Math.hypot(b.pos[0] - eye[0], b.pos[1] - eye[1], b.pos[2] - eye[2]) * 0.0016) * thick;
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const su of [-0.5, 0.5])
      for (const sv of [-0.5, 0.5]) {
        const local: V3 = [0, 0, 0];
        local[u] = su * b.size[u];
        local[v] = sv * b.size[v];
        const size: V3 = [t, t, t];
        size[axis] = b.size[axis] + t;
        const p = apply3(b.rot, local);
        const pos: V3 = [b.pos[0] + p[0], b.pos[1] + p[1], b.pos[2] + p[2]];
        if (onTop) rend.drawOverlayBox("box", b.rot, pos, size, color, 1, MAT.neon);
        else rend.drawBox("box", b.rot, pos, size, color, 1, MAT.neon);
      }
  }
}

/** kafel siatki 10 x 10 kratek jako przezroczysta naklejka na ziemi */
export class GridDecal {
  private tex: WebGLTexture | null = null;
  private static FLAT: Mat3 = [1, 0, 0, 0, 0, -1, 0, 1, 0];
  constructor(private rend: ApexRenderer) {}
  draw(at: V3, step: number, dist: number) {
    if (!this.tex) {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const g = c.getContext("2d")!;
      g.fillStyle = "rgba(255,255,255,0.28)";
      for (let i = 0; i <= 10; i++) {
        const v = Math.min(510, Math.round(i * 51.2));
        g.fillRect(v, 0, 2, 512);
        g.fillRect(0, v, 512, 2);
      }
      this.tex = this.rend.makeTexture(c);
    }
    // z daleka siatka robi się rzadsza (10 razy większe kafle), żeby zawsze było ją widać
    let tile = step * 10;
    while (tile * 6 < dist * 0.7 && tile < 100000) tile *= 10;
    const cx = Math.round(at[0] / tile) * tile, cz = Math.round(at[2] / tile) * tile;
    for (let i = -6; i < 6; i++) for (let k = -6; k < 6; k++) this.rend.drawDecal(this.tex, GridDecal.FLAT, [cx + (i + 0.5) * tile, 0.03, cz + (k + 0.5) * tile], tile, tile);
  }
  dispose() {
    if (this.tex) this.rend.deleteTexture(this.tex);
    this.tex = null;
  }
}

/** tabliczki z napisem (nazwy obiektów) - tekstury w pamięci podręcznej */
export class LabelDecals {
  private map = new Map<string, { tex: WebGLTexture; w: number }>();
  constructor(private rend: ApexRenderer) {}
  private labelFor(text: string) {
    let l = this.map.get(text);
    if (l) return l;
    const font = "bold 44px system-ui, sans-serif";
    const c = document.createElement("canvas");
    const probe = c.getContext("2d")!;
    probe.font = font;
    c.width = Math.min(1024, Math.ceil(probe.measureText(text).width) + 48);
    c.height = 72;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(10, 12, 20, 0.72)";
    g.beginPath();
    g.roundRect(2, 2, c.width - 4, c.height - 4, 22);
    g.fill();
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(text, c.width / 2, c.height / 2 + 2);
    l = { tex: this.rend.makeTexture(c), w: c.width };
    this.map.set(text, l);
    if (this.map.size > 300)
      for (const [k, v] of [...this.map].slice(0, 80)) {
        this.rend.deleteTexture(v.tex);
        this.map.delete(k);
      }
    return l;
  }
  draw(text: string, pos: V3, eye: V3) {
    const { tex, w } = this.labelFor(text);
    const k = Math.min(0.028, 14 / w);
    this.rend.drawDecal(tex, lookRot([pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2]]), pos, w * k, 72 * k);
  }
  dispose() {
    for (const v of this.map.values()) this.rend.deleteTexture(v.tex);
    this.map.clear();
  }
}
