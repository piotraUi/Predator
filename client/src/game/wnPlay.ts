// Ekran gry 2D silnika Waternelo: odtwarzacz (WebAssembly) w ramce z paskiem Predatora (wyjście, od nowa,
// pełny ekran, zgłoszenie). Paczka gry przychodzi z serwera (GET /worlds/:id/wn) albo ze Studia (test).
import { api } from "../api.ts";
import { session } from "../state.ts";
import { h, toast } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import { wnFrame, type WnFrame } from "../wn/frame.ts";
import { connectWnNet, type WnLobby, type WnNet } from "../wn/net.ts";
import { openWnRooms } from "../wn/rooms.ts";

type Go = (screen: string, params?: Record<string, unknown>) => void;

export interface WnPlayParams {
  worldId?: number;
  /** test ze Studia: paczka bez ponownego pobierania */
  offline?: { name: string; pack: string; maxPlayers?: number; worldId?: number };
  back?: { screen: string; params?: Record<string, unknown> };
  /** pokój do utworzenia albo dołączenia (okno "Pokoje") */
  lobby?: WnLobby;
}

/** czy projekt w paczce włącza grę wieloosobową (project.json: net.enabled) */
function wnNetEnabled(pack: string): boolean {
  try {
    const b64 = (JSON.parse(pack) as { files?: Record<string, string> }).files?.["project.json"];
    if (!b64) return false;
    const cfg = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))) as { net?: { enabled?: unknown } };
    return cfg.net?.enabled === true;
  } catch {
    return false;
  }
}

export function wnPlayScreen(root: HTMLElement, params: WnPlayParams, go: Go) {
  const back = () => go(params.back?.screen ?? "home", params.back?.params);
  const loading = h("div", { class: "loading" }, h("div", { class: "spinner" }), "Wczytywanie gry…");
  const wrap = h("div", { class: "play-screen html-play wn-play" }, loading);
  root.append(wrap);
  let disposed = false;
  let frame: WnFrame | null = null;
  const cleanup: (() => void)[] = [];
  let net: WnNet | null = null;

  const show = (name: string, pack: string, worldId?: number, multiplayer = false) => {
    if (disposed) return;
    loading.remove();
    frame = wnFrame("player", name);
    const f = frame;
    if (multiplayer && worldId) net = connectWnNet(f, worldId, () => {}, params.lobby);
    const bar = h(
      "div",
      { class: "html-bar" },
      h("button", { class: "hud-btn", title: "Wyjdź z gry", onClick: back }, icon("back", 20)),
      h("div", { class: "hud-title" }, name),
      h("button", { class: "hud-btn", title: "Zagraj od nowa", onClick: () => (disposed ? null : restart()) }, icon("rotate", 18)),
      h("button", { class: "hud-btn", title: "Pełny ekran", onClick: () => f.el.requestFullscreen?.().catch(() => toast("Pełny ekran nie jest dostępny", "info")) }, icon("frame", 18)),
      net && !params.offline
        ? h("button", { class: "hud-btn wn-rooms-btn", title: "Pokoje", onClick: () => openWnRooms({ worldId: worldId!, go, back: params.back }) }, icon("globe", 18))
        : null,
      net?.button ?? null,
      worldId && session.user ? h("button", { class: "hud-btn", title: "Zgłoś grę", onClick: async () => (await import("../ui/social.ts")).reportDialog("world", worldId, name) }, icon("flag", 18)) : null,
    );
    // telefon w pionie: gry 2D są szerokie, więc podpowiadamy obrót ekranu
    const portrait = matchMedia("(orientation: portrait) and (pointer: coarse)");
    const hint = h("div", { class: "wn-rotate-hint" }, icon("rotate", 16), "Obróć telefon poziomo, żeby grało się wygodniej");
    const syncHint = () => hint.classList.toggle("hidden", !portrait.matches);
    portrait.addEventListener("change", syncHint);
    cleanup.push(() => portrait.removeEventListener("change", syncHint));
    syncHint();
    wrap.append(bar, hint, f.el);
    if (net) wrap.append(net.panel);
    f.on("error", (t) => toast("Gra: " + t, "error"));
    f.on("quit", () => back());
    // odtwarzacz zgłasza "loaded", gdy czeka na paczkę
    f.once("loaded", 30_000).then(
      () => f.send("play", pack),
      () => toast("Odtwarzacz 2D nie wystartował. Odśwież stronę.", "error"),
    );
    const restart = () => {
      f.el.src = f.el.src;
      f.once("loaded", 30_000).then(() => f.send("play", pack), () => {});
    };
    setTimeout(() => f.el.focus(), 100);
  };

  if (params.offline) show(params.offline.name, params.offline.pack, params.offline.worldId, wnNetEnabled(params.offline.pack));
  else
    api
      .wnGame(params.worldId!)
      .then((g) => {
        show(g.name, g.pack, g.id, g.net?.enabled === true);
        void api.htmlVisit(g.id).catch(() => {});
      })
      .catch((e: Error) => {
        if (disposed) return;
        toast(e.message, "error");
        back();
      });

  return () => {
    disposed = true;
    if (document.fullscreenElement) void document.exitFullscreen();
    cleanup.forEach((c) => c());
    net?.leave();
    frame?.destroy();
    wrap.remove();
  };
}
