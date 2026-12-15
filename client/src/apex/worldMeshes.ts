// Siatki klocków z gry (WorldData.meshes) zamienione na bryły Apexa z płaskimi ścianami.
import { decodeMesh, type PartMesh } from "../../../shared/meshes.ts";
import type { Mesh } from "./geometry.ts";
import { noteToolMesh } from "./toolModel.ts";

export function partMesh(def: PartMesh, from = 0, count = Infinity): Mesh {
  const decoded = decodeMesh(def);
  const points = decoded.points;
  const tris = decoded.tris.subarray(from * 3, count === Infinity ? undefined : (from + count) * 3);
  const verts = new Float32Array(tris.length * 8);
  const index = tris.length > 65535 ? new Uint32Array(tris.length) : new Uint16Array(tris.length);
  const at = (i: number) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [at(tris[t]), at(tris[t + 1]), at(tris[t + 2])];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    const axis = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
    [a, b, c].forEach((p, k) => {
      const uv = axis === 0 ? [p[2], p[1]] : axis === 1 ? [p[0], p[2]] : [p[0], p[1]];
      verts.set([p[0], p[1], p[2], n[0] / len, n[1] / len, n[2] / len, uv[0] + 0.5, uv[1] + 0.5], (t + k) * 8);
      index[t + k] = t + k;
    });
  }
  return { verts, index };
}

export function registerWorldMeshes(r: { registerMesh(key: string, m: Mesh): void; registerColors(key: string, colors: string[]): void }, meshes: Record<string, PartMesh> | undefined) {
  for (const [id, def] of Object.entries(meshes ?? {})) {
    r.registerMesh("mesh:" + id, partMesh(def));
    // części narzędzi z własnym modelem (ToolPart.mesh) rysują się tymi samymi siatkami
    noteToolMesh(id, def.c ? def.c.map(([color]) => color) : null);
    if (!def.c) continue;
    // kolorowy Union: osobna siatka na każdy kolor
    let from = 0;
    def.c.forEach(([, count], k) => {
      r.registerMesh(`mesh:${id}#${k}`, partMesh(def, from, count));
      from += count;
    });
    r.registerColors("mesh:" + id, def.c.map(([color]) => color));
  }
}
