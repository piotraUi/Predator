// Pomiar wydajnosci renderera programowego silnika 2D w przegladarce (Edge bez okna, bez GPU).
// Wynik: srednia z ms na klatke aplikacji i na wyslanie obrazu, dla gry w roznych rozdzielczosciach.
// Uruchom: node scripts/e2e/engine2d-perf.mjs  (wymaga client/public/engine2d i natywnego waternelo)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";
import { templatePack } from "./wnProject.mjs";
import http from "node:http";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const engine = path.join(root, "client/public/engine2d");
const results = [];
for (const [label, template, w, h] of [["platformówka 640x360", "platformer", 640, 360], ["platformówka 1280x720", "platformer", 1280, 720], ["platformówka 1920x1080", "platformer", 1920, 1080], ["strzelanka 640x360", "shooter", 640, 360]]) {
  const pack = templatePack(template, (files) => {
    const cfg = JSON.parse(files["project.json"].toString());
    cfg.width = w; cfg.height = h;
    files["project.json"] = Buffer.from(JSON.stringify(cfg));
  });
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x").pathname;
    if (u === "/game.wnpack") { res.writeHead(200, { "content-type": "application/octet-stream" }); return res.end(pack); }
    const f = path.join(engine, u === "/" ? "player.html" : u);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": f.endsWith(".wasm") ? "application/wasm" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".png") ? "image/png" : "text/html; charset=utf-8" });
    fs.createReadStream(f).pipe(res);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const b = await launch({ width: 844, height: 390, dpr: 3, mobile: true });
  try {
    await b.goto(`http://127.0.0.1:${srv.address().port}/player.html`);
    await sleep(5000);
    await b.tap(420, 195); // klik "graj"
    await sleep(6000);
    const perf = await b.ev("JSON.stringify(Module.wnPerf || null)");
    const p = JSON.parse(perf);
    results.push({ label, frame: p?.frame?.toFixed(2), present: p?.present?.toFixed(2), max: p?.max?.toFixed(1), frames: p?.frames });
  } finally { b.close(); srv.close(); }
}
console.table(results);
