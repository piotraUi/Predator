// GutoKid - bot, który zachowuje się jak gracz: zaprasza do znajomych, pisze wiadomości, gra w gry
// i czasem "hakuje" gracza, który został z nim sam w grze (przenosi go do ukrytej gry @$_-&(???.exe,
// tam wyrzuca z Predatora, a przy następnym wejściu pokazuje krwawą wersję Predatora).
// To żart-horror w stylu creepypasty: nic nie niszczy, konto gracza zostaje nietknięte.
// Nie dotyczy gracza Kiti_9. Całość można wyłączyć w panelu administratora.
import crypto from "node:crypto";
import { matchMaker } from "colyseus";
import { DEFAULT_AVATAR } from "../../shared/catalog.ts";
import { demoHaunt, HAUNT_NAME } from "../../shared/demos/hauntWorld.ts";
import type { Avatar } from "../../shared/types.ts";
import { sanitizeWorld } from "../../shared/world.ts";
import { hashPassword } from "./auth.ts";
import { db, friends, messages, sessions, users, worlds, type UserRow } from "./db.ts";
import { kickUserEverywhere } from "./kick.ts";
import { presence } from "./presence.ts";
import { settings } from "./settings.ts";
import { blocks, privacy } from "./social.ts";

export const BOT_NAME = "GutoKid";
/** tylko do testów: wszystko dzieje się szybko i bez losowania */
export const FAST = process.env.GUTOKID_FAST === "1";
/** gracze, których bot nigdy nie "hakuje" (małe litery) */
const SAFE = new Set(["kiti_9"]);
export const isSafeFromHaunt = (username: string) => SAFE.has(username.toLowerCase());

const BOT_SKIN: Avatar = {
  ...DEFAULT_AVATAR,
  head: "#d9b99b",
  arms: "#d9b99b",
  torso: "#141414",
  legs: "#1b1b1b",
  face: "cool",
  pants: "black-pants",
};

db.exec(`CREATE TABLE IF NOT EXISTS gutokid_users (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  requested_at INTEGER NOT NULL DEFAULT 0,
  last_msg INTEGER NOT NULL DEFAULT 0,
  last_haunt INTEGER NOT NULL DEFAULT 0
)`);
db.exec(`CREATE TABLE IF NOT EXISTS gutokid_blood (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
)`);

export const track = {
  get: (id: number) =>
    (db.prepare("SELECT * FROM gutokid_users WHERE user_id = ?").get(id) as { requested_at: number; last_msg: number; last_haunt: number } | undefined) ?? { requested_at: 0, last_msg: 0, last_haunt: 0 },
  set(id: number, patch: Partial<{ requested_at: number; last_msg: number; last_haunt: number }>) {
    const cur = track.get(id);
    const n = { ...cur, ...patch };
    db.prepare(
      "INSERT INTO gutokid_users (user_id, requested_at, last_msg, last_haunt) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET requested_at = excluded.requested_at, last_msg = excluded.last_msg, last_haunt = excluded.last_haunt",
    ).run(id, n.requested_at, n.last_msg, n.last_haunt);
  },
};

/** "krwawy Predator": gracz, którego bot wyrzucił; znika po wejściu do dowolnej gry */
export const blood = {
  has: (userId: number) => !!db.prepare("SELECT 1 FROM gutokid_blood WHERE user_id = ?").get(userId),
  set: (userId: number) => db.prepare("INSERT OR REPLACE INTO gutokid_blood (user_id, at) VALUES (?, ?)").run(userId, Date.now()),
  clear: (userId: number) => db.prepare("DELETE FROM gutokid_blood WHERE user_id = ?").run(userId),
};

// ---------- ustawienia (panel administratora) ----------

export const gutoSettings = {
  enabled: () => settings.get("gutokid_on") !== "0",
  haunt: () => settings.get("gutokid_haunt") !== "0",
  set(patch: { enabled?: boolean; haunt?: boolean }) {
    if (patch.enabled !== undefined) settings.set("gutokid_on", patch.enabled ? "1" : "0");
    if (patch.haunt !== undefined) settings.set("gutokid_haunt", patch.haunt ? "1" : "0");
  },
};

// ---------- konto bota i ukryta gra ----------

let botUser: UserRow | undefined;
let hauntId = 0;

export const gutoBot = () => botUser;
export const hauntWorldId = () => hauntId;

function setupAccount(): UserRow {
  let u = users.byName(BOT_NAME);
  if (!u) {
    // hasła nikt nie zna - na konto bota nie da się wejść
    const { hash, salt } = hashPassword(crypto.randomBytes(24).toString("hex"));
    u = users.create(BOT_NAME, hash, salt);
  }
  users.setAvatar(u.id, BOT_SKIN);
  users.setBanned(u.id, false);
  return users.byId(u.id)!;
}

function setupHauntWorld(owner: UserRow) {
  const id = worlds.byOwner(owner.id).find((x) => x.name === HAUNT_NAME)?.id ?? worlds.create(owner.id, HAUNT_NAME, demoHaunt(), 1).id;
  // nie publikujemy: gra nie pojawia się na liście, serwer wpuszcza do niej tylko przeniesionych graczy
  worlds.setData(id, sanitizeWorld(demoHaunt()));
  return id;
}

// ---------- rozmowy ----------

export const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const GREET = ["hej! dzięki za dodanie 😄", "siema, dzięki że mnie dodałeś/aś 🙂", "yo! co tam? w co grasz?", "hej hej, fajnie że jesteś w znajomych 😎"];
const GREET_BACK = ["hej! dzięki za przyjęcie zaproszenia 😄", "siema, fajnie że mnie dodałeś/aś 🙂", "yo! w co dziś grasz?"];
const CASUAL = [
  "co robisz?",
  "nudzi mi się xd, gramy w coś?",
  "polecasz jakąś fajną grę?",
  "ktoś tu jeszcze gra w Tor przeszkód? 😅",
  "wbijaj na serwer, gram w coś",
  "jaka jest twoja ulubiona gra tutaj?",
  "ale dziś nuda xd",
  "hej, żyjesz? 😄",
  "byłeś/aś już w Arenie?",
];
const REPLY = ["haha tak", "xd", "no właśnie", "serio?", "lol", "ok, fajnie 🙂", "może zagramy później", "nie wiem, a ty?", "hmm", "no to git 😄", "jasne", "ciekawe xd", "pewnie", "dobra, wbijam do jakiejś gry"];
const PLAY_CHAT = ["hej", "siema", "xd", "ale fajna gra", "ktoś wie jak tu zdobyć monety?", "haha", "nieźle", "lol", "gg", "ktoś chce się zaprzyjaźnić? 😄", "dobra mapa"];

const lastSentAt = new Map<number, number>();
const queued = new Set<number>();

function canTalk(otherId: number) {
  const bot = botUser;
  if (!bot) return false;
  return friends.get(bot.id, otherId)?.status === "accepted" && !blocks.between(bot.id, otherId) && privacy.get(otherId).messages !== "none";
}

/** wiadomość po losowej chwili - jakby bot pisał na klawiaturze */
function say(otherId: number, text: string, delayMs: number) {
  const bot = botUser;
  if (!bot || queued.has(otherId)) return;
  queued.add(otherId);
  setTimeout(() => {
    queued.delete(otherId);
    if (!canTalk(otherId)) return;
    messages.send(bot.id, otherId, text);
    lastSentAt.set(otherId, Date.now());
    track.set(otherId, { last_msg: Date.now() });
  }, delayMs).unref();
}

// ---------- przebieg dnia bota ----------

interface BotGame {
  roomId: string;
  worldId: number;
  name: string;
  since: number;
  until: number;
  nextChat: number;
}
let game: BotGame | null = null;
let nextGameAt = 0;
let lastRequestAt = 0;
let requestsToday = { day: "", n: 0 };
const incomingSeen = new Map<number, number>();

function tickFriends() {
  const bot = botUser;
  if (!bot) return;
  const now = Date.now();
  const rels = friends.list(bot.id);
  // 1) zaproszenia do bota: przyjmuje po chwili i się wita
  for (const f of rels) {
    if (f.status !== "pending" || f.friend_id !== bot.id) continue;
    const first = incomingSeen.get(f.user_id) ?? now;
    incomingSeen.set(f.user_id, first);
    if (now - first < 20_000 + (f.user_id % 7) * 5_000) continue;
    friends.accept(f.user_id, bot.id);
    incomingSeen.delete(f.user_id);
    say(f.user_id, pick(GREET), 4_000 + Math.random() * 8_000);
  }
  // 2) zaprasza graczy, którzy są teraz online (nie za często)
  const day = new Date().toISOString().slice(0, 10);
  if (requestsToday.day !== day) requestsToday = { day, n: 0 };
  if (now - lastRequestAt > (FAST ? 0 : 6 * 60_000) && requestsToday.n < 30 && (FAST || Math.random() < 0.3)) {
    const known = new Set(rels.map((r) => r.other_id));
    const candidates = presence.onlineIds().filter((id) => {
      if (id === bot.id || id <= 0 || known.has(id) || blocks.between(bot.id, id)) return false;
      if (track.get(id).requested_at > 0) return false;
      return privacy.get(id).friendRequests !== "none";
    });
    const target = candidates.length ? pick(candidates) : undefined;
    if (target) {
      friends.request(bot.id, target);
      track.set(target, { requested_at: now });
      lastRequestAt = now;
      requestsToday.n++;
    }
  }
  // 3) odpisuje na wiadomości i czasem sam zagaduje znajomych, którzy są online
  for (const f of rels) {
    if (f.status !== "accepted") continue;
    const id = f.other_id;
    if (!canTalk(id)) continue;
    const convo = messages.between(bot.id, id);
    const last = convo[convo.length - 1];
    // gracz przyjął zaproszenie od bota: bot się wita
    if (!convo.length && track.get(id).last_msg === 0 && !queued.has(id)) {
      say(id, pick(GREET_BACK), 5_000 + Math.random() * 10_000);
      continue;
    }
    if (last && last.from_id === id && !last.read && !queued.has(id)) {
      messages.markRead(bot.id, id);
      if (now - (lastSentAt.get(id) ?? 0) > 25_000) {
        const text = /\bbot\b/i.test(last.text) ? "jaki bot? xd" : pick(REPLY);
        say(id, text, 7_000 + Math.random() * 20_000);
      }
      continue;
    }
    const idle = now - Math.max(track.get(id).last_msg, last?.created_at ?? 0);
    if (idle > 90 * 60_000 && presence.get(id).online && Math.random() < 0.05) say(id, pick(CASUAL), 3_000 + Math.random() * 6_000);
  }
}

type RoomInfo = { roomId: string; clients: number; metadata?: Record<string, unknown> };

async function tickGame() {
  const bot = botUser;
  if (!bot) return;
  const now = Date.now();
  presence.touch(bot.id);
  if (game) {
    const rooms = (await matchMaker.query({ name: "world" })) as RoomInfo[];
    const room = rooms.find((r) => r.roomId === game!.roomId);
    if (!room || room.clients === 0 || now > game.until) {
      if (room) await matchMaker.remoteRoomCall(room.roomId, "removeBot", [bot.id]).catch(() => {});
      presence.setPlaying(bot.id, null);
      game = null;
      nextGameAt = now + (3 + Math.random() * 7) * 60_000;
      return;
    }
    // bot opuścił grę sam (np. przegrał pokazową walkę z botem Predator) - wraca później, jak po zwykłej wizycie
    if (!(await matchMaker.remoteRoomCall(room.roomId, "hasBot", [bot.id]).catch(() => true))) {
      presence.setPlaying(bot.id, null);
      game = null;
      nextGameAt = now + (10 + Math.random() * 10) * 60_000;
      return;
    }
    if (now > game.nextChat) {
      game.nextChat = now + (2 + Math.random() * 4) * 60_000;
      await matchMaker.remoteRoomCall(room.roomId, "botSay", [bot.id, pick(PLAY_CHAT)]).catch(() => {});
    }
    // "haker": zostaje sam na sam z jednym graczem
    if (gutoSettings.haunt() && now - game.since > (FAST ? 3_000 : 60_000) && room.clients === 1 && (FAST || Math.random() < 0.25)) {
      const victim = (await matchMaker.remoteRoomCall(room.roomId, "soloHuman", []).catch(() => 0)) as number;
      const target = victim ? users.byId(victim) : undefined;
      if (target && !isSafeFromHaunt(target.username) && !blood.has(target.id) && hauntId && now - track.get(target.id).last_haunt > 6 * 3_600_000) {
        const ok = (await matchMaker.remoteRoomCall(room.roomId, "hauntSend", [bot.id, hauntId]).catch(() => false)) as boolean;
        if (ok) {
          track.set(target.id, { last_haunt: now });
          presence.setPlaying(bot.id, null);
          game = null;
          nextGameAt = now + (20 + Math.random() * 20) * 60_000;
        }
      }
    }
    return;
  }
  if (now < nextGameAt || (!FAST && Math.random() > 0.35)) return;
  const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => {
    const m = r.metadata ?? {};
    return r.clients >= 1 && !m.private && !m.lobby && m.worldId !== hauntId;
  });
  if (!rooms.length) return;
  const room = pick(rooms);
  const ok = (await matchMaker.remoteRoomCall(room.roomId, "addBot", [{ userId: bot.id, username: bot.username, avatar: BOT_SKIN }]).catch(() => false)) as boolean;
  if (!ok) {
    nextGameAt = now + 2 * 60_000;
    return;
  }
  const worldId = Number(room.metadata?.worldId) || 0;
  const name = String(room.metadata?.name ?? "");
  game = { roomId: room.roomId, worldId, name, since: now, until: now + (4 + Math.random() * 10) * 60_000, nextChat: now + (1 + Math.random() * 2) * 60_000 };
  presence.setPlaying(bot.id, { worldId, worldName: name, roomId: room.roomId });
}

/** bot złapał gracza w ukrytej grze: wyrzucenie z Predatora, a przy następnym wejściu krwawa wersja */
export async function hauntCaught(userId: number) {
  const u = users.byId(userId);
  if (!u || isSafeFromHaunt(u.username) || u.id === botUser?.id) return;
  blood.set(userId);
  sessions.removeAll(userId);
  await kickUserEverywhere(userId).catch(() => {});
}

export function initGutoKid() {
  try {
    botUser = setupAccount();
    hauntId = setupHauntWorld(botUser);
  } catch (e) {
    console.warn("GutoKid: nie udało się uruchomić:", e instanceof Error ? e.message : e);
    return;
  }
  let busy = false;
  setInterval(() => {
    if (busy || !gutoSettings.enabled()) {
      if (!gutoSettings.enabled() && game) void matchMaker.remoteRoomCall(game.roomId, "removeBot", [botUser!.id]).catch(() => {}), (game = null);
      return;
    }
    busy = true;
    try {
      tickFriends();
    } catch (e) {
      console.warn("GutoKid (znajomi):", e instanceof Error ? e.message : e);
    }
    tickGame()
      .catch((e) => console.warn("GutoKid (gra):", e instanceof Error ? e.message : e))
      .finally(() => (busy = false));
  }, FAST ? 1_000 : 15_000).unref();
  console.log(`  🤖 Bot ${BOT_NAME} gotowy`);
}
