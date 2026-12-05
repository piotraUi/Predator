import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TRIES, RETRY_MS, nextTry, readTries } from "./updateRetry.ts";

test("aktualizacja: po nieudanej próbie jest kolejna, ale nie w kółko", () => {
  let now = 1_000_000;
  let t = readTries(null, "abc");
  for (let i = 0; i < MAX_TRIES; i++) {
    assert.equal(nextTry(t, now), "go", "próba " + (i + 1));
    t = readTries(JSON.stringify({ hash: "abc", n: t.n + 1, at: now }), "abc");
    if (i < MAX_TRIES - 1) assert.equal(nextTry(t, now + 5000), "wait");
    now += RETRY_MS;
  }
  assert.equal(nextTry(t, now + RETRY_MS * 100), "stop");
});

test("aktualizacja: nowa wersja serwera i stary zapis zaczynają od zera", () => {
  const used = JSON.stringify({ hash: "abc", n: MAX_TRIES, at: 5 });
  assert.equal(nextTry(readTries(used, "def"), 10), "go");
  // dawniej zapisywany był sam odcisk wersji - takie aplikacje też mają spróbować ponownie
  assert.equal(nextTry(readTries("727988ff46da", "727988ff46da"), 10), "go");
});
