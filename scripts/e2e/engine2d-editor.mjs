// Test przegladarkowy narzedzi edytora 2D w Studio Predatora (PC albo --phone): malowanie kafelkow, edytor animacji i czasteczek,
// zaznaczanie wielu obiektow, kopiuj/wklej, historia wersji na serwerze i asystent AI w edytorze (z atrapa odpowiedzi modelu).
// Wymaga: npm run build (client/dist) i npm run build:engine2d. Uruchom: node scripts/e2e/engine2d-editor.mjs [--phone]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { templatePack } from "./wnProject.mjs";

const phone = process.argv.includes("--phone");
const toolsOnly = process.argv.includes("--tools"); // tylko narzedzia edytora (bez historii wersji i asystenta)
const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "engine2d-editor-" + (phone ? "phone-" : "pc-")));
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(250); } return null; };
const shot = (b, name) => b.shot(path.join(out, (phone ? "phone-" : "pc-") + name + ".png"));

// atrapa modelu AI: kolejne odpowiedzi asystenta (wywolania narzedzi wn_*), zeby przejsc cala sciezke narzedzi bez klucza API
const AI_SCRIPT = [
  { functionCall: { name: "wn_docs", args: { topic: "format" } } },
  { functionCall: { name: "wn_list_files", args: {} } },
  { functionCall: { name: "wn_write_file", args: { path: "scripts/ai-test.wl", content: "func start() {\n  print(\"asystent byl tutaj\")\n}\n" } } },
  { functionCall: { name: "wn_check", args: {} } },
  { functionCall: { name: "wn_run", args: { frames: 30 } } },
  { text: "Gotowe: dodałem skrypt scripts/ai-test.wl i uruchomiłem grę." },
];
const mockAi = `(function(){
  var script = ${JSON.stringify(AI_SCRIPT)}; var n = 0; window.__aiCalls = [];
  var real = window.fetch.bind(window);
  window.fetch = function(u, o){
    var url = typeof u === 'string' ? u : u.url;
    var json = function(x){ return Promise.resolve(new Response(JSON.stringify(x), {status:200, headers:{'content-type':'application/json'}})); };
    if (url.indexOf('/api/ai/status') >= 0) return json({enabled:true,model:'mock',provider:'mock',used:0,limit:null,pack:{steps:10,coins:1},coins:0});
    if (url.indexOf('/api/ai/assistant') >= 0) {
      window.__aiCalls.push(JSON.parse(o.body).mode);
      var p = script[Math.min(n++, script.length - 1)];
      return json({content:{role:'model',parts:[p]},finish:'STOP',used:n,limit:null});
    }
    return real(u, o);
  };
})();`;

const srv = await startServer();
const b = await launch(phone ? { width: 390, height: 844, dpr: 2, mobile: true } : { width: 1366, height: 800, dpr: 1 });
try {
  const reg = await srv.call("POST", "/api/register", undefined, { username: "tester2", password: "haslo1234" });
  const token = reg.body.token;
  const w = (await srv.call("POST", "/api/worlds", token, { name: "Gra z narzedziami", mode: "wn" })).body;
  const full = (await srv.call("GET", `/api/worlds/${w.id}`, token)).body;
  const pack0 = templatePack("platformer");
  const put = await srv.call("PUT", `/api/worlds/${w.id}`, token, { data: { ...full.data, wn: { pack: pack0 } } });
  check(put.status === 200, "serwer przyjmuje projekt z szablonu (" + put.status + ")");
  const serverPack = async () => JSON.parse((await srv.call("GET", `/api/worlds/${w.id}`, token)).body.data.wn.pack);
  const serverFile = async (name) => { const p = await serverPack(); return p.files[name] ? Buffer.from(p.files[name], "base64").toString("utf8") : null; };
  const scenePath = JSON.parse(Buffer.from((await serverPack()).files["project.json"], "base64").toString()).mainScene;
  const serverScene = async () => JSON.parse(await serverFile(scenePath));

  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: mockAi });
  await b.goto(srv.base + "/");
  await b.ev(`localStorage.setItem('predator.token', ${JSON.stringify(token)}); localStorage.setItem('predator.dlHidden', String(Date.now()+1e10));`);
  await b.goto(srv.base + "/#create");
  await sleep(2500);
  await b.ev("document.querySelector('.intro-skip')?.click()");
  await sleep(1500);
  const clickText = (t) => b.ev(`(function(){var els=[...document.querySelectorAll('button,a,.g-card,[role=button]')].filter(e=>e.innerText&&e.innerText.includes(${JSON.stringify(t)}));var e=els[els.length-1];if(!e)return false;e.click();return true})()`);
  check(await clickText("Gra z narzedziami"), "karta gry otwiera Studio");
  await until(() => b.ev("!!document.querySelector('iframe.wn-frame')"));

  // pozycja widzetu edytora (prostokat z ostatniej klatki) w ukladzie strony
  const widget = (id) => b.ev(`(function(){var f=document.querySelector('iframe.wn-frame');if(!f||!f.contentWindow||!f.contentWindow.Module||!f.contentWindow.Module.ccall)return null;var w=f.contentWindow;var s=w.Module.ccall('wn_editor_widget','string',['string'],[${JSON.stringify(id)}]);if(!s)return null;var p=s.split(',').map(Number);var bb=f.getBoundingClientRect();return {x:bb.left+p[0],y:bb.top+p[1],w:p[2],h:p[3]}})()`);
  const ready = async (id) => until(async () => { try { return await widget(id); } catch { return null; } }, 20000);
  const tap = async (x, y) => (phone ? b.tap(x, y, 70) : b.click(x, y));
  // widzet bywa pod zgieciem (panel przewijany): przesuwamy palcem / kolkiem, az bedzie na ekranie
  const visibleRect = async (id) => {
    const r = await ready(id);
    if (!r) return null;
    const frame = await b.ev("(function(){var r=document.querySelector('iframe.wn-frame').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}})()");
    const bottom = frame.bottom - (phone ? 56 : 160); // dolny pasek kart (telefon) albo konsola (PC)
    return r.y >= frame.top && r.y + r.h <= bottom && r.x >= frame.left && r.x + r.w <= frame.right ? r : { ...r, hidden: true, bottom };
  };
  const reveal = async (id) => {
    if (!/^(particles|anim|tiles)\./.test(id) || /^tiles\.(tool|add|del)/.test(id)) return ready(id); // paski i przyciski u gory sa zawsze na ekranie
    for (let i = 0; i < 12; i++) {
      const r = await visibleRect(id);
      if (r && !r.hidden) return r;
      if (!r) return null;
      const x = Math.min(r.x + 40, 300), y = Math.min(r.bottom - 20, 700);
      if (phone) { await b.touch("touchStart", [{ id: 2, x: 200, y: 600 }]); for (let k = 1; k <= 8; k++) { await b.touch("touchMove", [{ id: 2, x: 200, y: 600 - 40 * k }]); await sleep(20); } await b.touch("touchEnd", []); }
      else await b.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 600, y: 400, deltaX: 0, deltaY: 240 });
      await sleep(400);
    }
    return null;
  };
  const press = async (id) => {
    const r = await reveal(id);
    if (!r) { check(false, "widzet " + id + " jest na ekranie"); return false; }
    await tap(r.x + r.w / 2, r.y + r.h / 2);
    await sleep(350);
    return true;
  };
  const keyCode = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Delete: 46 };
  const key = async (k, mods = 0) => {
    await b.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k.length === 1 ? k : k, code: k.length === 1 ? "Key" + k.toUpperCase() : k, windowsVirtualKeyCode: keyCode[k] ?? k.toUpperCase().charCodeAt(0), modifiers: mods });
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k.length === 1 ? "Key" + k.toUpperCase() : k, windowsVirtualKeyCode: keyCode[k] ?? k.toUpperCase().charCodeAt(0), modifiers: mods });
    await sleep(200);
  };
  const drag = async (x0, y0, x1, y1) => {
    if (phone) {
      await b.touch("touchStart", [{ id: 1, x: x0, y: y0 }]);
      for (let i = 1; i <= 10; i++) { await b.touch("touchMove", [{ id: 1, x: x0 + ((x1 - x0) * i) / 10, y: y0 + ((y1 - y0) * i) / 10 }]); await sleep(30); }
      await b.touch("touchEnd", []);
    } else {
      await b.mouse("mouseMoved", x0, y0, { button: "none" });
      await b.mouse("mousePressed", x0, y0);
      for (let i = 1; i <= 10; i++) { await b.mouse("mouseMoved", x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10, { buttons: 1 }); await sleep(30); }
      await b.mouse("mouseReleased", x1, y1);
    }
    await sleep(500);
  };
  const openTool = async (index) => {
    if (phone) { await press("toolbar.more"); await press(["dialog.tool.tiles", "dialog.tool.anim", "dialog.tool.particles"][index - 1]); }
    else {
      // lista rozwijana: pozycje pod polem co 26 px (pierwsza to podpis)
      const f = await ready("tab.tools");
      await tap(f.x + f.w / 2, f.y + f.h / 2);
      await sleep(400);
      await tap(f.x + 20, f.y + f.h + 8 + 26 * index + 13);
    }
    await sleep(500);
  };

  const editorUp = await ready("toolbar.save") || await ready("toolbar.more");
  check(!!editorUp, "edytor 2D wczytal projekt w Studio");
  await sleep(1500);
  await shot(b, "1-studio");

  // ---- kafelki
  await openTool(1);
  check(!!(await ready("tiles.tool.0")), "karta Kafelki jest otwarta");
  check(await press("tiles.add"), "dodanie warstwy kafelkow");
  await sleep(600);
  await shot(b, "2-tiles-layer");
  const view = await ready("view");
  await press("tiles.pal.2");
  await drag(view.x + 40, view.y + 70, view.x + Math.min(view.w - 40, 260), view.y + 70);
  await press("tiles.tool.2"); // prostokat
  await press("tiles.pal.3");
  await drag(view.x + 40, view.y + 120, view.x + Math.min(view.w - 40, 160), view.y + 170);
  await press("tiles.pal.2");
  await press("tiles.solid");
  await shot(b, "3-tiles-painted");
  const painted = await until(async () => {
    const s = await serverScene();
    const m = s.tilemaps?.[0];
    return m && m.data.filter((v) => v === 2).length >= 4 && m.data.filter((v) => v === 3).length >= 6 && m.solid.includes(2) ? m : null;
  }, 30000);
  check(!!painted, "namalowane kafelki, prostokat i kolizja trafiaja na serwer (autozapis)");

  // ---- animacje i czasteczki
  await openTool(2);
  check(!!(await ready("anim.object")), "karta Animacje jest otwarta");
  await shot(b, "4-anim");
  await openTool(3);
  check(!!(await ready("particles.preset.fire")), "karta Czasteczki jest otwarta");
  await sleep(1200);
  await shot(b, "5-particles-fire");
  await press("particles.preset.sparks");
  await sleep(600);
  await shot(b, "6-particles-sparks");
  check(await press("particles.save"), "zapis efektu jako zasob");
  const asset = await until(async () => (await serverFile("particles/ogien.json")) ?? (await serverFile("particles/iskry.json")) ?? (await serverFile("particles/sparks.json")), 30000);
  check(!!asset && JSON.parse(asset).shape === "spark", "zasob particles/*.json trafia na serwer");

  // ---- zaznaczanie wielu, kopiuj, wklej
  await press("tab.scene");
  if (phone) { await press("pane.0"); }
  await sleep(500);
  await press("sel.multi");
  await shot(b, "7a-multi-mode");
  const v2 = await ready("view");
  await drag(v2.x + v2.w / 2, v2.y + 34, v2.x + v2.w - 12, v2.y + v2.h - 6);
  check(!!(await ready("sel.align.0")), "ramka zaznacza wiele obiektow (pojawia sie wyrownanie)");
  await shot(b, "7-multi-select");
  await press("sel.align.0");
  await press("sel.copy");
  await sleep(6000); // autozapis po wyrownaniu
  const beforeCount = (await serverScene()).entities.length;
  await press("sel.paste");
  const pasted = await until(async () => (await serverScene()).entities.length > beforeCount, 40000);
  console.log("     obiektow przed wklejeniem " + beforeCount + ", po " + (await serverScene()).entities.length);
  check(!!pasted, "wklejone obiekty zapisuja sie na serwerze");
  await shot(b, "8-pasted");

  if (toolsOnly) throw new Error("koniec (--tools)");
  // ---- historia wersji (przyciski Studia)
  const versionsOpened = await b.ev(`(function(){var e=document.querySelector('.wn-versions-btn');if(!e)return false;e.click();return true})()`);
  check(versionsOpened, "przycisk Wersje w Studiu");
  await sleep(1200);
  await shot(b, "9-versions");
  const list = (await srv.call("GET", `/api/worlds/${w.id}/wn/versions`, token)).body.versions;
  check(Array.isArray(list), "serwer zwraca liste wersji (" + list.length + ")");
  const savedVersion = await srv.call("POST", `/api/worlds/${w.id}/wn/versions`, token, { label: "Przed AI (test)" });
  check(savedVersion.status === 200 && savedVersion.body.versions.some((v) => v.label === "Przed AI (test)"), "wlasna wersja zapisuje sie na serwerze");
  await b.ev("document.querySelector('.modal-bg .icon-btn')?.click()");

  // ---- asystent AI w edytorze (atrapa modelu)
  await b.ev("document.querySelector('.wn-ai-btn')?.click()");
  await sleep(800);
  check(await b.ev("!!document.querySelector('.ai-panel')"), "panel asystenta otwiera sie w edytorze");
  await shot(b, "10-ai-panel");
  await b.ev(`(function(){var i=document.querySelector('.ai-input');i.value='Dodaj skrypt i uruchom gre';i.dispatchEvent(new Event('input'));document.querySelector('.ai-inputrow .btn.primary').click()})()`);
  const aiDone = await until(() => b.ev("[...document.querySelectorAll('.ai-msg.ai')].some(e=>e.innerText.includes('Gotowe'))"), 90000);
  check(!!aiDone, "asystent przeszedl cala sciezke narzedzi i odpowiedzial");
  await sleep(800);
  await shot(b, "11-ai-done");
  const steps = await b.ev("[...document.querySelectorAll('.ai-step')].map(e=>e.innerText.trim())");
  check(steps.some((s) => s.includes("Zapisuję") && !s.includes("błąd")), "krok zapisu pliku wykonany (" + steps.length + " krokow)");
  check(steps.every((s) => !/crashed|Tool/.test(s)), "zaden krok narzedzia nie padl");
  check(await b.ev("!!document.querySelector('.ai-msg .ai-imgs img')"), "zrzut ekranu z wn_run trafil do rozmowy");
  check(await b.ev("window.__aiCalls.every(m=>m==='wn')"), "asystent pracuje w trybie wn");
  const aiFile = await until(() => serverFile("scripts/ai-test.wl"), 30000);
  check(!!aiFile && aiFile.includes("asystent byl tutaj"), "plik napisany przez asystenta jest w projekcie na serwerze");
  const withAi = (await srv.call("GET", `/api/worlds/${w.id}/wn/versions`, token)).body.versions;
  check(withAi.some((v) => v.label === "Przed zmianami asystenta" || v.label === "Przed AI (test)"), "przed zmianami asystenta stan projektu jest w historii");

  // ---- przywrocenie wersji z historii
  const target = withAi.find((v) => v.label === "Przed AI (test)");
  check(!!target, "wersja nazwana przez twórcę zostaje w historii");
  // przywrocenie przyciskiem w oknie Wersje (jak zrobi to twórca): lista, Przywróć, potwierdzenie
  await b.ev("document.querySelector('.wn-versions-btn')?.click()");
  await sleep(1200);
  check((await b.ev("document.querySelectorAll('.wn-version').length")) >= 2, "okno Wersje pokazuje zapisane wersje");
  await shot(b, "12-versions-list");
  const clickedRestore = await b.ev(`(function(){var row=[...document.querySelectorAll('.wn-version')].find(r=>r.innerText.includes('Przed AI (test)'));if(!row)return false;row.querySelector('[data-act=restore]').click();return true})()`);
  check(clickedRestore, "przycisk Przywróć przy wybranej wersji");
  await sleep(600);
  await b.ev("(function(){var m=[...document.querySelectorAll('.modal-bg')].pop();[...m.querySelectorAll('button')].find(x=>x.innerText.trim()==='Przywróć').click()})()");
  const gone = await until(async () => (await serverFile("scripts/ai-test.wl")) === null, 30000);
  check(!!gone, "przywrocenie wersji z okna usuwa zmiany asystenta na serwerze");
  await sleep(1500);
  await shot(b, "13-after-restore");
  check(!!(await ready("toolbar.save")) || !!(await ready("toolbar.more")), "edytor działa po przywróceniu wersji");
  check(b.logs.filter((l) => /WYJATEK|abort/i.test(l)).length === 0, "brak wyjatkow w konsoli strony: " + b.logs.filter((l) => /WYJATEK|abort/i.test(l)).slice(0, 2).join(" | "));
} catch (e) { if (!String(e.message).includes("koniec (--tools)")) { console.log("BLAD: " + e.stack); fails++; } } finally { b.close(); await srv.stop(); }
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
