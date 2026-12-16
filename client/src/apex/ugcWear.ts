// Apex: czapki, włosy i rzeczy na plecy zrobione przez graczy (klocki i siatka .obj) - rysowane przy głowie / tułowiu
// w układzie bryły, tak samo jak w Babylonie (engine/avatar.ts). Dane wczytują się w tle (engine/ugcItems.ts);
// dopóki ich nie ma, nic nie jest rysowane.
import type { Avatar } from "../../../shared/types.ts";
import { UGC_ATTACH, type UgcAccessory } from "../../../shared/ugcItem.ts";
import { ugcAccessory, isUgcItem, ugcKindOf } from "../engine/ugcItems.ts";
import { apply3, mul3, rotX, rotY, rotZ, type V3 } from "./math.ts";
import { MAT, rgb, type Renderer } from "./renderer.ts";
import { partMesh } from "./worldMeshes.ts";
import { stretch, type WearFrame } from "./wear.ts";

type Rgb = [number, number, number];
type Box = (shape: string, rot: number[], pos: V3, size: V3, color: Rgb, alpha?: number, mat?: number) => void;
const DEG = Math.PI / 180;
const euler = (x: number, y: number, z: number) => mul3(rotY(y * DEG), mul3(rotX(x * DEG), rotZ(z * DEG)));

/** siatki zarejestrowane w rendererze (klucz = id przedmiotu) */
const meshes = new WeakMap<Renderer, Map<string, { keys: string[]; colors: (Rgb | null)[] }>>();

function meshFor(r: Renderer, id: string, acc: UgcAccessory) {
  let m = meshes.get(r);
  if (!m) meshes.set(r, (m = new Map()));
  const hit = m.get(id);
  if (hit) return hit;
  const def = acc.mesh!.m;
  const base = "ugcacc:" + id;
  let out: { keys: string[]; colors: (Rgb | null)[] };
  if (def.c?.length) {
    // osobna siatka na każdy kolor z pliku .mtl
    let from = 0;
    out = { keys: [], colors: [] };
    def.c.forEach(([color, count], k) => {
      r.registerMesh(`${base}#${k}`, partMesh(def, from, count));
      out.keys.push(`${base}#${k}`);
      out.colors.push(rgb(color));
      from += count;
    });
  } else {
    r.registerMesh(base, partMesh(def));
    out = { keys: [base], colors: [null] };
  }
  m.set(id, out);
  return out;
}

export class UgcWear {
  private constructor(private ids: string[]) {}

  /** null = awatar nie ma rzeczy graczy (zwykła ścieżka bez kosztów) */
  static for(_r: Renderer, a: Pick<Avatar, "hat" | "hair" | "back">, _alive: () => boolean): UgcWear | null {
    const ids = [a.hair, a.hat, a.back].filter((id): id is string => isUgcItem(id) && ugcKindOf(id) !== "anim");
    return ids.length ? new UgcWear(ids) : null;
  }

  /** `head` = czy rysować rzeczy przy głowie (pierwsza osoba, znikanie) */
  draw(r: Renderer, f: WearFrame, head: boolean, box: Box) {
    for (const id of this.ids) {
      const acc = ugcAccessory(id);
      const kind = ugcKindOf(id);
      if (!acc || !kind || kind === "anim") continue;
      const at = UGC_ATTACH[kind];
      if (at === "head" && !head) continue;
      const rot = at === "head" ? f.headRot : f.torsoRot;
      const pos = at === "head" ? f.headPos : f.torsoPos;
      const s = f.s;
      // rzecz zrobiona dla klasycznej głowy / tułowia, dopasowana do bryły tego ciała (shared/rig.ts wearScale)
      const k = (at === "head" ? f.hk : f.tk) ?? [1, 1, 1];
      const place = (p: V3): V3 => {
        const o = apply3(rot, [p[0] * s * k[0], p[1] * s * k[1], p[2] * s * k[2]]);
        return [pos[0] + o[0], pos[1] + o[1], pos[2] + o[2]];
      };
      for (const q of acc.parts) {
        const lr = euler(q.r[0], q.r[1], q.r[2]);
        const st = stretch(lr, k);
        box(q.shape, mul3(rot, lr), place(q.p), [q.s[0] * s * st[0], q.s[1] * s * st[1], q.s[2] * s * st[2]], f.tint(rgb(q.color)), 1, q.neon ? MAT.neon : MAT.plastic);
      }
      const m = acc.mesh;
      if (m) {
        const reg = meshFor(r, id, acc);
        const lr = euler(m.r[0], m.r[1], m.r[2]);
        const st = stretch(lr, k);
        const R = mul3(rot, lr);
        const p = place(m.p);
        reg.keys.forEach((key, i) => r.drawBox(key, R, p, [m.s[0] * s * st[0], m.s[1] * s * st[1], m.s[2] * s * st[2]], f.tint(reg.colors[i] ?? rgb(m.color)), 1, MAT.plastic));
      }
    }
  }
}

/** zapomina siatkę podglądu (kreator zmienił model pod tym samym id) */
export function forgetUgcMesh(r: Renderer, id: string) {
  const m = meshes.get(r)?.get(id);
  if (!m) return;
  r.deleteMeshes("ugcacc:" + id);
  meshes.get(r)!.delete(id);
}
