// Zapis, wczytanie, publikacja i autozapis gry w Studiu 3D v2. Formaty bez zmian: WorldData (+ pole studio3, gdy drzewo ma więcej niż stary format),
// więc serwer, gra i plik .pgame działają tak samo jak dotąd.
import { fileNameFor, GAME_EXT, makeGameFile, parseGameFile, type GameMeta } from "../../../../shared/gamefile.ts";
import { syncTree, treeToJson, worldWithTree, type TreeFile } from "../../../../shared/inst/index.ts";
import { api } from "../../api.ts";
import { desktop, pickFile, saveTextFile } from "../../files.ts";
import { session as appSession } from "../../state.ts";
import { onServerBreak } from "../../ui/downScreen.ts";
import { ask } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import type { SessionService } from "../services.ts";
import { backupApplies, clearBackup, hashText, readBackup, writeBackup } from "./backup.ts";
import type { SessionInit } from "./init.ts";

class SaveCancelled extends Error {}

export interface SaveController extends SessionService {
  meta: GameMeta;
  readonly online: boolean;
  published: boolean;
  save(quiet?: boolean): Promise<void>;
  upload(): Promise<void>;
  openFile(): Promise<void>;
  confirmLeave(): Promise<boolean>;
  checkBackup(): Promise<void>;
  dispose(): void;
}

export function createSaveController(ctx: StudioContext, init: SessionInit): SaveController {
  const online = init.worldId !== undefined;
  let path = init.file?.path;
  const docKey = online ? "w" + init.worldId : "f:" + (init.file?.fileName ?? init.meta.name);
  const store = typeof localStorage !== "undefined" ? localStorage : undefined;
  let baseHash = hashText(treeToJson(ctx.tree));
  let saving = false;
  const disposers: (() => void)[] = [];

  const ctl: SaveController = {
    async checkBackup() {
      if (!store) return;
      const b = readBackup(store, docKey);
      if (!backupApplies(b, baseHash, treeToJson(ctx.tree))) return void (b && clearBackup(store, docKey));
      if (await ask(`Znaleziono niezapisane zmiany z ${new Date(b.at).toLocaleString("pl-PL")}. Przywrócić je?`, "Przywróć", "Odrzuć")) {
        syncTree(ctx.tree, JSON.parse(b.tree) as TreeFile, "local");
        ctx.notify("Przywrócono niezapisane zmiany (Ctrl+Z je cofnie)", "good");
      } else clearBackup(store, docKey);
    },
    meta: { ...init.meta },
    online,
    published: !!init.published,
    toWorld: () => worldWithTree(ctx.tree),
    async save(quiet = false) {
      if (saving) return;
      saving = true;
      try {
        const data = ctl.toWorld();
        if (online) {
          const res = await api.saveWorld(init.worldId!, { ...ctl.meta, published: ctl.published, data, thumbnail: await thumbnail() });
          if (res.moderation) ctx.notify(res.moderation);
          ctl.published = res.published;
        } else {
          const saved = await saveTextFile(init.file?.fileName ?? fileNameFor(ctl.meta.name, GAME_EXT), makeGameFile(ctl.meta, data), GAME_EXT, path);
          if (!saved) throw new SaveCancelled();
          if (desktop) path = saved;
        }
        baseHash = hashText(treeToJson(ctx.tree));
        if (store) clearBackup(store, docKey);
        ctx.doc.markClean();
        desktop?.setDirty(false);
        if (!quiet) ctx.notify(online ? "Zapisano na serwerze" : "Zapisano plik", "good");
      } catch (e) {
        if (!(e instanceof SaveCancelled)) ctx.notify("Nie udało się zapisać: " + (e as Error).message, "error");
        throw e;
      } finally {
        saving = false;
      }
    },
    async exportFile() {
      const saved = await saveTextFile(fileNameFor(ctl.meta.name, GAME_EXT), makeGameFile(ctl.meta, ctl.toWorld()), GAME_EXT);
      if (saved) ctx.notify("Zapisano plik " + saved.split(/[\\/]/).pop(), "good");
    },
    async publish() {
      if (!online) return ctx.notify("Publikować można grę zapisaną na serwerze (Wyślij na serwer)", "error");
      if (!appSession.user) return ctx.notify("Zaloguj się, żeby publikować", "error");
      if (!ctl.published && !(await ask(`Opublikować grę „${ctl.meta.name}”? Zobaczą ją wszyscy gracze (po sprawdzeniu przez moderację).`, "Opublikuj", "Anuluj"))) return;
      ctl.published = !ctl.published || false;
      try {
        await ctl.save(true);
        ctx.notify(ctl.published ? "Gra jest opublikowana" : "Gra jest ukryta", "good");
      } catch {
        ctl.published = !ctl.published;
      }
    },
    async upload() {
      if (online) return;
      if (!appSession.user) return ctx.notify("Zaloguj się na serwerze, żeby wysłać grę", "error");
      try {
        const w = await api.createWorld(ctl.meta.name);
        await api.saveWorld(w.id, { ...ctl.meta, data: ctl.toWorld() });
        ctx.doc.markClean();
        ctx.notify("Gra wysłana na serwer", "good");
        init.go("studio", { worldId: w.id });
      } catch (e) {
        ctx.notify((e as Error).message, "error");
      }
    },
    async openFile() {
      if (!(await confirmLeave())) return;
      const f = await pickFile([GAME_EXT], "Gra Predator");
      if (!f) return;
      try {
        const { data, ...meta } = parseGameFile(f.text);
        init.go("studio", { file: { meta, data, path: f.path, fileName: f.name } });
      } catch (e) {
        ctx.notify((e as Error).message, "error");
      }
    },
    confirmLeave,
    dispose() {
      disposers.splice(0).forEach((d) => d());
    },
  };

  async function thumbnail(): Promise<string | undefined> {
    try {
      const vp = ctx.service("viewport");
      if (!vp) return undefined;
      const url = await vp.screenshot(640, 360);
      return url.length < 390_000 ? url : undefined;
    } catch {
      return undefined;
    }
  }

  /** pytanie przy wyjściu z niezapisanymi zmianami; true = można wyjść */
  async function confirmLeave(): Promise<boolean> {
    if (!ctx.doc.dirty) return true;
    if (await ask("Zapisać zmiany?", "Zapisz", "Nie zapisuj")) {
      try {
        await ctl.save(true);
      } catch {
        return false;
      }
    }
    return true;
  }

  // ----- autozapis -----
  // gra z serwera: co 60 s, gdy są zmiany; plik: kopia w przeglądarce co 5 s po zmianie (plik zapisuje się tylko na życzenie)
  let backupTimer = 0;
  let autoTimer = 0;
  disposers.push(
    ctx.bus.on("doc", ({ dirty }) => {
      desktop?.setDirty(dirty);
      if (!dirty || !store || backupTimer) return;
      backupTimer = window.setTimeout(() => {
        backupTimer = 0;
        if (ctx.doc.dirty) writeBackup(store, docKey, { at: Date.now(), base: baseHash, tree: treeToJson(ctx.tree) });
      }, 5000);
    }),
  );
  if (online) {
    autoTimer = window.setInterval(() => {
      if (ctx.doc.dirty && ctx.service("playtest")?.state !== "running") void ctl.save(true).catch(() => {});
    }, 60_000);
    disposers.push(() => clearInterval(autoTimer), onServerBreak(async () => !ctx.doc.dirty || (await ctl.save(true).then(() => true, () => false))));
  }
  const beforeUnload = (e: BeforeUnloadEvent) => {
    if (ctx.doc.dirty) {
      if (store) writeBackup(store, docKey, { at: Date.now(), base: baseHash, tree: treeToJson(ctx.tree) });
      e.preventDefault();
    }
  };
  addEventListener("beforeunload", beforeUnload);
  disposers.push(() => (removeEventListener("beforeunload", beforeUnload), clearTimeout(backupTimer)));

  return ctl;
}
