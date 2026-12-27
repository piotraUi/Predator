import { test } from "node:test";
import assert from "node:assert/strict";
import { demoObby } from "../../../../shared/demos/obby.ts";
import { loadWorldTree, RemoteTree, serializeTree, type InstanceTree } from "../../../../shared/inst/index.ts";
import { InstBridge } from "./bridge.ts";
import { backupApplies, hashText, readBackup, writeBackup, type KvStore } from "./backup.ts";
import { PluginSession } from "./pluginApi.ts";
import { buildPlayWorld, TreeGuard } from "./playWorld.ts";
import { HeadlessRun } from "./headless.ts";

const json = (t: InstanceTree) => JSON.stringify(serializeTree(t));

/** serwer: RemoteTree + rozsyłanie do pozostałych klientów (synchronicznie) */
function room(n: number) {
  const hub = new RemoteTree(demoObby());
  const trees = Array.from({ length: n }, () => loadWorldTree(hub.toWorld()));
  const bridges: InstBridge[] = [];
  const deliver = (i: number, type: string, payload: unknown) => {
    if (type === "inst:hello") return void bridges[i].receive("inst:sync", { file: hub.file(), seq: hub.seq });
    if (type === "inst") {
      const r = hub.apply((payload as { changes: unknown }).changes);
      if (r.changed) bridges.forEach((b, j) => j !== i && b.receive("inst", { from: "x", seq: hub.seq, changes: r.accepted }));
      if (r.rejected) bridges[i].receive("inst:sync", { file: hub.file(), seq: hub.seq });
    }
  };
  trees.forEach((t, i) => bridges.push(new InstBridge(t, { send: (ty, p) => deliver(i, ty, p), schedule: (fn) => (fn(), () => {}) })));
  bridges.forEach((b) => b.hello());
  return { hub, trees, bridges };
}

test("współpraca: dwóch twórców, edycje, cofanie i usuwanie zbiegają do tego samego stanu", () => {
  const { hub, trees } = room(2);
  const [a, b] = trees;
  const ws = (t: InstanceTree) => t.service("Workspace");
  const p = ws(a).children.find((c) => c.className === "Part")!;
  a.setProp(p, "Name", "AAA");
  const n = b.create("Part", ws(b), { props: { Name: "BBB" } });
  assert.equal(b.get(p.id)!.name, "AAA");
  assert.ok(a.get(n.id));
  a.destroy(n.id);
  assert.ok(!b.has(n.id));
  assert.equal(json(a), json(b));
  assert.equal(json(hub.tree), json(a));
});

test("współpraca: zmiana na obiekcie usuniętym przez kogoś innego nie psuje drzewa", () => {
  const { trees } = room(2);
  const [a, b] = trees;
  const p = a.service("Workspace").children.find((c) => c.className === "Part")!;
  a.destroy(p.id);
  // b jeszcze ma obiekt? (dostał usunięcie) - symulujemy opóźnienie: ustawiamy właściwość po stronie b na usuniętym
  assert.equal(b.has(p.id), false);
  assert.throws(() => b.setProp(p.id, "Name", "x"));
  assert.equal(json(a), json(b));
});

test("kopia zapasowa: zapis, odczyt, zastosowanie tylko dla tej samej wersji bazowej", () => {
  const m = new Map<string, string>();
  const store: KvStore = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  const base = hashText("A");
  assert.ok(writeBackup(store, "w1", { at: 1, base, tree: "B" }));
  const b = readBackup(store, "w1");
  assert.ok(backupApplies(b, base, "A"));
  assert.ok(!backupApplies(b, hashText("inna"), "A"), "gra zmieniła się gdzie indziej");
  assert.ok(!backupApplies(b, base, "B"), "to samo co teraz");
  assert.equal(readBackup(store, "brak"), null);
  m.set("studio3.backup.zly", "{śmieci");
  assert.equal(readBackup(store, "zly"), null);
});

test("wtyczki: API drzewa, limity, begin/end jako jeden krok", () => {
  const t = loadWorldTree(demoObby());
  const logs: string[] = [];
  const s = new PluginSession({ tree: t, selection: () => [], log: (x) => logs.push(x), toast: () => {} });
  let batches = 0;
  t.onBatch(() => batches++);
  const ws = (s.call("find", [{ class: "Workspace" }]) as { id: string }[])[0].id;
  s.call("begin", ["Schody"]);
  const model = s.call("create", ["Model", ws, { Name: "Schody" }]) as string;
  for (let i = 0; i < 5; i++) s.call("create", ["Part", model, { Position: [0, i, 0] }]);
  s.call("end", []);
  assert.equal(batches, 1);
  assert.equal(t.get(model)!.children.length, 5);
  assert.throws(() => s.call("create", ["Part", "nie-ma", {}]), /nie ma takiego/);
  assert.throws(() => s.call("create", ["NieMaKlasy", ws, {}]));
  assert.throws(() => s.call("destroy", ["Workspace"]), /usług/);
  s.call("begin", ["niedomknięte"]);
  s.call("set", [model, "Name", "X"]);
  s.finish();
  assert.equal(t.inBatch, false);
  assert.equal(s.call("addPart", [{ name: "Stary", x: 1, y: 2, z: 3, color: "#ff0000" }]), true);
  for (let i = 0; i < 400; i++) {
    try {
      s.call("create", ["Part", ws, {}]);
    } catch (e) {
      assert.match((e as Error).message, /najwyżej 300/);
      return;
    }
  }
  assert.fail("limit nie zadziałał");
});

test("test gry: świat z drzewa, 'tutaj' zostawia jeden spawn, strażnik przywraca drzewo", () => {
  const t = loadWorldTree(demoObby());
  const w = buildPlayWorld(t, { here: [10, 0, 20] });
  const spawns = w.parts.filter((p) => p.kind === "spawn");
  assert.equal(spawns.length, 1);
  assert.equal(spawns[0].x, 10);
  const g = new TreeGuard(t);
  assert.equal(g.changed(), false);
  const before = json(t);
  const p = t.service("Workspace").children.find((c) => c.className === "Part")!;
  t.setProp(p, "Name", "zepsute");
  t.destroy(t.service("Workspace").children[1]);
  assert.equal(g.changed(), true);
  assert.ok(g.restore() > 0);
  assert.equal(json(t), before);
});

test("Uruchom: serwer z kilkoma graczami działa bez okna i kończy się czysto", () => {
  const t = loadWorldTree(demoObby());
  const logs: string[] = [];
  let cb: (() => void) | null = null;
  const run = new HeadlessRun(buildPlayWorld(t), { players: 3, onLog: (_l, x) => logs.push(x), schedule: (fn) => ((cb = fn), () => {}) });
  assert.equal(run.sids.length, 3);
  for (let i = 0; i < 40; i++) cb!();
  assert.ok(run.seconds >= 1.9);
  run.dispose();
});
