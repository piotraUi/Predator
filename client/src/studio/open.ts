// Otwiera Studio 2D albo 3D - zależnie od gry (edytor 2D nie wczytuje silnika 3D).
import type { WorldData, WorldInfo } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { h, toast } from "../ui/dom.ts";
import type { StudioFile } from "./studio.ts";
import { setStudio3, studio3Enabled } from "../studio3/switch.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

export function studioOpenScreen(root: HTMLElement, params: { worldId?: number; file?: StudioFile }, go: Go) {
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), "Wczytywanie Studia…");
  root.append(loading);
  let disposed = false;
  let inner: (() => void) | null = null;
  let switchBtn: HTMLElement | null = null;
  const mount = async (mode: WorldData["mode"], loaded?: { info: WorldInfo; data: WorldData }) => {
    try {
      // Studio 3D v2: wybór wg zasad z studio3/switch.ts (zapamiętany wybór, domyślna wersja, gry z pełnym zapisem drzewa zawsze w nowym)
      const is3d = mode === undefined || mode === "3d";
      const useNew = is3d && studio3Enabled(loaded?.data ?? params.file?.data);
      const screen =
        useNew
          ? (await import("../studio3/studio3.ts")).studio3Screen
          : mode === "wn"
          ? (await import("../studioWn/studioWn.ts")).studioWnScreen
          : mode === "html"
            ? (await import("../studioHtml/studioHtml.ts")).studioHtmlScreen
            : mode === "2d"
            ? (await import("../studio2d/studio2d.ts")).studio2dScreen
            : (await import("./studio.ts")).studioScreen;
      if (disposed) return;
      if (mode === "2d") toast("To stary edytor 2D (Lua). Nowe gry 2D robisz w nowym silniku: Twórz -> Nowa gra -> Gra 2D.", "info");
      loading.remove();
      inner = (screen as (r: HTMLElement, p: unknown, g: Go) => () => void)(root, { ...params, loaded }, go);
      if (is3d && !useNew) {
        // mały przycisk przełączający na nowe Studio (stary Studio działa tak samo jak wcześniej)
        const sw = h("button", { class: "btn small", style: "position:fixed;left:8px;bottom:8px;z-index:50;opacity:.85", title: "Przebudowane Studio 3D: wszystko jest obiektem, jak w Roblox Studio", onClick: () => (setStudio3(true), go("studio", { ...params } as Record<string, unknown>)) }, "Nowe Studio 3D");
        switchBtn = sw;
        root.append(sw);
      }
    } catch (e) {
      toast("Nie udało się wczytać Studia: " + (e as Error).message, "error");
      go("home", { tab: "create" });
    }
  };
  if (params.file) mount(params.file.data.mode);
  else
    api
      .getWorld(params.worldId!)
      .then((r) => {
        if (!disposed) mount(r.data.mode, r);
      })
      .catch((e) => {
        toast(e.message, "error");
        go(params.worldId ? "home" : "offline", { tab: "create" });
      });
  return () => {
    disposed = true;
    inner?.();
    switchBtn?.remove();
    loading.remove();
  };
}
