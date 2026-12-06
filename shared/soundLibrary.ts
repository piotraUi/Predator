// Biblioteka dźwięków w Zestawie Studia: wbudowane utwory retro (shared/music.ts)
// oraz katalog znanych utworów z licencją pozwalającą na użycie w grach.
// Utwory z katalogu NIE leżą w repozytorium ani w paczce gry - to tylko nazwa i link.
// Plik pobiera się dopiero wtedy, gdy ktoś go odtwarza (podgląd w Studio albo gracz w grze).
import { MUSIC_LIBRARY, libraryMusicUrl } from "./music.ts";

export interface LibrarySound {
  id: string;
  name: string;
  /** opis dla twórcy gry */
  mood: string;
  /** adres: wbudowany (/music/...) albo link https do pliku */
  url: string;
  /** wbudowany = jest w paczce gry; link = pobierany z internetu */
  source: "builtin" | "link";
  /** autor i licencja - trafia do pola „Autor” dźwięku (napisy gry) */
  credit?: string;
  /** czy dźwięk jest długim utworem (muzyka) - nowy dźwięk dostaje wtedy „gra od razu” i „pętla” */
  music: boolean;
}

const MACLEOD = "Kevin MacLeod (incompetech.com), CC BY 4.0";
const mac = (file: string, name: string, mood: string): LibrarySound => ({
  id: "km-" + file.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  name,
  mood,
  url: `https://incompetech.com/music/royalty-free/mp3-royaltyfree/${encodeURIComponent(file)}.mp3`,
  source: "link",
  credit: `${name} - ${MACLEOD}`,
  music: true,
});

/** Linki sprawdzone 2026-12-06 (odpowiedź 200). Licencja CC BY 4.0: trzeba podać autora (pole „Autor”). */
export const LINK_LIBRARY: readonly LibrarySound[] = [
  mac("Sneaky Snitch", "Sneaky Snitch", "podstęp, zagadki, śledztwo"),
  mac("Monkeys Spinning Monkeys", "Monkeys Spinning Monkeys", "wesoło, śmiesznie, zabawa"),
  mac("Carefree", "Carefree", "beztrosko, spacer, relaks"),
  mac("Fluffing a Duck", "Fluffing a Duck", "komedia, minigry"),
  mac("Pixelland", "Pixelland", "retro, gry 8-bit"),
  mac("Local Forecast - Elevator", "Local Forecast (winda)", "spokojnie, lobby, sklep"),
  mac("Run Amok", "Run Amok", "pościg, akcja, szybko"),
  mac("Happy Bee", "Happy Bee", "wesoło, łąka, tycoon"),
  mac("Wallpaper", "Wallpaper", "tło, spokojna muzyka"),
];

export const BUILTIN_LIBRARY: readonly LibrarySound[] = MUSIC_LIBRARY.map((t) => ({
  id: t.id,
  name: t.name,
  mood: t.mood,
  url: libraryMusicUrl(t.id),
  source: "builtin" as const,
  music: true,
}));

export const SOUND_LIBRARY: readonly LibrarySound[] = [...BUILTIN_LIBRARY, ...LINK_LIBRARY];
