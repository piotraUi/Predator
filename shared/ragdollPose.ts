// Poza ragdolla przesyłana z serwera do klientów (bez silnika fizyki).
export const RAG_PIECES = ["torso", "head", "la", "ra", "ll", "rl"] as const;
export type Piece = (typeof RAG_PIECES)[number];
export interface RagPiece {
  p: [number, number, number];
  /** obrót 3x3 (wiersze) */
  R: number[];
}

/** kwaternion -> macierz obrotu (wiersze) */
export function matrix({ x, y, z, w }: { x: number; y: number; z: number; w: number }): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** przesuwa pozę `from` o część `k` drogi w stronę `to` (płynnie między wiadomościami z serwera) */
export function blendPose(from: number[], to: number[], k: number) {
  for (let i = 0; i < to.length; i += 7) {
    for (let j = 0; j < 3; j++) from[i + j] += (to[i + j] - from[i + j]) * k;
    // q i -q to ten sam obrót - idziemy krótszą drogą
    const sign = from[i + 3] * to[i + 3] + from[i + 4] * to[i + 4] + from[i + 5] * to[i + 5] + from[i + 6] * to[i + 6] < 0 ? -1 : 1;
    for (let j = 3; j < 7; j++) from[i + j] += (sign * to[i + j] - from[i + j]) * k;
    const len = Math.hypot(from[i + 3], from[i + 4], from[i + 5], from[i + 6]) || 1;
    for (let j = 3; j < 7; j++) from[i + j] /= len;
  }
}

export function posePieces(pose: number[]): Record<Piece, RagPiece> {
  const out = {} as Record<Piece, RagPiece>;
  RAG_PIECES.forEach((name, i) => {
    const [x, y, z, qx, qy, qz, qw] = pose.slice(i * 7, i * 7 + 7);
    out[name] = { p: [x, y, z], R: matrix({ x: qx, y: qy, z: qz, w: qw }) };
  });
  return out;
}
