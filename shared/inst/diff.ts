// Różnica między drzewem a zapisem (TreeFile): doprowadza drzewo do stanu zapisu zwykłymi zmianami (ChangeEvent).
// Używane przy: przywracaniu drzewa po teście gry, pełnej synchronizacji współpracy po dołączeniu, odświeżeniu z serwera.
import type { ChangeEvent, InstanceTree, NodeJSON, Origin } from "./instance.ts";
import type { TreeFile } from "./serialize.ts";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

interface Flat {
  node: NodeJSON;
  parent: string;
  index: number;
}

function flatten(nodes: NodeJSON[], parent: string, out: Map<string, Flat>) {
  nodes.forEach((n, index) => {
    out.set(n.id, { node: n, parent, index });
    flatten(n.k ?? [], n.id, out);
  });
}

/** Zmienia drzewo tak, by równało się zapisowi. Zwraca liczbę zastosowanych zmian. Błędy pojedynczych zmian są pomijane. */
export function syncTree(tree: InstanceTree, file: TreeFile, origin: Origin = "remote"): number {
  const target = new Map<string, Flat>();
  flatten(file.nodes, "game", target);
  let count = 0;
  const apply = (ev: ChangeEvent) => {
    try {
      tree.applyChange(ev, origin);
      count++;
    } catch {
      /* zmiana na nieistniejącym obiekcie - pomijamy */
    }
  };
  // 1. nowe obiekty (rodzic przed dzieckiem - kolejność z zapisu)
  for (const [id, f] of target) {
    if (tree.has(id) || !tree.has(f.parent)) continue;
    apply({ t: "create", node: { ...f.node, k: [] }, parent: f.parent, index: f.index });
  }
  // 2. przeniesienia do innego rodzica
  for (const [id, f] of target) {
    const inst = tree.get(id);
    if (!inst || !inst.parent || inst.parent.id === f.parent || !tree.has(f.parent)) continue;
    apply({ t: "move", id, from: inst.parent.id, fromIndex: tree.indexOf(inst), to: f.parent, index: f.index });
  }
  // 3. obiekty, których nie ma w zapisie (tylko najwyższe w usuwanym poddrzewie)
  const gone = tree.findAll((i) => i !== tree.root && !target.has(i.id) && i.parent !== tree.root);
  for (const inst of gone) {
    if (!tree.has(inst.id) || (inst.parent && gone.includes(inst.parent))) continue;
    apply({ t: "destroy", node: tree.toNode(inst), parent: inst.parent!.id, index: tree.indexOf(inst) });
  }
  // 4. kolejność dzieci
  const parents = new Map<string, string[]>();
  for (const [id, f] of target) (parents.get(f.parent) ?? parents.set(f.parent, []).get(f.parent)!).push(id);
  for (const [pid, ids] of parents) {
    const p = tree.get(pid);
    if (!p) continue;
    ids.forEach((id, i) => {
      const inst = tree.get(id);
      if (!inst || inst.parent !== p || p.children[i] === inst) return;
      apply({ t: "move", id, from: pid, fromIndex: tree.indexOf(inst), to: pid, index: i });
    });
  }
  // 5. właściwości i atrybuty
  const rootFlat: Flat = { node: { id: "game", c: "DataModel", p: file.root?.p, a: file.root?.a }, parent: "", index: 0 };
  for (const [id, f] of [["game", rootFlat] as const, ...target]) {
    const inst = tree.get(id);
    if (!inst) continue;
    const have = inst.ownProps();
    const want = f.node.p ?? {};
    for (const k of new Set([...Object.keys(have), ...Object.keys(want)])) {
      if (same(have[k], want[k])) continue;
      apply({ t: "prop", id, name: k, old: have[k] ?? null, value: want[k] ?? null });
    }
    const ha = { ...inst.attributes };
    const wa = f.node.a ?? {};
    for (const k of new Set([...Object.keys(ha), ...Object.keys(wa)])) {
      if (same(ha[k], wa[k])) continue;
      apply({ t: "attr", id, name: k, old: ha[k] ?? null, value: wa[k] ?? null });
    }
  }
  return count;
}
