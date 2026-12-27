// E2E: „Graj” w nowym Studiu naprawdę uruchamia skrypty z drzewa (API obiektów: Instance.new, Raycast, require, błędy w oknie Wyjście).
// Uruchom po `npm run build`:  node --import tsx scripts/e2e/studio3-play.mjs   (zrzuty: SHOTS=folder)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { demoObby } from "../../shared/demos/obby.ts";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-play-"));
const srv = await startServer();
const b = await launch();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const waitFor = async (expr, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await b.ev(expr).catch(() => false)) return true; await sleep(250); } return false; };
const lines = () => b.ev(`window.__studio3.ctx.output.lines.map((l) => ({ level: l.level, text: l.text, source: l.source, line: l.line }))`);
try {
  await b.goto((process.env.E2E_BASE || srv.base) + "/studionew");
  check(await waitFor(`!!window.__studio3`), "Studio startuje");
  await b.ev(`window.__studio3.go("studio", { file: { meta: { name: "Graj", description: "", maxPlayers: 8 }, data: ${JSON.stringify(demoObby())} } })`);
  check(await waitFor(`window.__studio3.ctx.tree.size > 20`), "gra się otwiera");
  const ids = await b.ev(`(() => {
    const { ctx } = window.__studio3;
    const t = ctx.tree;
    t.create("ModuleScript", t.service("ReplicatedStorage"), { props: { Name: "E2EMod", Source: "return { v = 7 }" } });
    t.create("Script", t.service("ServerScriptService"), { props: { Name: "E2EDobry", Source: [
      "print('E2E-START')",
      "local p = Instance.new('Part') p.Name = 'E2EKlocek' p.Position = Vector3.new(0, 80, 0) p.Size = Vector3.new(4, 1, 4) p.Parent = workspace",
      "wait(0.3)",
      "local r = workspace:Raycast(Vector3.new(0, 200, 0), Vector3.new(0, -400, 0))",
      "print('E2E-RAY:' .. (r and r.Instance.Name or 'none') .. ' ' .. tostring(p.Position) .. ' ' .. (r and tostring(r.Position) or ''))",
      "print('E2E-MOD:' .. require(game.ReplicatedStorage.E2EMod).v)",
    ].join('\\n') } });
    const bad = t.create("Script", t.service("ServerScriptService"), { props: { Name: "E2EZly", Source: "local x = 1\\nerror('E2E-BOOM')" } });
    return { bad: bad.id, before: t.size };
  })()`);
  check(await waitFor(`!!window.__studio3.ctx.service("playtest")`), "usługa testu gry gotowa");
  // Graj: okno gry z klientem gry, skrypty z drzewa na kopii drzewa
  await b.ev(`window.__studio3.ctx.service("playtest").start("play")`);
  check(await waitFor(`window.__studio3.ctx.output.lines.some((l) => l.text.includes("E2E-MOD:7"))`, 40000), "skrypt z drzewa działa w Graj (Instance.new + require + Raycast)");
  const all = await lines();
  check(all.some((l) => l.text === "E2E-START"), "print ze skryptu trafia do Wyjścia");
  check(all.some((l) => l.text.startsWith("E2E-RAY:E2EKlocek ")), "Raycast (" + all.filter((l) => l.text.startsWith("E2E-RAY")).map((l) => l.text) + ") trafia w klocek stworzony przez skrypt (Instance.new w workspace)");
  const boom = all.find((l) => l.level === "error" && l.text.includes("E2E-BOOM"));
  check(!!boom, "błąd skryptu trafia do Wyjścia jako błąd");
  check(!!boom && boom.source === ids.bad && boom.line === 2, "błąd wskazuje skrypt i linię (kliknięcie otworzy skrypt)");
  fs.mkdirSync(out, { recursive: true });
  await b.shot(path.join(out, "graj.png"));
  await b.ev(`window.__studio3.ctx.service("playtest").stop()`);
  check(await waitFor(`window.__studio3.ctx.service("playtest").state === "idle"`), "Stop kończy test");
  check(await b.ev(`window.__studio3.ctx.tree.size === ${ids.before}`), "drzewo wraca do stanu sprzed testu (klocek ze skryptu nie zostaje)");
  console.log("zrzuty:", out);
} finally {
  await b.close();
  await srv.stop();
}
process.exit(fails ? 1 : 0);
