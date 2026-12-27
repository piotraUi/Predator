// Skrypty gracza (Lua działające w przeglądarce): efekty, klawisze i rozmowa z serwerem przez zdarzenia.
// Tylko kosmetyka i wejście gracza - świat zmienia wyłącznie serwer, a każde fireServer jest tam sprawdzane i ograniczane.
import type { LuaValue, ScriptHost } from "../../../shared/scripting/lua.ts";
import { installObjects, UiTree, type EditorGuiHost } from "../../../shared/scripting/objects.ts";
import { h, toast } from "../ui/dom.ts";
import { UiTreeView } from "../ui/uiTree.ts";
import type { GameConnection } from "./connection.ts";
import type { TreeFile } from "../../../shared/inst/serialize.ts";

export interface ClientScriptCtx {
  conn: GameConnection;
  scripts: { name: string; source: string }[];
  /** skrypty z drzewa obiektów (Studio 3D v2): gdy jest, LocalScripty działają na kopii drzewa zamiast na liście `scripts` */
  tree?: { file: TreeFile; place?: string };
  container: HTMLElement;
  /** GUI z edytora (skrypt gracza może je czytać i zmieniać u siebie) */
  gui?: () => { localHost(): EditorGuiHost; onLocalClick: ((gui: string, el: string, text?: string) => void) | null };
  myName: string;
  myPos(): [number, number, number];
  say(text: string): void;
  setLight(brightness?: number, fog?: number): void;
  setSky(color: string): void;
  setSkybox(id: string): void;
  playSound(name: string): void;
  /** czy wolno przechwytywać klawisze (nie pisze na czacie) */
  keysEnabled(): boolean;
}

export interface ClientScripts {
  dispose(): void;
}

export async function startClientScripts(ctx: ClientScriptCtx): Promise<ClientScripts | null> {
  const { LuaEngine } = await import("../../../shared/scripting/lua.ts");
  const { prepareTreeClient, startTreeClient } = await import("../../../shared/sim/treeClient.ts");
  const prepared = ctx.tree ? prepareTreeClient(ctx.tree.file, ctx.tree.place) : null;
  if (!ctx.scripts.length && !prepared) return null;
  let errored = false;
  // wszystko, co dotyczy serwera i świata, to puste funkcje - skrypt gracza ma tylko własne polecenia
  const host = new Proxy(
    {
      log: (text: string, error = false) => {
        console[error ? "warn" : "log"]("[skrypt gracza]", text);
        if (error && !errored) {
          errored = true;
          toast("Skrypt gracza: " + text.slice(0, 120), "error");
        }
      },
      say: (text: string) => ctx.say(text),
      players: () => [],
      playerName: () => ctx.myName,
    } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (() => null) },
  ) as unknown as ScriptHost;
  const engine = new LuaEngine(host);
  let sent = 0;
  let windowStart = 0;
  const banner = h("div", { class: "client-text hidden" });
  ctx.container.append(banner);
  let bannerTimer = 0;
  engine.defineFunctions({
    fireServer: (name, a, b, c, d, e) => {
      const now = performance.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        sent = 0;
      }
      if (++sent > 25) return;
      const args = [a, b, c, d, e].filter((x) => x !== null && x !== undefined);
      ctx.conn.send("cev", { n: String(name ?? "").slice(0, 40), a: args });
    },
    localSay: (text) => ctx.say(String(text ?? "").slice(0, 200)),
    showText: (text, secs) => {
      banner.textContent = String(text ?? "").slice(0, 120);
      banner.classList.toggle("hidden", !banner.textContent);
      clearTimeout(bannerTimer);
      bannerTimer = window.setTimeout(() => banner.classList.add("hidden"), Math.min(30, Math.max(0.5, typeof secs === "number" ? secs : 3)) * 1000);
    },
    myName: () => ctx.myName,
    getFps: () => fps,
    myPos: () => ctx.myPos(),
    setLightLocal: (b, fog) => ctx.setLight(typeof b === "number" ? b : undefined, typeof fog === "number" ? fog : undefined),
    setSkyLocal: (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) && ctx.setSky(c),
    setSkyboxLocal: (id) => ctx.setSkybox(String(id ?? "")),
    playSoundLocal: (name) => ctx.playSound(String(name ?? "")),
  });
  // klatki na sekundę (licznik FPS w GUI)
  let fps = 0;
  let frames = 0;
  let since = performance.now();
  let raf = 0;
  const countFrame = (now: number) => {
    frames++;
    if (now - since >= 1000) {
      fps = Math.round((frames * 1000) / (now - since));
      frames = 0;
      since = now;
    }
    raf = requestAnimationFrame(countFrame);
  };
  raf = requestAnimationFrame(countFrame);
  const ui = new UiTree();
  const view = new UiTreeView(ctx.container, (id, event, text) => engine.uiEvent(id, event, ctx.myName, text ?? ""));
  const layer = ctx.gui?.();
  if (layer) layer.onLocalClick = (g, e, text) => engine.editorClick(g, e, ctx.myName, text);
  installObjects(engine, { ui, editor: layer?.localHost(), moduleSource: (name) => ctx.scripts.find((s) => s.name === name)?.source });
  const flushUi = () => {
    if (!ui.dirty) return;
    ui.dirty = false;
    view.update(ui.visibleFor(ctx.myName));
  };
  const treeClient = prepared ? startTreeClient(engine, prepared) : null;
  for (const s of ctx.scripts) engine.runScript(s.name, s.source);
  // dopiero po załadowaniu skryptów (zdarzenia z powitania czekają w buforze)
  if (treeClient) ctx.conn.onMessage("tev", ((evs: unknown) => treeClient.apply(evs)) as never);
  ctx.conn.onMessage("sev", ((m: { n: string; a: unknown[] }) => {
    if (m && typeof m.n === "string") engine.fireNet(m.n, Array.isArray(m.a) ? (m.a as LuaValue[]) : []);
  }) as never);
  const timer = window.setInterval(() => {
    engine.tick();
    flushUi();
  }, 50);
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || !ctx.keysEnabled() || (e.target as HTMLElement)?.tagName === "INPUT") return;
    const key = e.code === "Space" ? "SPACE" : e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.code.toUpperCase();
    engine.fireNet("key:" + key);
  };
  window.addEventListener("keydown", onKey);
  return {
    dispose() {
      clearInterval(timer);
      cancelAnimationFrame(raf);
      clearTimeout(bannerTimer);
      window.removeEventListener("keydown", onKey);
      banner.remove();
      view.dispose();
      if (layer) layer.onLocalClick = null;
      treeClient?.dispose();
      engine.close();
    },
  };
}
