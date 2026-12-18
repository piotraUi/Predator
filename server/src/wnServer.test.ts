// Serwer gry Waternelo (WebAssembly w Node): skrypt gry jako autorytet dla ekonomii. Test pomija się, gdy silnik nie jest zbudowany.
import assert from "node:assert/strict";
import { test } from "node:test";
import { WnGameServer, wnEngineDir } from "./wnServer.ts";
import { NET_SCRIPT, testPack } from "./wnTestUtil.ts";

const built = wnEngineDir() !== null;


test("serwer Waternelo: nagrody tylko ze skryptu serwera, dane gracza, błędy trafiają do logu", { skip: !built && "silnik 2D nie jest zbudowany (npm run build:engine2d)" }, async () => {
  const calls: { kind: string; args: Record<string, unknown> }[] = [];
  const sent: { name: string; data: unknown; target: number }[] = [];
  const logs: { text: string; error: boolean }[] = [];
  const srv = await WnGameServer.start(testPack(NET_SCRIPT), {
    send: (name, data, target) => sent.push({ name, data, target }),
    call: (kind, args) => calls.push({ kind, args }),
    log: (text, error) => logs.push({ text, error }),
  });
  srv.join(1, "Ala");
  srv.persisted(1, { wejscia: 4 });
  srv.join(2, "Olek");
  srv.tick(0.1);
  // dane zapisane wcześniej (4 wejścia) są widoczne dla skryptu przy on_player_join
  assert.deepEqual(sent.find((s) => s.target === 1)?.data, { n: 5 });
  assert.deepEqual(sent.find((s) => s.target === 2)?.data, { n: 1 });
  assert.deepEqual(calls.find((c) => c.kind === "player_data" && c.args.id === 1)?.args.data, { wejscia: 5 });

  // uczciwe zdarzenie: nagroda
  srv.message(1, "moneta", { ile: 2 });
  srv.tick(0.05);
  assert.deepEqual(calls.filter((c) => c.kind === "coins").map((c) => c.args), [{ id: 1, amount: 2 }]);
  assert.deepEqual(calls.find((c) => c.kind === "score")?.args, { board: "monety", id: 1, op: "add", value: 2 });

  // oszustwo: za duża nagroda, zła liczba, śmieci w danych - brak monet, błąd w logu
  const before = calls.filter((c) => c.kind === "coins").length;
  srv.message(2, "oszust", null);
  srv.message(2, "moneta", { ile: 100 });
  srv.message(2, "moneta", { ile: "dużo" });
  srv.message(2, "moneta", null);
  srv.tick(0.05);
  assert.equal(calls.filter((c) => c.kind === "coins").length, before, "żadna z prób oszustwa nie dała monet");
  assert.ok(logs.some((l) => l.error && l.text.includes("od 1 do 1000")), "błąd skryptu trafia do logu serwera: " + JSON.stringify(logs));

  srv.message(2, "odznaka", null);
  srv.tick(0.05);
  assert.deepEqual(calls.find((c) => c.kind === "badge")?.args, { id: 2, badge: "pierwsza" });

  // gracz po wyjściu nie dostaje już nagród
  srv.leave(2);
  srv.tick(0.05);
  srv.message(2, "moneta", { ile: 1 });
  srv.tick(0.05);
  assert.equal(calls.filter((c) => c.kind === "coins" && c.args.id === 2).length, 0);
});

test("serwer Waternelo: uszkodzona gra nie startuje, a komunikat mówi dlaczego", { skip: !built && "silnik 2D nie jest zbudowany" }, async () => {
  const hooks = { send() {}, call() {}, log() {} };
  await assert.rejects(WnGameServer.start("to nie paczka", hooks), /paczk/i);
  await assert.rejects(WnGameServer.start(testPack("func start( {"), hooks), /scene\.wl|składn|oczekiw/i);
});
