// Współpraca: serwerowy "arbiter" drzewa. Trzyma własne drzewo gry, sprawdza zmiany od twórców (schemat, zasady rodziców,
// limity) i zwraca tylko te zmiany, które naprawdę weszły (w kolejności serwera) - tylko je wolno rozesłać dalej.
import type { WorldData } from "../types.ts";
import { InstanceTree, InstError, type ChangeEvent } from "./instance.ts";
import { loadWorldTree, needsTreeExtension, treeToWorld } from "./migrate.ts";
import { serializeTree, type TreeFile } from "./serialize.ts";
import { getClass, resolveClassName } from "./schema.ts";

export const MAX_REMOTE_CHANGES = 400;
export const MAX_REMOTE_NODES = 3000;

const countNodes = (n: { k?: unknown[] }): number => 1 + ((n.k as { k?: unknown[] }[] | undefined) ?? []).reduce((s, c) => s + countNodes(c), 0);

export class RemoteTree {
  readonly tree: InstanceTree;
  /** numer ostatniej przyjętej operacji (rośnie o 1 na każdą przyjętą paczkę) */
  seq = 0;
  constructor(world: WorldData) {
    this.tree = loadWorldTree(world);
  }

  /** Stosuje paczkę zmian od twórcy. Zwraca zmiany, które faktycznie weszły (mogą różnić się od wysłanych: przycięte wartości). */
  apply(raw: unknown): { accepted: ChangeEvent[]; rejected: number; changed: boolean } {
    const out: ChangeEvent[] = [];
    let rejected = 0;
    if (!Array.isArray(raw)) return { accepted: out, rejected: 1, changed: false };
    const list = raw.slice(0, MAX_REMOTE_CHANGES);
    if (raw.length > list.length) rejected += raw.length - list.length;
    const t = this.tree;
    const off = t.onBatch((b) => out.push(...b.changes));
    try {
      t.batch("remote", () => {
        for (const ev of list) {
          try {
            if (!this.one(ev as ChangeEvent)) rejected++;
          } catch {
            rejected++;
          }
        }
      }, "remote");
    } finally {
      off();
    }
    if (out.length) this.seq++;
    return { accepted: out, rejected, changed: out.length > 0 };
  }

  private one(ev: ChangeEvent): boolean {
    const t = this.tree;
    if (!ev || typeof ev !== "object") return false;
    switch (ev.t) {
      case "prop": {
        if (typeof ev.id !== "string" || typeof ev.name !== "string") return false;
        if (ev.value === null) t.resetProp(ev.id, ev.name);
        else if (t.trySetProp(ev.id, ev.name, ev.value) !== null) return false;
        return true;
      }
      case "attr":
        if (typeof ev.id !== "string" || typeof ev.name !== "string" || ev.name.length > 80) return false;
        t.setAttr(ev.id, ev.name, ev.value);
        return true;
      case "move":
        t.setParent(ev.id, ev.to, ev.index);
        return true;
      case "destroy":
        t.destroy(ev.node.id);
        return true;
      case "create": {
        const n = ev.node;
        if (!n || typeof n.id !== "string" || typeof n.c !== "string" || typeof ev.parent !== "string") return false;
        const cn = resolveClassName(n.c);
        if (!cn) return false;
        const def = getClass(cn);
        if (def.abstract || def.service || countNodes(n) > MAX_REMOTE_NODES) return false;
        const p = t.get(ev.parent);
        if (!p) return false;
        // paste sprawdza zasady rodzica, ale nadaje nowe id - tu id ma zostać, więc najpierw sprawdzamy rodzica przez create
        const probe = t.create(cn, p, { id: n.id, props: n.p, attrs: n.a, index: ev.index });
        for (const k of n.k ?? []) {
          try {
            t.importNode(k, probe);
          } catch {
            /* dziecko z zajętym id - pomijamy */
          }
        }
        return true;
      }
      default:
        return false;
    }
  }

  file(): TreeFile {
    return serializeTree(this.tree);
  }

  /** WorldData do zapisu w bazie: stare pola + (gdy trzeba) pełne drzewo */
  toWorld(): WorldData {
    return worldWithTree(this.tree);
  }
}

/**
 * Stan do zapisu / testu: stare pola WorldData z drzewa + pełne drzewo (studio3), gdy stary format by je uciął
 * ALBO gdy gra ma skrypty: wtedy serwer i test gry uruchamiają skrypty na drzewie (API obiektów: Raycast, ClickDetector, Instance.new...),
 * a gry bez tego pola działają starą ścieżką bez zmian.
 */
export function worldWithTree(tree: InstanceTree): WorldData {
  const w = treeToWorld(tree) as WorldData & { studio3?: TreeFile };
  if (tree.ofClass("LuaSourceContainer").length > 0 || needsTreeExtension(tree)) w.studio3 = serializeTree(tree);
  return w;
}

export { InstError };
