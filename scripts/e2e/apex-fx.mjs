// E2E: efekty Studia 3D v2 w prawdziwej grze na silniku Apex (WebGL2): wiązka, smuga, naklejka, reflektor, odbicie, mgła/ambient/bloom/korekcja,
// podpowiedź „Naciśnij E” z przytrzymaniem (klawiatura, dotyk, pad), kursor ClickDetector. Zrzuty w SHOTS albo w folderze tymczasowym.
// Uruchom:  CLIENT_DIST=<folder z vite build> node --import tsx scripts/e2e/apex-fx.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { demoObby } from "../../shared/demos/obby.ts";

const out = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), "predator-apexfx-"));
fs.mkdirSync(out, { recursive: true });
const srv = await startServer();
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };

const world = demoObby();
const base = world.spawn ?? { x: 0, y: 5, z: 0 };
const P = (o) => ({ id: "t" + Math.random().toString(36).slice(2, 7), name: "T", shape: "box", kind: "normal", color: "#cccccc", transparency: 0, collide: true, ry: 0, sx: 4, sy: 1, sz: 4, x: 0, y: 0, z: 0, ...o });
const sx = base.x, sz = base.z, sy = base.y;
world.parts.push(
  P({ id: "fxfloor", name: "Podloga", x: sx, y: sy - 1, z: sz + 14, sx: 60, sy: 1, sz: 40, color: "#7a8a6a" }),
  P({ id: "fxbeam", name: "Wiazka", x: sx - 8, y: sy + 3, z: sz + 12, sx: 1, sy: 1, sz: 1, color: "#333333", beams: [{ a: [0, 0, 0], b: [16, 0, 0], color: "#ff3030", w0: 0.6, w1: 0.6, glow: 1 }] }),
  P({ id: "fxtrail", name: "Smuga", x: sx - 4, y: sy + 2, z: sz + 18, sx: 1, sy: 1, sz: 1, color: "#3040ff", trails: [{ a: [0, 0.5, 0], b: [0, -0.5, 0], color: "#40a0ff", life: 1.5 }] }),
  P({ id: "fxdecal", name: "Naklejka", x: sx + 4, y: sy + 2, z: sz + 14, sx: 6, sy: 6, sz: 1, color: "#dddddd", decals: [{ img: "brick", face: "front" }] }),
  P({ id: "fxspot", name: "Reflektor", x: sx + 10, y: sy + 8, z: sz + 12, sx: 2, sy: 1, sz: 2, color: "#222222", spots: [{ color: "#ffe080", range: 24, brightness: 3, angle: 50, face: "bottom" }] }),
  P({ id: "fxmirror", name: "Lustro", x: sx - 10, y: sy + 1, z: sz + 22, sx: 6, sy: 4, sz: 6, color: "#aaccff", reflect: 1 }),
  P({ id: "fxprompt", name: "Skrzynia", x: sx, y: sy + 1, z: sz + 6, sx: 3, sy: 2, sz: 3, color: "#aa7733", click: { text: "Otwórz", distance: 14, prompt: true, hold: 1.2, key: "E", obj: "Skrzynia" } }),
  P({ id: "fxclick", name: "Przycisk", x: sx + 8, y: sy + 1, z: sz + 6, sx: 2, sy: 2, sz: 2, color: "#cc3333", click: { text: "Kliknij", distance: 30 } }),
);
world.fx = { ambient: "#a0a0b0", fogColor: "#8899aa", fogStart: 60, sunSize: 3, bloom: { intensity: 0.6, size: 24, threshold: 0.8 }, colorCorrection: { brightness: 0, contrast: 0.1, saturation: 0.2, tint: "#ffffff" }, sunRays: { intensity: 0.3, spread: 1 } };

const SCEN = `(() => { const st = window.__studio3; st.go("play", { offline: { name: "FX", data: ${JSON.stringify(world)} } }); })()`;
const FAKE_PAD = `(() => {
  const pad = { index: 0, id: "Xbox test (045e)", connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad; navigator.getGamepads = () => [pad];
})();`;

async function session(name, opts, body, withPad = false) {
  const b = await launch(opts);
  try {
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: (withPad ? FAKE_PAD : "") + `localStorage.setItem("apexDebug","1");` });
    await b.goto(srv.base + "/studionew");
    for (let i = 0; i < 100 && !(await b.ev(`!!window.__studio3`).catch(() => false)); i++) await sleep(250);
    await b.ev(SCEN);
    let ok = false;
    for (let i = 0; i < 160; i++) { if (await b.ev(`!!window.__apexFx`).catch(() => false)) { ok = true; break; } await sleep(250); }
    check(ok, name + ": gra startuje na Apexie");
    if (ok) {
      await b.ev(`[...document.querySelectorAll("button")].find((x) => /Graj/.test(x.textContent))?.click()`);
      await sleep(600);
      await body(b);
    }
    const errs = b.logs.filter((l) => /WYJATEK|Uncaught|shader|GLSL/i.test(l));
    check(errs.length === 0, name + ": brak wyjątków/błędów shaderów" + (errs.length ? " -> " + errs.slice(0, 3).join(" | ") : ""));
  } finally { await b.close(); }
}

try {
  await session("PC", {}, async (b) => {
    await sleep(2500);
    // postaw gracza naprzeciw efektów i patrz na nie
    await b.ev(`(() => { const a = window.__apexFx; a.body.x = ${sx}; a.body.y = ${sy + 1}; a.body.z = ${sz + 2}; })()`);
    await sleep(1500);
    await b.shot(path.join(out, "pc-1-start.png"));
    const st = await b.ev(`(() => { const a = window.__apexFx; return { ...a.partFx.stats, fx: !!a.rend.fxs }; })()`);
    check(st.beams >= 1 && st.decals >= 1, "PartFx rysuje wiązkę, naklejkę i smugę: " + JSON.stringify(st));
    check(st.fx, "efekty świata (mgła/bloom/korekcja) ustawione w rendererze");
    // podpowiedź
    await b.ev(`(() => { const a = window.__apexFx; a.body.x = ${sx}; a.body.z = ${sz + 3.5}; })()`);
    await sleep(800);
    const vis = await b.ev(`(() => { const e = document.querySelector(".apex-prompt"); return e && !e.classList.contains("hidden") && getComputedStyle(e).display !== "none" ? e.textContent : ""; })()`);
    check(/Otwórz/.test(vis) && /E/.test(vis), "pokazuje się podpowiedź: " + JSON.stringify(vis));
    await b.shot(path.join(out, "pc-2-podpowiedz.png"));
    await b.key("e", "e");
    await sleep(100);
    // przytrzymanie: wysyłamy keyDown i trzymamy
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "e", code: "KeyE", text: "e", windowsVirtualKeyCode: 69 });
    await sleep(600);
    const prog = await b.ev(`parseFloat(document.querySelector(".apex-prompt-ring").style.getPropertyValue("--p")) || 0`);
    check(prog > 0.15 && prog < 0.95, "pierścień postępu rośnie w trakcie trzymania: " + prog);
    await b.shot(path.join(out, "pc-3-trzymanie.png"));
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "e", code: "KeyE", windowsVirtualKeyCode: 69 });
    await sleep(300);
    // widok z boku na reflektor/odbicie
    await b.ev(`(() => { const a = window.__apexFx; a.body.x = ${sx}; a.body.z = ${sz + 14}; })()`);
    await sleep(1200);
    await b.shot(path.join(out, "pc-4-efekty.png"));
  });

  await session("telefon", { width: 390, height: 844, dpr: 2, mobile: true }, async (b) => {
    await sleep(2500);
    await b.ev(`(() => { const a = window.__apexFx; a.body.x = ${sx}; a.body.y = ${sy + 1}; a.body.z = ${sz + 3.5}; })()`);
    await sleep(1000);
    const box = await b.ev(`(() => { const e = document.querySelector(".apex-prompt"); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, shown: getComputedStyle(e).display !== "none" }; })()`);
    check(!!box && box.shown && box.w >= 44 && box.h >= 36, "podpowiedź na telefonie ma duży cel dotyku: " + JSON.stringify(box));
    await b.shot(path.join(out, "telefon-1-podpowiedz.png"));
    if (box) {
      await b.touch("touchStart", [{ x: box.x, y: box.y }]);
      await sleep(500);
      const prog = await b.ev(`parseFloat(document.querySelector(".apex-prompt-ring").style.getPropertyValue("--p")) || 0`);
      check(prog > 0.1, "dotyk i przytrzymanie napędzają postęp: " + prog);
      await b.shot(path.join(out, "telefon-2-trzymanie.png"));
      await b.touch("touchEnd");
    }
  });

  await session("pad", {}, async (b) => {
    await sleep(2500);
    await b.ev(`(() => { const a = window.__apexFx; a.body.x = ${sx}; a.body.y = ${sy + 1}; a.body.z = ${sz + 3.5}; })()`);
    await b.ev(`(() => { const p = window.__pad; p.buttons[0] = { pressed: true, value: 1 }; p.timestamp++; })()`);
    await sleep(600);
    const prog = await b.ev(`parseFloat(document.querySelector(".apex-prompt-ring")?.style.getPropertyValue("--p")) || 0`);
    check(prog > 0.1, "A na padzie przytrzymuje podpowiedź: " + prog);
    const key = await b.ev(`document.querySelector(".apex-prompt")?.textContent ?? ""`);
    console.log("tekst na padzie:", JSON.stringify(key));
    await b.shot(path.join(out, "pad-1-trzymanie.png"));
    await b.ev(`(() => { const p = window.__pad; p.buttons[0] = { pressed: false, value: 0 }; p.timestamp++; })()`);
  }, true);
} finally {
  await srv.stop();
}
console.log("zrzuty:", out);
process.exit(fails ? 1 : 0);
