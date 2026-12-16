// Tekstury segmentów kończyn (ramię / przedramię, udo / goleń) z tekstury całej kończyny - w tym samym układzie płótna,
// więc shader Apexa (tryby -3 i -5) i UV Babylona działają bez zmian. Boki segmentu to jego część boku całej kończyny
// (górna albo dolna), wierzch / spód na końcach kończyny zostają, a ściany w łokciu / kolanie dostają pasek z miejsca cięcia.
// Dzięki temu ubrania (także szablony 585x559) wyglądają tak samo jak na prostej kończynie, a po zgięciu wzór się nie rwie.
import { ATLAS_CELL, ATLAS_GUTTER, ATLAS_H, ATLAS_W } from "../../../shared/ugcCloth.ts";

export type LimbLayout = "sleeve" | "atlas";
export type Seg = "upper" | "lower";
type Rect = [number, number, number, number];

/** wymiary płótna rękawa / nogawki (clothes.ts clothCanvas): bok 0-128, spód 128-192, wierzch 192-256 */
const SLEEVE_W = 64;
const SIDE_H = 128;

/**
 * Lista kopiowań [źródło, cel] (prostokąty w pikselach) dla segmentu. `frac` = gdzie jest łokieć (ułamek długości od góry).
 * Czysta funkcja - sprawdzana w testach bez przeglądarki.
 */
export function limbSplitRects(layout: LimbLayout, seg: Seg, frac = 0.5): [Rect, Rect][] {
  const out: [Rect, Rect][] = [];
  if (layout === "sleeve") {
    const cut = Math.max(1, Math.min(SIDE_H - 1, Math.round(SIDE_H * frac)));
    const strip: Rect = [0, seg === "upper" ? cut - 1 : cut, SLEEVE_W, 1];
    out.push([seg === "upper" ? [0, 0, SLEEVE_W, cut] : [0, cut, SLEEVE_W, SIDE_H - cut], [0, 0, SLEEVE_W, SIDE_H]]);
    // spód (128-192) i wierzch (192-256): na końcu kończyny oryginał, w zgięciu pasek z miejsca cięcia
    out.push([seg === "lower" ? [0, 128, SLEEVE_W, 64] : strip, [0, 128, SLEEVE_W, 64]]);
    out.push([seg === "upper" ? [0, 192, SLEEVE_W, 64] : strip, [0, 192, SLEEVE_W, 64]]);
    return out;
  }
  // atlas 3x2 (shared/ugcCloth.ts): kratki 0 lewy bok, 1 prawy bok, 2 wierzch, 3 spód, 4 tył, 5 przód
  const inner = ATLAS_CELL - 2 * ATLAS_GUTTER;
  const cell = (i: number): Rect => [(i % 3) * ATLAS_CELL + ATLAS_GUTTER, Math.floor(i / 3) * ATLAS_CELL + ATLAS_GUTTER, inner, inner];
  const cut = Math.max(1, Math.min(inner - 1, Math.round(inner * frac)));
  for (const i of [0, 1, 4, 5]) {
    const [x, y] = cell(i);
    const src: Rect = seg === "upper" ? [x, y, inner, cut] : [x, y + cut, inner, inner - cut];
    // najpierw rozciągnięte na margines (mipmapy nie biorą sąsiednich kratek), potem dokładnie
    out.push([src, [x - ATLAS_GUTTER, y - ATLAS_GUTTER, ATLAS_CELL, ATLAS_CELL]]);
    out.push([src, cell(i)]);
  }
  const [fx, fy] = cell(5);
  const strip: Rect = [fx, fy + (seg === "upper" ? cut - 1 : cut), inner, 1];
  const keep = (i: number): Rect => [(i % 3) * ATLAS_CELL, Math.floor(i / 3) * ATLAS_CELL, ATLAS_CELL, ATLAS_CELL];
  // wierzch (2) zostaje na górnym segmencie, spód (3) na dolnym; ściany w zgięciu - pasek z przodu w miejscu cięcia
  out.push([seg === "upper" ? keep(2) : strip, keep(2)]);
  out.push([seg === "lower" ? keep(3) : strip, keep(3)]);
  return out;
}

/** płótno segmentu z płótna całej kończyny */
export function splitLimbCanvas(src: HTMLCanvasElement, layout: LimbLayout, seg: Seg, frac = 0.5): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = layout === "sleeve" ? SLEEVE_W : ATLAS_W;
  cv.height = layout === "sleeve" ? 256 : ATLAS_H;
  const ctx = cv.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  for (const [[sx, sy, sw, sh], [dx, dy, dw, dh]] of limbSplitRects(layout, seg, frac)) ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  return cv;
}

/** kolor boku kończyny w miejscu zgięcia (przegub w łokciu / kolanie) */
export function limbMidColor(src: HTMLCanvasElement, layout: LimbLayout, frac = 0.5): [number, number, number] | null {
  try {
    const ctx = src.getContext("2d", { willReadFrequently: false });
    if (!ctx) return null;
    const inner = ATLAS_CELL - 2 * ATLAS_GUTTER;
    const [x, y] = layout === "sleeve" ? [SLEEVE_W / 2, Math.round(SIDE_H * frac)] : [2 * ATLAS_CELL + ATLAS_GUTTER + inner / 2, ATLAS_CELL + ATLAS_GUTTER + Math.round(inner * frac)];
    const d = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  } catch {
    return null;
  }
}
