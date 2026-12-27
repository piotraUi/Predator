import { test } from "node:test";
import assert from "node:assert/strict";
import { demoObby } from "../demos/obby.ts";
import { TOOLS_TREE } from "../ai/treeTools.ts";
import { History, runTreeTool, TreeToolError, worldToTree, type TreeToolHost } from "./index.ts";

const mk = () => {
  const tree = worldToTree(demoObby());
  const history = new History(tree);
  let sel: string[] = [];
  const host: TreeToolHost = { tree, selection: () => sel, select: (ids) => (sel = ids) };
  return { tree, history, host };
};
const call = (h: TreeToolHost, n: string, a: Record<string, unknown> = {}) => runTreeTool(h, n, a) as Promise<any>;

test("narzędzia drzewa: każde narzędzie z deklaracji ma obsługę i unikalną nazwę", () => {
  const names = TOOLS_TREE.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of ["get_tree", "create_instances", "set_properties", "write_script", "insert_toolbox"]) assert.ok(names.includes(n));
});

test("create_instances: paczka z zagnieżdżeniem przez $key to jeden krok cofania", async () => {
  const { tree, history, host } = mk();
  const before = tree.size;
  const r = await call(host, "create_instances", {
    items: [
      { class: "Model", name: "Dom", key: "d" },
      { class: "Part", name: "Sciana", key: "s", parent: "$d", props: { Size: [4, 3, 1], Position: [0, 1.5, 0], Color: "#ff0000" } },
      { class: "PointLight", parent: "$s" },
    ],
  });
  assert.equal(r.created, 3);
  assert.equal(tree.size, before + 3);
  assert.equal(history.depth, 1);
  history.undo();
  assert.equal(tree.size, before);
});

test("create_instances: błąd w jednym elemencie cofa całą paczkę i wskazuje który", async () => {
  const { tree, host } = mk();
  const before = tree.size;
  await assert.rejects(() => call(host, "create_instances", { items: [{ class: "Part", name: "ok" }, { class: "Part", name: "zle", props: { Size: "duże" } }] }), (e: Error) => e instanceof TreeToolError && /items\[1\]/.test(e.message));
  assert.equal(tree.size, before, "cała paczka wycofana");
});

test("set_properties: zła nazwa właściwości zwraca listę poprawnych", async () => {
  const { tree, host } = mk();
  const p = tree.service("Workspace").children.find((c) => c.className === "Part")!;
  await call(host, "set_properties", { id: p.id, props: { Transparency: 0.4 } });
  assert.equal(tree.get(p.id)!.num("Transparency"), 0.4);
  await assert.rejects(() => call(host, "set_properties", { id: p.id, props: { Przezroczystosc: 1 } }), /Właściwości klasy Part/);
});

test("find_instances / get_tree / get_properties / describe_class / write_script", async () => {
  const { tree, host } = mk();
  const f = await call(host, "find_instances", { class: "BasePart", limit: 5 });
  assert.ok(f.total >= f.shown && f.shown === 5);
  const t = await call(host, "get_tree", { id: "Workspace", depth: 1, max: 20 });
  assert.equal(t.class, "Workspace");
  const g = await call(host, "get_properties", { id: f.instances[0].id, props: ["Size", "Name"] });
  assert.ok(g.props.Size);
  const d = await call(host, "describe_class", { class: "Part" });
  assert.ok(d.properties.some((p: any) => p.name === "Size"));
  const w = await call(host, "write_script", { name: "Test", source: "print('hej')" });
  const rd = await call(host, "read_script", { id: w.id });
  assert.match(rd.source, /1\| print/);
  assert.equal(tree.get(w.id)!.className, "Script");
  await assert.rejects(() => call(host, "get_tree", { id: "nie-ma-takiego" }), TreeToolError);
});

test("clone_instance z przesunięciem, move_instance, destroy_instance", async () => {
  const { tree, host } = mk();
  const p = tree.service("Workspace").children.find((c) => c.className === "Part")!;
  const r = await call(host, "clone_instance", { id: p.id, count: 3, offset: [10, 0, 0] });
  assert.equal(r.created.length, 3);
  const m = await call(host, "create_instance", { class: "Folder", name: "F" });
  await call(host, "move_instance", { ids: r.created.map((c: any) => c.id), parent: m.created.id });
  assert.equal(tree.get(m.created.id)!.children.length, 3);
  await call(host, "destroy_instance", { id: m.created.id });
  assert.ok(!tree.has(m.created.id));
});
