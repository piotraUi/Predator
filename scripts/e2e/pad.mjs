// Test pada w przeglądarce (sztuczny pad w navigator.getGamepads): logowanie z klawiaturą ekranową, menu,
// zakładki, kursor i gra Waternelo. Uruchom po `npm run build`: node scripts/e2e/pad.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-pad-"));
const srv = await startServer();
const b = await launch();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const FAKE = `(() => {
  const pad = { index: 0, id: "Xbox test (045e)", connected: true, mapping: "standard", timestamp: 0,
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad;
  navigator.getGamepads = () => [pad];
})();`;
const I = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, start: 9, ls: 10, up: 12, down: 13, left: 14, right: 15 };
const hold = (name, on) => b.ev(`(() => { const p = window.__pad; p.buttons[${I[name]}] = { pressed: ${on}, value: ${on ? 1 : 0} }; p.timestamp++; })()`);
const press = async (name) => { await hold(name, true); await sleep(90); await hold(name, false); await sleep(120); };
const stick = (x, y) => b.ev(`(() => { window.__pad.axes[0] = ${x}; window.__pad.axes[1] = ${y}; window.__pad.timestamp++; })()`);
const focused = () => b.ev(`(() => { const e = document.querySelector(".pad-focus"); return e ? e.tagName + ":" + (e.getAttribute("type") || "") + ":" + (e.textContent || "").trim().slice(0, 40) : ""; })()`);
/** krzyżakiem w dół / prawo aż zaznaczenie spełni warunek */
const seek = async (test, dirs = ["down", "right", "up", "left"]) => {
  for (const d of dirs) for (let i = 0; i < 15; i++) { if (await b.ev(`(() => { const e = document.querySelector(".pad-focus"); return !!e && (${test}); })()`)) return true; await press(d); }
  return false;
};

try {
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
  await b.goto(srv.base + "/");
  await sleep(3000);
  // trailer przy pierwszym wejściu
  if (await b.ev(`!!document.querySelector(".trailer, video")`)) { await press("a"); await press("b"); await sleep(1500); }
  await b.shot(path.join(out, "1-logowanie.png"));
  check((await focused()) !== "", "na ekranie logowania coś jest zaznaczone padem: " + (await focused()));
  check(await seek(`e.tagName === "INPUT"`), "pad dochodzi do pola tekstowego");
  await press("a");
  check(await b.ev(`!!document.querySelector(".pad-kb")`), "A na polu otwiera klawiaturę ekranową");
  await press("a");
  await b.shot(path.join(out, "2-klawiatura.png"));
  check((await b.ev(`document.querySelector("input").value.length`)) > 0, "klawiatura wpisuje litery");
  await press("b");
  check(!(await b.ev(`!!document.querySelector(".pad-kb")`)), "B zamyka klawiaturę");

  const reg = await srv.call("POST", "/api/register", null, { username: "PadTester", password: "test-haslo-123" });
  const token = reg.body.token;
  check(!!token, "konto testowe w tymczasowej bazie (" + reg.status + ")");
  await b.ev(`localStorage.setItem("predator.token", ${JSON.stringify(token)})`);
  await b.goto(srv.base + "/");
  await sleep(4000);
  if (await b.ev(`!!document.querySelector(".modal-bg")`)) await press("b");
  await b.shot(path.join(out, "3-start.png"));
  const first = await focused();
  await press("down"); await press("right");
  check((await focused()) !== first, "krzyżak przechodzi po stronie głównej");
  const view = () => b.ev(`document.querySelector(".pv-main, main")?.textContent.slice(0, 200) ?? ""`);
  const before = await view();
  await press("rb"); await sleep(800);
  check((await view()) !== before, "RB przełącza zakładkę");
  await press("lb"); await sleep(800);
  await press("ls");
  await stick(0.9, 0.9); await sleep(400); await stick(0, 0); await sleep(200);
  check(await b.ev(`!!document.querySelector(".pad-cursor:not(.hidden)")`), "wciśnięta lewa gałka włącza kursor");
  await b.shot(path.join(out, "4-kursor.png"));
  await press("ls");
  check(!(await b.ev(`!!document.querySelector(".pad-cursor:not(.hidden)")`)), "drugi raz wyłącza kursor");
  // gra na nowym silniku: lewa gałka i A sterują postacią
  const games = await srv.call("GET", "/api/worlds", token);
  const list = games.body.worlds ?? games.body;
  const mine = list.find((w) => w.name === "Kopalnia Iskier");
  check(!!mine, "Kopalnia Iskier jest na liście gier");
  if (mine) {
    await b.ev(`document.querySelector(".pv-tab[data-v=charts]")?.click()`);
    await sleep(1000);
    check(await b.ev(`(() => { const e = [...document.querySelectorAll("[data-pad], button")].find((n) => n.textContent.includes("Kopalnia Iskier")); e?.click(); return !!e; })()`), "kafelek gry");
    await sleep(1500);
    check(await b.ev(`(() => { const e = [...document.querySelectorAll("button")].find((n) => /^(Graj|Zagraj)/.test(n.textContent.trim()) && n.getBoundingClientRect().width); e?.click(); return !!e; })()`), "przycisk Graj");
    await sleep(8000);
    await press("a"); await sleep(3000);
    await b.shot(path.join(out, "5-gra.png"));
    await stick(1, 0); await sleep(1500); await stick(0, 0); await sleep(600);
    await b.shot(path.join(out, "6-gra-po-ruchu.png"));
    check(!fs.readFileSync(path.join(out, "5-gra.png")).equals(fs.readFileSync(path.join(out, "6-gra-po-ruchu.png"))), "gałka rusza grą (porównaj zrzuty 5 i 6)");
  }
  check(b.logs.filter((l) => /WYJATEK|Uncaught/i.test(l)).length === 0, "brak wyjątków w konsoli");
} finally { b.close(); await srv.stop(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
