// WIELKA WALKA - część serwera: przełącznik i limity (panel admina, domyślnie WYŁĄCZONA), wybór gry, start walki w pokoju
// (shared/sim/bigBattle.ts robi resztę) i zaproszenia moderatorów Predatora.
//
// Zasady: tylko publiczne gry 3D, w których gra człowiek (bez prywatnych serwerów, pokojów graczy i ukrytych gier botów),
// rzadko (ta sama gra najwcześniej po `worldGapMin` minutach, nie mniej niż 10), tylko gdy włączony jest też bot Predator.
// Zaproszenia: najwyżej 3 moderatorów z listy (rola moderator/admin albo konto główne), tylko online, nie w prywatnej grze,
// nie z wyłączonymi zaproszeniami (prywatność: "zaproszenia: nikt"), nie częściej niż raz na kilka minut na osobę.
// Zaproszenie wygasa po 30 s; bez kliknięcia "Dołącz" nikt nie jest nigdzie przenoszony. Boty-moderatorzy nie powstają.
import crypto from "node:crypto";
import { matchMaker } from "colyseus";
import { isBotAccount } from "../../shared/cheats.ts";
import { config } from "./config.ts";
import { isModeratorName, toPublicUser, users, type UserRow } from "./db.ts";
import { FAST, gutoBot, hauntWorldId } from "./gutokid.ts";
import { live } from "./live.ts";
import { presence } from "./presence.ts";
import { predatorAccount, predatorBotSettings, predatorHold, releasePredator } from "./predatorBot.ts";
import { settings } from "./settings.ts";
import { blocks, privacy } from "./social.ts";
import { scaryWorldId, unknownBot } from "./unknownBot.ts";
import { BATTLE_MINUTES } from "../../shared/sim/bigBattle.ts";
import type { RuinPower } from "../../shared/ruin.ts";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const num = (key: string, def: number) => {
  const v = Number(settings.get(key));
  return Number.isFinite(v) && settings.get(key) !== undefined ? v : def;
};

// ---------- ustawienia ----------

export const bigBattleSettings = {
  /** cała akcja - domyślnie wyłączona (działa też tylko przy włączonym bocie Predator) */
  enabled: () => settings.get("big_battle_on") === "1",
  /** ta sama gra: najwcześniej po tylu minutach (min. 10) */
  worldGapMin: () => clamp(num("big_battle_world_gap", 30), 10, 7 * 24 * 60),
  /** gdziekolwiek: najwcześniej po tylu minutach od poprzedniej wielkiej walki */
  globalGapMin: () => clamp(num("big_battle_gap", 30), 10, 7 * 24 * 60),
  /** zaproszenia dla moderatorów */
  invites: () => settings.get("big_battle_invites") !== "0",
  /** długość walki w minutach (dłuższa = dłuższy etap końca świata) */
  minutes: () => clamp(num("big_battle_minutes", BATTLE_MINUTES.def), BATTLE_MINUTES.min, BATTLE_MINUTES.max),
  /** siła: 1 = pokaz bez obrażeń, 2 = wielka (zniszczenia i giną gracze), 3 = apokalipsa */
  power: (): RuinPower => {
    const v = Math.round(num("big_battle_power", 2));
    return v === 1 || v === 3 ? v : 2;
  },
  set(p: { enabled?: boolean; worldGapMin?: number; globalGapMin?: number; invites?: boolean; minutes?: number; power?: number }) {
    if (p.enabled !== undefined) settings.set("big_battle_on", p.enabled ? "1" : "0");
    if (p.invites !== undefined) settings.set("big_battle_invites", p.invites ? "1" : "0");
    if (p.worldGapMin !== undefined && Number.isFinite(p.worldGapMin)) settings.set("big_battle_world_gap", String(Math.round(clamp(p.worldGapMin, 10, 7 * 24 * 60))));
    if (p.globalGapMin !== undefined && Number.isFinite(p.globalGapMin)) settings.set("big_battle_gap", String(Math.round(clamp(p.globalGapMin, 10, 7 * 24 * 60))));
    if (p.minutes !== undefined && Number.isFinite(p.minutes)) settings.set("big_battle_minutes", String(Math.round(clamp(p.minutes, BATTLE_MINUTES.min, BATTLE_MINUTES.max) * 2) / 2));
    if (p.power !== undefined && Number.isFinite(p.power)) settings.set("big_battle_power", String(Math.round(clamp(p.power, 1, 3))));
  },
};

export const BATTLE_LIMITS = {
  /** zaproszenie ważne tyle ms */
  inviteTtl: 30_000,
  /** ten sam moderator dostaje zaproszenie najwyżej raz na tyle ms */
  inviteGap: FAST ? 0 : 10 * 60_000,
  /** najwięcej zaproszonych na jedną walkę */
  maxMods: 3,
  /** zaakceptowane zaproszenie: tyle ms na wejście do gry */
  seatTtl: 90_000,
  /** szansa na start w jednym obrocie (co 10 s), gdy minęły przerwy - walka jest rzadka */
  chance: FAST ? 1 : 0.02,
};

// ---------- moderatorzy i zaproszenia ----------

export interface ModCandidate {
  id: number;
  username: string;
  online: boolean;
  /** gdzie gra (null = nigdzie) */
  playing: { roomId: string; private?: boolean } | null;
  /** zaproszenia wyłączone (prywatność) albo blokada z kontem Predator */
  invitesOff: boolean;
  /** kiedy ostatnio dostał zaproszenie do walki (ms) */
  lastInvite: number;
  banned?: boolean;
}

/**
 * Kogo zaprosić: najwyżej `max` moderatorów z listy, którzy są online, nie grają w prywatnej grze, mają włączone zaproszenia
 * i nie dostali niedawno zaproszenia. Offline / odmawiający są po prostu pominięci (nikt nie jest wymyślany).
 */
export function pickModerators(list: ModCandidate[], now: number, max = BATTLE_LIMITS.maxMods): ModCandidate[] {
  return list
    .filter((m) => m.online && !m.banned && !m.invitesOff && !m.playing?.private && !isBotAccount(m.username) && now - m.lastInvite >= BATTLE_LIMITS.inviteGap)
    .slice(0, Math.max(0, Math.min(max, BATTLE_LIMITS.maxMods)));
}

/** lista moderatorów Predatora: konta z rolą (moderator / admin) i konta główne - bez botów (w tym konta Predator) */
export function moderatorAccounts(): UserRow[] {
  const out = new Map<number, UserRow>();
  for (const u of users.staff()) out.set(u.id, u);
  for (const name of config.admins) {
    const u = users.byName(name);
    if (u) out.set(u.id, u);
  }
  return [...out.values()].filter((u) => !isBotAccount(u.username) && isModeratorName(u.username) && !u.banned);
}

interface Invite {
  id: string;
  userId: number;
  username: string;
  roomId: string;
  worldId: number;
  worldName: string;
  expires: number;
  state: "pending" | "accepted" | "declined" | "expired";
  /** do kiedy po "Dołącz" czeka miejsce w walce */
  seatUntil: number;
}
const invites = new Map<string, Invite>();
const lastInvite = new Map<number, number>();

/** Predator wszedł do walki: zaproszenia dla (najwyżej 3) moderatorów, którzy są teraz online. Zwraca nicki zaproszonych */
export function inviteModerators(roomId: string, worldId: number, worldName: string, now = Date.now()): string[] {
  if (!bigBattleSettings.invites()) return [];
  const pred = predatorAccount();
  const cands = moderatorAccounts().map((u): ModCandidate => {
    const pr = presence.get(u.id);
    return {
      id: u.id,
      username: u.username,
      online: pr.online,
      playing: pr.playing,
      invitesOff: privacy.get(u.id).invites === "none" || (!!pred && blocks.between(pred.id, u.id)),
      lastInvite: lastInvite.get(u.id) ?? 0,
      banned: !!u.banned,
    };
  });
  const chosen = pickModerators(cands, now);
  for (const m of chosen) {
    const id = crypto.randomBytes(9).toString("hex");
    const inv: Invite = { id, userId: m.id, username: m.username, roomId, worldId, worldName, expires: now + BATTLE_LIMITS.inviteTtl, state: "pending", seatUntil: 0 };
    invites.set(id, inv);
    lastInvite.set(m.id, now);
    live.push(m.id, { kind: "battle", fromId: pred?.id ?? 0, from: "Predator", worldId, worldName, roomId, inviteId: id, expires: inv.expires });
  }
  if (current) current.invited = chosen.map((m) => m.username);
  return chosen.map((m) => m.username);
}

/**
 * Odpowiedź moderatora z okna zaproszenia. join = "Dołącz" (dopiero wtedy wolno mu wejść jako gracz walki),
 * false = "Nie teraz". Zaproszenie jest tylko dla tej osoby i tylko przez 30 s.
 */
export async function answerInvite(userId: number, inviteId: string, join: boolean, now = Date.now()): Promise<{ ok: boolean; message?: string; roomId?: string; worldId?: number; here?: boolean }> {
  const inv = invites.get(String(inviteId));
  if (!inv || inv.userId !== userId) return { ok: false, message: "Nie ma takiego zaproszenia" };
  if (inv.state !== "pending") return { ok: false, message: "Na to zaproszenie już odpowiedziano" };
  if (now > inv.expires) {
    inv.state = "expired";
    return { ok: false, message: "Zaproszenie wygasło" };
  }
  const u = users.byId(userId);
  if (!u || !isModeratorName(u.username)) return { ok: false, message: "Zaproszenie jest tylko dla moderatorów" };
  if (!join) {
    inv.state = "declined";
    return { ok: true };
  }
  const running = (await matchMaker.remoteRoomCall(inv.roomId, "bigBattleRunning", []).catch(() => false)) as boolean;
  if (!running) {
    inv.state = "expired";
    return { ok: false, message: "Walka już się skończyła" };
  }
  inv.state = "accepted";
  inv.seatUntil = now + BATTLE_LIMITS.seatTtl;
  // moderator już jest w tej grze: od razu dostaje młot (bez ponownego wchodzenia)
  if (presence.get(userId).playing?.roomId === inv.roomId) {
    const ok = (await matchMaker.remoteRoomCall(inv.roomId, "battleSeatNow", [userId]).catch(() => false)) as boolean;
    if (ok) return { ok: true, here: true, roomId: inv.roomId, worldId: inv.worldId };
  }
  return { ok: true, roomId: inv.roomId, worldId: inv.worldId };
}

/** pokój: ten gracz wszedł do gry - czy ma przyjęte zaproszenie do walki w tym pokoju (jednorazowo) */
export function takeBattleSeat(userId: number, roomId: string, now = Date.now()): boolean {
  for (const inv of invites.values())
    if (inv.userId === userId && inv.roomId === roomId && inv.state === "accepted" && now <= inv.seatUntil) {
      inv.seatUntil = 0;
      return true;
    }
  return false;
}

// ---------- start, stan, panel ----------

type RoomInfo = { roomId: string; clients: number; metadata?: Record<string, unknown> };
export interface BattleRoomInfo { ok: boolean; humans: number; busy: boolean; worldId: number; name: string }

let current: { roomId: string; worldId: number; world: string; since: number; invited: string[] } | null = null;
let lastBattleAt = 0;
const worldBattleAt = new Map<number, number>();
const history: { at: number; world: string; invited: string[] }[] = [];

export const battleRunning = () => !!current;

/** gra, w której może być wielka walka (publiczna, nie pokój, nie ukryte gry botów, ktoś gra) */
export function battleRoomOk(r: RoomInfo, hidden: number[]): boolean {
  const m = r.metadata ?? {};
  return r.clients >= 1 && !m.private && !m.lobby && !hidden.includes(Number(m.worldId));
}

/** czy wolno zacząć teraz (limity: przerwa ogólna i dla tej gry, ktoś gra, nic innego nie trwa) */
export function battleAllowed(info: BattleRoomInfo, now: number, last: { global: number; world: number }, s = { worldGapMin: bigBattleSettings.worldGapMin(), globalGapMin: bigBattleSettings.globalGapMin() }): boolean {
  if (!info.ok || info.busy || info.humans < 1) return false;
  const gapW = FAST ? 0 : Math.max(10, s.worldGapMin) * 60_000;
  const gapG = FAST ? 0 : Math.max(10, s.globalGapMin) * 60_000;
  return now - last.global >= gapG && now - last.world >= gapW;
}

const call = <T>(roomId: string, method: string, args: unknown[] = []) => matchMaker.remoteRoomCall(roomId, method, args).catch(() => undefined) as Promise<T | undefined>;
const hidden = () => [hauntWorldId(), scaryWorldId()].filter(Boolean);
const botInfo = (u: UserRow) => ({ userId: u.id, username: u.username, avatar: toPublicUser(u).avatar });

async function begin(room: RoomInfo, info: BattleRoomInfo): Promise<{ ok: boolean; message: string }> {
  const pred = predatorAccount(), guto = gutoBot(), unk = unknownBot();
  if (!pred || !guto || !unk) return { ok: false, message: "Konta botów (Predator, GutoKid, ???) nie są gotowe" };
  if (!(await releasePredator())) return { ok: false, message: "Predator jest teraz zajęty (pojedynek albo ktoś gra na jego koncie)" };
  predatorHold.on = true;
  // GutoKid / ??? spacerujący po innej grze wychodzą z niej (to samo konto nie może być w dwóch grach naraz)
  for (const u of [guto, unk]) {
    const where = presence.get(u.id).playing?.roomId;
    if (where && where !== room.roomId) await call(where, "removeBot", [u.id]);
  }
  const ok = await call<boolean>(room.roomId, "startBigBattle", [{ predator: botInfo(pred), guto: botInfo(guto), unknown: botInfo(unk), minutes: bigBattleSettings.minutes(), power: bigBattleSettings.power() }]);
  if (!ok) {
    predatorHold.on = false;
    return { ok: false, message: "Ta gra nie pozwala teraz na walkę" };
  }
  const now = Date.now();
  current = { roomId: room.roomId, worldId: info.worldId, world: info.name, since: now, invited: [] };
  lastBattleAt = now;
  worldBattleAt.set(info.worldId, now);
  presence.setPlaying(pred.id, { worldId: info.worldId, worldName: info.name, roomId: room.roomId });
  return { ok: true, message: `Wielka walka w grze „${info.name}”` };
}

function finished() {
  const pred = predatorAccount();
  if (current) {
    history.unshift({ at: current.since, world: current.world, invited: current.invited });
    history.length = Math.min(history.length, 10);
  }
  current = null;
  predatorHold.on = false;
  if (pred) presence.setPlaying(pred.id, null);
}

/** pokój zgłasza koniec walki (także przerwanej) */
export function battleEnded(roomId: string) {
  if (current?.roomId === roomId) finished();
}

async function tick() {
  if (current) {
    if (!bigBattleSettings.enabled() || !predatorBotSettings.enabled()) await stopBigBattle();
    else if (!(await call<boolean>(current.roomId, "bigBattleRunning"))) finished();
    return;
  }
  if (!bigBattleSettings.enabled() || !predatorBotSettings.enabled()) return;
  const now = Date.now();
  if (!FAST && now - lastBattleAt < bigBattleSettings.globalGapMin() * 60_000) return;
  if (Math.random() > BATTLE_LIMITS.chance) return;
  const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => battleRoomOk(r, hidden()));
  for (const room of rooms.sort(() => Math.random() - 0.5)) {
    const info = await call<BattleRoomInfo>(room.roomId, "bigBattleInfo");
    if (!info || !battleAllowed(info, now, { global: lastBattleAt, world: worldBattleAt.get(info.worldId) ?? 0 })) continue;
    await begin(room, info);
    return;
  }
}

/** panel admina: pokaż wielką walkę teraz (bez czekania na przerwy) - w grze wskazanego gracza albo w dowolnej publicznej grze z ludźmi */
export async function forceBigBattle(username = ""): Promise<{ ok: boolean; message: string }> {
  if (current) return { ok: false, message: `Wielka walka już trwa („${current.world}”)` };
  const rooms = ((await matchMaker.query({ name: "world" })) as RoomInfo[]).filter((r) => battleRoomOk(r, hidden()));
  const name = username.trim();
  let list = rooms;
  if (name) {
    const u = users.byName(name);
    if (!u) return { ok: false, message: "Nie ma takiego gracza" };
    const roomId = presence.get(u.id).playing?.roomId;
    list = rooms.filter((r) => r.roomId === roomId);
    if (!list.length) return { ok: false, message: `${u.username} nie gra teraz w publicznej grze (prywatne serwery i pokoje są pomijane)` };
  }
  for (const room of list) {
    const info = await call<BattleRoomInfo>(room.roomId, "bigBattleInfo");
    if (!info?.ok || info.busy || info.humans < 1) continue;
    return begin(room, info);
  }
  return { ok: false, message: "Nie ma teraz publicznej gry 3D z graczami, w której można zrobić walkę" };
}

/** panel admina (albo wyłączenie): przerwij walkę - wszystko jest sprzątane */
export async function stopBigBattle(): Promise<{ ok: boolean; message: string }> {
  if (!current) return { ok: false, message: "Wielka walka nie trwa" };
  await call(current.roomId, "stopBigBattle");
  finished();
  return { ok: true, message: "Przerwano wielką walkę - świat, niebo i gracze wróciły do normy" };
}

export async function bigBattleStatus() {
  const live = current ? await call<{ t: number; length: number; phase: string; mods: string[]; pinned: string | null; power: number; stage: string; doom: number; deaths: number }>(current.roomId, "bigBattleStatus") : undefined;
  return {
    enabled: bigBattleSettings.enabled(),
    predatorBot: predatorBotSettings.enabled(),
    worldGapMin: bigBattleSettings.worldGapMin(),
    globalGapMin: bigBattleSettings.globalGapMin(),
    invites: bigBattleSettings.invites(),
    minutes: bigBattleSettings.minutes(),
    power: bigBattleSettings.power(),
    moderators: moderatorAccounts().map((u) => ({ username: u.username, online: presence.get(u.id).online })),
    now: current ? { world: current.world, since: current.since, invited: current.invited, ...(live ?? {}) } : null,
    last: history,
  };
}

export function initBigBattle() {
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    // stare zaproszenia
    const now = Date.now();
    for (const [id, inv] of invites) if (now > inv.expires + BATTLE_LIMITS.seatTtl + 60_000) invites.delete(id);
    tick()
      .catch((e) => console.warn("Wielka walka:", e instanceof Error ? e.message : e))
      .finally(() => (busy = false));
  }, FAST ? 1_000 : 10_000).unref();
}
