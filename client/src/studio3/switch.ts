// Przełącznik starego i nowego Studia 3D. Zasady wyboru (pakiet 7):
//  1. gra z pełnym zapisem drzewa (WorldData.studio3 - ModuleScript, zagnieżdżone Modele, nowe GUI...) ZAWSZE otwiera się w nowym Studiu,
//     bo stare Studio nie zna tych elementów i po zapisie by je zgubiło;
//  2. wybór twórcy jest zapamiętany (przyciski „Nowe Studio 3D” / „Wróć do starego Studia”): "1" nowe, "0" stare;
//  3. bez wyboru: wersja domyślna (DEFAULT_NEW). Adres z #studio3 wymusza nowe, #oldstudio - stare.
// Stare Studio zostaje dostępne zawsze (dla gier bez studio3).
import type { WorldData } from "../../../shared/types.ts";

const KEY = "predator.studio3";
/** domyślny wybór, gdy twórca jeszcze nic nie wybrał */
export const DEFAULT_NEW = false;

type Stored = "1" | "0" | null;
const read = (): Stored => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "1" || v === "0" ? v : null;
  } catch {
    return null;
  }
};

/** czysta decyzja (testowana): wybór zapamiętany, adres, wersja domyślna, wymuszenie przez studio3 */
export function chooseStudio(o: { stored: Stored; hash: string; hasTreeData: boolean; defaultNew: boolean }): boolean {
  if (o.hasTreeData) return true;
  if (o.hash.includes("oldstudio")) return false;
  if (o.hash.includes("studio3")) return true;
  if (o.stored) return o.stored === "1";
  return o.defaultNew;
}

export function studio3Enabled(world?: Pick<WorldData, "studio3">): boolean {
  let hash = "";
  try {
    hash = location.hash;
  } catch {
    /* brak okna (testy) */
  }
  return chooseStudio({ stored: read(), hash, hasTreeData: !!world?.studio3, defaultNew: DEFAULT_NEW });
}

export function setStudio3(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
    if (location.hash.includes("studio3") || location.hash.includes("oldstudio")) location.hash = "";
  } catch {
    /* brak dostępu do localStorage - przełącznik działa tylko z adresem #studio3 / #oldstudio */
  }
}
