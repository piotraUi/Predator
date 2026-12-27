// Wstążka: układ zakładek i sekcji z listy poleceń.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createContext } from "../context.ts";
import { registerCoreActions } from "../coreActions.ts";
import { InstanceTree } from "../../../../shared/inst/index.ts";
import { ACTION_ICON, EXTRA, buildRibbon } from "./ribbonModel.ts";
import { PATHS_FOR_TEST } from "./ribbonIcons.test-helper.ts";

test("zakładki w stałej kolejności, sekcje i przyciski według order", () => {
  const tabs = buildRibbon([
    { id: "a", label: "Zielony", ribbon: { tab: "Test", section: "Graj", order: 2 } },
    { id: "b", label: "Pierwszy", ribbon: { tab: "Test", section: "Graj", order: 1 } },
    { id: "c", label: "C", ribbon: { tab: "Plik", section: "Zapis" } },
    { id: "d", label: "D", ribbon: { tab: "Główna", section: "Edycja" } },
    { id: "e", label: "E", ribbon: { tab: "Własna", section: "X" } },
    { id: "bez", label: "Bez wstążki" },
  ]);
  assert.deepEqual(tabs.map((t) => t.name), ["Plik", "Główna", "Test", "Własna"]);
  assert.deepEqual(tabs[2].sections[0].items.map((i) => i.id), ["b", "a"]);
});

test("polecenia fundamentu dostają miejsce na wstążce", () => {
  const { ctx, dispose } = createContext({ root: null as never, tree: new InstanceTree(), docName: "t", headless: true });
  registerCoreActions(ctx);
  const tabs = buildRibbon(ctx.actions.all());
  const glowna = tabs.find((t) => t.name === "Główna")!;
  const ids = glowna.sections.flatMap((s) => s.items.map((i) => i.id));
  for (const id of ["edit.undo", "edit.redo", "edit.delete", "edit.cut", "edit.copy", "edit.paste", "tool.move", "model.group"]) assert.ok(ids.includes(id), id);
  assert.deepEqual(glowna.sections.map((s) => s.name).slice(0, 3), ["Schowek", "Edycja", "Narzędzia"]);
  dispose();
});

test("ikony przycisków istnieją w ui/icons.ts", () => {
  for (const [id, ic] of Object.entries(ACTION_ICON)) assert.ok(PATHS_FOR_TEST.includes(ic), `${id}: ${ic}`);
  assert.ok(Object.keys(EXTRA).length > 0);
});
