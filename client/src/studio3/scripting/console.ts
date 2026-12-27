// Pasek poleceń Studia: wykonuje linię Lua na drzewie obiektów edytora (jak okno poleceń w Roblox Studio).
// Zmiany robione przez komendę trafiają do cofania (origin "local"), wynik print() ląduje w oknie Wyjście.
import type { InstanceTree } from "../../../../shared/inst/index.ts";
import { LuaEngine, luaSyntaxError, type ScriptHost } from "../../../../shared/scripting/lua.ts";
import { installObjects, UiTree } from "../../../../shared/scripting/objects.ts";
import { installInstanceApi, instErrorText, type InstRuntime } from "../../../../shared/scripting/instRuntime.ts";

export interface ConsoleOut {
  (level: "info" | "warn" | "error" | "script", text: string, source?: string, line?: number): void;
}

export class StudioConsole {
  private engine: LuaEngine;
  private rt: InstRuntime;
  private timer = 0;
  constructor(tree: InstanceTree, private out: ConsoleOut) {
    const noop = () => {};
    const host = {
      say: (t: string) => this.out("script", t),
      log: (t: string, e?: boolean) => this.out(e ? "error" : "script", t),
      tell: noop, setPart: noop, movePart: noop, getPart: () => null, kill: noop, teleport: noop, playerName: (p: string) => p,
      players: () => [], playerPosition: () => ({ x: 0, y: 0, z: 0 }), getScore: () => 0, setScore: noop, setSpeed: noop, setJump: noop,
      giveTool: () => false, removeTool: noop, hasTool: () => false, damage: noop, heal: noop, getHealth: () => 100, setHealth: noop,
      setCharacter: noop, playAnimation: noop, stopAnimation: noop, npcAnimation: noop, setSky: noop,
    } as unknown as ScriptHost;
    this.engine = new LuaEngine(host);
    installObjects(this.engine, { ui: new UiTree(), moduleSource: () => undefined });
    this.rt = installInstanceApi(this.engine, { tree, origin: "local", side: "server" });
    // task.wait / Tween w poleceniach potrzebują zegara
    this.timer = window.setInterval(() => {
      try {
        this.engine.tick();
      } catch {
        /* błąd w skrypcie z opóźnieniem jest już zgłoszony przez host.log */
      }
    }, 50);
  }

  /** wykonuje linię; zwraca true, gdy poszło bez błędu */
  run(code: string, chunk = "polecenie"): boolean {
    const errs: string[] = [];
    const prev = this.out;
    this.out = (lv, t, s, l) => {
      if (lv === "error") errs.push(t);
      prev(lv, t, s, l);
    };
    try {
      // instrukcja, jeśli się kompiluje; inaczej wyrażenie, którego wynik wypisujemy
      const isStmt = !luaSyntaxError(code, chunk);
      const expr = isStmt ? code : `local __r = {${code}} for i = 1, #__r do print(tostring(__r[i])) end`;
      this.engine.runScript(chunk, expr);
      this.engine.tick();
    } catch (e) {
      this.out("error", instErrorText(e));
    } finally {
      this.out = prev;
    }
    return errs.length === 0;
  }
  dispose() {
    clearInterval(this.timer);
    this.rt.dispose();
  }
}
