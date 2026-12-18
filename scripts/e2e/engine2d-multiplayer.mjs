// Test przegladarkowy gry wieloosobowej Waternelo: dwie przegladarki (dwaj gracze) w jednej grze na serwerze Predatora.
// Sprawdza: obaj gracze sie widza, ruch jednego jest widoczny u drugiego, nagrode za moneta przyznaje serwer.
// Wymaga: npm run build, npm run build:engine2d oraz natywnego waternelo (npm run build:engine2d -- -Tests albo WATERNELO_EXE).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { templatePack } from "./wnProject.mjs";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "engine2d-multi-"));
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(300); } return null; };

const srv = await startServer();
const browsers = [];
try {
  const owner = (await srv.call("POST", "/api/register", undefined, { username: "tworca1", password: "haslo1234" })).body;
  const ala = (await srv.call("POST", "/api/register", undefined, { username: "gracz_ala", password: "haslo1234" })).body;
  const olek = (await srv.call("POST", "/api/register", undefined, { username: "gracz_olek", password: "haslo1234" })).body;
  const w = (await srv.call("POST", "/api/worlds", owner.token, { name: "Zbierajka 2D", mode: "wn" })).body;
  const full = (await srv.call("GET", `/api/worlds/${w.id}`, owner.token)).body;
  const pub = await srv.call("PUT", `/api/worlds/${w.id}`, owner.token, { data: { ...full.data, wn: { pack: templatePack("coop") } }, published: true });
  check(pub.status === 200, "gra wieloosobowa zapisana i opublikowana (" + pub.status + " " + (pub.body.error ?? "") + ")");
  const coinsOf = async (p) => (await srv.call("GET", "/api/me", p.token)).body.user.coins;
  const coins0 = await coinsOf(ala);

  const open = async (user, name) => {
    const b = await launch({ width: 1000, height: 640, dpr: 1 });
    browsers.push(b);
    const clickText = (t) => b.ev(`(function(){var els=[...document.querySelectorAll('button,a,.g-card,[role=button]')].filter(e=>e.innerText&&e.innerText.includes(${JSON.stringify(t)}));var e=els[els.length-1];if(!e)return false;e.click();return true})()`);
    await b.goto(srv.base + "/");
    await b.ev(`localStorage.setItem('predator.token', ${JSON.stringify(user.token)}); localStorage.setItem('predator.dlHidden', String(Date.now()+1e10));`);
    await b.goto(srv.base + "/");
    await sleep(2500);
    await b.ev("document.querySelector('.intro-skip')?.click()");
    await sleep(1500);
    await clickText("Zbierajka 2D");
    await sleep(1500);
    await clickText("Graj");
    await until(() => b.ev("!!document.querySelector('.wn-play iframe')"));
    await sleep(6000);
    // przycisk "Kliknij, aby grać" jest w ramce: klik w środek ramki
    await b.click(500, 360);
    await sleep(1000);
    return { b, name };
  };
  const A = await open(ala, "ala");
  const B = await open(olek, "olek");
  await sleep(2500);
  const count = (x) => x.b.ev("document.querySelector('.wn-net-btn span')?.textContent");
  check((await count(A)) === "2" && (await count(B)) === "2", `obaj gracze widzą 2 osoby (A=${await count(A)}, B=${await count(B)})`);
  await A.b.shot(path.join(out, "1-ala-start.png"));
  await B.b.shot(path.join(out, "1-olek-start.png"));

  // Ala idzie w prawo-dół: Olek widzi jej ruch (porównanie zrzutów prawej strony ekranu Olka)
  const key = async (x, k, down) => x.b.send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", key: k, code: k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] });
  await B.b.shot(path.join(out, "2-olek-before.png"));
  await key(A, "ArrowRight", true);
  await sleep(1200);
  await key(A, "ArrowRight", false);
  await sleep(600);
  await B.b.shot(path.join(out, "2-olek-after.png"));
  const before = fs.readFileSync(path.join(out, "2-olek-before.png")), after = fs.readFileSync(path.join(out, "2-olek-after.png"));
  check(!before.equals(after), "ruch gracza A jest widoczny w przeglądarce gracza B");

  // Ala zamiata plansze, zbierając monety (lawn-mower); nagrodę liczy serwer
  const sweep = async () => {
    const start = Date.now();
    let dir = "ArrowLeft";
    await key(A, "ArrowUp", true); await sleep(2600); await key(A, "ArrowUp", false); // do górnej krawędzi
    for (let row = 0; row < 12 && Date.now() - start < 170000; row++) {
      await A.b.click(500, 360); // odnawia fokus ramki (czasem ginie przy dwóch przeglądarkach naraz)
      await key(A, dir, true); await sleep(7000); await key(A, dir, false); // przy wolnym renderze gra biegnie wolniej niż zegar, więc z zapasem
      dir = dir === "ArrowRight" ? "ArrowLeft" : "ArrowRight";
      await key(A, "ArrowDown", true); await sleep(230); await key(A, "ArrowDown", false);
      if ((await coinsOf(ala)) > coins0) return true;
    }
    return (await coinsOf(ala)) > coins0;
  };
  const got = await sweep();
  await sleep(800);
  await A.b.shot(path.join(out, "3-ala-after-sweep.png"));
  await B.b.shot(path.join(out, "3-olek-after-sweep.png"));
  check(got, "serwer przyznał Ali monety za zebraną monetę (" + coins0 + " -> " + (await coinsOf(ala)) + ")");
  const board = (await srv.call("GET", `/api/worlds/${w.id}/scores?board=monety`, ala.token)).body;
  check(board.top?.[0]?.name === "gracz_ala", "tabela wyników na serwerze ma Alę na czele");
  const info = (await srv.call("GET", `/api/worlds/${w.id}/info`, ala.token)).body;
  check(info.badges?.[0]?.mine === true, "Ala dostała odznakę za pierwszą monetę");
  if (!got) console.log("logi Ali:\n" + A.b.logs.slice(-12).join("\n"));
  check(browsers.every((x) => x.logs.filter((l) => /WYJATEK|abort/i.test(l)).length === 0), "brak wyjątków w konsolach stron");
} finally { browsers.forEach((b) => b.close()); await srv.stop(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
