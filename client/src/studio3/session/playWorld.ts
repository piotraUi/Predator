// Test gry w Studiu: świat do testu zbudowany z drzewa (to samo, co dostaje serwer) i ochrona drzewa przed zmianami w czasie testu.
import type { InstanceTree, TreeFile } from "../../../../shared/inst/index.ts";
import { serializeTree, syncTree, worldWithTree } from "../../../../shared/inst/index.ts";
import type { WorldData } from "../../../../shared/types.ts";
import { makePart } from "../../../../shared/world.ts";

export type V3 = [number, number, number];

/** WorldData do testu. `here` = gracz pojawia się w tym miejscu (zamiast w SpawnLocation) - „Graj tutaj”. */
export function buildPlayWorld(tree: InstanceTree, opts: { here?: V3 } = {}): WorldData {
  const world = structuredClone(worldWithTree(tree));
  if (opts.here) {
    const [x, y, z] = opts.here;
    // jedyny punkt startowy = miejsce kamery (pozostałe spawny wyłączone tylko w kopii do testu)
    for (const p of world.parts) if (p.kind === "spawn") p.kind = "normal";
    world.parts.unshift(makePart({ name: "StartTutaj", kind: "spawn", x, y: y + 0.5, z, sx: 2, sy: 1, sz: 2, transparency: 1, collide: false }));
  }
  return world;
}

/** Zapamiętuje drzewo przed testem i po teście przywraca je dokładnie do tego stanu (zmiany spoza testu też). */
export class TreeGuard {
  private snap: TreeFile;
  constructor(private tree: InstanceTree) {
    this.snap = serializeTree(tree);
  }
  /** czy drzewo różni się od stanu sprzed testu */
  changed(): boolean {
    return JSON.stringify(serializeTree(this.tree)) !== JSON.stringify(this.snap);
  }
  /** przywraca stan sprzed testu; zwraca liczbę cofniętych zmian (bez śladu w historii cofania) */
  restore(): number {
    return this.changed() ? syncTree(this.tree, this.snap, "load") : 0;
  }
}
