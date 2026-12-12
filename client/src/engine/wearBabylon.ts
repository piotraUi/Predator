// Babylon: modele dodatków z wearMesh jako siatki sceny.
import { Color3, DynamicTexture, Mesh, Scene, StandardMaterial, TransformNode, VertexData } from "@babylonjs/core";
import { BALD_WEAR, hatPlace, partColor, shadeRamp, wearCut, wearModel, type WearFit, type WearPart } from "./wearMesh.ts";

const materials = new WeakMap<Scene, Map<string, StandardMaterial>>();

function material(scene: Scene, p: WearPart, hairColor: string): StandardMaterial {
  let map = materials.get(scene);
  if (!map) materials.set(scene, (map = new Map()));
  const c = partColor(p, hairColor);
  const key = `${c.join(",")}|${p.alpha}|${p.emissive}`;
  let m = map.get(key);
  if (m && scene.materials.includes(m)) return m;
  let tex = scene.textures.find((t) => t.name === "wearRamp");
  if (!tex) {
    const t = new DynamicTexture("wearRamp", shadeRamp(), scene, false);
    t.update();
    t.wrapU = t.wrapV = DynamicTexture.CLAMP_ADDRESSMODE;
    tex = t;
  }
  m = new StandardMaterial("wear", scene);
  m.diffuseColor = new Color3(...c);
  m.specularColor = new Color3(0.12, 0.12, 0.12);
  m.specularPower = 32;
  m.diffuseTexture = tex;
  if (p.emissive) {
    m.emissiveColor = new Color3(...c);
    m.disableLighting = true;
  }
  if (p.alpha < 1) {
    m.alpha = p.alpha;
    m.backFaceCulling = true;
  }
  map.set(key, m);
  return m;
}

/** Babylon ma przeciwną kolejność wierzchołków niż Apex */
function flipped(src: Uint16Array): Uint16Array {
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i];
    out[i + 1] = src[i + 2];
    out[i + 2] = src[i + 1];
  }
  return out;
}

export interface BuiltWear {
  node: TransformNode;
  spins: Mesh[];
  fit: WearFit;
}

function build(scene: Scene, name: string, parent: TransformNode, parts: WearPart[], hairColor: string, sx = 1, sy = 1, dy = 0): { node: TransformNode; spins: Mesh[] } {
  const node = new TransformNode(name, scene);
  node.parent = parent;
  const spins: Mesh[] = [];
  for (const p of parts) {
    const mesh = new Mesh("w", scene);
    const vd = new VertexData();
    vd.positions = p.positions;
    vd.normals = p.normals;
    vd.uvs = p.uvs;
    vd.indices = flipped(p.indices);
    vd.applyToMesh(mesh);
    mesh.parent = node;
    mesh.material = material(scene, p, hairColor);
    mesh.isPickable = false;
    mesh.scaling.set(sx, sy, sx);
    if (p.spin) {
      mesh.position.set(p.spin[0] * sx, p.spin[1] * sy + dy, p.spin[2] * sx);
      spins.push(mesh);
    } else mesh.position.y = dy;
  }
  return { node, spins };
}

export function babylonHair(scene: Scene, hair: string, color: string, head: TransformNode, hat: string | undefined, style: "none" | "cover" | "full"): BuiltWear | null {
  const cut = wearCut(hat, style);
  const m = hair && hair !== "none" && cut !== "full" ? wearModel(`hair:${hair}`, cut as "none" | "cover" | "band") : null;
  if (!m) return { ...build(scene, "hair", head, [], color), fit: BALD_WEAR };
  return { ...build(scene, "hair", head, m.parts, color), fit: m.fit };
}

export function babylonHat(scene: Scene, hat: string, head: TransformNode, style: "none" | "cover" | "full", fit: WearFit): { node: TransformNode; spins: Mesh[] } {
  const m = hat && hat !== "none" ? wearModel(`hat:${hat}`) : null;
  const at = hatPlace(hat, style, fit);
  return build(scene, "hat", head, m?.parts ?? [], "", at.sx, at.sy, at.dy);
}

/** rzecz na plecach / szyi (rodzic: tułów) albo dodatek przy twarzy - "acc" (rodzic: głowa) */
export function babylonItem(scene: Scene, kind: "back" | "neck" | "acc", id: string, parent: TransformNode): { node: TransformNode; spins: Mesh[] } {
  const m = id && id !== "none" ? wearModel(`${kind}:${id}`) : null;
  return build(scene, kind, parent, m?.parts ?? [], "");
}
