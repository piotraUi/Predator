// Moduł "world" - pakiet 6: teren, efekty i światło, dane gry (narzędzia, postacie, animacje, odznaki, produkty).
// Klasy (połączenia, światła, efekty, dźwięki, dane) są w shared/inst/classes/{parts,world,data}.ts;
// fizyka połączeń w shared/rigid.ts. Tu: panele i usługa `terrain`.
import type { Register } from "../modules.ts";
import type { RigSpec } from "../../../../shared/inst/rig.ts";
import { createAnimPanel } from "./animPanel.ts";
import { createCharacterPanel } from "./characterPanel.ts";
import { createDataPanel } from "./dataPanel.ts";
import { insertRig } from "./rigActions.ts";
import { createRigPanel } from "./rigPanel.ts";
import { createEffectsPanel } from "./effectsPanel.ts";
import { createTerrainPanel, createTerrainService } from "./terrainPanel.ts";

export const register: Register = (ctx) => {
  const terrain = createTerrainService(ctx);
  const offs: (() => void)[] = [ctx.provide("terrain", terrain)];

  offs.push(ctx.tools.register({ id: "terrain", label: "Teren", icon: "terrain", cursor: "crosshair" }));
  ctx.panels.register({ id: "terrain", title: "Teren", icon: "terrain", defaultDock: "right", order: 40, hiddenByDefault: true, phone: "tools", create: (host) => createTerrainPanel(host, terrain) });
  ctx.panels.register({ id: "effects", title: "Efekty i światło", icon: "particles", defaultDock: "right", order: 41, hiddenByDefault: true, phone: "tools", create: createEffectsPanel });
  ctx.panels.register({ id: "gamedata", title: "Dane gry", icon: "tool", defaultDock: "right", order: 42, hiddenByDefault: true, phone: "tools", create: createDataPanel });

  // Rig Builder: postacie (rigi), edytor postaci, edytor animacji
  ctx.panels.register({ id: "rigs", title: "Postacie", icon: "person", defaultDock: "right", order: 43, hiddenByDefault: true, phone: "tools", create: createRigPanel });
  ctx.panels.register({ id: "character", title: "Edytor postaci", icon: "person", defaultDock: "right", order: 44, hiddenByDefault: true, phone: "tools", create: createCharacterPanel });
  ctx.panels.register({ id: "animation", title: "Edytor animacji", icon: "run", defaultDock: "bottom", order: 45, hiddenByDefault: true, phone: "tools", create: createAnimPanel });

  const open = (id: string) => () => ctx.bus.emit("panel:open", { id });
  offs.push(
    ctx.actions.register({ id: "world.terrain", label: "Teren", icon: "terrain", ribbon: { tab: "Świat", section: "Teren", order: 1, size: "large" }, run: open("terrain") }),
    ctx.actions.register({ id: "world.effects", label: "Efekty i światło", icon: "particles", ribbon: { tab: "Świat", section: "Efekty", order: 1, size: "large" }, run: open("effects") }),
    ctx.actions.register({ id: "world.data", label: "Dane gry", icon: "tool", ribbon: { tab: "Świat", section: "Dane", order: 1, size: "large" }, run: open("gamedata") }),
    ctx.actions.register({
      id: "rig.insert", label: "Wstaw postać", icon: "person", ribbon: { tab: "Główna", section: "Wstaw", order: 5, size: "large" },
      // z argumentem (RigSpec) wstawia od razu w środku widoku; bez - otwiera panel wyboru ciała, wyglądu i zachowania
      run: (c, arg) => (arg && typeof arg === "object" ? void insertRig(c, arg as RigSpec) : c.bus.emit("panel:open", { id: "rigs" })),
    }),
    ctx.actions.register({ id: "rig.characters", label: "Postacie", icon: "person", ribbon: { tab: "Świat", section: "Postacie", order: 1, size: "large" }, run: open("rigs") }),
    ctx.actions.register({ id: "rig.character-editor", label: "Edytor postaci", icon: "palette", ribbon: { tab: "Świat", section: "Postacie", order: 2, size: "large" }, run: open("character") }),
    ctx.actions.register({ id: "rig.animation-editor", label: "Edytor animacji", icon: "run", ribbon: { tab: "Świat", section: "Postacie", order: 3, size: "large" }, run: open("animation") }),
    ctx.actions.register({
      id: "world.terrain.flat", label: "Płaski teren", icon: "terrain", ribbon: { tab: "Świat", section: "Teren", order: 2 },
      run: async (c) => {
        const { createFlat, terrainOf } = await import("./terrainTools.ts");
        if (!terrainOf(c.tree)) createFlat(c.tree);
        c.bus.emit("panel:open", { id: "terrain" });
      },
    }),
  );
  return () => offs.forEach((f) => f());
};
