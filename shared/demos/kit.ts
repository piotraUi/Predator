// Wspólne klocki dla przykładowych gier: wstawianie sprawdzonych budowli z biblioteki (shared/blueprints)
// w dowolne miejsce świata z obrotem, proste latarnie i drzewa oraz dźwięki efektów.
import { Rng, Scene, type Spec } from "../blueprints/core.ts";
import { REGISTRY } from "../blueprints/registry.ts";
import type { Part } from "../types.ts";
import { makePart, newId } from "../world.ts";

export { synth } from "./candyTycoon.ts";

/** Budowla z biblioteki postawiona w (x, z) i obrócona o yaw (front = -Z przy yaw 0; yaw 180 = front w stronę +Z).
 *  `over` nadpisuje pola wszystkich klocków (np. nazwę modelu), `color` zmienia kolory wg mapy stary->nowy. */
export function stamp(
  parts: Part[],
  id: string,
  x: number,
  z: number,
  yaw = 0,
  o: { opts?: Record<string, unknown>; seed?: number; y?: number; over?: Partial<Part>; skip?: (s: Spec) => boolean; recolor?: Record<string, string>; group?: boolean } = {},
): Part[] {
  const def = REGISTRY[id];
  if (!def) throw new Error("brak budowli: " + id);
  const s = new Scene(x, z, yaw, o.y ?? 0);
  def.build(new Rng(o.seed ?? 1), s, o.opts ?? {});
  const group = o.group ? newId() : undefined;
  const out: Part[] = [];
  for (const sp of s.parts) {
    if (o.skip?.(sp)) continue;
    const { ov, fl, emitter, ...rest } = sp;
    void ov;
    void fl;
    const color = rest.color && o.recolor?.[rest.color] ? o.recolor[rest.color] : rest.color;
    const p = makePart({ ...(rest as Partial<Part>), color, ...(emitter ? { emitter: emitter as Part["emitter"] } : {}), ...(group ? { group } : {}), ...o.over });
    parts.push(p);
    out.push(p);
  }
  return out;
}
