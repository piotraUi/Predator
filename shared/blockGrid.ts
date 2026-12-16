// Teren z małych bloków do niszczenia (gry 2D typu "kopalnia").
// Teren powstaje z ziarna (seed) - serwer i gracz generują dokładnie to samo, więc przez sieć idą tylko zmiany.
// Generator używa wyłącznie dodawania, mnożenia i Math.floor / Math.imul (bez sin / pow), żeby wynik
// był bit w bit taki sam w każdej przeglądarce i w Node.
import type { BlockGrid2D, BlockMat2D } from "./types2d.ts";
import type { Box } from "./world2d.ts";

export const AIR = 0;
/** wytrzymałość trzymamy w dziesiątych częściach (moc 0.5 też coś robi) */
export const HP_UNIT = 10;
export const MAX_GRID_CELLS = 600_000;

/** liczba pseudolosowa 0..1 z trzech liczb całkowitych */
export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x1b873593);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** szum wartości 2D (gładki, 0..1) */
export function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash3(xi, yi, seed), b = hash3(xi + 1, yi, seed);
  const c = hash3(xi, yi + 1, seed), d = hash3(xi + 1, yi + 1, seed);
  const top = a + (b - a) * fx, bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

/** szum 1D (np. falowanie granicy warstw) */
export const noise1 = (x: number, seed: number) => noise2(x, 0.5, seed);

/** Zmienione komórki po uderzeniu: indeks, materiał przed, wytrzymałość po (0 = zniszczona) */
export interface CellChange {
  i: number;
  mat: number;
  hp: number;
}

export interface RayHit {
  c: number;
  r: number;
  /** punkt wejścia promienia w blok (px) */
  x: number;
  y: number;
  dist: number;
}

export class BlockGrid {
  readonly def: BlockGrid2D;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly x: number;
  readonly y: number;
  /** materiał komórki (0 = powietrze) */
  readonly mat: Uint8Array;
  /** wytrzymałość komórki w HP_UNIT */
  readonly hp: Uint16Array;
  /** komórki zniszczone przez graczy (do wysłania nowym graczom) */
  readonly dug: Uint8Array;
  private mats: (BlockMat2D | undefined)[] = [];
  /** wywoływane po każdej zmianie komórki (np. odświeżenie kawałka obrazu) */
  onChange: ((c: number, r: number) => void) | null = null;

  constructor(def: BlockGrid2D) {
    this.def = def;
    this.cols = def.cols;
    this.rows = def.rows;
    this.cell = def.cell;
    this.x = def.x;
    this.y = def.y;
    const n = this.cols * this.rows;
    this.mat = new Uint8Array(n);
    this.hp = new Uint16Array(n);
    this.dug = new Uint8Array(n);
    for (const m of def.mats) this.mats[m.id] = m;
    generateGrid(def, this.mat);
    for (let i = 0; i < n; i++) this.hp[i] = this.fullHp(this.mat[i]);
  }

  matDef(id: number): BlockMat2D | undefined {
    return this.mats[id];
  }

  fullHp(id: number): number {
    if (id === AIR) return 0;
    const m = this.mats[id];
    return m && m.hp > 0 ? Math.min(65000, Math.round(m.hp * HP_UNIT)) : 65535;
  }

  /** niezniszczalny (ramka, płyta pod bazą) */
  unbreakable(id: number) {
    return id !== AIR && !(this.mats[id]?.hp ?? 0);
  }

  index(c: number, r: number) {
    return r * this.cols + c;
  }

  inside(c: number, r: number) {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows;
  }

  /** materiał w komórce (poza terenem = powietrze) */
  at(c: number, r: number) {
    return this.inside(c, r) ? this.mat[r * this.cols + c] : AIR;
  }

  colOf(px: number) {
    return Math.floor((px - this.x) / this.cell);
  }
  rowOf(py: number) {
    return Math.floor((py - this.y) / this.cell);
  }

  /** czy w prostokącie jest jakiś blok */
  solidIn(b: Box): boolean {
    const c0 = Math.max(0, this.colOf(b.x)), c1 = Math.min(this.cols - 1, this.colOf(b.x + b.w - 1e-6));
    const r0 = Math.max(0, this.rowOf(b.y)), r1 = Math.min(this.rows - 1, this.rowOf(b.y + b.h - 1e-6));
    for (let r = r0; r <= r1; r++) {
      const row = r * this.cols;
      for (let c = c0; c <= c1; c++) if (this.mat[row + c] !== AIR) return true;
    }
    return false;
  }

  /** bloki w prostokącie: callback z prostokątem bloku (px) */
  eachSolid(b: Box, fn: (x: number, y: number, c: number, r: number) => void) {
    const c0 = Math.max(0, this.colOf(b.x)), c1 = Math.min(this.cols - 1, this.colOf(b.x + b.w - 1e-6));
    const r0 = Math.max(0, this.rowOf(b.y)), r1 = Math.min(this.rows - 1, this.rowOf(b.y + b.h - 1e-6));
    for (let r = r0; r <= r1; r++) {
      const row = r * this.cols;
      for (let c = c0; c <= c1; c++) if (this.mat[row + c] !== AIR) fn(this.x + c * this.cell, this.y + r * this.cell, c, r);
    }
  }

  /**
   * Promień od (x0, y0) w stronę (dx, dy) (znormalizowany) - pierwszy blok na drodze, najdalej maxDist px.
   * Przechodzi komórka po komórce (DDA), więc nie przeskoczy cienkiej ściany.
   */
  raycast(x0: number, y0: number, dx: number, dy: number, maxDist: number): RayHit | null {
    const s = this.cell;
    let c = this.colOf(x0), r = this.rowOf(y0);
    if (this.at(c, r) !== AIR) return { c, r, x: x0, y: y0, dist: 0 };
    const stepC = dx > 0 ? 1 : -1, stepR = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(s / dx) : Infinity;
    const tdy = dy !== 0 ? Math.abs(s / dy) : Infinity;
    const bx = this.x + (dx > 0 ? (c + 1) * s : c * s);
    const by = this.y + (dy > 0 ? (r + 1) * s : r * s);
    let tmx = dx !== 0 ? (bx - x0) / dx : Infinity;
    let tmy = dy !== 0 ? (by - y0) / dy : Infinity;
    for (let n = 0; n < 4096; n++) {
      let t: number;
      if (tmx < tmy) {
        t = tmx;
        c += stepC;
        tmx += tdx;
      } else {
        t = tmy;
        r += stepR;
        tmy += tdy;
      }
      if (t > maxDist) return null;
      if (this.at(c, r) !== AIR) return { c, r, x: x0 + dx * t, y: y0 + dy * t, dist: t };
    }
    return null;
  }

  /**
   * Uderzenie w koło (np. wiertło, płomień, wybuch): moc w środku pełna, na brzegu połowa.
   * Zwraca zmienione komórki (zniszczone i nadkruszone).
   */
  damageCircle(cx: number, cy: number, radius: number, power: number, out: CellChange[] = []): CellChange[] {
    const s = this.cell;
    const c0 = Math.max(0, this.colOf(cx - radius)), c1 = Math.min(this.cols - 1, this.colOf(cx + radius));
    const r0 = Math.max(0, this.rowOf(cy - radius)), r1 = Math.min(this.rows - 1, this.rowOf(cy + radius));
    const r2 = radius * radius;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * this.cols + c;
        const m = this.mat[i];
        if (m === AIR || this.unbreakable(m)) continue;
        const px = this.x + (c + 0.5) * s - cx, py = this.y + (r + 0.5) * s - cy;
        const d2 = px * px + py * py;
        if (d2 > r2) continue;
        const k = 1 - 0.5 * (d2 / Math.max(1, r2));
        const dmg = Math.max(1, Math.round(power * k * HP_UNIT));
        const hp = this.hp[i] > dmg ? this.hp[i] - dmg : 0;
        this.hp[i] = hp;
        if (hp === 0) {
          this.mat[i] = AIR;
          this.dug[i] = 1;
        }
        out.push({ i, mat: m, hp });
        this.onChange?.(c, r);
      }
    }
    return out;
  }

  /** zmiana z sieci: komórka i jej nowa wytrzymałość (0 = zniszczona) */
  applyChange(i: number, hp: number) {
    if (i < 0 || i >= this.mat.length || this.mat[i] === AIR) return;
    if (hp <= 0) {
      this.mat[i] = AIR;
      this.hp[i] = 0;
      this.dug[i] = 1;
    } else this.hp[i] = Math.min(this.hp[i], hp);
    this.onChange?.(i % this.cols, Math.floor(i / this.cols));
  }

  /** ile zostało wytrzymałości (0..1) - do rysowania pęknięć */
  health(i: number) {
    const full = this.fullHp(this.mat[i]);
    return full ? this.hp[i] / full : 1;
  }

  /**
   * Stan terenu dla nowego gracza: zniszczone komórki jako odcinki [przerwa, długość, przerwa, długość...]
   * (tunele są ciągłe, więc to bardzo krótka lista) + nadkruszone komórki [indeks, wytrzymałość...].
   */
  snapshot(): { runs: number[]; dmg: number[] } {
    const runs: number[] = [];
    const dmg: number[] = [];
    const n = this.dug.length;
    let last = 0;
    let i = 0;
    while (i < n) {
      if (!this.dug[i]) {
        const m = this.mat[i];
        if (m !== AIR && this.hp[i] < this.fullHp(m)) dmg.push(i, this.hp[i]);
        i++;
        continue;
      }
      const start = i;
      while (i < n && this.dug[i]) i++;
      runs.push(start - last, i - start);
      last = i;
    }
    return { runs, dmg };
  }

  applySnapshot(s: { runs?: unknown; dmg?: unknown }) {
    const runs = Array.isArray(s.runs) ? s.runs : [];
    let pos = 0;
    for (let k = 0; k + 1 < runs.length; k += 2) {
      const gap = Number(runs[k]), len = Number(runs[k + 1]);
      if (!Number.isInteger(gap) || !Number.isInteger(len) || gap < 0 || len < 0) break;
      pos += gap;
      for (let j = 0; j < len && pos < this.mat.length; j++, pos++) {
        this.mat[pos] = AIR;
        this.hp[pos] = 0;
        this.dug[pos] = 1;
      }
    }
    const dmg = Array.isArray(s.dmg) ? s.dmg : [];
    for (let k = 0; k + 1 < dmg.length; k += 2) {
      const i = Number(dmg[k]), hp = Number(dmg[k + 1]);
      if (Number.isInteger(i) && i >= 0 && i < this.hp.length && this.mat[i] !== AIR && hp > 0) this.hp[i] = Math.min(this.hp[i], hp);
    }
  }
}

/** głębokość powierzchni w kolumnie (pagórki) */
export function surfaceRow(def: BlockGrid2D, c: number) {
  if (!def.hills) return 0;
  return Math.floor(noise1(c * 0.045, def.seed + 11) * (def.hills + 1));
}

/** Wypełnia tablicę materiałów terenem z ziarna: warstwy, jaskinie, rudy, ramka, płyty */
export function generateGrid(def: BlockGrid2D, out: Uint8Array) {
  const { cols, rows, seed } = def;
  const layers = [...def.layers].sort((a, b) => a.from - b.from);
  const caveTh = 1 - Math.max(0, Math.min(1, def.caves)) * 0.78;
  const tops = new Int32Array(cols);
  for (let c = 0; c < cols; c++) tops[c] = surfaceRow(def, c);
  // falowanie granic warstw (osobno dla każdej warstwy)
  const wobble = layers.map((_, li) => {
    const a = new Int8Array(cols);
    for (let c = 0; c < cols; c++) a[c] = Math.floor((noise1(c * 0.06, seed + 101 + li * 7) - 0.5) * 10);
    return a;
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (r < tops[c]) {
        out[i] = AIR;
        continue;
      }
      let m = layers[0]?.mat ?? 1;
      for (let li = 1; li < layers.length; li++) if (r >= layers[li].from + wobble[li][c]) m = layers[li].mat;
      // jaskinie: dwa poziomy szumu, płytko mniej (żeby powierzchnia trzymała się kupy)
      if (r > tops[c] + 8 && caveTh < 1) {
        const n = noise2(c * 0.05, r * 0.07, seed + 3) * 0.68 + noise2(c * 0.14, r * 0.16, seed + 5) * 0.32;
        const shallow = r < 40 ? (40 - r) * 0.006 : 0;
        if (n > caveTh + shallow) m = AIR;
      }
      if (m !== AIR) {
        for (let k = 0; k < def.ores.length; k++) {
          const o = def.ores[k];
          if (r < o.from || r > o.to) continue;
          // rudy w małych skupiskach: wybrany kwadrat 2x2, w nim część komórek
          if (hash3(c >> 1, r >> 1, seed * 31 + k * 977) < o.chance * 2.2 && hash3(c, r, seed + k * 131) < 0.55) m = o.mat;
        }
      }
      out[i] = m;
    }
  }
  if (def.border) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) if (c < 2 || c >= cols - 2 || r >= rows - 2) out[r * cols + c] = def.border;
  }
  for (const s of def.stamps) {
    for (let r = Math.max(0, s.r); r < Math.min(rows, s.r + s.h); r++)
      for (let c = Math.max(0, s.c); c < Math.min(cols, s.c + s.w); c++) out[r * cols + c] = s.mat;
  }
}

// ---------- sprawdzanie danych (pliki / sieć / Studio) ----------

const num = (v: unknown, min: number, max: number, def: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const int = (v: unknown, min: number, max: number, def: number) => Math.round(num(v, min, max, def));
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const rec = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);

export function sanitizeGrid(raw: unknown): BlockGrid2D | undefined {
  const g = rec(raw);
  if (!Array.isArray(g.mats) || !g.mats.length) return undefined;
  const mats: BlockMat2D[] = [];
  const seen = new Set<number>();
  for (const r of list(g.mats, 250)) {
    const m = rec(r);
    const id = int(m.id, 1, 250, 0);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const mat: BlockMat2D = {
      id,
      name: (typeof m.name === "string" ? m.name : "Blok").slice(0, 30) || "Blok",
      color: typeof m.color === "string" && COLOR_RE.test(m.color) ? m.color : "#777777",
      hp: num(m.hp, 0, 6000, 1),
    };
    if (m.value !== undefined && num(m.value, 0, 1e7, 0) > 0) mat.value = num(m.value, 0, 1e7, 0);
    if (m.glow === true) mat.glow = true;
    mats.push(mat);
  }
  if (!mats.length) return undefined;
  const matOk = (v: unknown) => seen.has(int(v, 0, 250, 0));
  let cols = int(g.cols, 8, 2000, 200);
  let rows = int(g.rows, 8, 4000, 300);
  // limit pamięci: najwyżej MAX_GRID_CELLS komórek
  if (cols * rows > MAX_GRID_CELLS) rows = Math.max(8, Math.floor(MAX_GRID_CELLS / cols));
  const out: BlockGrid2D = {
    x: num(g.x, -1e6, 1e6, 0),
    y: num(g.y, -1e6, 1e6, 0),
    cols,
    rows,
    cell: int(g.cell, 2, 64, 8),
    seed: int(g.seed, 0, 2 ** 31 - 1, 1),
    mats,
    layers: list(g.layers, 30)
      .map(rec)
      .filter((l) => matOk(l.mat))
      .map((l) => ({ from: int(l.from, 0, rows, 0), mat: int(l.mat, 1, 250, 1) })),
    ores: list(g.ores, 40)
      .map(rec)
      .filter((o) => matOk(o.mat))
      .map((o) => ({ mat: int(o.mat, 1, 250, 1), from: int(o.from, 0, rows, 0), to: int(o.to, 0, rows, rows), chance: num(o.chance, 0, 0.5, 0.01) })),
    caves: num(g.caves, 0, 1, 0.3),
    hills: int(g.hills, 0, 40, 0),
    border: matOk(g.border) ? int(g.border, 0, 250, 0) : 0,
    stamps: list(g.stamps, 100)
      .map(rec)
      .map((s) => ({ c: int(s.c, -10, cols, 0), r: int(s.r, -10, rows, 0), w: int(s.w, 0, cols, 1), h: int(s.h, 0, rows, 1), mat: int(s.mat, 0, 250, 0) }))
      .filter((s) => s.mat === 0 || seen.has(s.mat)),
  };
  if (!out.layers.length) out.layers = [{ from: 0, mat: mats[0].id }];
  return out;
}

/** Domyślny teren dla nowego poziomu w Studio (ziemia, kamień, głębia z rudami) */
export function defaultGrid(seed = 1): BlockGrid2D {
  return {
    x: 0, y: 0, cols: 160, rows: 240, cell: 8, seed, caves: 0.35, hills: 3, border: 9,
    mats: [
      { id: 1, name: "Ziemia", color: "#7a5230", hp: 1 },
      { id: 2, name: "Kamień", color: "#5f6670", hp: 3 },
      { id: 3, name: "Głębia", color: "#2a4fa8", hp: 6 },
      { id: 4, name: "Węgiel", color: "#2b2b2b", hp: 2, value: 2, glow: true },
      { id: 5, name: "Złoto", color: "#ffd23f", hp: 5, value: 40, glow: true },
      { id: 9, name: "Skała macierzysta", color: "#17171c", hp: 0 },
    ],
    layers: [{ from: 0, mat: 1 }, { from: 40, mat: 2 }, { from: 140, mat: 3 }],
    ores: [{ mat: 4, from: 5, to: 120, chance: 0.03 }, { mat: 5, from: 100, to: 240, chance: 0.015 }],
    stamps: [],
  };
}
