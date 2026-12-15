// Kontur postaci ("odwrócona otoczka"): każdy klocek ciała rysuje się drugi raz, powiększony o grubość linii,
// świecącym kolorem i tylko tylnymi ścianami - z przodu zostaje jasna obwódka dookoła sylwetki. Przydaje się, gdy
// postać musi być dobrze widoczna na ciemnym albo ruchliwym tle (bohater w przerywniku, zaznaczony gracz).

export interface Outline {
  /** kolor linii "#rrggbb" */
  color: string;
  /** grubość linii w jednostkach świata (przy skali postaci 1) */
  width: number;
}

export interface OutlinePart {
  shape: string;
  rot: number[];
  pos: [number, number, number];
  size: [number, number, number];
}

/** wymiary otoczki: klocek powiększony o `width` z każdej strony (ujemna grubość = brak powiększenia) */
export function hullSize(size: [number, number, number], width: number): [number, number, number] {
  const w = Math.max(0, width) * 2;
  return [size[0] + w, size[1] + w, size[2] + w];
}

/** rysuje otoczki wszystkich klocków przez `draw` (dla renderera bez konturów `draw` jest puste i nic się nie dzieje) */
export function drawOutline(
  draw: ((shape: string, rot: number[], pos: [number, number, number], size: [number, number, number], color: string) => void) | undefined,
  parts: OutlinePart[],
  outline: Outline | null,
  scale = 1,
) {
  if (!draw || !outline || outline.width <= 0) return;
  for (const p of parts) draw(p.shape, p.rot, p.pos, hullSize(p.size, outline.width * scale), outline.color);
}
