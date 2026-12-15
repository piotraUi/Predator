// Znikanie postaci od stóp do głowy (np. konto usunięte z gry): pozioma linia cięcia idzie w górę, klocki pod nią
// nie są rysowane, a klocek przecięty linią zostaje skrócony do części nad nią. Na krawędzi cięcia można narysować
// cienki świecący plaster (wygląda jak "skanowanie" znikającej postaci).
// Obroty to macierze 3x3 zapisane wierszami (jak w math.ts: apply3(rot, v)[1] = rot[3]*x + rot[4]*y + rot[5]*z).

export type V3 = [number, number, number];

export interface Dissolve {
  /** postęp 0 (cała postać) .. 1 (nic nie zostało) */
  k: number;
  /** kolor świecącej krawędzi "#rrggbb" (brak = bez krawędzi) */
  edge?: string;
}

/** wysokość linii cięcia: od `footY` (k = 0) do `topY` (k = 1) */
export function dissolveLine(footY: number, topY: number, k: number): number {
  const c = Math.max(0, Math.min(1, k));
  return footY + (topY - footY) * c;
}

export interface Clipped {
  pos: V3;
  size: V3;
  /** czy klocek został przecięty (wtedy `edge` = plaster na krawędzi cięcia) */
  cut: boolean;
  edge: { pos: V3; size: V3 } | null;
}

/**
 * część klocka (obrót `rot`, środek `pos`, wymiary `size`) nad linią `cutY`; null = cały klocek jest pod linią.
 * Klocek przycina się wzdłuż własnej osi najbardziej zbliżonej do pionu (ręce, nogi, tułów stoją pionowo także
 * przy lekkim pochyleniu). Klocek leżący płasko (żadna oś nie jest wyraźnie pionowa) znika w całości, gdy jego
 * środek zejdzie pod linię. `edgeThick` = grubość plastra krawędzi.
 */
export function clipAbove(rot: number[], pos: V3, size: V3, cutY: number, edgeThick = 0.12): Clipped | null {
  const ay = [Math.abs(rot[3]), Math.abs(rot[4]), Math.abs(rot[5])];
  const hy = (ay[0] * size[0] + ay[1] * size[1] + ay[2] * size[2]) / 2;
  const top = pos[1] + hy, bottom = pos[1] - hy;
  if (top <= cutY) return null;
  if (bottom >= cutY) return { pos, size, cut: false, edge: null };
  let a = 0;
  for (let i = 1; i < 3; i++) if (ay[i] * size[i] > ay[a] * size[a]) a = i;
  if (ay[a] < 0.3) return pos[1] >= cutY ? { pos, size, cut: false, edge: null } : null;
  const frac = (top - cutY) / (top - bottom);
  const ns: V3 = [size[0], size[1], size[2]];
  ns[a] = size[a] * frac;
  // przesunięcie środka wzdłuż osi `a` w stronę "góry" (znak składowej pionowej tej osi)
  const shift = (Math.sign(rot[3 + a]) * (size[a] - ns[a])) / 2;
  const axis: V3 = [rot[a], rot[3 + a], rot[6 + a]];
  const np: V3 = [pos[0] + axis[0] * shift, pos[1] + axis[1] * shift, pos[2] + axis[2] * shift];
  // plaster krawędzi: dolny koniec przyciętego klocka, nieco szerszy, żeby było go widać dookoła
  const es: V3 = [size[0] * 1.08, size[1] * 1.08, size[2] * 1.08];
  es[a] = Math.min(edgeThick, ns[a]);
  const back = (Math.sign(rot[3 + a]) * (ns[a] - es[a])) / 2;
  const ep: V3 = [np[0] - axis[0] * back, np[1] - axis[1] * back, np[2] - axis[2] * back];
  return { pos: np, size: ns, cut: true, edge: { pos: ep, size: es } };
}
