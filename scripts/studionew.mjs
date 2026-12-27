// Serwer testowy nowego Studia 3D: localhost:3000/studionew
// Użycie: node scripts/studionew.mjs [--no-build]   (buduje klienta, startuje serwer z tymczasową bazą na porcie 3000)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.PORT || "3000";
if (!process.argv.includes("--no-build")) {
  const r = spawnSync("npm", ["run", "build", "-w", "client"], { cwd: root, stdio: "inherit", shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "predator-studionew-"));
const proc = spawn(process.execPath, ["--import", "tsx", path.join(root, "server/src/index.ts")], {
  cwd: path.join(root, "server"),
  env: { ...process.env, PORT: port, HOST: "127.0.0.1", DATA_DIR: dataDir, GROQ_API_KEY: "" },
  stdio: "inherit",
});
console.log(`\nNowe Studio 3D: http://localhost:${port}/studionew  (Ctrl+C kończy)\n`);
const stop = () => { proc.kill(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }); };
process.on("SIGINT", () => { stop(); process.exit(0); });
proc.on("exit", (c) => { stop(); process.exit(c ?? 0); });
