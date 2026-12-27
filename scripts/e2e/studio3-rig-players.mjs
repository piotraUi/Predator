// E2E importu osób z Predatora w panelu „Postacie”: własny serwer na wolnym porcie z tymczasową bazą + Vite (BASE).
// Wymaga zbudowanego klienta w trybie app (adres serwera z localStorage; Vite dev ma na sztywno port 2567):
//   cd client && npx vite build --mode app --outDir <DIST> --emptyOutDir
// Użycie: DIST=<DIST> SHOTS=folder node scripts/e2e/studio3-rig-players.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, serve, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const dist = process.env.DIST;
if (!dist) throw new Error("Ustaw DIST na folder z buildem klienta (--mode app)");
const web = await serve(dist, { "/studionew": path.join(dist, "index.html") });
const base = web.url.replace(/\/$/, "");
const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-rigp-"));
fs.mkdirSync(out, { recursive: true });
const srv = await startServer();
const b = await launch({ width: 1500, height: 900 });
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const waitFor = async (expr, ms = 30000) => { for (let t = 0; t < ms; t += 250) { if (await b.ev(expr).catch(() => false)) return true; await sleep(250); } return false; };
const S = (e) => b.ev(`(async () => { const { ctx } = window.__studio3; ${e} })()`);
try {
  const reg = async (name) => (await srv.call("POST", "/api/register", undefined, { username: name, password: "tajne123" })).body;
  const ala = await reg("AlaTest"), bob = await reg("BobKowalski"), cara = await reg("CaraRobot");
  await srv.call("PUT", "/api/avatar", bob.token, { torso: "#aa2222", head: "#ffcc99", hair: "hair-short", body: "slim" });
  await srv.call("PUT", "/api/avatar", cara.token, { torso: "#22aa22", body: "robot" });
  await srv.call("POST", "/api/friends/request", ala.token, { username: "BobKowalski" });
  await srv.call("POST", `/api/friends/${ala.user?.id ?? 0}/accept`, bob.token);
  // 1. bez logowania: komunikat
  await b.goto(base + "/studionew");
  check(await waitFor(`!!window.__studio3 && window.__studio3.ctx.tree.size > 5`), "Studio startuje");
  await sleep(1200);
  await S(`ctx.bus.emit("panel:open", { id: "rigs" });`);
  await sleep(800);
  check(await b.ev(`document.querySelector(".rg")?.textContent.includes("wymaga zalogowania")`), "Bez logowania: komunikat o wymaganym logowaniu");
  // 2. zalogowany
  await b.ev(`localStorage.setItem("predator.server", ${JSON.stringify(srv.base)}); localStorage.setItem("predator.token", ${JSON.stringify(ala.token)}); location.reload()`);
  await sleep(1500);
  check(await waitFor(`!!window.__studio3 && window.__studio3.ctx.tree.size > 5`), "Studio po zalogowaniu");
  await sleep(1200);
  await S(`ctx.bus.emit("panel:open", { id: "rigs" });`);
  await sleep(800);
  const input = `document.querySelector(".rg input[placeholder^='Szukaj gracza']")`;
  check(await b.ev(`!!${input}`), "Jest pole szukania gracza");
  check(await waitFor(`[...document.querySelectorAll(".rg .tile[data-kind=player]")].some((t) => t.textContent.includes("BobKowalski"))`, 8000), "Lista „Znajomi” pokazuje Boba");
  await b.ev(`(() => { const i = ${input}; i.value = "Cara"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  check(await waitFor(`[...document.querySelectorAll(".rg .tile[data-kind=player]")].some((t) => t.textContent.includes("CaraRobot"))`, 8000), "Szukanie „Cara” zwraca CaraRobot");
  await b.shot(path.join(out, "players-1-wyniki.png"));
  // 3. import przyciskiem: jeden krok cofania, wygląd z awatara
  const r = await S(`
    const tile = [...document.querySelectorAll(".rg .tile[data-kind=player]")].find((t) => t.textContent.includes("CaraRobot"));
    let batches = 0; const off = ctx.tree.onBatch(() => batches++);
    tile.querySelector("button.import").click();
    off();
    const hs = ctx.tree.ofClass("Humanoid"); const m = hs[hs.length - 1].parent; const t = ctx.tree.get(hs[hs.length - 1].str("Character"));
    return { batches, name: m.name, body: t.str("Body"), torso: t.str("TorsoColor"), tpl: ctx.tree.ofClass("CharacterTemplate").length };`);
  check(r.batches === 1 && r.name === "CaraRobot" && r.body === "robot" && r.torso === "#22aa22", "Importuj: rig z wyglądem gracza w jednym kroku " + JSON.stringify(r));
  await S(`ctx.history.undo();`);
  check(await S(`return ctx.tree.ofClass("Humanoid").length === 0 && ctx.tree.ofClass("CharacterTemplate").length === 0`), "Cofnij usuwa rig i Postać");
  // 4. przeciągnięcie
  await b.ev(`(() => { const i = ${input}; i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(700);
  const pos = await S(`const t = [...document.querySelectorAll(".rg .tile[data-kind=player]")].find((t) => t.textContent.includes("BobKowalski")); t.scrollIntoView({ block: "center" }); const r = t.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 };`);
  await b.mouse("mouseMoved", pos.x, pos.y, { button: "none" });
  await b.mouse("mousePressed", pos.x, pos.y);
  for (const [x, y] of [[pos.x - 40, pos.y - 20], [600, 450], [700, 520]]) { await b.mouse("mouseMoved", x, y, { buttons: 1 }); await sleep(80); }
  await b.mouse("mouseReleased", 700, 520);
  await sleep(600);
  const d = await S(`const hs = ctx.tree.ofClass("Humanoid"); const t = hs.length ? ctx.tree.get(hs[0].str("Character")) : null; return { n: hs.length, body: t?.str("Body"), hair: t?.str("Hair"), name: hs[0]?.parent.name };`);
  check(d.n === 1 && d.body === "slim" && d.hair === "hair-short" && d.name === "BobKowalski", "Przeciągnięcie Boba na widok " + JSON.stringify(d));
  await b.shot(path.join(out, "players-2-po-przeciagnieciu.png"));
  // 5. brak gracza
  await b.ev(`(() => { const i = ${input}; i.value = "NieMaTakiego"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  check(await waitFor(`document.querySelector(".rg")?.textContent.includes("Brak wyników")`, 8000), "Brak gracza: komunikat „Brak wyników”");
  check(!b.logs.some((l) => l.startsWith("WYJATEK")), "Brak wyjątków w konsoli");
} catch (e) {
  console.log("BŁĄD: " + e.stack);
  fails++;
} finally {
  b.close();
  await srv.stop();
  web.close();
}
console.log("zrzuty: " + out);
process.exit(fails ? 1 : 0);
