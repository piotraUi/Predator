// MeshPart w Studio: model .obj / .glb / .gltf -> siatka klocka (jeden kolor - ten z klocka).
import { encodeMesh, type PartMesh } from "../../../shared/meshes.ts";
import { loadGlb } from "../apex/glb.ts";

type V = [number, number, number];

export interface ImportedMesh {
  mesh: PartMesh;
  /** proporcje modelu: największy wymiar = 1 */
  size: V;
}

function pack(points: V[], tris: number[]): ImportedMesh {
  if (!tris.length) throw new Error("w pliku nie ma żadnych ścian");
  if (points.length > 65000 || tris.length > 150_000) throw new Error("model ma za dużo ścian - uprość go (np. w Blenderze: Decimate)");
  const min: V = [Infinity, Infinity, Infinity], max: V = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], p[k])), (max[k] = Math.max(max[k], p[k]));
  const span = [0, 1, 2].map((k) => max[k] - min[k] || 1e-3);
  const big = Math.max(...span);
  const unit = points.map((p) => p.map((c, k) => (c - (min[k] + max[k]) / 2) / span[k]) as V);
  return { mesh: encodeMesh(unit, tris), size: span.map((s) => s / big) as V };
}

export function parseObj(text: string): ImportedMesh {
  const points: V[] = [];
  const tris: number[] = [];
  for (const line of text.split("\n")) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    // OBJ jest prawoskrętny: odbijamy z i odwracamy kolejność wierzchołków
    if (kind === "v") points.push([Number(rest[0]) || 0, Number(rest[1]) || 0, -(Number(rest[2]) || 0)]);
    else if (kind === "f") {
      const ids = rest.map((r) => {
        const i = parseInt(r, 10);
        return i < 0 ? points.length + i : i - 1;
      });
      if (ids.some((i) => !(i >= 0 && i < points.length))) continue;
      for (let k = 1; k + 1 < ids.length; k++) tris.push(ids[0], ids[k + 1], ids[k]);
    }
  }
  return pack(points, tris);
}

export async function importModel(file: File): Promise<ImportedMesh> {
  if (file.size > 8_000_000) throw new Error("plik jest za duży (maks. 8 MB)");
  if (/\.obj$/i.test(file.name)) return parseObj(await file.text());
  const url = await new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(new Error("nie udało się odczytać pliku"));
    r.readAsDataURL(file);
  });
  const glb = await loadGlb(url);
  const points: V[] = [];
  const tris: number[] = [];
  for (const p of glb.prims) {
    const base = points.length;
    const v = p.mesh.verts as Float32Array;
    for (let i = 0; i < v.length; i += 8) {
      const x = v[i] * p.scale[0], y = v[i + 1] * p.scale[1], z = v[i + 2] * p.scale[2];
      const r = p.rot;
      points.push([r[0] * x + r[1] * y + r[2] * z + p.pos[0], r[3] * x + r[4] * y + r[5] * z + p.pos[1], r[6] * x + r[7] * y + r[8] * z + p.pos[2]]);
    }
    for (const i of p.mesh.index as unknown as ArrayLike<number> & Iterable<number>) tris.push(base + i);
  }
  return pack(points, tris);
}
