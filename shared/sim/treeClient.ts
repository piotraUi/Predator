// Skrypty gracza (LocalScript) z drzewa obiektów: gracz dostaje od serwera kopię drzewa BEZ kodu serwera ("init.tree"),
// uruchamia na niej swoje LocalScripty (installInstanceApi side = "client") i na bieżąco stosuje zmiany z serwera (wiadomość "tev").
// Ten sam moduł służy przeglądarce (client/src/game/clientScripts.ts) i testom bez okna.
import { InstanceTree, type ChangeEvent } from "../inst/instance.ts";
import { loadTree, type TreeFile } from "../inst/serialize.ts";
import type { LuaEngine } from "../scripting/lua.ts";
import { installInstanceApi, type InstRuntime } from "../scripting/instRuntime.ts";
import { collectScripts, runTreeScripts, type RunningScripts } from "../scripting/instScripts.ts";
import { MAIN_PLACE } from "../places.ts";

export interface PreparedTree {
  tree: InstanceTree;
  place: string | undefined;
}

/** wczytuje drzewo od serwera; null = gracz nie ma żadnego LocalScriptu do uruchomienia (albo drzewo jest uszkodzone) */
export function prepareTreeClient(file: TreeFile, place?: string): PreparedTree | null {
  try {
    const tree = loadTree(file);
    const p = place && place !== MAIN_PLACE ? place : undefined;
    return collectScripts(tree, "client", p).length ? { tree, place: p } : null;
  } catch {
    return null;
  }
}

export interface TreeClient {
  readonly tree: InstanceTree;
  readonly rt: InstRuntime;
  readonly scripts: RunningScripts;
  /** zmiany drzewa z serwera (wiadomość "tev"): błędna zmiana jest pomijana, reszta wchodzi */
  apply(events: unknown): void;
  dispose(): void;
}

/** engine ma już zainstalowane stare API (installObjects) i funkcje sieci (fireServer...) */
export function startTreeClient(engine: LuaEngine, prepared: PreparedTree): TreeClient {
  const { tree, place } = prepared;
  const rt = installInstanceApi(engine, { tree, side: "client", place });
  const scripts = runTreeScripts(engine, rt);
  return {
    tree,
    rt,
    scripts,
    apply(events) {
      if (!Array.isArray(events)) return;
      for (const ev of events as ChangeEvent[]) {
        try {
          tree.applyChange(ev, "remote");
        } catch {
          /* zmiana dotyczy czegoś, czego ten gracz nie ma (np. obiekt serwera) albo już zastosowanej - pomijamy */
        }
      }
    },
    dispose() {
      scripts.stop();
      rt.dispose();
    },
  };
}
