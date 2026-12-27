// Operacje edycji na drzewie, każda jako jeden krok cofania (usuń, duplikuj, grupuj, kopiuj / wklej).
// Używają ich Eksplorator, widok 3D, skróty klawiszowe, wtyczki i asystent AI - żeby zachowywały się tak samo.
import { InstError, type Instance, type InstanceTree, type NodeJSON } from "./instance.ts";
import { canParent, isA } from "./schema.ts";

/** zostawia tylko obiekty, których przodek nie jest na liście, i pomija usługi */
export function topLevel(tree: InstanceTree, items: readonly Instance[]): Instance[] {
  const set = new Set(items.map((i) => i.id));
  return items.filter((i) => i !== tree.root && i.parent !== tree.root && !tree.ancestors(i).some((a) => set.has(a.id)));
}

export function deleteInstances(tree: InstanceTree, items: readonly Instance[]): number {
  const list = topLevel(tree, items);
  if (!list.length) return 0;
  tree.batch(list.length === 1 ? `Usuń ${list[0].name}` : `Usuń ${list.length} obiektów`, () => list.forEach((i) => tree.destroy(i)));
  return list.length;
}

export function duplicateInstances(tree: InstanceTree, items: readonly Instance[]): Instance[] {
  const list = topLevel(tree, items);
  if (!list.length) return [];
  return tree.batch(list.length === 1 ? `Duplikuj ${list[0].name}` : `Duplikuj ${list.length} obiektów`, () => list.map((i) => tree.clone(i)));
}

/** Zamyka obiekty w nowym Modelu (domyślnie) w miejscu pierwszego z nich; wszystkie muszą mieć tego samego rodzica. */
export function groupInstances(tree: InstanceTree, items: readonly Instance[], className = "Model"): Instance {
  const list = topLevel(tree, items);
  if (!list.length) throw new InstError("nic nie zaznaczono");
  const parent = list[0].parent!;
  if (list.some((i) => i.parent !== parent)) throw new InstError("grupować można tylko obiekty z tego samego miejsca w drzewie");
  if (!list.every((i) => canParent(className, i.className))) throw new InstError(`nie wszystko da się zamknąć w obiekcie ${className}`);
  return tree.batch("Grupuj", () => {
    const at = parent.children.indexOf(list[0]);
    const m = tree.create(className, parent, { index: at, props: { Name: className === "Model" ? "Model" : className } });
    for (const i of list) tree.setParent(i, m);
    return m;
  });
}

/** Rozbija Model / Folder: dzieci trafiają do rodzica w miejscu grupy. */
export function ungroupInstance(tree: InstanceTree, group: Instance): Instance[] {
  const parent = group.parent;
  if (!parent || parent === tree.root || !(isA(group.className, "Model") || isA(group.className, "Folder"))) throw new InstError("tego nie da się rozgrupować");
  const kids = [...group.children];
  if (!kids.every((k) => canParent(parent.className, k.className))) throw new InstError("dzieci nie pasują do rodzica grupy");
  return tree.batch("Rozgrupuj", () => {
    let at = parent.children.indexOf(group);
    for (const k of kids) tree.setParent(k, parent, at++);
    tree.destroy(group);
    return kids;
  });
}

// ---------- schowek (tekst JSON - działa między kartami i wtyczkami) ----------
export const CLIP_FORMAT = "predator-clip";
export function copyInstances(tree: InstanceTree, items: readonly Instance[]): string {
  const nodes: NodeJSON[] = topLevel(tree, items).map((i) => tree.toNode(i));
  return JSON.stringify({ format: CLIP_FORMAT, version: 1, nodes });
}

/** Wkleja skopiowane obiekty pod `parent` (nowe id). Co nie pasuje do rodzica, jest pomijane; zwraca wklejone. */
export function pasteInstances(tree: InstanceTree, text: string, parent: Instance): Instance[] {
  let data: { format?: string; nodes?: NodeJSON[] };
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (data?.format !== CLIP_FORMAT || !Array.isArray(data.nodes)) return [];
  return tree.batch("Wklej", () => {
    const out: Instance[] = [];
    for (const n of data.nodes!) {
      try {
        out.push(tree.paste(n, parent));
      } catch (e) {
        if (!(e instanceof InstError)) throw e;
      }
    }
    return out;
  });
}
