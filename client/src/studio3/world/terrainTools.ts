// Narzędzia terenu: pędzel (podnieś, obniż, wygładź, wyrównaj, maluj, woda, szum) i generatory na obiekcie Terrain w drzewie.
// Czysta logika bez DOM - widok 3D (pakiet 2) woła `service("terrain").stroke(x, z)` przy aktywnym narzędziu "terrain".
import type { Instance, InstanceTree } from "../../../../shared/inst/index.ts";
import { TERRAIN_LIMITS, TERRAIN_MATERIALS, TerrainGrid } from "../../../../shared/terrain.ts";
import { generateTerrain, TERRAIN_STYLES, type TerrainStyle } from "../../../../shared/terrainGen.ts";

export type BrushTool = "raise" | "lower" | "smooth" | "flatten" | "paint" | "water" | "dewater" | "noise";
export const BRUSH_TOOLS: { id: BrushTool; label: string; hint: string }[] = [
  { id: "raise", label: "Podnieś", hint: "Wypycha teren w górę" },
  { id: "lower", label: "Obniż", hint: "Kopie dół" },
  { id: "smooth", label: "Wygładź", hint: "Zaokrągla ostre krawędzie" },
  { id: "flatten", label: "Wyrównaj", hint: "Ustawia wysokość pierwszego dotkniętego punktu (albo wpisaną)" },
  { id: "paint", label: "Maluj", hint: "Zmienia materiał (trawa, piasek, skała...)" },
  { id: "water", label: "Woda", hint: "Dodaje wodę do zadanego poziomu" },
  { id: "dewater", label: "Osusz", hint: "Usuwa wodę" },
  { id: "noise", label: "Nierówności", hint: "Dodaje drobne wzgórki" },
];

export interface BrushOptions {
  tool: BrushTool;
  /** promień w jednostkach świata */
  radius: number;
  shape: "circle" | "square";
  /** 0-1 */
  strength: number;
  /** indeks TERRAIN_MATERIALS (maluj) */
  material: number;
  /** wyrównanie: docelowa wysokość (brak = wysokość w punkcie początkowym pociągnięcia) */
  height?: number;
  /** woda: poziom */
  waterLevel: number;
}
export const defaultBrush = (): BrushOptions => ({ tool: "raise", radius: 16, shape: "circle", strength: 0.5, material: 0, waterLevel: 2 });

/** siła pędzla w punkcie: 1 w środku, miękki spadek ku brzegowi (0 poza pędzlem) */
export function falloff(dx: number, dz: number, radius: number, shape: BrushOptions["shape"]): number {
  const d = shape === "circle" ? Math.hypot(dx, dz) : Math.max(Math.abs(dx), Math.abs(dz));
  if (d >= radius) return 0;
  const t = d / radius;
  return 0.5 + 0.5 * Math.cos(t * Math.PI);
}

/** deterministyczny szum do pędzla "Nierówności" */
const hash = (x: number, z: number) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** jedno przyłożenie pędzla; `state.flat` pamięta wysokość wyrównania w czasie pociągnięcia. Zwraca, czy coś się zmieniło. */
export function applyBrush(g: TerrainGrid, b: BrushOptions, x: number, z: number, dt = 1, state: { flat?: number } = {}): boolean {
  const L = TERRAIN_LIMITS;
  const r = Math.max(1, b.radius);
  const i0 = Math.max(0, Math.floor((x - r - g.x0) / g.cell)), i1 = Math.min(g.n, Math.ceil((x + r - g.x0) / g.cell));
  const j0 = Math.max(0, Math.floor((z - r - g.z0) / g.cell)), j1 = Math.min(g.n, Math.ceil((z + r - g.z0) / g.cell));
  if (i0 > i1 || j0 > j1) return false;
  const k = Math.max(0, Math.min(1, b.strength)) * dt;
  let changed = false;
  const n1 = g.n + 1;
  const clamp = (h: number) => Math.max(-L.maxHeight, Math.min(L.maxHeight, h));

  if (b.tool === "paint" || b.tool === "water" || b.tool === "dewater") {
    const mat = Math.max(0, Math.min(TERRAIN_MATERIALS.length - 1, Math.round(b.material)));
    for (let j = Math.max(0, j0 - 1); j <= Math.min(g.n - 1, j1); j++)
      for (let i = Math.max(0, i0 - 1); i <= Math.min(g.n - 1, i1); i++) {
        const cx = g.x0 + (i + 0.5) * g.cell, cz = g.z0 + (j + 0.5) * g.cell;
        if (falloff(cx - x, cz - z, r, b.shape) <= 0) continue;
        const idx = j * g.n + i;
        if (b.tool === "paint") {
          if (g.m[idx] !== mat) { g.m[idx] = mat; changed = true; }
        } else if (b.tool === "water") {
          if (g.w[idx] !== b.waterLevel) { g.w[idx] = b.waterLevel; changed = true; }
        } else if (!Number.isNaN(g.w[idx])) { g.w[idx] = NaN; changed = true; }
      }
    return changed;
  }

  if (b.tool === "flatten" && state.flat === undefined) state.flat = b.height ?? (g.inside(x, z) ? g.heightAt(x, z) : 0);
  const target = b.height ?? state.flat ?? 0;
  const copy = b.tool === "smooth" ? g.h.slice() : null;
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const f = falloff(g.x0 + i * g.cell - x, g.z0 + j * g.cell - z, r, b.shape);
      if (f <= 0) continue;
      const idx = j * n1 + i;
      const h = g.h[idx];
      let nh = h;
      switch (b.tool) {
        case "raise": nh = h + f * k * 2; break;
        case "lower": nh = h - f * k * 2; break;
        case "flatten": nh = h + (target - h) * Math.min(1, f * k * 2); break;
        case "smooth": {
          const c = copy!;
          let sum = 0, cnt = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii > g.n || jj > g.n) continue;
            sum += c[jj * n1 + ii];
            cnt++;
          }
          nh = h + (sum / cnt - h) * Math.min(1, f * k * 1.5);
          break;
        }
        case "noise": nh = h + (hash(i, j) - 0.5) * f * k * 4; break;
      }
      nh = clamp(Math.round(nh * 10) / 10);
      if (nh !== h) { g.h[idx] = nh; changed = true; }
    }
  return changed;
}

// ---------- obiekt Terrain w drzewie ----------

export const terrainOf = (tree: InstanceTree): Instance | undefined => tree.findFirstChildWhichIsA(tree.service("Workspace"), "Terrain");

/** siatka z obiektu Terrain (null = brak terenu / uszkodzony) */
export function readGrid(t: Instance | undefined): TerrainGrid | null {
  if (!t || t.num("N") <= 0) return null;
  return TerrainGrid.decode({ n: t.num("N"), cell: t.num("Cell", 4), x: t.num("X"), z: t.num("Z"), h: t.str("Heights"), m: t.str("Materials"), ...(t.str("Water") ? { w: t.str("Water") } : {}) });
}

/** zapisuje siatkę do obiektu (jedna zmiana w drzewie; w pociągnięciu zbiera je tree.begin/end) */
export function writeGrid(tree: InstanceTree, t: Instance, g: TerrainGrid, label = "Teren") {
  const e = g.encode();
  tree.setProps(t, { N: e.n, Cell: e.cell, X: e.x, Z: e.z, Heights: e.h, Materials: e.m, Water: e.w ?? "" }, label);
}

/** tworzy teren albo podmienia istniejący (generator); jedna operacja do cofnięcia */
export function generateInto(tree: InstanceTree, o: { style: TerrainStyle; n: number; cell: number; height: number; seed: number; water?: number }): Instance {
  let out!: Instance;
  tree.batch("Generuj teren", () => {
    const terr = generateTerrain({ style: o.style, n: o.n, cell: o.cell, height: o.height, seed: o.seed, ...(o.water !== undefined ? { water: o.water } : {}) });
    const inst = terrainOf(tree) ?? tree.create("Terrain", tree.service("Workspace"));
    tree.setProps(inst, { N: terr.n, Cell: terr.cell, X: terr.x, Z: terr.z, Heights: terr.h, Materials: terr.m, Water: terr.w ?? "" });
    out = inst;
  });
  return out;
}

/** płaski teren (trawa) wokół punktu */
export function createFlat(tree: InstanceTree, n = 64, cell = 4): Instance {
  return generateInto(tree, { style: "flat", n, cell, height: 1, seed: 1 });
}

export function removeTerrain(tree: InstanceTree) {
  const t = terrainOf(tree);
  if (t) tree.destroy(t);
}

export { TERRAIN_STYLES, TERRAIN_MATERIALS, TERRAIN_LIMITS };
export type { TerrainStyle };

/** pociągnięcie pędzlem: jedna operacja cofania od `start` do `finish` */
export class TerrainStroke {
  private grid: TerrainGrid | null;
  private flat: { flat?: number } = {};
  private open = false;
  private last = 0;
  constructor(private tree: InstanceTree, private inst: Instance, private brush: () => BrushOptions) {
    this.grid = readGrid(inst);
  }
  get active() { return this.open; }
  start() {
    if (this.open || !this.grid) return;
    this.tree.begin("Pędzel terenu");
    this.open = true;
    this.flat = {};
    this.last = Date.now();
  }
  /** przyłóż pędzel w punkcie świata; zwraca false, gdy nic się nie zmieniło */
  at(x: number, z: number): boolean {
    if (!this.grid) return false;
    const now = Date.now();
    const dt = Math.min(0.25, Math.max(0.02, (now - this.last) / 1000)) * 4;
    this.last = now;
    const changed = applyBrush(this.grid, this.brush(), x, z, dt, this.flat);
    if (changed) writeGrid(this.tree, this.inst, this.grid, "Pędzel terenu");
    return changed;
  }
  finish() {
    if (!this.open) return;
    this.open = false;
    this.tree.end();
  }
}
