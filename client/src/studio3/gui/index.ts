// Moduł "gui" - pakiet 4: GUI jako obiekty, edytor GUI na widoku, SurfaceGui i BillboardGui, rysowanie GUI.
// Edytor (editor.ts) otwiera się jako nakładka na środek Studia; usługa `guiEditor` i prośba `request:gui` otwierają go z zewnątrz.
import type { Register } from "../modules.ts";
import type { GuiEditorService } from "../services.ts";
import { allLayers, createEmptyGui, layerOf } from "../../../../shared/inst/guiRuntime.ts";
import { GuiEditor } from "./editor.ts";
import "./gui.css";

declare module "../services.ts" {
  interface GuiEditorService {
    /** otwiera edytor na GUI zawierającym obiekt (ScreenGui, SurfaceGui, BillboardGui albo dowolny element w środku) */
    editObject?(id: string): void;
    /** zaznaczone elementy GUI w edytorze */
    readonly layers?: () => string[];
  }
}

export const register: Register = (ctx) => {
  const host = (ctx.root.querySelector(".s3-center") as HTMLElement | null) ?? ctx.root;
  const editor = new GuiEditor(ctx, host);

  const service: GuiEditorService = {
    edit: (guiId) => editor.open(guiId),
    stop: () => editor.close(),
    get editing() {
      return editor.editing;
    },
    editObject(id) {
      const i = ctx.tree.get(id);
      const layer = i && layerOf(ctx.tree, i);
      if (layer) editor.open(layer.id, i === layer ? undefined : i.id);
    },
    layers: () => allLayers(ctx.tree).map((l) => l.id),
  };
  const offs = [ctx.provide("guiEditor", service)];

  const first = () => {
    const sel = ctx.selection.primary;
    const l = sel && layerOf(ctx.tree, sel);
    return l ?? allLayers(ctx.tree)[0];
  };
  offs.push(
    ctx.actions.register({
      id: "gui.edit", label: "Edytor GUI", icon: "gui", shortcut: "Ctrl+Shift+G",
      ribbon: { tab: "GUI", section: "Edytor", order: 1 },
      run: (c) => {
        const l = first();
        if (l) editor.open(l.id, c.selection.primary && c.selection.primary !== l ? c.selection.primary.id : undefined);
        else editor.open(createEmptyGui(c.tree, "Nowe GUI"));
      },
    }),
    ctx.actions.register({
      id: "gui.new", label: "Nowe GUI", icon: "gui",
      ribbon: { tab: "GUI", section: "Edytor", order: 2 },
      run: (c) => editor.open(createEmptyGui(c.tree, "Nowe GUI")),
    }),
    ctx.actions.register({
      id: "gui.close", label: "Zamknij edytor GUI", enabled: () => editor.editing !== undefined,
      ribbon: { tab: "GUI", section: "Edytor", order: 3 },
      run: () => editor.close(),
    }),
  );
  return () => {
    for (const o of offs) o();
    editor.dispose();
  };
};
