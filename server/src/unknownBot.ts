// Haker "???" - drugi bot-horror. Wchodzi do gry, w której gracz jest sam, pisze niepokojące zdania
// (bez pytania o prawdziwe dane!), potem przenosi go do ukrytej gry ??? (zdjęcie na wszystkich ścianach).
// Tam stoi, gdy na niego patrzysz, a gdy odwrócisz wzrok - teleportuje się bliżej (jak w SCP).
// Po złapaniu: zdjęcie na ekranie, wyłączenie aplikacji, a po powrocie zdjęcia są w całym Predatorze,
// gry nazywają się "???", a wejście do dowolnej gry kończy się jumpscare'em i wyjściem. Potem wszystko wraca do normy.
// Nie dotyczy gracza Kiti_9. Włączanie / wyłączanie: panel administratora (Serwer).
import crypto from "node:crypto";
import { matchMaker } from "colyseus";
import { DEFAULT_AVATAR } from "../../shared/catalog.ts";
import { demoScary, SCARY_NAME } from "../../shared/demos/scaryWorld.ts";
import type { Avatar } from "../../shared/types.ts";
import { sanitizeWorld } from "../../shared/world.ts";
import { hashPassword } from "./auth.ts";
import { db, sessions, toPublicUser, users, worlds, type UserRow } from "./db.ts";
import { blood, FAST, gutoBot, hauntWorldId, isSafeFromHaunt, pick, track } from "./gutokid.ts";
import { presence } from "./presence.ts";
import { kickUserEverywhere } from "./kick.ts";
import { settings } from "./settings.ts";

export const UNKNOWN_NAME = "???";

/** cały czarny jak na zdjęciu: czarna głowa, tułów, ręce i nogi */
export const UNKNOWN_SKIN: Avatar = { ...DEFAULT_AVATAR, head: "#000000", arms: "#000000", torso: "#000000", legs: "#000000", face: "smile", hairColor: "#000000" };

db.exec(`CREATE TABLE IF NOT EXISTS unknown_scary (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
)`);

/** gracz złapany przez ???: zdjęcia w całym Predatorze do pierwszej gry */
export const scary = {
  has: (userId: number) => !!db.prepare("SELECT 1 FROM unknown_scary WHERE user_id = ?").get(userId),
  set: (userId: number) => db.prepare("INSERT OR REPLACE INTO unknown_scary (user_id, at) VALUES (?, ?)").run(userId, Date.now()),
  clear: (userId: number) => db.prepare("DELETE FROM unknown_scary WHERE user_id = ?").run(userId),
};

export const unknownSettings = {
  enabled: () => settings.get("unknown_on") !== "0",
  set: (on: boolean) => settings.set("unknown_on", on ? "1" : "0"),
};

let botUser: UserRow | undefined;
let scaryId = 0;
export const unknownBot = () => botUser;
export const scaryWorldId = () => scaryId;

function setup() {
  let u = users.byName(UNKNOWN_NAME);
  if (!u) {
    const { hash, salt } = hashPassword(crypto.randomBytes(24).toString("hex"));
    u = users.create(UNKNOWN_NAME, hash, salt);
  }
  users.setAvatar(u.id, UNKNOWN_SKIN);
  users.setBanned(u.id, false);
  botUser = users.byId(u.id)!;
  const id = worlds.byOwner(botUser.id).find((x) => x.name === SCARY_NAME)?.id ?? worlds.create(botUser.id, SCARY_NAME, demoScary(), 1).id;
  worlds.setData(id, sanitizeWorld(demoScary()));
  scaryId = id;
}

/** zdania bota: niepokojące, ale nigdy pytania o adres, szkołę czy inne prawdziwe dane */
const LINES = ["hej", "widzisz mnie?", "nie odwracaj się", "dziwnie tu cicho, prawda?", "wiem, że tu jesteś", "nie jesteś sam", "chodź ze mną"];

type RoomInfo = { roomId: string; clients: number; metadata?: Record<string, unknown> };
let busy = false;
let nextAt = 0;
const scale = FAST ? 0.08 : 1;

async function tick() {
  const bot = botUser;
  if (!bot || busy || !unknownSettings.enabled() || Date.now() < nextAt || (!FAST && Math.random() > 0.12)) return;
  busy = true;
  try {
    const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => {
      const m = r.metadata ?? {};
      return r.clients === 1 && !m.private && !m.lobby && m.worldId !== scaryId;
    });
    for (const room of rooms.sort(() => Math.random() - 0.5)) {
      const victim = (await matchMaker.remoteRoomCall(room.roomId, "soloHuman", []).catch(() => 0)) as number;
      const target = victim ? users.byId(victim) : undefined;
      if (!target || isSafeFromHaunt(target.username) || blood.has(target.id) || scary.has(target.id)) continue;
      if (Date.now() - track.get(target.id).last_haunt < 6 * 3_600_000) continue;
      const ok = (await matchMaker.remoteRoomCall(room.roomId, "addBot", [{ userId: bot.id, username: bot.username, avatar: UNKNOWN_SKIN }]).catch(() => false)) as boolean;
      if (!ok) continue;
      track.set(target.id, { last_haunt: Date.now() });
      nextAt = Date.now() + (25 + Math.random() * 25) * 60_000 * (FAST ? 0 : 1);
      void haunt(room.roomId, bot.id);
      return;
    }
  } finally {
    busy = false;
  }
}

/** scenariusz: kilka zdań, zakłócenie i przeniesienie do ukrytej gry */
async function haunt(roomId: string, botId: number) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * scale));
  const call = (m: string, args: unknown[]) => matchMaker.remoteRoomCall(roomId, m, args).catch(() => undefined);
  for (let i = 0; i < LINES.length - 1; i++) {
    await sleep(7000 + Math.random() * 4000);
    // gracz wyszedł albo ktoś dołączył - bot znika
    if ((await call("soloHuman", [])) === 0 || !(await call("hasBot", [botId]))) return void call("removeBot", [botId]);
    await call("botSay", [botId, LINES[i]]);
  }
  await sleep(6000);
  await call("hauntSend", [botId, scaryId, LINES[LINES.length - 1]]);
}

/** ??? złapał gracza: zdjęcia w całym Predatorze, wyrzucenie z konta (po powrocie krwawa wersja nie wchodzi w grę) */
export async function scaryCaught(userId: number) {
  const u = users.byId(userId);
  if (!u || isSafeFromHaunt(u.username) || u.id === botUser?.id) return;
  scary.set(userId);
  sessions.removeAll(userId);
  await kickUserEverywhere(userId).catch(() => {});
}

export function initUnknown() {
  try {
    setup();
  } catch (e) {
    console.warn("???: nie udało się uruchomić:", e instanceof Error ? e.message : e);
    return;
  }
  setInterval(() => void tick().catch((e) => console.warn("???:", e instanceof Error ? e.message : e)), FAST ? 1_000 : 20_000).unref();
  console.log(`  👤 Bot ${UNKNOWN_NAME} gotowy`);
}

// ---------- ręczne wskazanie gracza (panel administratora) ----------

const pending = new Map<number, { bot: "guto" | "unknown"; until: number }>();
/** wskazany gracz wszedł do gry: odbiera zadanie (raz) */
export function takeTarget(userId: number): "guto" | "unknown" | "" {
  const p = pending.get(userId);
  pending.delete(userId);
  return p && p.until > Date.now() ? p.bot : "";
}

const GUTO_LINES = ["hej", "co robisz?", "widzę cię", "nie ruszaj się"];

/** bot dołącza do gry wskazanego gracza, ok. 10 s pisze niepokojące rzeczy i dopiero wtedy przenosi go do ukrytej gry */
export async function startTargeted(userId: number, roomId: string, bot: "guto" | "unknown") {
  const row = bot === "unknown" ? botUser : gutoBot();
  const worldId = bot === "unknown" ? scaryId : hauntWorldId();
  if (!row || !worldId) return;
  const call = (m: string, args: unknown[]) => matchMaker.remoteRoomCall(roomId, m, args).catch(() => undefined);
  const lines = bot === "unknown" ? LINES.slice(0, 4) : GUTO_LINES;
  const joined = await call("addBot", [{ userId: row.id, username: row.username, avatar: toPublicUser(row).avatar }]);
  if (!joined) return void (await call("forceHaunt", [userId, worldId]));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  for (const line of lines) {
    if (!(await call("hasBot", [row.id]))) return;
    await call("botSay", [row.id, line]);
    await wait(2300);
  }
  // po ok. 10 s: zakłócenie ekranu i przeniesienie
  await call("forceHaunt", [userId, worldId]);
  await wait(4500);
  await call("removeBot", [row.id]);
}

/** administrator wskazał gracza: jest w grze - bot działa od razu; nie - po wejściu do gry (do 30 min) */
export async function targetPlayer(username: string, bot: "guto" | "unknown"): Promise<{ ok: boolean; message: string }> {
  const u = users.byName(username.trim());
  if (!u) return { ok: false, message: "Nie ma takiego gracza" };
  if (isSafeFromHaunt(u.username)) return { ok: false, message: "Tego gracza boty nie ruszają" };
  if (u.id === botUser?.id || !botUser) return { ok: false, message: "To konto bota" };
  const worldId = bot === "unknown" ? scaryId : hauntWorldId();
  if (!worldId) return { ok: false, message: "Ukryta gra nie jest gotowa" };
  if (bot === "unknown") blood.clear(u.id);
  const roomId = presence.get(u.id).playing?.roomId;
  if (roomId) {
    void startTargeted(u.id, roomId, bot);
    return { ok: true, message: `Zaczęło się: bot dołącza do gry gracza ${u.username}, po ok. 10 s go przeniesie` };
  }
  pending.set(u.id, { bot, until: Date.now() + 30 * 60_000 });
  return { ok: true, message: `${u.username} nie jest w grze - zacznie się po jego wejściu do gry (do 30 min)` };
}
