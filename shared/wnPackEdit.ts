// Edycja paczki projektu Waternelo (JSON z plikami w base64) bez silnika: lista, odczyt, zapis i usuwanie plików.
// Używa tego asystent AI / MCP w Studio (client/src/wn/mcpTools.ts); działa w przeglądarce i w Node (btoa/atob, TextEncoder).
import { MAX_WN_FILE_BYTES, MAX_WN_FILES, safePackPath, WN_ALLOWED_EXT, WN_PACK_FORMAT } from "./wnGame.ts";

export interface PackFiles {
  [path: string]: string; // base64
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export function parsePack(pack: string): PackFiles {
  if (!pack) return {};
  const j = JSON.parse(pack) as { format?: unknown; files?: unknown };
  if (j.format !== WN_PACK_FORMAT || typeof j.files !== "object" || !j.files) throw new Error("To nie jest paczka gry Waternelo");
  return { ...(j.files as PackFiles) };
}
export const buildPack = (files: PackFiles): string => JSON.stringify({ format: WN_PACK_FORMAT, version: 1, files });

export const isTextPath = (p: string) => /\.(json|wl)$/i.test(p);

export function listFiles(files: PackFiles) {
  return Object.keys(files).sort().map((path) => ({ path, bytes: Math.floor((files[path].length * 3) / 4) }));
}

export type ReadResult = { path: string; text: string } | { path: string; image: string } | { path: string; bytes: number; note: string };
export function readFile(files: PackFiles, path: string): ReadResult {
  const b64 = files[path];
  if (b64 === undefined) throw new Error(`Nie ma pliku "${path}" (użyj wn_list_files)`);
  if (isTextPath(path)) return { path, text: dec.decode(fromBase64(b64)) };
  if (/\.png$/i.test(path)) return { path, image: "data:image/png;base64," + b64 };
  return { path, bytes: Math.floor((b64.length * 3) / 4), note: "plik binarny (czcionka albo dźwięk) - nie da się go pokazać jako tekst" };
}

/** zapis pliku tekstowego (skrypt .wl, scena/project .json) albo binarnego z base64; sprawdza ścieżkę, typ, rozmiar i JSON */
export function writeFile(files: PackFiles, path: string, content: string, encoding: "utf8" | "base64" = "utf8"): PackFiles {
  if (!safePackPath(path)) throw new Error(`Niedozwolona ścieżka "${path}" (względna, bez "..", bez ukrytych plików)`);
  if (!WN_ALLOWED_EXT.some((e) => path.toLowerCase().endsWith(e))) throw new Error(`Niedozwolony typ pliku (dozwolone: ${WN_ALLOWED_EXT.join(" ")})`);
  const bytes = encoding === "base64" ? fromBase64(content) : enc.encode(content);
  if (bytes.length > MAX_WN_FILE_BYTES) throw new Error("Plik jest za duży (najwyżej 3 MB)");
  if (encoding === "utf8" && /\.json$/i.test(path)) JSON.parse(content); // błąd składni od razu, nie dopiero w grze
  const next = { ...files, [path]: toBase64(bytes) };
  if (Object.keys(next).length > MAX_WN_FILES) throw new Error(`Za dużo plików (najwyżej ${MAX_WN_FILES})`);
  return next;
}

export function deleteFile(files: PackFiles, path: string): PackFiles {
  if (!(path in files)) throw new Error(`Nie ma pliku "${path}"`);
  if (path === "project.json") throw new Error("Nie usuwaj project.json - bez niego to nie jest projekt");
  const next = { ...files };
  delete next[path];
  return next;
}
