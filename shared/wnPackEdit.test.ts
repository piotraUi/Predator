import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPack, deleteFile, listFiles, parsePack, readFile, writeFile } from "./wnPackEdit.ts";

const base = () => writeFile(writeFile({}, "project.json", '{"name":"X"}'), "scripts/a.wl", "var a = 1\n");

test("edycja paczki Waternelo: zapis, odczyt, lista, usuwanie, kodowanie UTF-8", () => {
  let files = writeFile(base(), "scripts/pl.wl", 'print("zażółć gęślą jaźń")\n');
  assert.deepEqual(listFiles(files).map((f) => f.path), ["project.json", "scripts/a.wl", "scripts/pl.wl"]);
  assert.equal((readFile(files, "scripts/pl.wl") as { text: string }).text, 'print("zażółć gęślą jaźń")\n');
  const round = parsePack(buildPack(files));
  assert.deepEqual(round, files);
  files = deleteFile(files, "scripts/a.wl");
  assert.throws(() => readFile(files, "scripts/a.wl"), /Nie ma pliku/);
  assert.throws(() => deleteFile(files, "project.json"), /project\.json/);
});

test("edycja paczki Waternelo: złe ścieżki, typy, JSON i obrazy", () => {
  assert.throws(() => writeFile(base(), "../x.wl", ""), /Niedozwolona ścieżka/);
  assert.throws(() => writeFile(base(), "a.exe", ""), /typ pliku/);
  assert.throws(() => writeFile(base(), "scenes/x.scene.json", "{"), /JSON/);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAH33DSAAAAABJRU5ErkJggg==";
  const files = writeFile(base(), "assets/p.png", png, "base64");
  assert.ok((readFile(files, "assets/p.png") as { image: string }).image.startsWith("data:image/png;base64,"));
  assert.throws(() => parsePack('{"format":"inny"}'), /nie jest paczka gry/);
});
