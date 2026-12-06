import { test } from "node:test";
import assert from "node:assert/strict";
import { isOlderVersion, parseVersion, shouldOfferShellUpdate, versionFromFileName } from "./version.ts";

test("wersje: parsowanie i porównywanie", () => {
  assert.deepEqual(parseVersion("0.2.0"), [0, 2, 0]);
  assert.deepEqual(parseVersion(" v1.10.3 "), [1, 10, 3]);
  assert.equal(parseVersion("abc"), null);
  assert.equal(parseVersion("1.2"), null);
  assert.ok(isOlderVersion("0.1.0", "0.2.0"));
  assert.ok(isOlderVersion("0.9.9", "0.10.0"));
  assert.ok(!isOlderVersion("0.2.0", "0.2.0"));
  assert.ok(!isOlderVersion("1.0.0", "0.9.0"));
  assert.ok(!isOlderVersion("zła", "0.2.0"));
});

test("wersja z nazwy instalatora", () => {
  assert.equal(versionFromFileName("Predator Setup 0.2.0.exe"), "0.2.0");
  assert.equal(versionFromFileName("predator-setup-1.12.3-x64.exe"), "1.12.3");
  assert.equal(versionFromFileName("instalator.exe"), null);
});

test("powiadomienie o nowej wersji aplikacji na komputer", () => {
  // aplikacja z numerem wersji: tylko gdy starsza od instalatora
  assert.ok(shouldOfferShellUpdate("0.2.0", "0.3.0"));
  assert.ok(!shouldOfferShellUpdate("0.3.0", "0.3.0"));
  assert.ok(!shouldOfferShellUpdate("0.3.0", "0.2.0"));
  // stara aplikacja (bez numeru): tylko gdy instalator już umie się sam aktualizować
  assert.ok(shouldOfferShellUpdate(null, "0.2.0"));
  assert.ok(shouldOfferShellUpdate(null, "0.5.0"));
  assert.ok(!shouldOfferShellUpdate(null, "0.1.0"));
  // serwer nie podaje wersji instalatora: nic nie pokazujemy
  assert.ok(!shouldOfferShellUpdate(null, null));
  assert.ok(!shouldOfferShellUpdate("0.1.0", null));
});
