// Polecenia sesji: plik (zapis, eksport, otwarcie, publikacja), test gry, wtyczki, asystent AI, panel Historia.
import type { StudioContext } from "../context.ts";
import type { SaveController } from "./saveload.ts";
import { openPluginsDialog } from "./plugins.ts";

export function registerSessionActions(ctx: StudioContext, save: SaveController, openAssistant: () => void, exit: () => void): () => void {
  const offs: (() => void)[] = [];
  const add = (def: Parameters<typeof ctx.actions.register>[0]) => offs.push(ctx.actions.register(def));
  const playing = (c: StudioContext) => c.service("playtest")?.state === "running";
  const idle = (c: StudioContext) => (c.service("playtest")?.state ?? "idle") === "idle";
  const pt = (c: StudioContext) => c.need("playtest");

  add({ id: "file.save", label: "Zapisz", icon: "save", shortcut: "Ctrl+S", pad: "START", enabled: idle, ribbon: { tab: "Główna", section: "Plik", order: 1 }, run: () => void save.save().catch(() => {}) });
  add({ id: "file.export", label: "Zapisz jako plik .pgame", icon: "file", shortcut: "Ctrl+Shift+S", ribbon: { tab: "Główna", section: "Plik", order: 2 }, run: () => void save.exportFile() });
  add({ id: "file.open", label: "Otwórz plik .pgame", icon: "folder", shortcut: "Ctrl+O", ribbon: { tab: "Główna", section: "Plik", order: 3 }, run: () => void save.openFile() });
  add({ id: "file.upload", label: "Wyślij na serwer", icon: "cloud", enabled: () => !save.online, run: () => void save.upload() });
  add({ id: "file.publish", label: "Opublikuj / ukryj grę", icon: "globe", enabled: () => save.online, ribbon: { tab: "Główna", section: "Plik", order: 4 }, run: () => void save.publish() });
  add({ id: "file.close", label: "Zamknij Studio", run: async () => ((await save.confirmLeave()) ? exit() : undefined) });

  add({ id: "play.play", label: "Graj", icon: "play", shortcut: "F5", pad: "Y", enabled: idle, ribbon: { tab: "Test", section: "Test", order: 1, size: "large" }, run: (c) => pt(c).start("play") });
  add({ id: "play.here", label: "Graj tutaj", icon: "target", shortcut: "F7", enabled: idle, ribbon: { tab: "Test", section: "Test", order: 2 }, run: (c) => pt(c).start("here") });
  add({ id: "play.run", label: "Uruchom", icon: "play", shortcut: "F6", enabled: idle, ribbon: { tab: "Test", section: "Test", order: 3 }, run: (c) => pt(c).start("run") });
  add({ id: "play.server", label: "Serwer z kilkoma graczami", icon: "users", shortcut: "F8", enabled: idle, ribbon: { tab: "Test", section: "Test", order: 4 }, run: (c) => pt(c).start("server") });
  add({ id: "play.stop", label: "Stop", icon: "close", shortcut: "Shift+F5", enabled: (c) => !idle(c) || playing(c), ribbon: { tab: "Test", section: "Test", order: 5 }, run: (c) => pt(c).stop() });

  add({ id: "view.history", label: "Historia zmian", icon: "clock", shortcut: "Ctrl+H", ribbon: { tab: "Widok", section: "Okna", order: 20 }, run: (c) => c.bus.emit("panel:open", { id: "history" }) });
  add({ id: "plugins.open", label: "Wtyczki", icon: "layers", ribbon: { tab: "Wtyczki", section: "Wtyczki", order: 1, size: "large" }, run: (c) => openPluginsDialog(c) });
  add({ id: "ai.open", label: "Asystent AI", icon: "ai", shortcut: "Ctrl+Shift+A", ribbon: { tab: "Główna", section: "Asystent", order: 1, size: "large" }, run: () => openAssistant() });
  return () => offs.forEach((o) => o());
}

