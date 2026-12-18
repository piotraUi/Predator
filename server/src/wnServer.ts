// Serwer gry Waternelo w Node: silnik 2D skompilowany do WebAssembly (engine2d/src/cli/server_main.cpp), uruchamiany bez okna.
// Jeden moduł = jedna gra (pokój). Pokój (rooms/WnRoom.ts) przekazuje graczy, ich stan i wiadomości, a odbiera polecenia dla
// platformy (monety, odznaki, dane, wyniki...). Skrypt gry, który to wywołuje, działa tu - nie u gracza - więc gracz nie może
// sobie niczego przyznać. Patrz docs/engine2d-net.md.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { config } from "./config.ts";

/** polecenia i wiadomości z gry na serwerze */
export interface WnServerHooks {
  /** wiadomość z net_send / net_send_to: target < 0 = do wszystkich */
  send(name: string, data: unknown, target: number): void;
  /** operacje platformy: coins, badge, player_data, global_data, score, kick, chat */
  call(kind: string, args: Record<string, unknown>): void;
  log(text: string, isError: boolean): void;
}

interface Mod {
  _wn_srv_start(pack: number): number;
  _wn_srv_error(): number;
  _wn_srv_tick(dt: number): void;
  _wn_srv_join(id: number, name: number): void;
  _wn_srv_leave(id: number): void;
  _wn_srv_state(id: number, json: number): void;
  _wn_srv_message(id: number, name: number, json: number): void;
  _wn_srv_persisted(id: number, json: number): void;
  _wn_srv_has_errors(): number;
  _wn_srv_room(json: number): void;
  _wn_tool_check(pack: number): number;
  _wn_tool_run(pack: number, frames: number, inputs: number, scene: number, screenshot: number): number;
  _free(ptr: number): void;
  stringToNewUTF8(s: string): number;
  UTF8ToString(ptr: number): string;
}

export function wnEngineDir(): string | null {
  const dirs = [path.join(config.clientDist, "engine2d"), path.join(config.root, "client", "public", "engine2d")];
  return dirs.find((d) => fs.existsSync(path.join(d, "waternelo-server.js"))) ?? null;
}

/** Narzędzia dla asystenta AI i MCP: sprawdzenie projektu i uruchomienie bez okna (wejście, zrzut ekranu). Moduł na jedno wywołanie. */
export interface WnToolResult {
  ok: boolean;
  error?: string;
  diagnostics?: { file: string; line: number; message: string; error: boolean }[];
  frames?: number;
  log?: { text: string; error: boolean }[];
  state?: unknown;
  png?: string;
}
export async function wnTool(kind: "check" | "run", pack: string, opts: { frames?: number; inputs?: unknown; scene?: string; screenshot?: boolean } = {}): Promise<WnToolResult> {
  const dir = wnEngineDir();
  if (!dir) throw new Error("Brak serwera silnika 2D (waternelo-server.wasm) - zbuduj go: npm run build:engine2d");
  if (!factory) factory = createRequire(import.meta.url)(path.join(dir, "waternelo-server.js")) as Factory;
  const m = await factory({ print: () => {}, printErr: () => {}, onWnServer: () => {} });
  const alloc = (text: string) => m.stringToNewUTF8(text);
  const free: number[] = [];
  const own = (text: string) => {
    const p = alloc(text);
    free.push(p);
    return p;
  };
  try {
    const out =
      kind === "check"
        ? m._wn_tool_check(own(pack))
        : m._wn_tool_run(own(pack), Math.round(opts.frames ?? 120), own(JSON.stringify(opts.inputs ?? [])), own(opts.scene ?? ""), opts.screenshot === false ? 0 : 1);
    return JSON.parse(m.UTF8ToString(out)) as WnToolResult;
  } finally {
    free.forEach((p) => m._free(p));
  }
}

type Factory = (overrides: Record<string, unknown>) => Promise<Mod>;
let factory: Factory | null = null;

export class WnGameServer {
  private constructor(private m: Mod) {}

  /** uruchamia grę z paczki projektu; rzuca błąd, gdy gra się nie wczytała */
  static async start(pack: string, hooks: WnServerHooks): Promise<WnGameServer> {
    const dir = wnEngineDir();
    if (!dir) throw new Error("Brak serwera silnika 2D (waternelo-server.wasm) - zbuduj go: npm run build:engine2d");
    if (!factory) factory = createRequire(import.meta.url)(path.join(dir, "waternelo-server.js")) as Factory;
    const startErrors: string[] = [];
    let starting = true;
    const m = await factory({
      print: () => {},
      printErr: (t: string) => hooks.log(String(t), true),
      onWnServer: (type: string, payload: string) => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          /* pusty */
        }
        if (type === "send") hooks.send(String(data.name ?? ""), data.data ?? null, Number(data.target ?? -1));
        else if (type === "log") {
          if (starting && data.error) startErrors.push(String(data.text ?? ""));
          hooks.log(String(data.text ?? ""), !!data.error);
        }
        else hooks.call(type, data);
      },
    });
    const server = new WnGameServer(m);
    const ptr = m.stringToNewUTF8(pack);
    const ok = m._wn_srv_start(ptr);
    m._free(ptr);
    starting = false;
    if (!ok) throw new Error(m.UTF8ToString(m._wn_srv_error()) || startErrors[0] || "Nie udało się uruchomić gry");
    // błąd w skrypcie przy starcie (np. składnia) = gra nie nadaje się do uruchomienia na serwerze
    if (startErrors.length) throw new Error(startErrors[0]);
    return server;
  }

  private str<T>(s: string, fn: (p: number) => T): T {
    const p = this.m.stringToNewUTF8(s);
    try {
      return fn(p);
    } finally {
      this.m._free(p);
    }
  }

  tick(dt: number) {
    this.m._wn_srv_tick(Math.min(0.25, Math.max(0, dt)));
  }
  join(id: number, name: string) {
    this.str(name, (p) => this.m._wn_srv_join(id, p));
  }
  leave(id: number) {
    this.m._wn_srv_leave(id);
  }
  state(id: number, state: unknown) {
    this.str(JSON.stringify(state), (p) => this.m._wn_srv_state(id, p));
  }
  message(id: number, name: string, data: unknown) {
    this.str(name, (n) => this.str(JSON.stringify(data ?? null), (d) => this.m._wn_srv_message(id, n, d)));
  }
  /** informacje o pokoju (nazwa, kod, gospodarz, limit) dla net_room() i net_host() */
  room(info: unknown) {
    this.str(JSON.stringify(info ?? {}), (p) => this.m._wn_srv_room(p));
  }
  /** zapisane dane gracza (id) albo całej gry (id 0) - po join */
  persisted(id: number, data: unknown) {
    this.str(JSON.stringify(data ?? {}), (p) => this.m._wn_srv_persisted(id, p));
  }
}
