// Rysowanie terenu z bloków (kopalnia): teren dzielony na kawałki 32x32 bloków, każdy rysowany raz
// do własnego płótna i odświeżany tylko wtedy, gdy zmieni się jakiś jego blok. Widoczne kawałki
// trzymamy w pamięci (najdłużej nieużywane są zwalniane), więc nawet ogromna mapa działa płynnie na telefonie.
import { AIR, BlockGrid, hash3, surfaceRow } from "../../../shared/blockGrid.ts";
import type { BlockGrid2D } from "../../../shared/types2d.ts";
import type { Camera2D } from "./render.ts";

const CH = 32;
const MAX_CHUNKS = 70;

interface Chunk {
  canvas: HTMLCanvasElement;
  dirty: boolean;
  used: number;
  /** świecące rudy w tym kawałku (indeksy komórek) */
  glow: number[];
}

type RGB = [number, number, number];
const hex = (c: string): RGB => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const css = (c: RGB, k = 1) => `rgb(${Math.max(0, Math.min(255, Math.round(c[0] * k)))},${Math.max(0, Math.min(255, Math.round(c[1] * k)))},${Math.max(0, Math.min(255, Math.round(c[2] * k)))})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class GridView {
  readonly grid: BlockGrid;
  private chunks = new Map<number, Chunk>();
  private ccols: number;
  private crows: number;
  private frame = 0;
  /** kolory materiałów: 4 odcienie, krawędź, jasny brzeg */
  private shades: string[][] = [];
  private edge: string[] = [];
  private light: string[] = [];
  private oreColor: string[] = [];
  private isOre: boolean[] = [];
  private glowing: boolean[] = [];
  /** tło wykopanych tuneli dla każdego wiersza (ciemny odcień skały z tej głębokości) */
  private caveBg: string[] = [];
  private tops: Int32Array;
  /** podpis definicji - Studio przebudowuje widok po zmianie ustawień terenu */
  readonly key: string;

  constructor(def: BlockGrid2D) {
    this.key = JSON.stringify(def);
    this.grid = new BlockGrid(def);
    this.ccols = Math.ceil(this.grid.cols / CH);
    this.crows = Math.ceil(this.grid.rows / CH);
    this.tops = new Int32Array(this.grid.cols);
    for (let c = 0; c < this.grid.cols; c++) this.tops[c] = surfaceRow(def, c);
    const dark: RGB = [6, 8, 18];
    for (const m of def.mats) {
      const c = hex(m.color);
      const ore = !!m.value;
      this.isOre[m.id] = ore;
      this.glowing[m.id] = !!m.glow;
      this.oreColor[m.id] = css(c);
      this.shades[m.id] = [0.9, 0.96, 1, 1.05].map((k) => css(c, k));
      this.edge[m.id] = css(mix(c, dark, 0.35));
      this.light[m.id] = css(mix(c, [255, 255, 255], 0.12));
    }
    const layers = [...def.layers].sort((a, b) => a.from - b.from);
    for (let r = 0; r < this.grid.rows; r++) {
      let mat = layers[0]?.mat ?? 1;
      for (const l of layers) if (r >= l.from) mat = l.mat;
      const base = def.mats.find((m) => m.id === mat)?.color ?? "#333333";
      this.caveBg[r] = css(mix(hex(base), dark, 0.86));
    }
    this.grid.onChange = (c, r) => this.touch(c, r);
  }

  /** komórka się zmieniła: kawałek (i sąsiedni, jeśli to brzeg) do odświeżenia */
  private touch(c: number, r: number) {
    const cx = Math.floor(c / CH), cy = Math.floor(r / CH);
    this.markDirty(cx, cy);
    if (c % CH === 0) this.markDirty(cx - 1, cy);
    if (c % CH === CH - 1) this.markDirty(cx + 1, cy);
    if (r % CH === 0) this.markDirty(cx, cy - 1);
    if (r % CH === CH - 1) this.markDirty(cx, cy + 1);
  }

  private markDirty(cx: number, cy: number) {
    const ch = this.chunks.get(cy * this.ccols + cx);
    if (ch) ch.dirty = true;
  }

  /** po wczytaniu stanu z serwera - wszystko od nowa */
  invalidateAll() {
    for (const ch of this.chunks.values()) ch.dirty = true;
  }

  private chunk(cx: number, cy: number): Chunk {
    const k = cy * this.ccols + cx;
    let ch = this.chunks.get(k);
    if (!ch) {
      if (this.chunks.size >= MAX_CHUNKS) {
        // zwalniamy najdawniej używany kawałek (płótno idzie do ponownego użycia)
        let oldK = -1, old = Infinity;
        for (const [kk, c] of this.chunks) if (c.used < old) (old = c.used), (oldK = kk);
        const reuse = this.chunks.get(oldK)!;
        this.chunks.delete(oldK);
        ch = { canvas: reuse.canvas, dirty: true, used: 0, glow: [] };
      } else {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = CH * this.grid.cell;
        ch = { canvas, dirty: true, used: 0, glow: [] };
      }
      this.chunks.set(k, ch);
    }
    ch.used = this.frame;
    if (ch.dirty) this.paint(ch, cx, cy);
    return ch;
  }

  private paint(ch: Chunk, cx: number, cy: number) {
    ch.dirty = false;
    ch.glow = [];
    const g = this.grid;
    const s = g.cell;
    const ctx = ch.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, ch.canvas.width, ch.canvas.height);
    const c0 = cx * CH, r0 = cy * CH;
    const gem = Math.max(2, Math.round(s * 0.5));
    for (let rr = 0; rr < CH; rr++) {
      const r = r0 + rr;
      if (r >= g.rows) break;
      for (let cc = 0; cc < CH; cc++) {
        const c = c0 + cc;
        if (c >= g.cols) break;
        const i = r * g.cols + c;
        const m = g.mat[i];
        const x = cc * s, y = rr * s;
        if (m === AIR) {
          // powietrze nad powierzchnią = niebo (przezroczyste), pod ziemią = ciemna jaskinia
          if (r >= this.tops[c] || g.dug[i]) {
            ctx.fillStyle = this.caveBg[r];
            ctx.fillRect(x, y, s, s);
          }
          continue;
        }
        const h = hash3(c, r, 77);
        const ore = this.isOre[m];
        // skała: blok z ciemniejszym brzegiem i jaśniejszą górną krawędzią (siatka małych kwadratów)
        const rock = ore ? this.rockFor(r) : m;
        const shades = this.shades[rock] ?? this.shades[m];
        ctx.fillStyle = this.edge[rock] ?? "#222";
        ctx.fillRect(x, y, s, s);
        ctx.fillStyle = shades[Math.floor(h * 4)];
        ctx.fillRect(x, y, s - 1, s - 1);
        ctx.fillStyle = this.light[rock] ?? "#444";
        ctx.fillRect(x, y, s - 1, 1);
        if (ore) {
          // ruda: kamyk w środku bloku
          const o = Math.floor((s - gem) / 2);
          ctx.fillStyle = this.oreColor[m];
          ctx.fillRect(x + o, y + o, gem, gem);
          ctx.fillStyle = "rgba(255,255,255,.55)";
          ctx.fillRect(x + o, y + o, 1, 1);
          if (this.glowing[m]) ch.glow.push(i);
        }
        const hp = g.health(i);
        if (hp < 1) {
          // nadkruszony: ciemniejszy i z pęknięciem
          ctx.fillStyle = `rgba(0,0,0,${(1 - hp) * 0.45})`;
          ctx.fillRect(x, y, s, s);
          ctx.fillStyle = "rgba(0,0,0,.6)";
          ctx.fillRect(x + 2, y + 1, 1, s - 3);
          if (hp < 0.5) ctx.fillRect(x + 2, y + Math.floor(s / 2), s - 4, 1);
        }
      }
    }
  }

  /** skała, w której siedzi ruda (warstwa z tej głębokości) */
  private rockCache: number[] = [];
  private rockFor(r: number) {
    let v = this.rockCache[r];
    if (v !== undefined) return v;
    const layers = [...this.grid.def.layers].sort((a, b) => a.from - b.from);
    v = layers[0]?.mat ?? 1;
    for (const l of layers) if (r >= l.from) v = l.mat;
    this.rockCache[r] = v;
    return v;
  }

  private visible(W: number, H: number, cam: Camera2D) {
    const g = this.grid;
    const span = CH * g.cell;
    const vw = W / cam.scale, vh = H / cam.scale;
    const x0 = cam.x - vw / 2 - g.x, y0 = cam.y - vh / 2 - g.y;
    return {
      cx0: Math.max(0, Math.floor(x0 / span)),
      cx1: Math.min(this.ccols - 1, Math.floor((x0 + vw) / span)),
      cy0: Math.max(0, Math.floor(y0 / span)),
      cy1: Math.min(this.crows - 1, Math.floor((y0 + vh) / span)),
      span,
    };
  }

  draw(ctx: CanvasRenderingContext2D, W: number, H: number, cam: Camera2D) {
    this.frame++;
    const g = this.grid;
    const v = this.visible(W, H, cam);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    for (let cy = v.cy0; cy <= v.cy1; cy++) {
      for (let cx = v.cx0; cx <= v.cx1; cx++) {
        const ch = this.chunk(cx, cy);
        const wx = g.x + cx * v.span, wy = g.y + cy * v.span;
        // zaokrąglone krawędzie - bez szpar między kawałkami
        const sx0 = Math.round((wx - cam.x) * cam.scale + W / 2), sy0 = Math.round((wy - cam.y) * cam.scale + H / 2);
        const sx1 = Math.round((wx + v.span - cam.x) * cam.scale + W / 2), sy1 = Math.round((wy + v.span - cam.y) * cam.scale + H / 2);
        ctx.drawImage(ch.canvas, sx0, sy0, sx1 - sx0, sy1 - sy0);
      }
    }
    ctx.imageSmoothingEnabled = prev;
  }

  /** świecące rudy - rysowane po ciemności, więc błyszczą jak gwiazdki także daleko od lampy */
  drawGlow(ctx: CanvasRenderingContext2D, W: number, H: number, cam: Camera2D, t: number) {
    const g = this.grid;
    const v = this.visible(W, H, cam);
    const s = g.cell * cam.scale;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let cy = v.cy0; cy <= v.cy1; cy++) {
      for (let cx = v.cx0; cx <= v.cx1; cx++) {
        const ch = this.chunks.get(cy * this.ccols + cx);
        if (!ch) continue;
        for (const i of ch.glow) {
          const m = g.mat[i];
          if (m === AIR) continue;
          const c = i % g.cols, r = (i - c) / g.cols;
          const x = (g.x + c * g.cell - cam.x) * cam.scale + W / 2;
          const y = (g.y + r * g.cell - cam.y) * cam.scale + H / 2;
          const tw = 0.35 + 0.3 * Math.sin(t * 2.2 + c * 1.7 + r * 0.9);
          ctx.globalAlpha = tw;
          ctx.fillStyle = this.oreColor[m];
          const k = s * 0.5;
          ctx.fillRect(Math.round(x + (s - k) / 2), Math.round(y + (s - k) / 2), Math.ceil(k), Math.ceil(k));
          // błysk co jakiś czas
          if (tw > 0.62) {
            ctx.globalAlpha = (tw - 0.62) * 3;
            ctx.fillRect(Math.round(x + s / 2 - 0.5), Math.round(y - s * 0.3), 1, Math.ceil(s * 1.6));
            ctx.fillRect(Math.round(x - s * 0.3), Math.round(y + s / 2 - 0.5), Math.ceil(s * 1.6), 1);
          }
        }
      }
    }
    ctx.restore();
  }
}
