// Rysowanie przez Apex na wierzchu sceny Studia: ramki klocków (obrys, zaznaczenie, ramki innych twórców).
import { apply3, type V3 } from "../apex/math.ts";
import { MAT, type ApexRenderer } from "../apex/renderer.ts";

export interface EdgeBox {
  /** obrót klocka (9 liczb, świat = rot * lokalny) */
  rot: number[];
  pos: V3;
  size: V3;
}

/** 12 krawędzi prostopadłościanu jako cienkie świecące listwy; grubość rośnie z odległością */
export function drawBoxEdges(rend: ApexRenderer, b: EdgeBox, eye: V3, color: [number, number, number] = [1, 1, 1]) {
  const t = Math.max(0.03, Math.hypot(b.pos[0] - eye[0], b.pos[1] - eye[1], b.pos[2] - eye[2]) * 0.0016);
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const su of [-0.5, 0.5])
      for (const sv of [-0.5, 0.5]) {
        const local: V3 = [0, 0, 0];
        local[u] = su * b.size[u];
        local[v] = sv * b.size[v];
        const size: V3 = [t, t, t];
        size[axis] = b.size[axis] + t;
        const p = apply3(b.rot, local);
        rend.drawBox("box", b.rot, [b.pos[0] + p[0], b.pos[1] + p[1], b.pos[2] + p[2]], size, color, 1, MAT.neon);
      }
  }
}
