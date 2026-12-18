// Gry 2D silnika Waternelo (engine2d/): cała gra to jedna paczka projektu (JSON z plikami w base64) trzymana
// w polu `wn.pack` świata. Edytor i odtwarzacz (WebAssembly) działają w ramce i dostają paczkę od Predatora.
// Tu jest to, co musi być wspólne dla klienta i serwera: limity, walidacja paczki i treści do moderacji.

export const WN_PACK_FORMAT = "waternelo-pack";
/** limit zapisanego tekstu paczki (base64 powiększa pliki o 1/3) */
export const MAX_WN_PACK_CHARS = 18_000_000;
/** suma rozmiarów plików po zdekodowaniu */
export const MAX_WN_TOTAL_BYTES = 12 * 1024 * 1024;
export const MAX_WN_FILES = 400;
export const MAX_WN_FILE_BYTES = 3 * 1024 * 1024;
/** pliki, które może zawierać projekt: skrypty WaterScript, sceny/dane JSON, obrazy PNG, czcionki i dźwięki */
export const WN_ALLOWED_EXT = [".json", ".wl", ".png", ".ttf", ".ogg", ".wav", ".mp3"];

const SAFE_PATH = /^[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż _().,+-]+(\/[A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż _().,+-]+)*$/;

/** czy ścieżka z paczki jest bezpieczna (bez "..", bez ścieżek bezwzględnych i ukrytych plików) */
export function safePackPath(p: string): boolean {
  if (!p || p.length > 160 || p.startsWith("/") || p.includes("\\") || p.includes("..")) return false;
  if (p.split("/").some((part) => part.startsWith("."))) return false;
  return SAFE_PATH.test(p);
}

/** napisy ze skryptu WaterScript: literały tekstowe, które wyglądają na zdania */
export function wnScriptStrings(source: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\\n]|\\.){3,300})"|'((?:[^'\\\n]|\\.){3,300})'/g;
  for (let m; (m = re.exec(source)); ) out.push(m[1] ?? m[2]);
  return out.filter((s) => /\s/.test(s.trim()));
}

