// Wielka walka (serwer): domyślnie wyłączona, limity w panelu (min. 10 min na grę), zaproszenia tylko dla moderatorów
// z listy (najwyżej 3, tylko online, nie w prywatnej grze, nie z wyłączonymi zaproszeniami, bez spamu), odpowiedź
// "Nie teraz" / wygaśnięcie i miejsce w walce tylko po "Dołącz".
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "predator-battle-"));
const { answerInvite, battleAllowed, battleRoomOk, bigBattleSettings, BATTLE_LIMITS, inviteModerators, moderatorAccounts, pickModerators, takeBattleSeat } = await import("./bigBattle.ts");
const { settings } = await import("./settings.ts");
const { users } = await import("./db.ts");
const { presence } = await import("./presence.ts");
const { live } = await import("./live.ts");
const { privacy } = await import("./social.ts");

const mk = (name: string, role: "" | "moderator" | "admin" = "") => {
  const u = users.create(name, "x", "y");
  if (role) users.setRole(u.id, role);
  return users.byId(u.id)!;
};

test("ustawienia: domyślnie wyłączona, przerwy z panelu (nie krótsze niż 10 min)", () => {
  assert.equal(settings.get("big_battle_on"), undefined);
  assert.equal(bigBattleSettings.enabled(), false);
  assert.equal(bigBattleSettings.invites(), true);
  assert.ok(bigBattleSettings.worldGapMin() >= 10 && bigBattleSettings.globalGapMin() >= 10);
  bigBattleSettings.set({ enabled: true, worldGapMin: 3, globalGapMin: 45, invites: false });
  assert.equal(bigBattleSettings.enabled(), true);
  assert.equal(bigBattleSettings.worldGapMin(), 10, "mniej niż 10 min się nie da");
  assert.equal(bigBattleSettings.globalGapMin(), 45);
  assert.equal(bigBattleSettings.invites(), false);
  bigBattleSettings.set({ enabled: false, invites: true, worldGapMin: 20 });
  assert.equal(bigBattleSettings.enabled(), false);
  assert.equal(bigBattleSettings.worldGapMin(), 20);
});

test("gry: tylko publiczne z ludźmi, limity czasu na grę i ogólnie", () => {
  const room = (metadata: Record<string, unknown>, clients = 1) => ({ roomId: "r", clients, metadata: { worldId: 7, ...metadata } });
  assert.equal(battleRoomOk(room({}), []), true);
  for (const m of [{ private: true }, { lobby: "Pokój" }]) assert.equal(battleRoomOk(room(m), []), false);
  assert.equal(battleRoomOk(room({}, 0), []), false, "pusta gra");
  assert.equal(battleRoomOk(room({}), [7]), false, "ukryta gra bota");
  const info = (o: Partial<{ ok: boolean; humans: number; busy: boolean }> = {}) => ({ ok: true, humans: 1, busy: false, worldId: 7, name: "Gra", ...o });
  const now = 100 * 3_600_000;
  const s = { worldGapMin: 15, globalGapMin: 10 };
  assert.equal(battleAllowed(info(), now, { global: 0, world: 0 }, s), true);
  assert.equal(battleAllowed(info({ humans: 0 }), now, { global: 0, world: 0 }, s), false, "bez ludzi");
  assert.equal(battleAllowed(info({ busy: true }), now, { global: 0, world: 0 }, s), false, "trwa pojedynek albo walka");
  assert.equal(battleAllowed(info({ ok: false }), now, { global: 0, world: 0 }, s), false, "prywatna / 2D / pokój");
  assert.equal(battleAllowed(info(), now, { global: now - 5 * 60_000, world: 0 }, s), false, "przerwa ogólna");
  assert.equal(battleAllowed(info(), now, { global: 0, world: now - 12 * 60_000 }, s), false, "ta sama gra: 15 min");
  // nawet ustawienie 1 minuty nie pozwala częściej niż co 10 min na grę
  assert.equal(battleAllowed(info(), now, { global: 0, world: now - 9 * 60_000 }, { worldGapMin: 1, globalGapMin: 1 }), false);
});

test("wybór moderatorów: najwyżej 3, tylko online, bez prywatnych gier, wyłączonych zaproszeń i świeżo zaproszonych", () => {
  const now = 50 * 3_600_000;
  const c = (username: string, o: Partial<{ online: boolean; playing: { roomId: string; private?: boolean } | null; invitesOff: boolean; lastInvite: number; banned: boolean }> = {}) => ({ id: username.length, username, online: true, playing: null, invitesOff: false, lastInvite: 0, ...o });
  const list = [
    c("kebab2"),
    c("offline", { online: false }),
    c("prywatny", { playing: { roomId: "x", private: true } }),
    c("bezZaproszen", { invitesOff: true }),
    c("swiezy", { lastInvite: now - 1000 }),
    c("GutoKid"),
    c("zbanowany", { banned: true }),
    c("gra", { playing: { roomId: "y" } }),
    c("trzeci"),
    c("czwarty"),
  ];
  const picked = pickModerators(list, now).map((m) => m.username);
  if (BATTLE_LIMITS.inviteGap > 0) assert.deepEqual(picked, ["kebab2", "gra", "trzeci"]);
  assert.ok(picked.length <= 3);
  assert.ok(!picked.some((n) => ["offline", "prywatny", "bezZaproszen", "GutoKid", "zbanowany"].includes(n)));
  assert.deepEqual(pickModerators(list, now, 10).length <= 3, true, "nigdy więcej niż 3");
});

test("zaproszenia: tylko dla kont z listy moderatorów (nie dla zwykłych graczy), odmowa, wygaśnięcie i miejsce po 'Dołącz'", async () => {
  const kebab = mk("kebab2", "moderator");
  const admin = mk("AdminOla", "admin");
  const off = mk("ModOffline", "moderator");
  const noInv = mk("ModCichy", "moderator");
  const kid = mk("ZwyklyGracz");
  privacy.set(noInv.id, { friendRequests: "all", messages: "friends", invites: "none", showPlaying: "friends" });
  for (const u of [kebab, admin, noInv, kid]) presence.touch(u.id);
  void off;
  const names = moderatorAccounts().map((u) => u.username);
  assert.ok(names.includes("kebab2") && names.includes("AdminOla") && !names.includes("ZwyklyGracz"));
  const now = Date.now();
  const invited = inviteModerators("room-1", 9, "Tor przeszkód", now);
  assert.deepEqual(invited.sort(), ["AdminOla", "kebab2"], "online moderatorzy z włączonymi zaproszeniami");
  const ev = live.drain(kebab.id);
  const inv = ev.find((e) => e.kind === "battle") as { kind: "battle"; inviteId: string; roomId: string; expires: number; from: string } | undefined;
  assert.ok(inv && inv.roomId === "room-1" && inv.from === "Predator");
  assert.ok(inv.expires - now === BATTLE_LIMITS.inviteTtl && BATTLE_LIMITS.inviteTtl <= 30_000);
  assert.equal(live.drain(kid.id).filter((e) => e.kind === "battle").length, 0, "zwykły gracz nie dostaje zaproszenia");
  assert.equal(live.drain(noInv.id).filter((e) => e.kind === "battle").length, 0, "zaproszenia wyłączone");
  assert.equal(live.drain(off.id).length, 0, "offline");
  // bez spamu: ponowne zaproszenie zaraz potem nie idzie
  if (BATTLE_LIMITS.inviteGap > 0) assert.deepEqual(inviteModerators("room-2", 9, "Tor", now + 1000), []);
  // cudze zaproszenie nie działa
  assert.equal((await answerInvite(kid.id, inv.inviteId, true, now)).ok, false);
  // bez "Dołącz" nie ma miejsca w walce
  assert.equal(takeBattleSeat(kebab.id, "room-1", now), false);
  // "Nie teraz" zamyka zaproszenie
  assert.equal((await answerInvite(kebab.id, inv.inviteId, false, now)).ok, true);
  assert.equal((await answerInvite(kebab.id, inv.inviteId, true, now)).ok, false, "po odmowie już nie dołączy");
  // wygaśnięcie po 30 s
  const evA = live.drain(admin.id).find((e) => e.kind === "battle") as { inviteId: string } | undefined;
  assert.ok(evA);
  const late = await answerInvite(admin.id, evA.inviteId, true, now + BATTLE_LIMITS.inviteTtl + 1);
  assert.equal(late.ok, false);
  assert.match(late.message ?? "", /wygasło/);
  assert.equal(takeBattleSeat(admin.id, "room-1", now + BATTLE_LIMITS.inviteTtl + 2), false);
});
