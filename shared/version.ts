// Wersje aplikacji na komputer (np. "0.2.0"): porównywanie i wyciąganie z nazwy pliku instalatora.

export type Version = [number, number, number];

/** "0.2.0" -> [0, 2, 0]; null, gdy to nie jest wersja */
export function parseVersion(s: string | null | undefined): Version | null {
  const m = /^\s*v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})\s*$/.exec(String(s ?? ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** czy wersja a jest starsza od b (gdy któraś jest niepoprawna: false) */
export function isOlderVersion(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

/** wersja z nazwy pliku, np. "Predator Setup 0.2.0.exe" -> "0.2.0" */
export function versionFromFileName(name: string): string | null {
  const m = /(\d{1,4})\.(\d{1,4})\.(\d{1,4})/.exec(name);
  return m ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}` : null;
}

/**
 * Pierwsza wersja aplikacji na komputer, która sama pobiera i instaluje aktualizacje (shell:install-update).
 * Starsze nie mają takiej funkcji - dla nich strona tylko pobiera instalator, a gracz uruchamia go sam.
 */
export const SHELL_SELF_UPDATE_VERSION = "0.2.0";

/**
 * Czy pokazać powiadomienie o nowej wersji aplikacji na komputer.
 * installed = wersja z aplikacji (null = stara aplikacja, która jej nie podaje), available = wersja instalatora na serwerze.
 */
export function shouldOfferShellUpdate(installed: string | null, available: string | null): boolean {
  if (!parseVersion(available)) return false;
  // stara aplikacja (bez numeru wersji): pokazujemy, gdy instalator na serwerze już umie się sam aktualizować
  if (!parseVersion(installed)) return !isOlderVersion(available, SHELL_SELF_UPDATE_VERSION);
  return isOlderVersion(installed, available);
}
