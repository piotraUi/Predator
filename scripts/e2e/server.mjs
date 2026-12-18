// Uruchamia serwer Predatora na wolnym porcie z pustą, tymczasową bazą (nie rusza portów 2567/2600 ani prawdziwych danych).
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
});

export async function startServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-e2e-"));
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, GROQ_API_KEY: "" };
  const proc = spawn(process.execPath, ["--import", "tsx", path.join(root, "server/src/index.ts")], { cwd: path.join(root, "server"), env });
  let output = "";
  proc.stdout.on("data", (d) => (output += d));
  proc.stderr.on("data", (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    if ((await fetch(base + "/health").catch(() => null))?.ok) break;
    if (proc.exitCode !== null) throw new Error("Serwer nie wystartował:\n" + output);
    await new Promise((r) => setTimeout(r, 200));
  }
  const call = async (method, url, token, body) => {
    const r = await fetch(base + url, { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    try { return { status: r.status, body: JSON.parse(text) }; } catch { return { status: r.status, body: text }; }
  };
  const stop = async () => {
    if (proc.exitCode === null) { const gone = new Promise((r) => proc.once("exit", r)); proc.kill(); await gone; }
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return { base, port, call, stop, output: () => output };
}
