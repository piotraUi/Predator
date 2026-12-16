// Babylon: czapki, włosy i rzeczy na plecy zrobione przez graczy (klocki i siatka .obj) - te same dane i układ co w Apeksie
// (apex/ugcWear.ts): klocki względem środka głowy (czapka, włosy) albo środka tułowia (plecy).
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, VertexData, type Scene } from "@babylonjs/core";
import type { Avatar } from "../../../shared/types.ts";
import { decodeMesh } from "../../../shared/meshes.ts";
import { UGC_ATTACH } from "../../../shared/ugcItem.ts";
import { hexColor } from "./color.ts";
import { createWedge } from "./world.ts";
import { isUgcItem, ugcAccessory, ugcKindOf } from "./ugcItems.ts";

const DEG = Math.PI / 180;

function material(scene: Scene, color: string, neon = false) {
  const m = new StandardMaterial("ugcMat", scene);
  m.diffuseColor = hexColor(color);
  m.specularColor = new Color3(0.12, 0.12, 0.12);
  if (neon) {
    m.emissiveColor = hexColor(color);
    m.disableLighting = true;
  }
  return m;
}

/** siatka z danych (punkty w sześcianie -0.5..0.5), trójkąty od `from` - tyle `count` */
function meshFrom(scene: Scene, def: Parameters<typeof decodeMesh>[0], from = 0, count = Infinity): Mesh {
  const { points, tris } = decodeMesh(def);
  const sub = tris.subarray(from * 3, count === Infinity ? undefined : (from + count) * 3);
  // płaskie ściany: osobne wierzchołki na trójkąt; układ gry jest lewoskrętny jak Babylon
  const pos = new Float32Array(sub.length * 3);
  const idx = new Uint32Array(sub.length);
  for (let i = 0; i < sub.length; i++) {
    pos.set(points.subarray(sub[i] * 3, sub[i] * 3 + 3), i * 3);
    idx[i] = i;
  }
  // (b-a)x(c-a) na zewnątrz: w lewoskrętnym układzie Babylona to ściana zgodna z ruchem wskazówek zegara = przód
  const normals = new Float32Array(pos.length);
  VertexData.ComputeNormals(pos, idx, normals);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  vd.normals = normals;
  const m = new Mesh("ugcMesh", scene);
  vd.applyToMesh(m);
  return m;
}

/**
 * Buduje rzeczy graczy z awatara. `pending` = część danych jeszcze się wczytuje (wywołujący przebuduje po wczytaniu).
 */
export function buildUgcWear(scene: Scene, a: Pick<Avatar, "hat" | "hair" | "back">, head: TransformNode, torso: TransformNode): { node: TransformNode | null; pending: boolean } {
  const ids = [a.hair, a.hat, a.back].filter((id): id is string => isUgcItem(id) && ugcKindOf(id) !== "anim");
  if (!ids.length) return { node: null, pending: false };
  const root = new TransformNode("ugcWear", scene);
  let pending = false;
  for (const id of ids) {
    const acc = ugcAccessory(id);
    const kind = ugcKindOf(id);
    if (!acc || !kind || kind === "anim") {
      pending = true;
      continue;
    }
    const at = new TransformNode("ugc:" + id, scene);
    at.parent = UGC_ATTACH[kind] === "head" ? head : torso;
    // węzeł pośredni (root) tylko do sprzątania: dzieci są przypisane do głowy / tułowia, więc pamiętamy je w metadanych
    root.metadata = [...((root.metadata as TransformNode[] | undefined) ?? []), at];
    for (const q of acc.parts) {
      const m =
        q.shape === "sphere"
          ? MeshBuilder.CreateSphere("ugcPart", { diameter: 1, segments: 12 }, scene)
          : q.shape === "cylinder"
            ? MeshBuilder.CreateCylinder("ugcPart", { diameter: 1, height: 1, tessellation: 16 }, scene)
            : q.shape === "wedge"
              ? createWedge("ugcPart", scene)
              : MeshBuilder.CreateBox("ugcPart", { size: 1 }, scene);
      m.parent = at;
      m.position.set(q.p[0], q.p[1], q.p[2]);
      m.scaling.set(q.s[0], q.s[1], q.s[2]);
      m.rotation.set(q.r[0] * DEG, q.r[1] * DEG, q.r[2] * DEG);
      m.material = material(scene, q.color, q.neon);
      m.isPickable = false;
    }
    const mm = acc.mesh;
    if (mm) {
      const holder = new TransformNode("ugcModel", scene);
      holder.parent = at;
      holder.position.set(mm.p[0], mm.p[1], mm.p[2]);
      holder.rotation.set(mm.r[0] * DEG, mm.r[1] * DEG, mm.r[2] * DEG);
      holder.scaling.set(mm.s[0], mm.s[1], mm.s[2]);
      const groups = mm.m.c?.length ? mm.m.c : [[mm.color, Infinity] as [string, number]];
      let from = 0;
      for (const [color, count] of groups) {
        const m = meshFrom(scene, mm.m, from, count);
        m.parent = holder;
        const mt = material(scene, color);
        // modele z Blendera bywają "dziurawe" (otwarte siatki) - rysujemy obie strony
        mt.backFaceCulling = false;
        m.material = mt;
        m.isPickable = false;
        from += count;
      }
    }
  }
  // sprzątanie razem z węzłem głównym
  root.onDisposeObservable.add(() => {
    for (const n of (root.metadata as TransformNode[] | undefined) ?? []) n.dispose(false, true);
  });
  return { node: root, pending };
}
