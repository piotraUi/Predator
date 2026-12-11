// Klocki jako obiekty w skryptach: workspace.Drzwi, Instance.new("Part"), :Clone(), :Destroy().
import type { Part } from "../types.ts";
import { makePart } from "../world.ts";
import { makeUnion } from "../csg.ts";
import type { PartMesh } from "../meshes.ts";
import type { PartHost } from "./objects.ts";
import type { LuaValue } from "./lua.ts";

export const MAX_SCRIPT_PARTS = 2000;
/** materiały Robloxa → materiały Predatora */
const MATERIALS: Record<string, string> = { Neon: "neon", Metal: "metal", DiamondPlate: "metal", CorrodedMetal: "metal", Foil: "metal", Glass: "glass", ForceField: "glass", Ice: "glass" };

export interface PartWorld {
  meshes: Record<string, PartMesh>;
  addMesh(id: string, mesh: PartMesh): void;
  parts: Map<string, Part>;
  /** zmiana klocka będącego w świecie (z walidacją i wysłaniem graczom) */
  change(part: Part, props: Record<string, unknown>): void;
  add(part: Part): void;
  remove(part: Part): void;
  /** czyści właściwości klocka, którego jeszcze nie ma w świecie */
  clean(props: Record<string, unknown>): Partial<Part>;
}

export function partHost(w: PartWorld): PartHost {
  const detached = new Map<string, Part>();
  let counter = 0;
  let created = 0;
  const find = (id: string) => w.parts.get(id) ?? detached.get(id);

  return {
    list: () => [...w.parts.keys()].slice(0, 2000),
    find(name) {
      for (const p of w.parts.values()) if (p.name === name) return p.id;
      return null;
    },
    get(id, prop) {
      const p = find(id);
      if (!p) return undefined;
      switch (prop) {
        case "Name": return p.name;
        case "Position": return [p.x, p.y, p.z];
        case "Size": return [p.sx, p.sy, p.sz];
        case "Color": return p.color;
        case "Transparency": return p.transparency;
        case "CanCollide": return p.collide;
        case "Rotation": return p.ry;
        case "UsePartColor": return !!p.usePartColor;
        case "MeshId": return p.mesh ?? "";
        case "InWorld": return w.parts.has(id);
        case "Anchored": return !p.dynamic;
        case "Angles": return [p.rx ?? 0, p.ry, p.rz ?? 0];
        default: throw new Error(`klocek nie ma właściwości „${prop}”`);
      }
    },
    set(id, prop, value) {
      const p = find(id);
      if (!p) throw new Error("ten klocek został usunięty");
      const v = value as LuaValue[];
      const keys: Record<string, () => Record<string, unknown>> = {
        Position: () => ({ x: v[0], y: v[1], z: v[2] }),
        Size: () => ({ sx: v[0], sy: v[1], sz: v[2] }),
        Color: () => ({ color: value }),
        Transparency: () => ({ transparency: value }),
        CanCollide: () => ({ collide: value }),
        Rotation: () => ({ ry: value }),
        Angles: () => ({ rx: v[0], ry: v[1], rz: v[2] }),
        Anchored: () => ({ dynamic: !value }),
        Click: () => ({ click: value }),
        UsePartColor: () => ({ usePartColor: !!value }),
        MeshId: () => {
          const mesh = String(value);
          if (!w.meshes[mesh]) throw new Error("MeshId: nie ma takiej siatki w tej grze (modele z Robloxa się nie pobiorą - wgraj .obj / .glb w Studio)");
          return { mesh, exactMesh: true };
        },
        Material: () => ({ material: MATERIALS[String(value)] ?? "plastic" }),
      };
      if (prop === "Name") return void (p.name = String(value).slice(0, 60));
      if (!keys[prop]) throw new Error(`nie można zmienić „${prop}” klocka`);
      if (w.parts.has(id)) w.change(p, keys[prop]());
      else Object.assign(p, w.clean(keys[prop]()));
    },
    create(copyOf) {
      if (++created > MAX_SCRIPT_PARTS) throw new Error(`skrypty stworzyły za dużo klocków (maks. ${MAX_SCRIPT_PARTS})`);
      const id = `lua${Date.now().toString(36)}${(counter++).toString(36)}`;
      const source = copyOf ? find(copyOf) : undefined;
      if (copyOf && !source) throw new Error("ten klocek został usunięty");
      detached.set(id, source ? { ...source, id } : makePart({ id, name: "Part" }));
      detached.get(id)!.id = id;
      return id;
    },
    csg(base, others, negate) {
      const first = find(base);
      const rest = others.map(find).filter((p): p is Part => !!p);
      if (!first || rest.length === 0) throw new Error("UnionAsync / SubtractAsync: podaj klocki, które istnieją");
      if (++created > MAX_SCRIPT_PARTS) throw new Error(`skrypty stworzyły za dużo klocków (maks. ${MAX_SCRIPT_PARTS})`);
      const id = `u${Date.now().toString(36)}${(counter++).toString(36)}`;
      const made = makeUnion(negate ? [first] : [first, ...rest], negate ? rest : [], w.meshes, id);
      w.addMesh(id, made.mesh);
      detached.set(id, made.part);
      return id;
    },
    setParent(id, inWorld) {
      const p = find(id);
      if (!p || inWorld === w.parts.has(id)) return;
      if (inWorld) {
        detached.delete(id);
        w.add(p);
      } else {
        w.remove(p);
        detached.set(id, p);
      }
    },
    destroy(id) {
      const p = w.parts.get(id);
      if (p) {
        w.remove(p);
        created = Math.max(0, created - 1);
      } else if (detached.delete(id)) created = Math.max(0, created - 1);
    },
  };
}
