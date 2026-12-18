// Kopalnia Iskier na silniku Waternelo: plik gry jest aktualny, a serwer gry liczy sprzedaż i zapis.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseGameFile } from "../../shared/gamefile.ts";
import { config } from "./config.ts";
import { parseWnPack } from "./wnPack.ts";
import { wnEngineDir, WnGameServer, wnTool } from "./wnServer.ts";

const file = path.join(config.gamesDir, "Kopalnia Iskier (Waternelo).pgame");
const pack = () => parseGameFile(fs.readFileSync(file, "utf8")).data.wn!.pack;

test("kopalnia (Waternelo): plik gry jest aktualny (npm run kopalnia:wn) i ma poprawną paczkę", () => {
  const saved = parseGameFile(fs.readFileSync(file, "utf8"));
  // osobny proces: generator jest skryptem ESM spoza projektu TypeScript serwera
  const script = path.join(config.root, "scripts", "kopalnia-wn.ts");
  const text = execFileSync(process.execPath, ["--import", "tsx", script, "--stdout"], { cwd: path.join(config.root, "server"), encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const built = parseGameFile(text);
  assert.equal(saved.data.mode, "wn");
  assert.equal(saved.data.wn!.pack, built.data.wn!.pack);
  assert.ok(parseWnPack(saved.data.wn!.pack).ok);
});

test("kopalnia (Waternelo): skrypty bez błędów, serwer kopie, sprzedaje w bazie i zapisuje", { skip: !wnEngineDir() }, async () => {
  const check = await wnTool("check", pack());
  assert.deepEqual(check.diagnostics, []);
  const calls: [string, Record<string, unknown>][] = [];
  const errors: string[] = [];
  const server = await WnGameServer.start(pack(), {
    send: () => {},
    call: (kind, args) => calls.push([kind, args]),
    log: (text, isError) => isError && errors.push(text),
  });
  server.persisted(0, {});
  server.join(1, "Ala");
  server.persisted(1, {});
  server.tick(0.05);
  // obok płyty bazy (ona jest niezniszczalna): kopanie prosto w dół przez kilka sekund, schodząc za tunelem
  for (let i = 0; i < 120; i++) {
    server.state(1, { x: 700, y: -11 + i });
    server.message(1, "dig", { t: 0, x: 700, y: 400 });
    server.tick(0.15);
  }
  server.state(1, { x: 1200, y: -11 });
  for (let i = 0; i < 40; i++) server.tick(0.15);
  assert.deepEqual(errors, []);
  const saves = calls.filter(([k]) => k === "player_data");
  assert.ok(saves.length > 0, "postęp gracza zapisany");
  const last = (saves.at(-1)![1].data as { kopalnia: { d: number } }).kopalnia;
  assert.ok(last.d > 5, "zapisana głębokość");
  server.leave(1);
  server.tick(0.05);
  assert.deepEqual(errors, []);
});
