// „Uruchom” (Run): serwer gry i gracze działają bez okna gry - skrypty, GUI i zdarzenia piszą do okna Wyjście.
// Kilku symulowanych graczy dołącza do tej samej gry (jak kilku prawdziwych na serwerze). Działa w czasie rzeczywistym do „Stop”.
import { DEFAULT_AVATAR } from "../../../../shared/catalog.ts";
import { GameSim } from "../../../../shared/sim/gameSim.ts";
import type { WorldData } from "../../../../shared/types.ts";

export interface HeadlessOpts {
  players: number;
  onLog(level: "info" | "warn" | "error" | "script", text: string): void;
  /** własny zegar (testy) - domyślnie setInterval 50 ms */
  schedule?: (fn: () => void, ms: number) => () => void;
}

export interface TestAction {
  at: number;
  player?: number;
  type: "chat" | "touch" | "gui_click" | "answer";
  target?: string;
  text?: string;
}

export class HeadlessRun {
  readonly sim: GameSim;
  private stopTimer: () => void;
  private t = 0;
  private disposed = false;
  readonly sids: string[] = [];

  constructor(world: WorldData, readonly opts: HeadlessOpts) {
    const data = structuredClone(world);
    const log = opts.onLog;
    this.sim = new GameSim(
      data,
      {
        send: (sid, type, msg) => this.record(sid, type, msg),
        broadcast: (type, msg) => this.record("*", type, msg),
        badge: (sid, name) => log("info", `Odznaka „${name}” dla ${sid}`),
        cheat: (sid, reason) => log("warn", `Ruch gracza ${sid}: ${reason}`),
      },
      { id: 0, name: "test", ownerName: "Twórca" },
    );
    for (let i = 1; i <= Math.max(1, Math.min(8, opts.players)); i++) {
      const sid = "bot" + i;
      this.sids.push(sid);
      this.sim.join(sid, { userId: 9000 + i, username: i === 1 ? "Gracz1" : "Bot" + i, avatar: DEFAULT_AVATAR, isOwner: i === 1 });
    }
    const schedule = opts.schedule ?? ((fn, ms) => {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    });
    this.stopTimer = schedule(() => this.step(), 50);
  }

  private record(sid: string, type: string, msg: unknown) {
    const m = (msg ?? {}) as Record<string, unknown>;
    const who = sid === "*" ? "wszyscy" : sid;
    if (type === "log") this.opts.onLog(m.error ? "error" : "script", String(m.text ?? ""));
    else if (type === "chat" && m.text) this.opts.onLog("info", `${m.system || !m.from ? "" : m.from + ": "}${String(m.text)}${sid !== "*" ? ` (tylko ${who})` : ""}`);
    else if (type === "place") this.opts.onLog("info", `${who}: teleport do miejsca „${String((m as { name?: string }).name)}”`);
    else if (type === "prompt") this.opts.onLog("info", `${who}: okienko pytania ${JSON.stringify(m).slice(0, 120)}`);
  }

  step(): void {
    if (this.disposed) return;
    this.t += 0.05;
    try {
      this.sim.tick();
    } catch (e) {
      this.opts.onLog("error", "Błąd symulacji: " + (e as Error).message);
    }
  }

  get seconds() {
    return this.t;
  }

  /** akcja gracza (dotknięcie klocka, czat, kliknięcie GUI) - jak w narzędziu run_test */
  act(a: TestAction): void {
    const sid = this.sids[Math.min(this.sids.length, Math.max(1, a.player ?? 1)) - 1];
    if (a.type === "chat") this.sim.handle(sid, "chat", a.text ?? "");
    else if (a.type === "answer") this.sim.handle(sid, "answer", { id: a.target ?? "", text: a.text ?? "" });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimer();
    try {
      this.sim.dispose();
    } catch {
      /* nic */
    }
  }
}
