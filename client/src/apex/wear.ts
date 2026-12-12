// Apex: czapki, rzeczy na plecach i na szyi awatara - te same modele co w Babylonie (wearables.ts), rysowane jako bryły Apex.
import type { Avatar } from "../../../shared/types.ts";
import { apply3, mul3, rotX, rotY, rotZ, type V3 } from "./math.ts";
import { MAT, rgb, type Renderer } from "./renderer.ts";
import { buildAcc, buildBack, buildHat, buildNeck, hatHairCut } from "./wearables.ts";
import { buildHair, hairFit } from "./hair.ts";
import { Mesh, Scene, StandardMaterial, TransformNode } from "./sceneShim.ts";
import { BALD_WEAR, hatPlace, partColor, shadeRamp, wearCut, wearModel, wearReady, type WearPart } from "../engine/wearMesh.ts";

const scene = new Scene();
const mat = (_s: Scene, color: unknown, emissive = false) => new StandardMaterial(typeof color === "string" ? color : "#ffffff", emissive);
const euler = (x: number, y: number, z: number) => mul3(rotY(y), mul3(rotX(x), rotZ(z)));

type Rgb = [number, number, number];
const registered = new WeakMap<Renderer, Set<string>>();
function apexMesh(p: WearPart) {
  const n = p.positions.length / 3;
  const verts = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    verts.set(p.positions.subarray(i * 3, i * 3 + 3), i * 8);
    verts.set(p.normals.subarray(i * 3, i * 3 + 3), i * 8 + 3);
    verts.set(p.uvs.subarray(i * 2, i * 2 + 2), i * 8 + 6);
  }
  return { verts, index: p.indices };
}
export interface WearFrame {
  headRot: number[]; headPos: V3;
  torsoRot: number[]; torsoPos: V3;
  /** skala postaci */
  s: number;
  tint: (c: Rgb) => Rgb;
  time: number;
}

/** pasek cieniowania - jedna tekstura na renderer */
const ramps = new WeakMap<Renderer, WebGLTexture>();

interface Smooth { part: WearPart; color: Rgb; at: "head" | "torso"; sx: number; sy: number; dy: number }

export class Wear {
  private smooth: Smooth[] = [];
  private nodes: { node: TransformNode; at: "head" | "torso" }[] = [];
  private spins: Mesh[] = [];

  constructor(a: Pick<Avatar, "hat" | "back" | "neck" | "hair" | "hairColor" | "acc">) {
    if (wearReady()) {
      this.buildSmooth(a);
      return;
    }
    // dopóki modele się nie wczytały: stare, klockowe dodatki
    const head = new TransformNode("head");
    const torso = new TransformNode("torso");
    // najpierw włosy (czapka ścina je albo dopasowuje się do ich wymiarów)
    const hair = a.hair && a.hair !== "none" ? (buildHair(scene, a.hair, a.hairColor ?? "#4a2f1b", head as never, mat as never, hatHairCut(a.hat)) as TransformNode) : null;
    if (hair) this.nodes.push({ node: hair, at: "head" });
    if (a.hat && a.hat !== "none") {
      const h = buildHat(scene, a.hat, head as never, mat as never, hairFit(hair as never));
      this.nodes.push({ node: h.node as TransformNode, at: "head" });
      if (h.spin) this.spins.push(h.spin as Mesh);
    }
    if (a.back && a.back !== "none") {
      const b = buildBack(scene, a.back, torso as never, mat as never);
      this.nodes.push({ node: b.node as TransformNode, at: "torso" });
      if (b.spin) this.spins.push(b.spin as Mesh);
    }
    if (a.neck && a.neck !== "none") this.nodes.push({ node: buildNeck(scene, a.neck, torso as never, mat as never) as TransformNode, at: "torso" });
    if (a.acc && a.acc !== "none") this.nodes.push({ node: buildAcc(scene, a.acc, head as never, mat as never) as TransformNode, at: "head" });
  }

  private buildSmooth(a: Pick<Avatar, "hat" | "back" | "neck" | "hair" | "hairColor" | "acc">) {
    const style = hatHairCut(a.hat);
    const cut = wearCut(a.hat, style);
    const add = (parts: WearPart[], at: "head" | "torso", sx = 1, sy = 1, dy = 0) => {
      for (const part of parts) this.smooth.push({ part, color: partColor(part, a.hairColor ?? "#4a2f1b"), at, sx, sy, dy });
    };
    const hair = a.hair && a.hair !== "none" && cut !== "full" ? wearModel(`hair:${a.hair}`, cut) : null;
    if (hair) add(hair.parts, "head");
    if (a.hat && a.hat !== "none") {
      const p = hatPlace(a.hat, style, hair?.fit ?? BALD_WEAR);
      add(wearModel(`hat:${a.hat}`)?.parts ?? [], "head", p.sx, p.sy, p.dy);
    }
    if (a.back && a.back !== "none") add(wearModel(`back:${a.back}`)?.parts ?? [], "torso");
    if (a.neck && a.neck !== "none") add(wearModel(`neck:${a.neck}`)?.parts ?? [], "torso");
    // okulary i kolczyki: przy głowie, niezależnie od czapki i fryzury
    if (a.acc && a.acc !== "none") add(wearModel(`acc:${a.acc}`)?.parts ?? [], "head");
  }

  private drawSmooth(r: Renderer, f: WearFrame) {
    if (!this.smooth.length) return;
    let ramp = ramps.get(r);
    if (!ramp) ramps.set(r, (ramp = r.makeTexture(shadeRamp())));
    for (const { part, color, at, sx, sy, dy } of this.smooth) {
      const key = "glb:wear:" + part.key;
      if (!registered.get(r)?.has(key)) {
        let set = registered.get(r);
        if (!set) registered.set(r, (set = new Set()));
        set.add(key);
        r.registerMesh(key, apexMesh(part));
      }
      const rot = at === "head" ? f.headRot : f.torsoRot;
      const pos = at === "head" ? f.headPos : f.torsoPos;
      const sp = part.spin;
      const o = apply3(rot, [(sp?.[0] ?? 0) * sx * f.s, ((sp?.[1] ?? 0) * sy + dy) * f.s, (sp?.[2] ?? 0) * sx * f.s]);
      let R = rot;
      let ky = 1;
      if (sp) {
        // płomień plecaka migocze, śmigło i aureola się kręcą
        if (at === "torso") ky = 0.8 + Math.sin(f.time * 30) * 0.2;
        else R = mul3(rot, rotY(f.time * 12));
      }
      r.drawBox(key, R, [pos[0] + o[0], pos[1] + o[1], pos[2] + o[2]], [sx * f.s, sy * ky * f.s, sx * f.s], f.tint(color), part.alpha, part.emissive ? MAT.neon : MAT.plastic, ramp);
    }
  }

  draw(r: Renderer, f: WearFrame) {
    this.drawSmooth(r, f);
    // śmigło czapki / płomień plecaka odrzutowego
    for (const m of this.spins) {
      if (m.parent?.name === "back") m.scaling.y = 0.8 + Math.sin(f.time * 30) * 0.2;
      else m.rotation.y = f.time * 12;
    }
    for (const { node, at } of this.nodes) this.emit(r, node, at === "head" ? f.headRot : f.torsoRot, at === "head" ? f.headPos : f.torsoPos, f);
  }

  private emit(r: Renderer, node: TransformNode, rot: number[], pos: V3, f: WearFrame) {
    const R = mul3(rot, euler(node.rotation.x, node.rotation.y, node.rotation.z));
    const lp = apply3(rot, [node.position.x * f.s, node.position.y * f.s, node.position.z * f.s]);
    const p: V3 = [pos[0] + lp[0], pos[1] + lp[1], pos[2] + lp[2]];
    if (node instanceof Mesh && node.material) this.prim(r, node, R, p, f);
    for (const c of node.children) this.emit(r, c, R, p, f);
  }

  private prim(r: Renderer, m: Mesh, R: number[], p: V3, f: WearFrame) {
    const sc = m.scaling, s = f.s, o = m.o, mt = m.material!;
    let shape = "box";
    let size: V3 = [0, 0, 0];
    let rot = R;
    if (m.kind === "box") size = [o.width * sc.x, o.height * sc.y, o.depth * sc.z];
    else if (m.kind === "plane") size = [o.width * sc.x, o.height * sc.y, 0.02];
    else if (m.kind === "sphere") {
      shape = o.slice < 0.99 ? "hemi" : "sphere";
      size = [o.diameter * sc.x, o.diameter * sc.y, o.diameter * sc.z];
    } else if (m.kind === "torus") {
      const outer = o.diameter + o.thickness;
      shape = `torus:${(o.thickness / outer).toFixed(2)}`;
      size = [outer * sc.x, outer * sc.y, outer * sc.z];
    } else {
      // walec albo stożek ścięty (u góry węższy niż u dołu; odwrócony - obracamy o 180°)
      const flip = o.top > o.bottom;
      const wide = flip ? o.top : o.bottom, narrow = flip ? o.bottom : o.top;
      const ratio = wide > 1e-6 ? narrow / wide : 1;
      shape = ratio > 0.99 && o.seg >= 12 ? "cylinder" : `frustum:${ratio.toFixed(2)}:${Math.round(o.seg)}`;
      size = [wide * sc.x, o.height * sc.y, wide * sc.z];
      if (flip) rot = mul3(R, rotX(Math.PI));
    }
    const col = f.tint(rgb(mt.color));
    r.drawBox(shape, rot, p, [size[0] * s, size[1] * s, size[2] * s], col, mt.alpha, mt.emissive ? MAT.neon : MAT.plastic);
  }
}
