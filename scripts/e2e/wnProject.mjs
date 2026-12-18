// Pomocnik testów: projekt Waternelo z szablonu (natywny program waternelo) spakowany do paczki, jak robi to edytor.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const candidates = [process.env.WATERNELO_EXE, path.join(os.tmpdir(), "predator-engine2d", "native", "waternelo.exe"), path.join(os.tmpdir(), "wn-native", "waternelo.exe")].filter(Boolean);

export function waternelo() {
  const exe = candidates.filter((c) => fs.existsSync(c)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!exe) throw new Error("Brak natywnego programu waternelo - zbuduj go: npm run build:engine2d -- -Tests (albo ustaw WATERNELO_EXE)");
  return exe;
}

/** tworzy projekt z szablonu w katalogu tymczasowym i zwraca paczkę (JSON waternelo-pack) */
export function templatePack(template, mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wn-proj-"));
  const project = path.join(dir, "Moja gra");
  execFileSync(waternelo(), ["new", project, "--template", template], { stdio: "ignore" });
  const files = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else files[path.relative(project, full).split(path.sep).join("/")] = fs.readFileSync(full);
    }
  };
  walk(project);
  mutate?.(files);
  fs.rmSync(dir, { recursive: true, force: true });
  return JSON.stringify({ format: "waternelo-pack", version: 1, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) });
}
