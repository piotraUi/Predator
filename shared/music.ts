// Biblioteka wbudowanej muzyki: 10 wesołych, zapętlonych utworów w stylu retro (MIDI).
// Pliki leżą w client/public/music/ - są w paczce klienta, więc działają na serwerze,
// w aplikacji .exe / APK i w teście offline. Generuje je scripts/retro-music.ts.

export type LibraryTrack = {
  /** nazwa pliku bez .mp3 */
  id: string;
  /** nazwa dźwięku w grze - tej używa skrypt: setMusic("Słoneczna wyspa") */
  name: string;
  /** krótki opis dla twórcy gry */
  mood: string;
};

export const MUSIC_LIBRARY: readonly LibraryTrack[] = [
  { id: "sloneczna-wyspa", name: "Słoneczna wyspa", mood: "plaża, wyspa, wakacje" },
  { id: "klockowe-miasto", name: "Klockowe miasto", mood: "miasto, lobby, budowanie" },
  { id: "wieza-przeszkod", name: "Wieża przeszkód", mood: "obby, parkour, szybko" },
  { id: "plac-zabaw", name: "Plac zabaw", mood: "zabawa, minigry, skakanie" },
  { id: "kosmiczna-baza", name: "Kosmiczna baza", mood: "kosmos, sci-fi, odkrywanie" },
  { id: "wesoly-sklep", name: "Wesoły sklep", mood: "sklep, tycoon, spokojnie (jazz)" },
  { id: "lesna-przygoda", name: "Leśna przygoda", mood: "las, przygoda, RPG (walc)" },
  { id: "zimowy-stok", name: "Zimowy stok", mood: "zima, śnieg, święta" },
  { id: "wyscig-gokartow", name: "Wyścig gokartów", mood: "wyścigi, walka, akcja" },
  { id: "poczekalnia", name: "Poczekalnia", mood: "menu, poczekalnia, relaks" },
];

/** adres pliku utworu (względem strony klienta) */
export const libraryMusicUrl = (id: string) => `/music/${id}.mp3`;

const LIB_URL_RE = /^\/music\/([a-z0-9-]+)\.mp3$/;

/** czy to adres utworu z wbudowanej biblioteki */
export function isLibraryMusicUrl(url: string): boolean {
  const m = LIB_URL_RE.exec(url);
  return !!m && MUSIC_LIBRARY.some((t) => t.id === m[1]);
}
