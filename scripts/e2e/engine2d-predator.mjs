// Test przegladarkowy calej sciezki: Predator (serwer + klient) -> Studio z osadzonym edytorem Waternelo ->
// projekt zapisuje sie na serwerze -> publikacja -> odtwarzacz w ekranie gry.
// Wymaga: npm run build (client/dist) i npm run build:engine2d. Uruchom: node scripts/e2e/engine2d-predator.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "engine2d-predator-"));
const phone = process.argv.includes("--phone");
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(300); } return null; };

const srv = await startServer();
const b = await launch(phone ? { width: 390, height: 844, dpr: 3, mobile: true } : { width: 1280, height: 800, dpr: 1 });
try {
  const reg = await srv.call("POST", "/api/register", undefined, { username: "tester1", password: "haslo1234" });
  const token = reg.body.token;
  const w = (await srv.call("POST", "/api/worlds", token, { name: "Moja gra 2D", mode: "wn" })).body;
  check(w.kind === "wn", "serwer tworzy grę 2D Waternelo");
  const clickText = (t) => b.ev(`(function(){var els=[...document.querySelectorAll('button,a,.g-card,[role=button]')].filter(e=>e.innerText&&e.innerText.includes(${JSON.stringify(t)}));var e=els[els.length-1];if(!e)return false;e.click();return true})()`);
  await b.goto(srv.base + "/");
  await b.ev(`localStorage.setItem('predator.token', ${JSON.stringify(token)}); localStorage.setItem('predator.dlHidden', String(Date.now()+1e10));`);
  await b.goto(srv.base + "/#create");
  await sleep(2500);
  await b.ev("document.querySelector('.intro-skip')?.click()");
  await sleep(1500);
  check(await clickText("Moja gra 2D"), "karta gry otwiera Studio");
  await until(() => b.ev("!!document.querySelector('iframe.wn-frame')"));
  await sleep(5000);
  await b.shot(path.join(out, "1-studio-new.png"));
  // ekran "Nowy projekt" w edytorze: przycisk Utwórz u dołu (współrzędne ramki)
  const vp = await b.ev("({w: innerWidth, h: innerHeight})");
  if (phone) await b.tap(vp.w / 2, vp.h - 46); else await b.click(vp.w / 2, vp.h - 38);
  const saved = await until(async () => {
    const r = await srv.call("GET", `/api/worlds/${w.id}`, token);
    return r.body?.data?.wn?.pack ? r.body.data.wn.pack : null;
  }, 40000);
  check(!!saved, "projekt trafia na serwer (autozapis)");
  if (saved) {
    const pack = JSON.parse(saved);
    check(pack.format === "waternelo-pack" && "project.json" in pack.files, "paczka ma format Waternelo i project.json");
    const proj = JSON.parse(Buffer.from(pack.files["project.json"], "base64").toString("utf8"));
    check(proj.name === "Moja gra 2D", "nazwa gry z Predatora trafiła do projektu (" + proj.name + ")");
  }
  await sleep(1500);
  await b.shot(path.join(out, "2-studio-editor.png"));
  // publikacja i odtwarzacz
  const pub = await srv.call("PUT", `/api/worlds/${w.id}`, token, { published: true });
  check(pub.status === 200, "publikacja gry (" + pub.status + ")");
  // wejscie na strone gry z listy gier: karta gry, potem "Graj"
  await b.goto(srv.base + "/");
  await sleep(2500);
  await b.ev("document.querySelector('.intro-skip')?.click()");
  await sleep(1500);
  await b.shot(path.join(out, "2b-home.png"));
  await clickText("Moja gra 2D");
  await sleep(1500);
  await b.shot(path.join(out, "2c-game-page.png"));
  check(await clickText("Graj"), "strona gry ma przycisk Graj");
  await until(() => b.ev("!!document.querySelector('.wn-play iframe')"));
  await sleep(7000);
  await b.shot(path.join(out, "3-player.png"));
  check(b.logs.filter((l) => /WYJATEK|abort/i.test(l)).length === 0, "brak wyjątków w konsoli strony");
} finally { b.close(); await srv.stop(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
