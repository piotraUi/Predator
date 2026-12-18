// Ukryty podgląd Studia dla admina: tylko odczyt. Każdy obserwator ma własny, niewidoczny na listach pokój,
// więc nie widzą go twórcy ani inni admini. Pokój nie przyjmuje żadnych wiadomości i niczego nie przekazuje dalej.
// Wejście celowo nie jest zapisywane w żadnym logu (ani w historii adminów, ani w konsoli serwera).
import { Room, type Client } from "colyseus";
import { sanitizeWorld } from "../../../shared/world.ts";
import { userFromToken } from "../auth.ts";
import { isAdminName, worlds, type UserRow } from "../db.ts";
import { studioHub } from "../studioHub.ts";

const RECHECK_MS = 5000;

export class StudioWatchRoom extends Room {
  onUncaughtException(err: Error) {
    console.warn(`Błąd w pokoju StudioWatchRoom (${this.roomId}):`, err.cause instanceof Error ? err.cause.message : err.message);
  }

  private worldId = 0;
  private userId = 0;
  private token = "";
  private stop: (() => void) | null = null;

  async onCreate(options: { worldId?: number }) {
    this.worldId = Number(options.worldId);
    this.maxClients = 1;
    this.autoDispose = true;
    await this.setPrivate(true);
    // cokolwiek przyjdzie od obserwatora - ignorujemy
    this.onMessage("*", () => {});
    // zabrane uprawnienia albo wylogowanie kończą podgląd
    this.clock.setInterval(() => {
      const u = userFromToken(this.token);
      if (this.token && (!u || !isAdminName(u.username))) void this.disconnect();
    }, RECHECK_MS);
  }

  onAuth(_client: Client, options: { token?: string }) {
    const user = userFromToken(options.token);
    if (!user || !isAdminName(user.username)) throw new Error("Brak dostępu");
    const w = worlds.byId(this.worldId);
    if (!w) throw new Error("Nie ma takiej gry");
    if (w.kind) throw new Error("Ta gra nie ma wspólnej edycji w Studiu");
    this.token = options.token!;
    return user;
  }

  onJoin(client: Client, _o: unknown, user: UserRow) {
    this.userId = user.id;
    const w = worlds.byId(this.worldId)!;
    this.stop = studioHub.listen(this.worldId, (type, payload) => client.send(type, payload));
    const sessions = studioHub.sessions(this.worldId);
    client.send("state", {
      name: w.name,
      data: sessions[0]?.data() ?? sanitizeWorld(JSON.parse(w.data)),
      editors: sessions.flatMap((s) => s.editors()),
    });
    for (const s of sessions) for (const [type, payload] of s.cursors()) client.send(type, payload);
  }

  onLeave() {
    this.stop?.();
    this.stop = null;
  }

  /** ban albo wyrzucenie (kick.ts) */
  kickUser(userId: number) {
    if (userId === this.userId) void this.disconnect();
  }
}
