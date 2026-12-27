// Moduł "session" - pakiet 7: test gry, zapis i publikacja, cofanie (panel Historia), współpraca, wtyczki, asystent AI i MCP, telefon i pad.
import type { Register } from "../modules.ts";
import { h } from "../../ui/dom.ts";
import "./session.css";
import { registerSessionActions } from "./actions.ts";
import { createAiHost, openTreeAssistant, registerTreeMcpHost } from "./ai.ts";
import { startCollab } from "./collab.ts";
import { historyPanel } from "./historyPanel.ts";
import { getSessionInit } from "./init.ts";
import { createPlaytest } from "./playtest.ts";
import { createSaveController } from "./saveload.ts";
import { mountPhoneBar, startPadActions } from "./shell.ts";

export const register: Register = (ctx) => {
  const init = getSessionInit(ctx);
  if (!init) return;
  const cleanups: (() => void)[] = [];

  const save = createSaveController(ctx, init);
  cleanups.push(save.dispose, ctx.provide("session", save));
  const play = createPlaytest(ctx);
  cleanups.push(play.dispose, ctx.provide("playtest", play));

  cleanups.push(ctx.panels.register(historyPanel(ctx)));

  // asystent AI w oknie nad widokiem
  let box: HTMLElement | null = null;
  let closeAssistant: (() => void) | null = null;
  const docKey = init.worldId !== undefined ? "w" + init.worldId : "f:" + init.meta.name;
  const aiHost = createAiHost(ctx, docKey, () => ctx.service("session"));
  const openAssistant = () => {
    if (box) {
      closeAssistant?.();
      return;
    }
    box = h("div", { class: "s3-assistant" });
    ctx.root.append(box);
    closeAssistant = openTreeAssistant(ctx, box, aiHost, () => {
      box?.remove();
      box = null;
      closeAssistant = null;
    });
  };
  cleanups.push(ctx.provide("assistant", { open: openAssistant }), () => closeAssistant?.());

  cleanups.push(registerSessionActions(ctx, save, openAssistant, () => init.go("home", { tab: "create" })));
  cleanups.push(registerTreeMcpHost(ctx, () => ctx.service("session")));
  cleanups.push(startPadActions(ctx), mountPhoneBar(ctx));
  if (init.worldId !== undefined) cleanups.push(startCollab(ctx, init.worldId).dispose);
  // kopia zapasowa po poprzedniej sesji (po złożeniu układu okien, żeby okienko nie zniknęło pod ładowaniem)
  window.setTimeout(() => void save.checkBackup(), 800);

  return () => cleanups.splice(0).reverse().forEach((c) => {
    try {
      c();
    } catch (e) {
      console.error("[studio3/session] sprzątanie:", e);
    }
  });
};
