// Bot Predator: ustawienia (domyślnie wyłączony), wybór gier (bez prywatnych serwerów i pokojów), limity walk,
// bezpieczne odpowiedzi na czacie (bez danych osobowych, linków i spotkań poza grą).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { DuelInfo } from "./predatorBot.ts";

// osobna baza na czas testu (ustawienia bota nie trafiają do prawdziwych danych)
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "predator-bot-"));
const { cannedReply, cleanBotReply, duelAllowed, eligibleRoom, LIMITS, predatorBotSettings, predatorBotStatus, safetyReply } = await import("./predatorBot.ts");
const { settings } = await import("./settings.ts");

test("ustawienia: domyślnie wyłączony, włączanie i wyłączanie w panelu", () => {
  assert.equal(settings.get("predator_bot_on"), undefined);
  assert.equal(predatorBotSettings.enabled(), false, "domyślnie wyłączony");
  predatorBotSettings.set({ enabled: true, duels: false, ai: false });
  assert.equal(predatorBotStatus().enabled, true);
  assert.equal(predatorBotStatus().duels, false);
  assert.equal(predatorBotStatus().ai, false);
  predatorBotSettings.set({ enabled: false, duels: true, ai: true });
  assert.equal(predatorBotSettings.enabled(), false);
  assert.equal(predatorBotSettings.duels(), true);
});

test("gry dla bota: tylko publiczne z graczami - bez prywatnych serwerów, pokojów i ukrytych gier", () => {
  const room = (metadata: Record<string, unknown>, clients = 2) => ({ roomId: "r", clients, metadata: { worldId: 5, ...metadata } });
  assert.equal(eligibleRoom(room({}), []), true);
  assert.equal(eligibleRoom(room({ private: true }), []), false);
  assert.equal(eligibleRoom(room({ lobby: true }), []), false);
  assert.equal(eligibleRoom(room({}, 0), []), false);
  assert.equal(eligibleRoom(room({}), [5]), false);
});

test("walka: tylko gdy jest bot GutoKid / ???, ktoś patrzy i minęły przerwy", () => {
  const info = (victims: string[], humans = 1, duel = false): DuelInfo => ({ victims: victims.map((username, i) => ({ userId: i + 1, username })), humans, duel, worldId: 1, name: "Gra" });
  const now = 10_000_000;
  const free = { global: 0, world: 0 };
  assert.equal(duelAllowed(info(["GutoKid"]), now, free), true);
  assert.equal(duelAllowed(info([]), now, free), false, "bez botów nie ma walki");
  assert.equal(duelAllowed(info(["GutoKid"], 0), now, free), false, "nikt nie patrzy");
  assert.equal(duelAllowed(info(["GutoKid"], 1, true), now, free), false, "walka już trwa");
  if (LIMITS.duelGap > 0) assert.equal(duelAllowed(info(["???"]), now, { global: now - 1000, world: 0 }), false, "przerwa po walce");
  if (LIMITS.worldDuelGap > 0) assert.equal(duelAllowed(info(["???"]), now, { global: 0, world: now - LIMITS.duelGap - 1 }), false, "ta sama gra rzadziej");
  assert.ok(LIMITS.worldDuelGap >= LIMITS.duelGap);
});

test("bezpieczeństwo: prośby o dane i spotkania, podawanie danych i haseł", () => {
  const r = () => 0;
  for (const t of ["ile masz lat?", "gdzie mieszkasz", "podaj numer", "masz discorda?", "spotkajmy się jutro", "jak się naprawdę nazywasz"]) assert.ok(safetyReply(t, r), t);
  for (const t of ["mój numer 600 123 456", "mieszkam w Krakowie", "moje hasło to kotek1", "pisz na jan@gmail.com"]) assert.match(safetyReply(t, r) ?? "", /nie (pisz|podawaj)/, t);
  assert.match(safetyReply("daj darmowe monety", r) ?? "", /hasł|monety/);
  assert.equal(safetyReply("fajna gra", r), null);
  assert.equal(safetyReply("jak skakać?", r), null);
});

test("gotowe odpowiedzi: krótkie, po polsku, na temat", () => {
  const r = () => 0;
  assert.match(cannedReply("siema", "Ola", r), /Ola|hej|cześć/);
  assert.match(cannedReply("jak zdobyć monety?", "Ola", r), /monet/);
  assert.match(cannedReply("czy jesteś botem?", "Ola", r), /Predator/);
  assert.match(cannedReply("ktoś mnie wyzywa", "Ola", r), /Zgłoś/);
  for (const t of ["hej", "co?", "xd", "jak grać", "dzięki"]) assert.ok(cannedReply(t, "A").length <= 140, t);
});

test("odpowiedź AI: bez linków, numerów, pytań o dane i obietnic - wtedy idzie gotowa odpowiedź", () => {
  assert.equal(cleanBotReply("Predator: spoko, spacja to skok 🙂"), "spoko, spacja to skok 🙂");
  assert.equal(cleanBotReply("wejdź na www.strona.pl"), null);
  assert.equal(cleanBotReply("napisz do mnie na discordzie"), null);
  assert.equal(cleanBotReply("ile masz lat?"), null);
  assert.equal(cleanBotReply("mój numer 123456789"), null);
  assert.equal(cleanBotReply("dam ci 1000 monet"), null);
  assert.equal(cleanBotReply(""), null);
  const long = cleanBotReply("a ".repeat(200));
  assert.ok(long && long.length <= 141);
});
