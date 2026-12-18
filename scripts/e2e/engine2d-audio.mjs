// Test przegladarkowy dzwiekow z plikow (OGG, MP3, WAV) w odtwarzaczu Waternelo.
// Potrzebuje ffmpeg w PATH (do wygenerowania krotkich dzwiekow testowych) i natywnego waternelo (patrz wnProject.mjs).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";
import { templatePack } from "./wnProject.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const engine = path.join(root, "client/public/engine2d");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wn-audio-"));
const make = (name, codec) => { const f = path.join(tmp, name); execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=500:duration=1.5", "-c:a", codec, f]); return fs.readFileSync(f); };
const files = { "assets/ton.ogg": make("ton.ogg", "libvorbis"), "assets/ton.mp3": make("ton.mp3", "libmp3lame"), "assets/ton.wav": make("ton.wav", "pcm_s16le") };
const pack = templatePack("empty", (f) => {
  Object.assign(f, files);
  f["scripts/level.wl"] = Buffer.from(`
var t = 0
func start() { music("assets/ton.ogg", 0.5, true); sound("assets/ton.mp3"); sound("assets/ton.wav", 0.3) }
func update(dt) {
  t += dt
  if t > 1.0 and not game.said { game.said = true; print("MUZYKA " + str(music_playing())) }
}
`);
});
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  if (u === "/game.wnpack") { res.writeHead(200); return res.end(pack); }
  const f = path.join(engine, u === "/" ? "player.html" : u);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".wasm") ? "application/wasm" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".png") ? "image/png" : "text/html; charset=utf-8" });
  fs.createReadStream(f).pipe(res);
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const b = await launch({ width: 800, height: 450, dpr: 1 });
try {
  await b.goto(`http://127.0.0.1:${srv.address().port}/player.html`);
  await sleep(4000);
  await b.click(400, 225);
  await sleep(4000);
  const logs = b.logs.join("\n");
  check(/MUZYKA true/.test(logs), "muzyka OGG gra po zdekodowaniu przez przegladarke");
  check(!/nie mo.na wczyta. d.wi.ku|nie potrafi zdekodowa/.test(logs), "brak bledow dekodowania OGG/MP3/WAV (log: " + logs.split("\n").filter((l) => /d.wi/i.test(l)).join(" | ").slice(0, 200) + ")");
  check(await b.ev("!!Module.wnDecodeCtx"), "uzyto WebAudio do dekodowania");
} finally { b.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(fails ? 1 : 0);
