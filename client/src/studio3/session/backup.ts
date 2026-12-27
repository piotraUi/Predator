// Kopia zapasowa niezapisanych zmian (localStorage): gdy przeglądarka padnie albo telefon zamknie kartę, Studio proponuje przywrócenie.
// Czysta logika (z wstrzykiwanym magazynem) - testowana bez przeglądarki.
export interface KvStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface BackupEntry {
  at: number;
  /** podpis zapisanej wersji (hash), od której zaczęły się zmiany */
  base: string;
  /** pełne drzewo (TreeFile jako JSON) */
  tree: string;
}

const PREFIX = "studio3.backup.";
export const backupKey = (docKey: string) => PREFIX + docKey.slice(0, 80);

/** szybki podpis tekstu (do porównań, nie do bezpieczeństwa) */
export function hashText(s: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193);
  return (h1 >>> 0).toString(36) + "." + s.length.toString(36);
}

export function writeBackup(store: KvStore, docKey: string, entry: BackupEntry): boolean {
  try {
    store.setItem(backupKey(docKey), JSON.stringify(entry));
    return true;
  } catch {
    // brak miejsca (limit ~5 MB): kopia się nie zapisze, ale to nie błąd - praca toczy się dalej
    return false;
  }
}

export function readBackup(store: KvStore, docKey: string): BackupEntry | null {
  try {
    const raw = store.getItem(backupKey(docKey));
    if (!raw) return null;
    const j = JSON.parse(raw) as BackupEntry;
    return typeof j.tree === "string" && typeof j.at === "number" && typeof j.base === "string" ? j : null;
  } catch {
    return null;
  }
}

export const clearBackup = (store: KvStore, docKey: string) => {
  try {
    store.removeItem(backupKey(docKey));
  } catch {
    /* nic */
  }
};

/** Kopia jest warta zaproponowania, gdy powstała od TEJ wersji gry, którą właśnie wczytano (inaczej gra zmieniła się gdzie indziej) */
export const backupApplies = (b: BackupEntry | null, currentBase: string, currentTree: string): b is BackupEntry => !!b && b.base === currentBase && b.tree !== currentTree;
