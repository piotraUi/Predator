// Szablony ubrań graczy: ten sam atlas w Apexie (shader WebGL2 i WebGPU, tryb -5) i w Babylonie (UV z wierzchołków).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { boxMesh } from "./geometry.ts";
import { ATLAS_CELL, ATLAS_GUTTER, ATLAS_H, ATLAS_W, atlasUV, boxFaceUV } from "../../../shared/ugcCloth.ts";

test("UV liczone z położenia wierzchołka (Babylon) = UV pudełka Apexa na każdej ścianie", () => {
  const m = boxMesh();
  for (let i = 0; i < m.verts.length; i += 8) {
    const pos = [m.verts[i], m.verts[i + 1], m.verts[i + 2]];
    const nrm = [m.verts[i + 3], m.verts[i + 4], m.verts[i + 5]];
    const r = boxFaceUV(pos, nrm, [1, 1, 1]);
    assert.ok(Math.abs(r.u - m.verts[i + 6]) < 1e-6 && Math.abs(r.v - m.verts[i + 7]) < 1e-6, `wierzchołek ${pos} ${nrm}: ${r.u},${r.v} != ${m.verts[i + 6]},${m.verts[i + 7]}`);
  }
});

/** wzór z shadera (tryb -5) przepisany 1:1 */
function shaderUV(n: number[], u: number, v: number): [number, number] {
  const c = n[0] > 0.5 ? 0 : n[0] < -0.5 ? 1 : n[1] > 0.5 ? 2 : n[1] < -0.5 ? 3 : n[2] > 0.5 ? 4 : 5;
  const cx = c % 3, cy = Math.floor(c / 3);
  return [(cx * 136 + 4 + u * 128) / 408, (cy * 136 + 4 + (1 - v) * 128) / 272];
}

test("shader (tryb -5) liczy to samo co atlasUV i używa tych samych wymiarów", () => {
  assert.deepEqual([ATLAS_CELL, ATLAS_GUTTER, ATLAS_W, ATLAS_H], [136, 4, 408, 272]);
  const m = boxMesh();
  for (let i = 0; i < m.verts.length; i += 8) {
    const nrm = [m.verts[i + 3], m.verts[i + 4], m.verts[i + 5]];
    const { face } = boxFaceUV([m.verts[i], m.verts[i + 1], m.verts[i + 2]], nrm, [1, 1, 1]);
    const a = atlasUV(face, m.verts[i + 6], m.verts[i + 7]);
    const b = shaderUV(nrm, m.verts[i + 6], m.verts[i + 7]);
    assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9);
  }
  // oba shadery mają tę samą gałąź z tymi liczbami
  for (const f of ["renderer.ts", "gpuRenderer.ts"]) {
    const src = fs.readFileSync(path.join(import.meta.dirname, f), "utf8");
    assert.ok(/-4\.5 && \w+ > -5\.5/.test(src), f + ": brak trybu -5");
    assert.ok(src.includes("* 136.0 + 4.0 + uv.x * 128.0) / 408.0") && src.includes("* 136.0 + 4.0 + (1.0 - uv.y) * 128.0) / 272.0)"), f + ": inne wymiary atlasu");
  }
});
