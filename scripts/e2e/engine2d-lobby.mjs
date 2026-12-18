// Test przegladarkowy pokoi gry 2D i kontroli ruchu: dwie prawdziwe przegladarki (PC: gospodarz, telefon: gosc) w prywatnym pokoju.
// Sprawdza: tworzenie pokoju i wejscie kodem z okna "Pokoje", gospodarza, powrot po zerwanym polaczeniu, cofanie oszusta
// (teleport i speedhack wysylane ze zmodyfikowanej ramki goscia) i wyrzucenie przez gospodarza.
// Wymaga: npm run build, npm run build:engine2d oraz natywnego waternelo (npm run build:engine2d -- -Tests albo WATERNELO_EXE).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { templatePack } from "./wnProject.mjs";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "engine2d-lobby-"));
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(300); } return null; };

const srv = await startServer();
const browsers = [];
try {
  const register = async (username) => (await srv.call("POST", "/api/register", undefined, { username, password: "haslo1234" })).body;
  const owner = await register("tworca1"), ala = await register("gracz_ala"), olek = await register("gracz_olek");
  const w = (await srv.call("POST", "/api/worlds", owner.token, { name: "Zbierajka 2D", mode: "wn" })).body;
  const full = (await srv.call("GET", `/api/worlds/${w.id}`, owner.token)).body;
  const pub = await srv.call("PUT", `/api/worlds/${w.id}`, owner.token, { data: { ...full.data, wn: { pack: templatePack("coop") } }, published: true });
  check(pub.status === 200, "gra wieloosobowa opublikowana (" + pub.status + " " + (pub.body.error ?? "") + ")");

  const open = async (user, phone) => {
    const b = await launch(phone ? { width: 390, height: 844, dpr: 2, mobile: true } : { width: 1280, height: 760, dpr: 1 });
    browsers.push(b);
    // gniazda sieciowe strony, zeby test mogl zerwac polaczenie jak przy zaniku sieci
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var W=window.WebSocket;window.__ws=[];window.WebSocket=function(u,p){var s=p===undefined?new W(u):new W(u,p);window.__ws.push(s);return s};window.WebSocket.prototype=W.prototype;['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(function(k,i){window.WebSocket[k]=i});})()" });
    const tap = (x, y) => (phone ? b.tap(x, y, 70) : b.click(x, y));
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
    const start = async () => {
      await until(() => b.ev("!!document.querySelector('.wn-play iframe')"));
      await sleep(5000);
      const r = await b.ev("(function(){var r=document.querySelector('.wn-play iframe').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
      await tap(r.x, r.y); // "Kliknij, aby grac"
      await sleep(1000);
      // podgladanie wiadomosci, ktore strona wysyla do gry (net-in)
      await b.ev(`(function(){var w=document.querySelector('.wn-play iframe').contentWindow;window.__in=[];w.addEventListener('message',function(e){var m=e.data;if(m&&m.wn===1&&m.type==='net-in')window.__in.push(JSON.parse(m.payload))})})()`);
    };
    await start();
    return { b, start, clickText, count: () => b.ev("document.querySelector('.wn-net-btn span')?.textContent"), text: (sel) => b.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`) };
  };
  const toasts = (x) => x.b.ev("document.body.innerText");
  const shot = (x, name) => x.b.shot(path.join(out, name + ".png"));
  const openRooms = async (x) => { await x.b.ev("document.querySelector('.wn-rooms-btn').click()"); return until(() => x.b.ev("!!document.querySelector('.wn-room-create')"), 10000); };

  // gospodarz (PC) zaklada prywatny pokoj
  const A = await open(ala, false);
  check(await openRooms(A), "okno Pokoje otwiera sie na PC");
  await A.b.ev("(function(){document.querySelector('.wn-room-private').checked=true;document.querySelector('.wn-room-name').value='Tajna baza'})()");
  await shot(A, "pc-1-okno-pokoje");
  await A.b.ev("document.querySelector('.wn-room-create').click()");
  await A.start();
  await A.b.ev("document.querySelector('.wn-net-btn').click()");
  const code = await until(() => A.b.ev("document.querySelector('.wn-net-code b')?.textContent"), 15000);
  check(/^[A-Z0-9]{5}$/.test(code ?? ""), "pokoj prywatny ma kod (" + code + ")");
  await shot(A, "pc-2-pokoj-z-kodem");

  // gosc (telefon) wchodzi kodem
  const B = await open(olek, true);
  check(await openRooms(B), "okno Pokoje otwiera sie na telefonie");
  await until(() => B.b.ev("document.querySelector('.rooms-list').innerText.includes('Tajna baza')"), 10000);
  await shot(B, "phone-1-lista-pokoi");
  await B.b.ev(`(function(){document.querySelector('.wn-room-code').value=${JSON.stringify(code)};document.querySelector('.wn-room-join').click()})()`);
  await B.start();
  check(!!(await until(async () => (await A.count()) === "2" && (await B.count()) === "2", 20000)), "obaj sa w tym samym pokoju (A=" + (await A.count()) + ", B=" + (await B.count()) + ")");
  await B.b.ev("document.querySelector('.wn-net-btn').click()");
  await sleep(800);
  await shot(B, "phone-2-w-pokoju");
  await shot(A, "pc-3-dwoch-graczy");
  const panelA = await A.text(".wn-net-panel");
  check(panelA.includes("👑 gracz_ala") && panelA.includes("Wyrzuć"), "gospodarz ma korone i przycisk Wyrzuc");
  check(!(await B.text(".wn-net-panel")).includes("Wyrzuć"), "gosc nie ma przycisku Wyrzuc");

  // uczciwy ruch goscia jest widoczny i nie jest poprawiany
  const key = (x, k, down) => x.b.send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", key: k, code: k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowRight: 39 }[k] });
  const seen = () => A.b.ev("window.__in.filter(m=>m.k==='state').map(m=>m.state.x)");
  const corrections = () => B.b.ev("window.__in.filter(m=>m.k==='correct')");
  await B.b.ev("document.querySelector('.wn-net-btn').click()");
  await key(B, "ArrowRight", true); await sleep(900); await key(B, "ArrowRight", false); await sleep(600);
  const xs = await seen();
  check(xs.length > 0 && xs[xs.length - 1] > 330, "ruch goscia widac u gospodarza (x=" + Math.round(xs.at(-1) ?? 0) + ")");
  check((await corrections()).length === 0, "uczciwy ruch nie jest poprawiany");

  // oszust: zmodyfikowana ramka wysyla teleport
  const legit = (await seen()).at(-1);
  await A.b.ev("window.__in.length=0"); await B.b.ev("window.__in.length=0");
  const cheat = (x, seq) => B.b.ev(`document.querySelector('.wn-play iframe').contentWindow.WnHost.post('net-out', JSON.stringify({k:'state',state:{x:${x},y:180,seq:${seq}}}))`);
  // teleport w obrebie planszy (granice go nie zatrzymaja): z prawej strony na sam lewy brzeg
  const far = legit > 320 ? 15 : 625;
  await cheat(far, 100000);
  await sleep(1200);
  let fixes = await corrections();
  check(fixes.some((c) => c.reason === "teleport"), "teleport goscia zostal odrzucony (" + fixes.map((c) => c.reason).join(",") + ")");
  let after = await seen();
  check(after.every((x) => Math.abs(x - legit) < 100), "gospodarz nie widzial teleportu (x=" + after.slice(-3).map(Math.round).join(",") + ")");

  // speedhack w obrebie planszy: ok. 1000 px/s
  await A.b.ev("window.__in.length=0"); await B.b.ev("window.__in.length=0");
  const dir = legit > 320 ? -1 : 1;
  for (let i = 0; i < 8; i++) { await cheat(legit + dir * 40 * (i + 1), 100010 + i); await sleep(40); }
  await sleep(800);
  fixes = await corrections();
  check(fixes.some((c) => c.reason === "speed"), "speedhack goscia zostal przyciety (" + fixes.map((c) => c.reason).slice(0, 5).join(",") + ")");
  await shot(A, "pc-4-po-oszustwie");
  await shot(B, "phone-3-po-oszustwie");

  // zanik sieci u goscia: wraca na to samo miejsce
  await B.b.ev("window.__ws.filter(s=>s.readyState===1).forEach(s=>s.close())");
  const back = await until(async () => (await toasts(B)).includes("Połączono ponownie"), 20000);
  check(!!back, "gosc polaczyl sie ponownie");
  await sleep(1000);
  check((await A.count()) === "2" && (await B.count()) === "2", "po powrocie nadal 2 graczy (A=" + (await A.count()) + ", B=" + (await B.count()) + ")");
  await shot(B, "phone-4-po-powrocie");

  // gospodarz wyrzuca goscia
  await A.b.ev("document.querySelector('.wn-net-panel').classList.add('open')");
  await A.b.ev("document.querySelector('.wn-net-kick').click()");
  check(!!(await until(async () => (await A.count()) === "1", 10000)), "po wyrzuceniu zostaje sam gospodarz");
  check(!!(await until(async () => (await toasts(B)).includes("Wyrzucono"), 8000)), "gosc widzi, ze zostal wyrzucony");
  await shot(A, "pc-5-po-wyrzuceniu");
  await shot(B, "phone-5-wyrzucony");
  const exc = browsers.flatMap((x) => x.logs.filter((l) => /WYJATEK|abort/i.test(l)));
  check(exc.length === 0, "brak wyjatkow w konsolach stron" + (exc.length ? ": " + exc.slice(0, 3).join(" | ") : ""));
} finally { browsers.forEach((b) => b.close()); await srv.stop(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
