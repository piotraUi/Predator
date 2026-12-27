// Drzewo -> dane do rysowania: klocek Apexa (stary format Part) z obiektu BasePart, szukanie klocków w obiektach i celów kliknięcia.
import { topLevel, type Instance, type InstanceTree } from "../../../../shared/inst/index.ts";
import type { Part, PartShape } from "../../../../shared/types.ts";
import { rotFromDeg, type Mat3, type V3 } from "./vmath.ts";

export const isBasePart = (i: Instance) => i.isA("BasePart");

const SHAPES = new Set<string>(["box", "sphere", "cylinder", "wedge", "cornerwedge", "truss"]);

/** Klocek jest na scenie, jeśli leży pod Workspace i nie jest częścią unii (części unii są w siatce unii). */
export function isOnStage(tree: InstanceTree, i: Instance): boolean {
  let underWorkspace = false;
  for (let p = i.parent; p; p = p.parent) {
    if (p.className === "Workspace") underWorkspace = true;
    else if (isBasePart(p)) return false;
  }
  return underWorkspace;
}

/** Dane klocka w formacie, który rozumie Apex i `shared/pick.ts` (położenie świata, obrót X/Y/Z, rozmiar, wygląd). */
export function partFrom(i: Instance): Part {
  const [x, y, z] = i.vec3("Position");
  const rot = i.vec3("Rotation");
  const [sx, sy, sz] = i.vec3("Size");
  const shape = i.str("Shape", "box");
  const kind = i.className === "SpawnLocation" ? "spawn" : i.className === "Seat" ? "seat" : (i.str("Kind", "normal") as Part["kind"]);
  const p: Part = {
    id: i.id, name: i.name, shape: (SHAPES.has(shape) ? shape : "box") as PartShape, kind,
    x, y, z, sx: Math.abs(sx), sy: Math.abs(sy), sz: Math.abs(sz), ry: rot[1],
    color: i.str("Color", "#a3a2a5"), transparency: i.num("Transparency"), collide: i.bool("CanCollide", true),
    material: i.str("Material", "plastic") as Part["material"],
  };
  if (rot[0]) p.rx = rot[0];
  if (rot[2]) p.rz = rot[2];
  const tex = i.str("Texture");
  if (tex) p.texture = tex;
  const mesh = i.str("MeshId");
  if (mesh) p.mesh = mesh;
  const label = i.str("Label");
  if (label) p.label = label;
  if (i.bool("Spin")) p.spin = true;
  if (i.bool("Locked")) p.locked = true;
  if (i.bool("UsePartColor")) p.usePartColor = true;
  if (i.bool("Negate")) p.negate = true;
  if (!i.bool("Anchored", true)) p.dynamic = true;
  return p;
}

export const rotOf = (i: Instance): Mat3 => rotFromDeg(i.vec3("Rotation"));

/** Klocki obiektu: on sam (jeśli klocek) albo wszystkie klocki w środku (Model, Folder). Części unii pomijamy. */
export function partsIn(tree: InstanceTree, i: Instance, out: Instance[] = []): Instance[] {
  if (isBasePart(i)) {
    out.push(i);
    return out;
  }
  for (const c of i.children) partsIn(tree, c, out);
  return out;
}

/** Klocki do poruszania dla zaznaczenia (bez powtórzeń; potomkowie zaznaczonych przodków nie liczą się dwa razy). */
export function membersOf(tree: InstanceTree, selected: readonly Instance[]): Instance[] {
  const seen = new Set<string>();
  const out: Instance[] = [];
  for (const top of topLevel(tree, selected)) {
    for (const p of partsIn(tree, top)) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}

const CONTAINERS = new Set(["Workspace", "Folder", "Place", "ReplicatedStorage", "ServerStorage", "Places"]);

/**
 * Łańcuch celów kliknięcia od najbardziej zewnętrznego Modelu do klocka: [Model, Model wewnętrzny, klocek].
 * Kliknięcie zaznacza pierwszy element (jak w Robloxie - cały model), a ponowne kliknięcie w zaznaczony model wchodzi głębiej.
 */
export function clickChain(part: Instance): Instance[] {
  const chain: Instance[] = [part];
  for (let p = part.parent; p && !CONTAINERS.has(p.className) && p.className !== "DataModel"; p = p.parent) {
    if (p.className === "Model") chain.unshift(p);
  }
  return chain;
}

/** wybiera cel z łańcucha, mając na uwadze to, co już zaznaczone */
export function pickFromChain(chain: Instance[], isSelected: (i: Instance) => boolean, dive: boolean): Instance {
  if (dive) return chain[chain.length - 1];
  for (let k = chain.length - 1; k >= 0; k--) {
    if (isSelected(chain[k])) return chain[Math.min(k + 1, chain.length - 1)];
  }
  return chain[0];
}

/** pozycja klocka jako V3 */
export const posOf = (i: Instance): V3 => i.vec3("Position");
export const sizeOf = (i: Instance): V3 => i.vec3("Size");
