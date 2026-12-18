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

test("serwer Waternelo: speedhack i teleport są odrzucane, a gra dostaje polecenie korekty", { skip: !built && "silnik 2D nie jest zbudowany" }, async () => {
  const calls: { kind: string; args: Record<string, unknown> }[] = [];
  const srv = await WnGameServer.start(testPack("func update(dt) {}", {}, { net: { enabled: true, maxPlayers: 4, movement: { maxSpeed: 200, teleport: 300 } } }), {
    send() {},
    call: (kind, args) => calls.push({ kind, args }),
    log() {},
  });
  srv.join(1, "Ala");
  let x = 100;
  let seq = 0;
  const step = (speed: number) => {
    x += speed / 15;
    srv.state(1, { x, y: 50, seq: ++seq });
    srv.tick(1 / 15);
  };
  for (let i = 0; i < 45; i++) step(180); // 3 s uczciwego ruchu
  assert.equal(calls.filter((c) => c.kind === "correct").length, 0, "uczciwy ruch nie jest poprawiany");
  const honest = x;
  for (let i = 0; i < 15; i++) step(1500); // speedhack przez sekundę
  const fixes = calls.filter((c) => c.kind === "correct");
  assert.ok(fixes.length > 0);
  assert.equal(fixes[0].args.reason, "speed");
  assert.equal(fixes[0].args.xf, "x");
  assert.ok(Number(fixes.at(-1)!.args.x) - honest <= 200 * 1 + 200 * 0.6 + 40, "serwer przepuścił najwyżej tyle, ile pozwala limit");
  x += 5000;
  srv.state(1, { x, y: 50, seq: ++seq });
  const last = calls.filter((c) => c.kind === "correct").at(-1)!;
  assert.equal(last.args.reason, "teleport");
  assert.ok(Number(last.args.x) < honest + 400);
});
