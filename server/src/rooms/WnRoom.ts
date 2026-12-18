// Pokój gry 2D Waternelo (wieloosobowej: project.json "net": {"enabled": true}).
//
// Model: gracze grają lokalnie (ruch i rysowanie u siebie, żeby sterowanie było płynne), a pokój
//  - replikuje publiczny stan graczy (x, y, animacja...) do pozostałych,
//  - przekazuje wiadomości (net_send) między klientami a SKRYPTEM SERWERA,
//  - uruchamia grę także u siebie (silnik w WebAssembly, rooms: wnServer.ts) jako autorytet dla wszystkiego, co się liczy:
//    monety, odznaki, wyniki, zapisane dane gracza i gry. Klient nie ma jak tego sobie przyznać: te funkcje (give_coins...)
//    działają tylko w skrypcie na serwerze, a serwer dodatkowo stosuje dzienne limity (config.wnCoinsPerGamePerDay).
// Szczegóły i uzasadnienie: docs/engine2d-net.md
import { Room, type Client } from "colyseus";
import { filterChat } from "../../../shared/chatFilter.ts";
import type { BadgeDef } from "../../../shared/types.ts";
import { sanitizeWorld } from "../../../shared/world.ts";
import { userFromToken } from "../auth.ts";
import { config } from "../config.ts";
import { badges, canEdit, gameData, toPublicUser, users, wnEarn, wnScores, worlds, worldBans, type UserRow, type WorldRow } from "../db.ts";
import { aiEnabled, moderateMessage } from "../moderation.ts";
import { presence } from "../presence.ts";
import { mutes } from "../social.ts";
import { WnGameServer } from "../wnServer.ts";
import { parseWnPack, wnProjectInfo } from "../wnPack.ts";

const TICK_MS = 50;
/** stan gracza: płaska mapa krótkich wartości, żeby nikt nie wysyłał śmieci do wszystkich */
export function cleanState(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (++n > 24 || k.length > 24) break;
    if (typeof v === "number") {
      if (Number.isFinite(v)) out[k] = Math.max(-1e7, Math.min(1e7, v));
    } else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 64);
  }
  return out;
}

interface Member {
  id: number;
  userId: number;
  name: string;
  state: Record<string, unknown>;
  /** worek na wiadomości: 40 na sekundę, uzupełniany co tick */
  tokens: number;
  lastChat: number;
}

export class WnRoom extends Room {
  onUncaughtException(err: Error) {
    console.warn(`Błąd w pokoju WnRoom (${this.roomId}):`, err.cause instanceof Error ? err.cause.message : err.message);
  }

  private world!: WorldRow;
  private server: WnGameServer | null = null;
  private badgeDefs: BadgeDef[] = [];
  private members = new Map<string, Member>();
  private nextId = 1;
  private dirtyData = new Map<number, unknown>();
  private dirtyGlobal: unknown = null;
  private lastTick = Date.now();
  private errorLog = 0;

  async onCreate(options: { worldId?: number }) {
    const world = worlds.byId(Number(options.worldId));
    if (!world || world.kind !== "wn") throw new Error("Nie ma takiej gry");
    this.world = world;
    const data = sanitizeWorld(JSON.parse(world.data));
    const pack = data.wn?.pack ?? "";
    const info = parseWnPack(pack);
    if (!info.ok || !info.files.has("project.json")) throw new Error("Ta gra jest pusta");
    const project = wnProjectInfo(pack);
    if (!project.net.enabled) throw new Error("Ta gra nie jest wieloosobowa");
    this.badgeDefs = data.badges ?? project.badges;
    this.maxClients = Math.max(1, Math.min(project.net.maxPlayers, world.max_players));
    this.setMetadata({ worldId: world.id });
    this.server = await WnGameServer.start(pack, {
      send: (name, payload, target) => {
        if (target < 0) this.broadcast("msg", { name, data: payload });
        else this.clientOf(target)?.send("msg", { name, data: payload });
      },
      call: (kind, args) => this.platformCall(kind, args),
      log: (text, isError) => {
        if (isError && this.errorLog++ < 50) console.warn(`[gra ${world.id}] ${text}`);
      },
    });
    this.server.persisted(0, gameData.loadGlobal(world.id));
    this.bindMessages();
    this.clock.setInterval(() => this.tick(), TICK_MS);
    this.clock.setInterval(() => this.flush(), 5000);
    this.clock.setInterval(() => this.replicate(), 66);
  }

  onAuth(_client: Client, options: { token?: string }) {
    const user = userFromToken(options.token);
    if (!user) throw new Error("Zaloguj się ponownie");
    if (!this.world.published && !canEdit(this.world, user.id)) throw new Error("Ta gra nie jest opublikowana");
    const wb = worldBans.get(this.world.id, user.id);
    if (wb) throw new Error(`Masz bana w tej grze${wb.reason ? " (" + wb.reason + ")" : ""}`);
    return user;
  }

  onJoin(client: Client, _options: unknown, user: UserRow) {
    const id = this.nextId++;
    const m: Member = { id, userId: user.id, name: user.username.slice(0, 40), state: {}, tokens: 40, lastChat: 0 };
    this.members.set(client.sessionId, m);
    worlds.addVisit(this.world.id);
    presence.setPlaying(user.id, { worldId: this.world.id, worldName: this.world.name, roomId: this.roomId });
    presence.setWorldCount(this.world.id, 1);
    // gracz widzi, kto już jest w grze; serwer gry dostaje jego zapisane dane przed zdarzeniem on_player_join
    client.send("hello", {
      me: { id, name: m.name },
      coins: users.byId(user.id)?.coins ?? 0,
      players: [...this.members.values()].filter((o) => o.id !== id).map((o) => ({ id: o.id, name: o.name, state: o.state })),
      badges: badges.mine(user.id, this.world.id),
    });
    this.broadcast("join", { id, name: m.name }, { except: client });
    this.server?.join(id, m.name);
    this.server?.persisted(id, gameData.load(this.world.id, user.id));
  }

  /** wiadomości od graczy (jedna rejestracja na pokój; nadawcę wskazuje sesja) */
  private bindMessages() {
    // nieznane typy wiadomości (np. udające polecenia serwera) są po prostu ignorowane
    this.onMessage("*", () => {});
    // stan publiczny gracza (położenie itp.): płaskie krótkie wartości, limit wiadomości na sekundę
    this.onMessage("state", (client, msg) => {
      const m = this.members.get(client.sessionId);
      const state = cleanState(msg);
      if (!m || !state || m.tokens < 1) return;
      m.tokens--;
      m.state = state;
      this.server?.state(m.id, state);
      this.dirtyStates.add(m.id);
    });
    // wiadomość do skryptu serwera (net_send po stronie klienta)
    this.onMessage("msg", (client, msg: { name?: unknown; data?: unknown }) => {
      const m = this.members.get(client.sessionId);
      if (!m || m.tokens < 1) return;
      m.tokens--;
      const name = typeof msg?.name === "string" ? msg.name : "";
      if (!name || name.length > 40) return;
      const json = JSON.stringify(msg.data ?? null);
      if (json.length > 4096) return;
      this.server?.message(m.id, name, msg.data ?? null);
    });
    this.onMessage("chat", (c, text: unknown) => {
      const m = this.members.get(c.sessionId);
      if (!m || typeof text !== "string" || !text.trim()) return;
      const now = Date.now();
      if (now - m.lastChat < 700) return;
      m.lastChat = now;
      const muted = mutes.message(m.userId);
      if (muted) return c.send("chat", { from: "", text: "🔇 " + muted, system: true });
      const clean = filterChat(text.slice(0, 200)).trim();
      if (!clean) return;
      const deliver = () => this.broadcast("chat", { from: m.name, text: clean });
      if (aiEnabled())
        void moderateMessage(clean, m.userId, "czat w grze", this.world.id).then((v) => {
          if (v.ok) deliver();
          else c.send("chat", { from: "", text: "🛡️ Wiadomość zablokowana przez moderację: " + v.reason, system: true });
        });
      else deliver();
    });
  }

  private dirtyStates = new Set<number>();

  /** stan graczy, którzy się ruszyli, idzie do pozostałych (nie do nich samych) */
  private replicate() {
    if (!this.dirtyStates.size) return;
    for (const [sid, m] of this.members) {
      if (!this.dirtyStates.has(m.id)) continue;
      this.broadcast("state", { id: m.id, state: m.state }, { except: this.clients.find((c) => c.sessionId === sid) });
    }
    this.dirtyStates.clear();
  }

  private tick() {
    const now = Date.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    for (const m of this.members.values()) m.tokens = Math.min(40, m.tokens + 40 * dt);
    try {
      this.server?.tick(dt);
    } catch (e) {
      if (this.errorLog++ < 50) console.warn(`[gra ${this.world.id}] błąd serwera gry:`, (e as Error).message);
    }
  }

  private clientOf(playerId: number): Client | undefined {
    for (const [sid, m] of this.members) if (m.id === playerId) return this.clients.find((c) => c.sessionId === sid);
    return undefined;
  }
  private memberOf(playerId: number) {
    for (const [sid, m] of this.members) if (m.id === playerId) return { sid, m };
    return undefined;
  }

  /** polecenia ze skryptu serwera: tylko tu dzieje się ekonomia */
  private platformCall(kind: string, a: Record<string, unknown>) {
    const who = typeof a.id === "number" ? this.memberOf(a.id) : undefined;
    switch (kind) {
      case "coins": {
        if (!who) return;
        const amount = Math.floor(Number(a.amount));
        if (!(amount >= 1 && amount <= 1000)) return;
        const paid = wnEarn.pay(who.m.userId, this.world.id, amount, config.wnCoinsPerGamePerDay, config.wnCoinsPerDay);
        this.clientOf(who.m.id)?.send("coins", { coins: users.byId(who.m.userId)?.coins ?? 0, added: paid, capped: paid < amount });
        break;
      }
      case "badge": {
        if (!who) return;
        const def = this.badgeDefs.find((b) => b.id === String(a.badge));
        if (!def) return; // tylko odznaki zadeklarowane w project.json
        if (!badges.award(who.m.userId, this.world.id, def.id)) return;
        const reward = def.reward > 0 ? wnEarn.pay(who.m.userId, this.world.id, def.reward, config.wnCoinsPerGamePerDay, config.wnCoinsPerDay) : 0;
        this.clientOf(who.m.id)?.send("badge", { name: def.name, icon: def.icon, description: def.description, reward, coins: users.byId(who.m.userId)?.coins ?? 0 });
        break;
      }
      case "player_data": {
        if (who && a.data && typeof a.data === "object") this.dirtyData.set(who.m.userId, a.data);
        break;
      }
      case "global_data": {
        if (a.data && typeof a.data === "object") this.dirtyGlobal = a.data;
        break;
      }
      case "score": {
        if (!who) return;
        const board = String(a.board ?? "").slice(0, 30);
        const op = a.op === "set" || a.op === "max" ? a.op : "add";
        const value = Number(a.value);
        if (!board || !Number.isFinite(value)) return;
        wnScores.apply(this.world.id, board, who.m.userId, op, value);
        break;
      }
      case "kick": {
        if (who) {
          const c = this.clientOf(who.m.id);
          c?.send("kicked", { reason: filterChat(String(a.reason ?? "").slice(0, 100)) });
          setTimeout(() => c?.leave(4000), 200);
        }
        break;
      }
      case "chat": {
        const text = filterChat(String(a.text ?? "").slice(0, 200)).trim();
        if (text) this.broadcast("chat", { from: "", text, system: true });
        break;
      }
    }
  }

  private flush() {
    for (const [userId, data] of this.dirtyData) gameData.save(this.world.id, userId, data);
    this.dirtyData.clear();
    if (this.dirtyGlobal) gameData.saveGlobal(this.world.id, this.dirtyGlobal);
    this.dirtyGlobal = null;
  }

  onLeave(client: Client) {
    const m = this.members.get(client.sessionId);
    if (!m) return;
    this.server?.leave(m.id);
    try {
      this.server?.tick(0.02); // skrypt obsługuje on_player_leave i może jeszcze zapisać dane
    } catch {
      /* błąd skryptu nie zatrzymuje wyjścia */
    }
    this.flush();
    this.members.delete(client.sessionId);
    presence.setPlaying(m.userId, null);
    presence.setWorldCount(this.world.id, -1);
    this.broadcast("leave", { id: m.id });
  }

  onDispose() {
    this.flush();
    this.server = null;
  }

  /** wyrzuca zablokowanego gracza (kick.ts) */
  kickUser(userId: number) {
    for (const [sid, m] of this.members) if (m.userId === userId) this.clients.find((c) => c.sessionId === sid)?.leave(4000);
  }

  /** do testów i panelu: ilu graczy */
  get playerCount() {
    return this.members.size;
  }
  toPublic(userId: number) {
    const u = users.byId(userId);
    return u ? toPublicUser(u).username : "?";
  }
}
