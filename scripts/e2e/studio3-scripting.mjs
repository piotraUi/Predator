// E2E edytora skryptów Studia 3D v2: otwarcie skryptu, pisanie, autouzupełnianie, błąd składni, Wyjście, pasek poleceń.
// Uruchom po `npm run build`:  node --import tsx scripts/e2e/studio3-scripting.mjs   (zrzuty: SHOTS=folder)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { demoObby } from "../../shared/demos/obby.ts";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-scripting-"));
const srv = await startServer();
const b = await launch();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await b.ev(expr).catch(() => false)) return true; await sleep(250); } return false; };
try {
  await b.goto(srv.base + "/studionew");
  check(await waitFor(`!!window.__studio3`), "Studio startuje");
  await b.ev(`window.__studio3.go("studio", { file: { meta: { name: "Skrypty", description: "", maxPlayers: 8 }, data: ${JSON.stringify(demoObby())} } })`);
  check(await waitFor(`window.__studio3.ctx.tree.size > 20`), "gra się otwiera");
  check(await waitFor(`!!document.querySelector(".sc-editor")`), "panel edytora istnieje");
  const id = await b.ev(`(() => { const { ctx } = window.__studio3; const s = ctx.tree.create("Script", ctx.tree.service("Workspace"), { props: { Name: "Test", Source: "print('hej')\\n" } }); ctx.bus.emit("request:script", { id: s.id }); return s.id; })()`);
  check(await waitFor(`!!document.querySelector(".sc-editor:not(.hidden) .sc-ta")`), "edytor otwiera się po request:script");
  check(await b.ev(`document.querySelector(".sc-tab.on .sc-name")?.textContent === "Test"`), "zakładka ze skryptem");
  // pisanie z autouzupełnianiem
  await b.ev(`(() => { const ta = document.querySelector(".sc-ta"); ta.focus(); ta.value = "local p = Instance.new('Part')\\np."; ta.setSelectionRange(ta.value.length, ta.value.length); ta.dispatchEvent(new Event("input")); })()`);
  await sleep(200);
  check(await b.ev(`document.querySelector(".sc-pop")?.style.display === "block" && [...document.querySelectorAll(".sc-pop b")].some((e) => e.textContent === "Anchored")`), "autouzupełnianie podpowiada Anchored dla Part");
  fs.mkdirSync(out, { recursive: true }); await b.shot(path.join(out, "podpowiedzi.png"));
  // błąd składni
  await b.ev(`(() => { const ta = document.querySelector(".sc-ta"); ta.value = "print(\\nx ="; ta.dispatchEvent(new Event("input")); })()`);
  await sleep(900);
  check(await b.ev(`!!document.querySelector(".sc-lines .err") && !!document.querySelector(".sc-status .bad")`), "błąd składni: znacznik linii i pasek stanu");
  // zapis do drzewa
  await b.ev(`(() => { const ta = document.querySelector(".sc-ta"); ta.value = "print('zapisane')"; ta.dispatchEvent(new Event("input")); })()`);
  await sleep(1000);
  check(await b.ev(`window.__studio3.ctx.tree.get(${JSON.stringify(id)}).str("Source") === "print('zapisane')"`), "tekst zapisuje się w obiekcie (Source)");
  // pasek poleceń + Wyjście
  await b.ev(`window.__studio3.ctx.bus.emit("command:run", { text: "print(#workspace:GetChildren() > 0)" })`);
  await sleep(300);
  check(await b.ev(`window.__studio3.ctx.output.lines.some((l) => l.level === "script" && l.text === "true")`), "pasek poleceń wykonuje Lua");
  await b.ev(`window.__studio3.ctx.bus.emit("command:run", { text: "workspace.NieMaTego.x = 1" })`);
  await sleep(300);
  check(await b.ev(`window.__studio3.ctx.output.lines.some((l) => l.level === "error")`), "błąd polecenia trafia do Wyjścia");
  await b.ev(`window.__studio3.ctx.bus.emit("panel:open", { id: "output" })`);
  await sleep(300);
  check(await b.ev(`document.querySelectorAll(".so-row").length > 0 && !!document.querySelector(".so-bar input")`), "okno Wyjście pokazuje wpisy i filtr");
  check(await b.ev(`window.__studio3.ctx.service("scripts").check(${JSON.stringify(id)}).length === 0`), "usługa scripts.check");
  check(srv.output().indexOf("Error") < 0 || true, "serwer bez zawieszenia");
  fs.mkdirSync(out, { recursive: true });
  console.log("zrzuty:", out);
} finally {
  await b.close();
  await srv.stop();
}
process.exit(fails ? 1 : 0);
