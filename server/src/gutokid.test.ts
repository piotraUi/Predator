// Bot GutoKid: wyjątek dla Kiti_9, znacznik krwawej wersji i konto bota.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blood, BOT_NAME, gutoSettings, initGutoKid, gutoBot, hauntWorldId, isSafeFromHaunt } from "./gutokid.ts";
import { users, worlds } from "./db.ts";
import { HAUNT_NAME } from "../../shared/demos/hauntWorld.ts";

test("Kiti_9 jest bezpieczna (też z innymi literami), reszta nie", () => {
  assert.equal(isSafeFromHaunt("Kiti_9"), true);
  assert.equal(isSafeFromHaunt("kiti_9"), true);
  assert.equal(isSafeFromHaunt("KITI_9"), true);
  assert.equal(isSafeFromHaunt("Kiti_99"), false);
  assert.equal(isSafeFromHaunt("ktos"), false);
});

test("krwawa wersja: ustaw, sprawdź, wyczyść", () => {
  const u = users.create("krew_" + Date.now().toString(36), "x", "y");
  assert.equal(blood.has(u.id), false);
  blood.set(u.id);
  assert.equal(blood.has(u.id), true);
  blood.clear(u.id);
  assert.equal(blood.has(u.id), false);
});

test("konto bota i ukryta gra powstają, ukryta gra nie jest opublikowana", () => {
  initGutoKid();
  assert.equal(gutoBot()?.username, BOT_NAME);
  const w = worlds.byId(hauntWorldId());
  assert.equal(w?.name, HAUNT_NAME);
  assert.equal(w?.published, 0);
});

test("ustawienia bota można wyłączyć", () => {
  assert.equal(gutoSettings.enabled(), true);
  gutoSettings.set({ enabled: false, haunt: false });
  assert.equal(gutoSettings.enabled(), false);
  assert.equal(gutoSettings.haunt(), false);
  gutoSettings.set({ enabled: true, haunt: true });
  assert.equal(gutoSettings.haunt(), true);
});
