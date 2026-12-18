// Mala biblioteka do testow przegladarkowych: Edge/Chrome bez okna sterowany przez CDP
// (wbudowany WebSocket Node 22+, bez zadnych pakietow). Uzywana do sprawdzania silnika 2D na PC i telefonie.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const BROWSERS = [
  process.env.BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].filter(Boolean);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".wnpack": "application/octet-stream" };

/** statyczny serwer folderu na wolnym porcie */
export function serve(dir, extra = {}) {
  return new Promise((res) => {
    const srv = http.createServer((req, out) => {
      const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const f = extra[u] ?? path.join(dir, u === "/" ? "index.html" : u);
      if ((!extra[u] && !path.resolve(f).startsWith(path.resolve(dir))) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        out.writeHead(404);
        return out.end();
      }
      out.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
      fs.createReadStream(f).pipe(out);
    });
    srv.listen(0, "127.0.0.1", () => res({ url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() }));
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** phone: true = 390x844, DPR 3, dotyk; inaczej 1280x800 */
export async function launch({ width = 1280, height = 800, dpr = 1, mobile = false } = {}) {
  const exe = BROWSERS.find((b) => fs.existsSync(b));
  if (!exe) throw new Error("Brak Edge/Chrome - ustaw zmienna BROWSER");
  const port = 9600 + Math.floor(Math.random() * 300);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "predator-cdp-"));
  const args = ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${width},${height}`,
    "--hide-scrollbars", "--mute-audio", "--no-first-run", "--disable-gpu", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "about:blank"];
  const proc = spawn(exe, args, { stdio: "ignore" });
  let tabs = [];
  for (let i = 0; i < 80; i++) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      if (tabs.some((t) => t.type === "page")) break;
    } catch {}
    await sleep(250);
  }
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pend = new Map();
  const logs = [];
  ws.addEventListener("message", (d) => {
    const m = JSON.parse(d.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (m.method === "Runtime.exceptionThrown") logs.push("WYJATEK: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }); // strona zawsze "ma fokus" (kilka przegladarek naraz)
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  const goto = async (url, ready = "document.readyState==='complete'") => {
    await send("Page.navigate", { url });
    for (let i = 0; i < 300; i++) {
      if (await ev(ready).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error("strona sie nie wczytala:\n" + logs.join("\n"));
  };
  const shot = async (file) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
    return file;
  };
  /** punkty: [{id,x,y}] ; type: touchStart | touchMove | touchEnd */
  const touch = (type, points = []) => send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0 })) });
  const tap = async (x, y, hold = 90) => { await touch("touchStart", [{ x, y }]); await sleep(hold); await touch("touchEnd"); };
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  const click = async (x, y) => { await mouse("mouseMoved", x, y, { button: "none" }); await mouse("mousePressed", x, y); await sleep(60); await mouse("mouseReleased", x, y); };
  const key = async (k, text) => {
    await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: k, text });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k });
  };
  const close = () => {
    try { ws.close(); } catch {}
    try { proc.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} }, 1500);
  };
  return { send, ev, goto, shot, touch, tap, mouse, click, key, close, logs };
}
