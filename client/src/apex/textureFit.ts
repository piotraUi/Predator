// Tekstura klocka "całe zdjęcie na ścianie": zamiast kafelkowania w jednostkach świata (zdjęcie ucięte na krawędziach)
// każda ściana klocka dostaje całe zdjęcie, powtórzone tyle razy, ile mieści się kafelków o boku `size` (co najmniej raz).
// Shadery (renderer.ts, gpuRenderer.ts) dostają to jako kod kafelka <= FIT_BASE: bok = FIT_BASE - kod.

/** początek zakresu kodów "całe zdjęcie" (niżej niż kody -1..-4 UV ścian, koszulek i naklejek) */
export const FIT_BASE = -100;

/** kod kafelka dla shadera: całe zdjęcie na ścianie, kafelek o boku `size` jednostek świata */
export function fitTileCode(size: number): number {
  return FIT_BASE - Math.max(0.01, size);
}

/** czy kod kafelka oznacza tryb "całe zdjęcie" */
export function isFitTile(tile: number): boolean {
  return tile < FIT_BASE + 0.5;
}

/** ile razy zdjęcie powtarza się wzdłuż ściany długości `face` (to samo liczy shader) */
export function fitRepeats(face: number, size: number): number {
  return Math.max(1, Math.floor(face / Math.max(0.01, size) + 0.5));
}
