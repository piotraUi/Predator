// Test gry w Studiu 3D v2: Graj / Graj tutaj (okno gry z istniejącym klientem gry, zasilane z drzewa) oraz Uruchom / Serwer
// (serwer + symulowani gracze bez okna, wyniki w oknie Wyjście). Po teście drzewo wraca do stanu sprzed testu.
import { luaSyntaxError } from "../../../../shared/scripting/lua.ts";
import { h } from "../../ui/dom.ts";
import type { StudioContext } from "../context.ts";
import type { PlaytestService } from "../services.ts";
import { HeadlessRun } from "./headless.ts";
import { buildPlayWorld, TreeGuard, type V3 } from "./playWorld.ts";

declare module "../bus.ts" {
  interface StudioEvents {
    "play:tick": { seconds: number };
  }
}

/** sprawdza składnię skryptów przed testem; błędy trafiają do okna Wyjście (z numerem linii, kliknięcie otwiera skrypt) */
export function lintScripts(ctx: StudioContext): number {
  let bad = 0;
  for (const s of ctx.tree.ofClass("LuaSourceContainer")) {
    if (!s.bool("Enabled", true) || s.str("Language") === "blocks" && !s.str("Source")) continue;
    let err: string | null = null;
    try {
      err = luaSyntaxError(s.str("Source"), s.name);
    } catch {
      /* analizator niedostępny - pomijamy */
    }
    if (!err) continue;
    bad++;
    const m = /:(\d+):/.exec(err);
    ctx.output.log("error", err, s.id, m ? Number(m[1]) : undefined);
  }
  return bad;
}

export function createPlaytest(ctx: StudioContext): PlaytestService & { dispose(): void } {
  let state: PlaytestService["state"] = "idle";
  let guard: TreeGuard | null = null;
  let stopInner: (() => void) | null = null;
  const set = (s: typeof state, mode?: "play" | "here" | "run" | "server") => {
    state = s;
    ctx.bus.emit("play", { state: s, mode });
  };

  async function start(mode: "play" | "here" | "run" | "server", opts: { players?: number } = {}) {
    if (state !== "idle") return;
    set("starting", mode);
    guard = new TreeGuard(ctx.tree);
    try {
      const bad = lintScripts(ctx);
      if (bad) {
        ctx.bus.emit("panel:open", { id: "output" });
        ctx.notify(`${bad} skrypt(ów) ma błąd składni - nie zadziałają (szczegóły w oknie Wyjście)`, "error");
      }
      const cam = ctx.service("viewport")?.getCamera();
      const here: V3 | undefined = mode === "here" && cam ? [cam.target[0], 0, cam.target[2]] : undefined;
      const world = buildPlayWorld(ctx.tree, { here });
      const name = ctx.doc.name;
      if (mode === "play" || mode === "here") {
        const { launchScreen } = await import("../../game/launch.ts");
        const mount = h("div", { class: "s3-playlayer", style: "position:fixed;inset:0;z-index:900;background:#000" });
        document.body.append(mount);
        const stopBtn = h("button", { class: "btn small danger", style: "position:fixed;top:8px;right:8px;z-index:1000;opacity:.9", title: "Zakończ test i wróć do Studia", onClick: () => void stop() }, "■ Stop");
        document.body.append(stopBtn);
        let inner: (() => void) | null = null;
        const mountGame = (params: Record<string, unknown>) => {
          inner?.();
          mount.replaceChildren();
          inner = launchScreen(mount, params as never, (screen, p) => {
            // teleport do innego miejsca gry = ponowne uruchomienie z nowym miejscem; reszta = koniec testu
            if (screen === "play" && p && "offline" in p) mountGame({ ...p, back: { screen: "studio3" } });
            else void stop();
          });
        };
        mountGame({
          offline: {
            name,
            data: world,
            // błędy i print skryptów trafiają do okna Wyjście (błąd z drzewa: kliknięcie otwiera skrypt w linii)
            onLog: (text: string, error: boolean, script?: string, line?: number) => ctx.output.log(error ? "error" : "script", text, script, line),
          },
          back: { screen: "studio3" },
        });
        stopInner = () => {
          inner?.();
          mount.remove();
          stopBtn.remove();
        };
        ctx.output.log("info", mode === "here" ? "Test od miejsca kamery" : "Test gry (Graj)");
      } else {
        const players = Math.max(1, Math.min(8, mode === "run" ? 1 : (opts.players ?? Number(ctx.settings.get("test.players", 3)))));
        ctx.bus.emit("panel:open", { id: "output" });
        ctx.output.log("info", `Uruchomiono serwer gry: ${players} symulowanych graczy (Stop kończy)`);
        const run = new HeadlessRun(world, { players, onLog: (level, text) => ctx.output.log(level, text) });
        let t = 0;
        const tick = window.setInterval(() => {
          t = Math.round(run.seconds);
          ctx.bus.emit("status", { text: `Serwer działa: ${t} s, graczy: ${players}` });
        }, 1000);
        stopInner = () => {
          clearInterval(tick);
          run.dispose();
        };
      }
      set("running", mode);
    } catch (e) {
      ctx.output.log("error", "Test nie wystartował: " + (e as Error).message);
      ctx.notify("Test nie wystartował: " + (e as Error).message, "error");
      await stop();
    }
  }

  async function stop() {
    if (state === "idle" || state === "stopping") return;
    set("stopping");
    try {
      stopInner?.();
    } catch (e) {
      console.error("[studio3] koniec testu:", e);
    }
    stopInner = null;
    // test nie może zostawić śladu w grze: drzewo wraca do stanu sprzed testu
    const undone = guard?.restore() ?? 0;
    guard = null;
    if (undone) ctx.output.log("warn", `Przywrócono ${undone} zmian, które zaszły w drzewie w trakcie testu`);
    ctx.bus.emit("status", { text: `${ctx.tree.size} obiektów` });
    set("idle");
  }

  return { get state() { return state; }, start, stop, dispose: () => void stop() };
}
