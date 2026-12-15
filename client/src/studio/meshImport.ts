// MeshPart w Studio: model .obj (+ .mtl) / .glb / .gltf -> siatka klocka z kolorami z pliku (materiały / kolory wierzchołków).
import { linearToHex, packMesh, parseObj, type ImportedMesh } from "../../../shared/import/obj.ts";
import { loadGlb } from "../apex/glb.ts";

export { parseObj, type ImportedMesh };

type V = [number, number, number];

/** `files` = wybrane pliki: model (.obj / .glb / .gltf) i opcjonalnie .mtl z kolorami materiałów do .obj */
export async function importModel(files: File | File[]): Promise<ImportedMesh & { name: string }> {
  const list = Array.isArray(files) ? files : [files];
  const file = list.find((f) => /\.(obj|glb|gltf)$/i.test(f.name));
  if (!file) throw new Error("wybierz plik modelu .obj, .glb albo .gltf");
  if (file.size > 8_000_000) throw new Error("plik jest za duży (maks. 8 MB)");
  const name = file.name.replace(/\.[^.]+$/, "");
  if (/\.obj$/i.test(file.name)) {
    const mtl = list.find((f) => /\.mtl$/i.test(f.name) && f.size < 1_000_000);
    return { ...parseObj(await file.text(), mtl ? await mtl.text() : undefined), name };
  }
  const url = await new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(new Error("nie udało się odczytać pliku"));
    r.readAsDataURL(file);
  });
  const glb = await loadGlb(url);
  const points: V[] = [];
  const tris: number[] = [];
  const colors: string[] = [];
  for (const p of glb.prims) {
    const base = points.length;
    const v = p.mesh.verts as Float32Array;
    for (let i = 0; i < v.length; i += 8) {
      const x = v[i] * p.scale[0], y = v[i + 1] * p.scale[1], z = v[i + 2] * p.scale[2];
      const r = p.rot;
      points.push([r[0] * x + r[1] * y + r[2] * z + p.pos[0], r[3] * x + r[4] * y + r[5] * z + p.pos[1], r[6] * x + r[7] * y + r[8] * z + p.pos[2]]);
    }
    // kolor materiału (baseColorFactor jest liniowy); z teksturą zostaje biały - wtedy model bierze kolor klocka
    const color = p.image ? undefined : linearToHex(p.color);
    const index = p.mesh.index as unknown as ArrayLike<number>;
    for (let i = 0; i < index.length; i++) tris.push(base + index[i]);
    for (let i = 0; i < index.length; i += 3) colors.push(color ?? "");
  }
  const anyColor = colors.some(Boolean) && new Set(colors).size > 1;
  return { ...packMesh(points, tris, anyColor ? colors.map((c) => c || undefined) : undefined), name };
}
