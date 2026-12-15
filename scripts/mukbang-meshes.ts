// Modele z Blendera (assets/mukbang/*.obj + .mtl, robi je scripts/blender/mukbang_food.py) -> siatki gry Mukbang
// w shared/demos/mukbangMeshes.ts (ten sam import co przycisk "Model 3D" w Studio: shared/import/obj.ts).
//   npx tsx scripts/mukbang-meshes.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseObj } from "../shared/import/obj.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "assets", "mukbang");
const out = path.join(root, "shared", "demos", "mukbangMeshes.ts");

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const lines: string[] = [];
let total = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".obj")).sort()) {
  const id = file.replace(/\.obj$/, "");
  const mtlFile = path.join(dir, id + ".mtl");
  const m = parseObj(fs.readFileSync(path.join(dir, file), "utf8"), fs.existsSync(mtlFile) ? fs.readFileSync(mtlFile, "utf8") : undefined);
  total += m.tris;
  lines.push(`  ${id}: { tris: ${m.tris}, span: [${m.span.map(r3).join(", ")}], mesh: ${JSON.stringify(m.mesh)} },`);
  console.log(`${id}: ${m.tris} trójkątów, ${m.mesh.c?.length ?? 0} kolorów, ${m.span.map(r3).join(" x ")}`);
}
fs.writeFileSync(
  out,
  `// Plik wygenerowany przez scripts/mukbang-meshes.ts z modeli Blendera w assets/mukbang (scripts/blender/mukbang_food.py) - nie edytuj ręcznie.
import type { PartMesh } from "../meshes.ts";

export interface MukbangModel {
  /** ile trójkątów */
  tris: number;
  /** wymiary modelu (x, y w górę, z) w metrach Blendera */
  span: [number, number, number];
  mesh: PartMesh;
}

export const MUKBANG_MODELS: Record<string, MukbangModel> = {
${lines.join("\n")}
};
`,
);
console.log(`zapisano ${lines.length} modeli (${total} trójkątów) -> ${path.relative(root, out)}`);
