// Moduł "panels" - pakiet 3: Eksplorator, Właściwości, Toolbox (usługa "toolbox"), polecenia wstawiania i edycji obiektów.
// Wstążkę, doki i układ okien składa layout.ts (też pakiet 3). Wyjście i widok rejestrują pakiety 5 i 2.
import { propDef } from "../../../../shared/inst/index.ts";
import type { Register } from "../modules.ts";
import { createExplorer } from "./explorer.ts";
import { insertObject, openInsertDialog } from "./insert.ts";
import { createProperties } from "./properties.ts";
import { createToolbox, createToolboxService } from "./toolbox.ts";

export const register: Register = (ctx) => {
  const offs: (() => void)[] = [];
  const svc = createToolboxService(ctx);
  offs.push(ctx.provide("toolbox", svc));

  offs.push(
    ctx.panels.register({ id: "explorer", title: "Eksplorator", icon: "layers", defaultDock: "right", order: 1, phone: "scene", create: (host) => createExplorer(host) }),
    ctx.panels.register({ id: "properties", title: "Właściwości", icon: "sliders", defaultDock: "right", order: 2, phone: "properties", create: (host) => createProperties(host) }),
    ctx.panels.register({ id: "toolbox", title: "Toolbox", icon: "build", defaultDock: "left", order: 1, phone: "tools", create: (host) => createToolbox(host, svc) }),
  );

  const add = (def: Parameters<typeof ctx.actions.register>[0]) => offs.push(ctx.actions.register(def));

  add({ id: "insert.dialog", label: "Wstaw obiekt", shortcut: "Ctrl+I", ribbon: { tab: "Główna", section: "Wstaw", order: 1 }, run: (c) => openInsertDialog(c, c.selection.primary) });
  add({ id: "insert.part", label: "Klocek", ribbon: { tab: "Główna", section: "Wstaw", order: 2 }, run: (c) => void insertObject(c, "Part") });
  add({ id: "insert.script", label: "Skrypt", ribbon: { tab: "Główna", section: "Wstaw", order: 3 }, run: (c) => void insertObject(c, "Script") });
  add({ id: "insert.light", label: "Światło", ribbon: { tab: "Główna", section: "Wstaw", order: 4 }, run: (c) => void insertObject(c, "PointLight", { parent: c.selection.instances.find((i) => i.isA("BasePart")) }) });
  add({
    id: "edit.rename",
    label: "Zmień nazwę",
    shortcut: "F2",
    enabled: (c) => c.selection.size === 1,
    run: (c) => c.bus.emit("request:rename", { id: c.selection.primary!.id }),
  });
  add({
    id: "model.lock",
    label: "Zablokuj",
    shortcut: "Ctrl+L",
    enabled: (c) => c.selection.instances.some((i) => propDef(i.className, "Locked")),
    checked: (c) => c.selection.instances.length > 0 && c.selection.instances.every((i) => i.bool("Locked")),
    ribbon: { tab: "Model", section: "Zachowanie", order: 1 },
    run: (c) => {
      const items = c.selection.instances.filter((i) => propDef(i.className, "Locked"));
      const next = !items.every((i) => i.bool("Locked"));
      c.tree.batch(next ? "Zablokuj" : "Odblokuj", () => items.forEach((i) => c.tree.trySetProp(i, "Locked", next)));
    },
  });
  add({
    id: "model.anchor",
    label: "Zakotwicz",
    enabled: (c) => c.selection.instances.some((i) => propDef(i.className, "Anchored")),
    checked: (c) => c.selection.instances.length > 0 && c.selection.instances.every((i) => i.bool("Anchored", true)),
    ribbon: { tab: "Model", section: "Zachowanie", order: 2 },
    run: (c) => {
      const items = c.selection.instances.filter((i) => propDef(i.className, "Anchored"));
      const next = !items.every((i) => i.bool("Anchored", true));
      c.tree.batch(next ? "Zakotwicz" : "Odkotwicz", () => items.forEach((i) => c.tree.trySetProp(i, "Anchored", next)));
    },
  });
  add({
    id: "model.collide",
    label: "Kolizje",
    enabled: (c) => c.selection.instances.some((i) => propDef(i.className, "CanCollide")),
    checked: (c) => c.selection.instances.length > 0 && c.selection.instances.every((i) => i.bool("CanCollide", true)),
    ribbon: { tab: "Model", section: "Zachowanie", order: 3 },
    run: (c) => {
      const items = c.selection.instances.filter((i) => propDef(i.className, "CanCollide"));
      const next = !items.every((i) => i.bool("CanCollide", true));
      c.tree.batch(next ? "Włącz kolizje" : "Wyłącz kolizje", () => items.forEach((i) => c.tree.trySetProp(i, "CanCollide", next)));
    },
  });

  return () => offs.splice(0).forEach((f) => f());
};
