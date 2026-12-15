// Import .obj (+ .mtl) z kolorami: materiały z Blendera (Kd liniowe), kolory wierzchołków, limit kolorów,
// oraz zgodność modeli gry Mukbang (shared/demos/mukbangMeshes.ts) z plikami z Blendera w assets/mukbang.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseMtl, parseObj, MAX_MESH_COLORS } from "./obj.ts";
import { decodeMesh, sanitizeMeshes } from "../meshes.ts";
import { MUKBANG_MODELS } from "../demos/mukbangMeshes.ts";

const QUAD = `v 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 -4\n`;

test("OBJ: materiały z .mtl - Blender zapisuje Kd liniowo (wracamy do sRGB), inne programy jak są", () => {
  const blender = "# Blender 5.2.2 LTS MTL File: 'None'\nnewmtl bulka\nKd 0.102242 0.034340 0.009134\nnewmtl ser\nKd 1 1 1\n";
  assert.deepEqual(parseMtl(blender), { bulka: "#5a3418", ser: "#ffffff" });
  assert.deepEqual(parseMtl("newmtl a\nKd 0.5 0.5 0.5\n"), { a: "#808080" });
  const m = parseObj(`mtllib x.mtl\n${QUAD}usemtl bulka\nf 1 2 3\nusemtl ser\nf 1 3 4\nusemtl bulka\nf 2 3 4\n`, blender);
  // trójkąty pogrupowane po kolorze (kolejność pierwszego użycia)
  assert.deepEqual(m.mesh.c, [["#5a3418", 2], ["#ffffff", 1]]);
  assert.equal(m.tris, 3);
  assert.deepEqual(m.span, [2, 1, 4]);
  assert.deepEqual(m.size, [0.5, 0.25, 1]);
  assert.ok(sanitizeMeshes({ x: m.mesh })?.x.c, "serwer przepuszcza kolory");
});

test("OBJ: z odbija się (przód -Z), wielokąty dzielone na trójkąty, bez kolorów = kolor klocka", () => {
  const m = parseObj(`${QUAD}f 1/1/1 2/2/2 3/3/3 4/4/4\n`);
  assert.equal(m.mesh.c, undefined);
  const { points, tris } = decodeMesh(m.mesh);
  assert.equal(tris.length, 6);
  // wierzchołek z z = -4 (najdalej w -Z w pliku) jest w grze na +0.5
  assert.ok(Math.abs(points[3 * 3 + 2] - 0.5) < 1e-3);
  assert.deepEqual([...tris.slice(0, 3)], [0, 2, 1]);
});

test("OBJ: kolory wierzchołków i najwyżej MAX_MESH_COLORS grup", () => {
  const m = parseObj(`v 0 0 0 1 0 0\nv 1 0 0 1 0 0\nv 0 1 0 1 0 0\nv 0 0 1 0 0 1\nf 1 2 3\nf 1 2 4\n`);
  assert.equal(m.mesh.c?.[0][0], "#ff0000");
  assert.equal(m.mesh.c?.length, 2);
  // 100 różnych kolorów -> 64 grupy, każdy trójkąt zostaje
  let obj = "", mtl = "";
  for (let i = 0; i < 100; i++) {
    obj += `v ${i} 0 0\nv ${i} 1 0\nv ${i} 0 1\nusemtl m${i}\nf ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}\n`;
    mtl += `newmtl m${i}\nKd ${(i / 100).toFixed(3)} 0.2 0.4\n`;
  }
  const many = parseObj(obj, mtl);
  assert.equal(many.mesh.c?.length, MAX_MESH_COLORS);
  assert.equal(many.mesh.c?.reduce((s, [, n]) => s + n, 0), 100);
});

test("Mukbang: modele w grze to dokładnie modele z Blendera (assets/mukbang) - po zmianie uruchom scripts/mukbang-meshes.ts", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "mukbang");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".obj"));
  assert.equal(files.length, Object.keys(MUKBANG_MODELS).length);
  for (const f of files) {
    const id = f.replace(/\.obj$/, "");
    const m = parseObj(fs.readFileSync(path.join(dir, f), "utf8"), fs.readFileSync(path.join(dir, id + ".mtl"), "utf8"));
    assert.deepEqual(m.mesh, MUKBANG_MODELS[id].mesh, id);
    // lekkie modele: najwyżej kilka tysięcy trójkątów, kolory z materiałów
    assert.ok(m.tris >= 50 && m.tris <= 4000, `${id}: ${m.tris} trójkątów`);
    assert.ok(m.mesh.c && m.mesh.c.length >= 2, id + ": kolory");
  }
});
