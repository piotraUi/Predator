// Test przegladarkowy silnika 2D na telefonie: klawiatura ekranowa (ukryte pole), sterowanie dotykowe, szczypanie.
// Uruchom: node scripts/e2e/engine2d-mobile.mjs  (wymaga zbudowanego client/public/engine2d - npm run build:engine2d)
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { launch, serve, sleep } from "./cdp.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "engine2d-mobile-"));
const s = await serve(path.join(root, "client/public/engine2d"));
const b = await launch({ width: 390, height: 844, dpr: 3, mobile: true });
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
try {
  await b.goto(s.url + "editor.html");
  await sleep(4000);
  await b.tap(195, 170); await sleep(500);
  check(await b.ev("document.activeElement === Module.wnWeb.textBox"), "stuknięcie w pole tekstowe otwiera klawiaturę (ukryte pole ma fokus)");
  await b.send("Input.insertText", { text: "Łódź" }); await sleep(400);
  await b.shot(path.join(out, "text.png"));
  await b.ev("(function(){var t=Module.wnWeb.textBox;t.value=t.value.slice(0,-2);t.dispatchEvent(new InputEvent('input',{inputType:'deleteContentBackward'}));})()");
  await sleep(400);
  await b.tap(195, 806); await sleep(2500);
  check(!(await b.ev("!!Module.wnWantsText")), "po utworzeniu projektu klawiatura się chowa");
  await b.tap(300, 22); await sleep(2500); // Graj
  await b.shot(path.join(out, "game-0.png"));
  await b.touch("touchStart", [{ id: 1, x: 63, y: 482 }]); await sleep(100);
  await b.touch("touchMove", [{ id: 1, x: 100, y: 482 }]); await sleep(1500);
  await b.shot(path.join(out, "game-1.png"));
  const a = fs.readFileSync(path.join(out, "game-0.png")), c = fs.readFileSync(path.join(out, "game-1.png"));
  check(!a.equals(c), "joystick ekranowy porusza grą");
  await b.touch("touchEnd", []);
  check(b.logs.filter((l) => /WYJATEK|abort/i.test(l)).length === 0, "brak wyjątków w konsoli");
} finally { b.close(); s.close(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
