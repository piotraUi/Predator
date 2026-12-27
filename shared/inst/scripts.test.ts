// Skrypty jako obiekty: klasy, migracja do starego formatu (RunContext, ProximityPrompt).
import assert from "node:assert/strict";
import { test } from "node:test";
import { InstanceTree, treeToWorld, needsTreeExtension, hasClass, canParent } from "./index.ts";

test("klasy skryptowe są zarejestrowane i mają sensowne zasady rodzica", () => {
  for (const c of ["Script", "LocalScript", "ModuleScript", "RemoteEvent", "RemoteFunction", "BindableEvent", "BindableFunction", "ProximityPrompt", "Team"]) assert.ok(hasClass(c), c);
  assert.ok(canParent("ReplicatedStorage", "RemoteEvent"));
  assert.ok(canParent("Part", "ProximityPrompt"));
  assert.ok(!canParent("Workspace", "ProximityPrompt"));
  assert.ok(canParent("Teams", "Team"));
  assert.ok(!canParent("Workspace", "Team"));
});

test("treeToWorld: RunContext = client daje skrypt gracza, ProximityPrompt włącza klikanie klocka", () => {
  const tree = new InstanceTree();
  const part = tree.create("Part", tree.service("Workspace"), { props: { Name: "Drzwi" } });
  tree.create("ProximityPrompt", part, { props: { ActionText: "Otwórz", MaxActivationDistance: 8 } });
  tree.create("Script", tree.service("Workspace"), { props: { Name: "Ef", RunContext: "client", Source: "print(1)" } });
  tree.create("ModuleScript", tree.service("ReplicatedStorage"), { props: { Name: "M", Source: "return 1" } });
  const w = treeToWorld(tree);
  assert.deepEqual(w.parts.find((p) => p.name === "Drzwi")?.click, { text: "Otwórz", distance: 8, prompt: true });
  assert.equal(w.scripts.find((s) => s.name === "Ef")?.side, "client");
  assert.equal(w.scripts.find((s) => s.name === "M")?.enabled, false);
  assert.equal(needsTreeExtension(tree), true, "ModuleScript i ProximityPrompt wymagają pełnego zapisu drzewa");
});
