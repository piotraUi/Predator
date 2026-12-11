// Szukanie drogi dla PathfindingService: A* po siatce, z promieniami w dół (podłoga) i w bok (ściany).
import { raycastParts, type CollisionWorld } from "../physics.ts";

export type Point = [number, number, number];

const STEP = 2;
const MAX_NODES = 3000;
/** o tyle w górę da się wskoczyć */
const JUMP = 5;

export function findPath(world: CollisionWorld, from: Point, to: Point): Point[] | null {
  /** wysokość podłogi pod punktem (od wysokości y) */
  const floor = (x: number, y: number, z: number) => {
    const hit = raycastParts(world, x, y + JUMP, z, 0, -1, 0, 60);
    return hit ? y + JUMP - hit.dist : null;
  };
  const blocked = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    const h = Math.max(ay, by) + 1.5;
    // dwa promienie po bokach i zapas na szerokość postaci
    const nx = -dz / len, nz = dx / len;
    return [-0.9, 0.9].some((side) => raycastParts(world, ax + nx * side, h, az + nz * side, dx / len, 0, dz / len, len + 0.5) !== null);
  };

  interface Node { i: number; j: number; y: number; g: number; f: number; prev: Node | null; done?: boolean }
  const x0 = from[0], z0 = from[2];
  const gx = Math.round((to[0] - x0) / STEP), gz = Math.round((to[2] - z0) / STEP);
  const h = (i: number, j: number) => Math.hypot(gx - i, gz - j);
  const start: Node = { i: 0, j: 0, y: floor(x0, from[1], z0) ?? from[1], g: 0, f: h(0, 0), prev: null };
  const nodes = new Map<string, Node>([["0,0", start]]);
  const open: Node[] = [start];
  while (open.length && nodes.size < MAX_NODES) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k].f < open[best].f) best = k;
    const cur = open.splice(best, 1)[0];
    cur.done = true;
    if (cur.i === gx && cur.j === gz) {
      const out: Point[] = [to];
      for (let n = cur.prev; n; n = n.prev) out.unshift([x0 + n.i * STEP, n.y, z0 + n.j * STEP]);
      return out;
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const i = cur.i + di, j = cur.j + dj;
      const key = `${i},${j}`;
      const g = cur.g + Math.hypot(di, dj);
      const old = nodes.get(key);
      if (old && (old.done || old.g <= g)) continue;
      const x = x0 + i * STEP, z = z0 + j * STEP;
      const y = floor(x, cur.y, z);
      if (y === null || y - cur.y > JUMP - 0.5 || cur.y - y > 20) continue;
      if (blocked(x0 + cur.i * STEP, cur.y, z0 + cur.j * STEP, x, y, z)) continue;
      const node: Node = { i, j, y, g, f: g + h(i, j), prev: cur };
      if (old) open.splice(open.indexOf(old), 1);
      nodes.set(key, node);
      open.push(node);
    }
  }
  return null;
}
