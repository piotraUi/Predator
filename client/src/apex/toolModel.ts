// Apex: modele narzędzi i broni z części - gotowe modele (shared/tools.ts modelParts) albo własne części twórcy (ToolDef.parts).
// Układ "w dłoni": uchwyt w (0,0,0), +Y to góra, -Z to przód (kierunek strzału / ostrze).
import type { PartShape, ToolDef, ToolPart } from "../../../shared/types.ts";
import { rotationMatrix } from "../../../shared/physics.ts";
import { toolParts, toolTipPoint } from "../../../shared/tools.ts";
import { apply3, mul3, type V3 } from "./math.ts";
import { MAT, rgb, type Renderer } from "./renderer.ts";

export interface ToolPrim {
  shape: PartShape;
  pos: V3;
  size: V3;
  /** obrót części (3x3 wierszami); brak = prosto */
  rot?: number[];
  color: string;
  material?: number;
  alpha?: number;
  /** część przedmiotu, z której powstała (lewa dłoń, kęsy, części widoczne tylko w ruchu) */
  part?: ToolPart;
}
export interface ToolShape {
  prims: ToolPrim[];
  /** koniec lufy / ostrza - stąd lecą strzały */
  tip: V3;
}

export type ToolLook = Pick<ToolDef, "model" | "color"> & Partial<Pick<ToolDef, "parts" | "tip" | "uses">>;

const MATS = { plastic: MAT.plastic, neon: MAT.neon, metal: MAT.metal, glass: MAT.glass } as const;

/** siatki gry, które zna renderer (registerWorldMeshes): id -> kolory części (Union / model z Blendera) albo null = jeden kolor */
const meshLooks = new Map<string, string[] | null>();
let meshVersion = 0;
/** woła registerWorldMeshes - części narzędzi z `mesh` rysują się tą siatką */
export function noteToolMesh(id: string, colors: string[] | null) {
  meshLooks.set(id, colors);
  meshVersion++;
}

export function toolShape(tool: ToolLook): ToolShape {
  const prims: ToolPrim[] = toolParts(tool).flatMap((p): ToolPrim[] => {
    const base: ToolPrim = {
      shape: p.shape,
      pos: [p.x, p.y, p.z],
      size: [p.sx, p.sy, p.sz],
      ...(p.rx || p.ry || p.rz ? { rot: rotationMatrix(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0) } : {}),
      color: p.color,
      material: MATS[p.material ?? "plastic"] ?? MAT.plastic,
      alpha: 1 - (p.transparency ?? 0),
      part: p,
    };
    // własny model (np. jedzenie z Blendera): kolorowy = po jednej siatce na kolor, jak klocki z Union
    if (!p.mesh || !meshLooks.has(p.mesh)) return [base];
    const colors = meshLooks.get(p.mesh);
    if (!colors) return [{ ...base, shape: ("mesh:" + p.mesh) as PartShape }];
    return colors.map((color, k) => ({ ...base, shape: `mesh:${p.mesh}#${k}` as PartShape, color }));
  });
  return { prims, tip: toolTipPoint(tool) };
}

const cache = new Map<string, ToolShape>();
const partsCache = new WeakMap<object, ToolShape & { ver: number }>();
export function cachedToolShape(tool: ToolLook): ToolShape {
  // własne części: osobno dla każdej wersji narzędzia (edycja w Studio tworzy nowy obiekt) i po wczytaniu nowych siatek
  if (tool.parts?.length) {
    let s = partsCache.get(tool.parts);
    if (!s || (tool.tip && s.tip !== tool.tip) || s.ver !== meshVersion) partsCache.set(tool.parts, (s = { ...toolShape(tool), ver: meshVersion }));
    return s;
  }
  const k = tool.model + tool.color;
  let s = cache.get(k);
  if (!s) cache.set(k, (s = toolShape(tool)));
  return s;
}

/**
 * Jak narysować część przedmiotu w tej klatce (jedzenie: kęsy znikają, zjadana część maleje): null = nie rysuj,
 * inaczej środek i rozmiar w układzie dłoni (brak = jak w modelu)
 */
export type PartView = (part: ToolPart) => { pos?: V3; size?: V3 } | null;

/**
 * Rysuje narzędzie: obrót `rot` (3x3 wierszami), pozycja uchwytu `pos`, skala `s`. Zwraca koniec lufy w świecie.
 * `hand` = tylko części z tej dłoni (postać trzyma talerz w lewej, pałeczki w prawej); brak = cały przedmiot (np. leżący do podniesienia).
 * Części widoczne tylko w trakcie ruchu (kawałek na pałeczkach) bez `view` się nie rysują.
 */
export function drawTool(r: Renderer, shape: ToolShape, rot: number[], pos: V3, s: number, tint?: (c: [number, number, number]) => [number, number, number], hand?: "left" | "right", view?: PartView): V3 {
  for (const p of shape.prims) {
    const part = p.part;
    if (part) {
      if (hand && (part.hand === "left") !== (hand === "left")) continue;
      if (!view && part.during) continue;
    }
    const v = part && view ? view(part) : {};
    if (!v) continue;
    const pp = v.pos ?? p.pos, ps = v.size ?? p.size;
    const lp = apply3(rot, [pp[0] * s, pp[1] * s, pp[2] * s]);
    const pr = p.rot ? mul3(rot, p.rot) : rot;
    let col = rgb(p.color);
    if (tint) col = tint(col);
    r.drawBox(p.shape, pr, [pos[0] + lp[0], pos[1] + lp[1], pos[2] + lp[2]], [ps[0] * s, ps[1] * s, ps[2] * s], col, p.alpha ?? 1, p.material ?? MAT.plastic);
  }
  const t = apply3(rot, [shape.tip[0] * s, shape.tip[1] * s, shape.tip[2] * s]);
  return [pos[0] + t[0], pos[1] + t[1], pos[2] + t[2]];
}
