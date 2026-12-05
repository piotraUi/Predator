// Ile razy i jak często aplikacja próbuje pobrać tę samą wersję gry z serwera.
// Jedna nieudana próba (np. serwer właśnie się restartuje) nie może zablokować aktualizacji na zawsze,
// ale liczba prób jest ograniczona, żeby zepsuta wersja nie wpędziła aplikacji w pętlę przeładowań.

export const MAX_TRIES = 4;
export const RETRY_MS = 30_000;

export interface Tries {
  hash: string;
  n: number;
  /** kiedy była ostatnia próba (ms) */
  at: number;
}

/** zapis z pamięci przeglądarki; nowa wersja serwera albo stary / zepsuty zapis = zaczynamy od zera */
export function readTries(raw: string | null, hash: string): Tries {
  try {
    const t = JSON.parse(raw ?? "") as Tries;
    if (t.hash === hash && Number.isFinite(t.n) && Number.isFinite(t.at)) return t;
  } catch {
    /* brak zapisu */
  }
  return { hash, n: 0, at: 0 };
}

/** "go" = pobieraj teraz, "wait" = spróbujemy za chwilę, "stop" = poddajemy się */
export function nextTry(t: Tries, now: number): "go" | "wait" | "stop" {
  if (t.n >= MAX_TRIES) return "stop";
  // ujemna różnica = przestawiony zegar; wtedy nie czekamy
  const since = now - t.at;
  return t.n > 0 && since >= 0 && since < RETRY_MS ? "wait" : "go";
}
