// Studio 3D v2: ekran wejściowy. Wczytuje grę do drzewa obiektów, składa kontekst, układ okien i moduły pakietów.
// Stary Studio (client/src/studio/studio.ts) pozostaje bez zmian; wybór robi client/src/studio/open.ts (switch.ts).
import { fileNameFor, GAME_EXT } from "../../../shared/gamefile.ts";
import type { WorldData, WorldInfo } from "../../../shared/types.ts";
import { canMigrate, loadWorldTree, needsTreeExtension } from "../../../shared/inst/index.ts";
import { session as appSession } from "../state.ts";
import { ask, h, toast } from "../ui/dom.ts";
import { useStudioTheme } from "../studioTheme.ts";
import "./studio3.css";
import { createContext } from "./context.ts";
import { registerCoreActions } from "./coreActions.ts";
import { mountLayout } from "./layout.ts";
import { MODULES } from "./modules.ts";
import { setSessionInit } from "./session/init.ts";
import type { RemoteCursor } from "./session/collab.ts";
import { setStudio3 } from "./switch.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

export interface Studio3Params {
  worldId?: number;
  file?: { meta: { name: string; description: string; maxPlayers: number }; data: WorldData; path?: string; fileName?: string };
  loaded?: { info: WorldInfo; data: WorldData };
}

export function studio3Screen(root: HTMLElement, params: Studio3Params, go: Go): () => void {
  const data = params.loaded?.data ?? params.file?.data;
  if (!data || !canMigrate(data)) {
    toast("To nie jest gra 3D - otwórz ją w starym Studiu", "error");
    setStudio3(false);
    go("home", { tab: "create" });
    return () => {};
  }
  const stopTheme = useStudioTheme();
  const meta = params.loaded
    ? { name: params.loaded.info.name, description: params.loaded.info.description, maxPlayers: params.loaded.info.maxPlayers }
    : (params.file?.meta ?? { name: "Nowa gra", description: "", maxPlayers: 8 });
  const name = meta.name;
  const tree = loadWorldTree(data);
  const wrap = h("div", { class: "s3-wrap" });
  const editors = h("span", { class: "s3-editors", title: "Kto jeszcze edytuje tę grę" });
  const body = h("div", { class: "s3-host" });

  const { ctx, dispose } = createContext({ root: body, tree, docName: name, worldId: params.worldId ?? params.loaded?.info.id, notify: (t, k) => toast(t, k) });

  /** wyjście ze Studia: niezapisane zmiany -> pytanie */
  const leave = async (then: () => void) => {
    const s = ctx.service("session") as { confirmLeave?: () => Promise<boolean> } | undefined;
    if (s?.confirmLeave ? await s.confirmLeave() : true) then();
  };
  const toOld = async () => {
    // stare Studio nie zna części drzewa (ModuleScript, zagnieżdżone Modele, nowe GUI...) - uprzedzamy, zanim cokolwiek zgubi
    if (needsTreeExtension(tree) && !(await ask("Ta gra używa rzeczy, których stare Studio nie zna (np. ModuleScript, obiekty w obiektach). Po edycji w starym Studiu mogą zniknąć. Wrócić mimo to?", "Wróć do starego", "Zostań w nowym", true))) return;
    await leave(() => (setStudio3(false), go("studio", params as Record<string, unknown>)));
  };
  // przyciski z dawnego górnego paska trafiają na prawy koniec wstążki (więcej miejsca dla widoku)
  const extras = h(
    "span",
    { class: "s3-extras" },
    editors,
    h("button", { class: "s3-tbtn", title: "Plik .pgame na dysk / telefon", onClick: () => void ctx.run("file.export") }, "Zapisz plik"),
    h("button", { class: "s3-tbtn", onClick: () => void toOld() }, "Stare Studio"),
    h("button", { class: "s3-tbtn", onClick: () => void leave(() => go(appSession.user ? "home" : "offline", appSession.user ? { tab: "create" } : undefined)) }, "Zamknij"),
  );
  wrap.append(body);
  root.append(wrap);

  setSessionInit(ctx, {
    meta,
    worldId: params.worldId ?? params.loaded?.info.id,
    owner: params.loaded ? params.loaded.info.ownerId === appSession.user?.id : undefined,
    published: params.loaded?.info.published,
    file: params.file ? { path: params.file.path, fileName: params.file.fileName ?? fileNameFor(meta.name, GAME_EXT) } : undefined,
    go,
    initial: data,
  });
  for (const w of tree.warnings.slice(0, 5)) ctx.output.log("warn", "Wczytywanie: " + w);
  registerCoreActions(ctx);
  // uchwyt dla testów e2e (scripts/e2e/studio3.mjs) i konsoli twórcy
  (window as unknown as { __studio3?: unknown }).__studio3 = { ctx, go };
  const cleanups: (() => void)[] = [];
  let disposed = false;
  let layout: ReturnType<typeof mountLayout> | null = null;

  // nazwa i znacznik niezapisanych zmian na górnym pasku, współtwórcy jako kolorowe kółka
  cleanups.push(
    ctx.bus.on("collab:presence", ({ editors: list, connected }) => {
      editors.replaceChildren(...list.map((e: RemoteCursor) => h("span", { class: "s3-ed" + (connected ? "" : " off"), style: `background:${e.color}`, title: e.username + (e.selection.length ? " - zaznaczył(a) obiekt" : "") }, e.username.slice(0, 1).toUpperCase())));
    }),
  );

  void (async () => {
    // moduły rejestrują panele i polecenia, dopiero potem układ okien je składa
    for (const m of MODULES) {
      try {
        const mod = await m.load();
        if (disposed) return;
        const off = await mod.register(ctx);
        if (typeof off === "function") cleanups.push(off);
      } catch (e) {
        console.error(`[studio3] moduł ${m.id} nie wystartował:`, e);
        ctx.output.log("error", `Moduł „${m.id}” nie wystartował: ${(e as Error).message}`);
      }
    }
    if (disposed) return;
    layout = mountLayout(ctx, body, { extras: [extras] });
    ctx.bus.emit("status", { text: `${tree.size} obiektów` });
    ctx.history.clear();
    ctx.doc.markClean();
  })();

  return () => {
    disposed = true;
    for (const c of cleanups.splice(0).reverse()) {
      try {
        c();
      } catch (e) {
        console.error("[studio3] sprzątanie modułu:", e);
      }
    }
    layout?.dispose();
    delete (window as unknown as { __studio3?: unknown }).__studio3;
    dispose();
    wrap.remove();
    stopTheme();
  };
}
