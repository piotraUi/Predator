# Silnik 2D Waternelo w Predatorze

Od tej wersji nowe gry 2D w Predatorze powstają w silniku **Waternelo** (C++ skompilowany do WebAssembly, katalog `engine2d/`).
Stary silnik 2D (Lua, `client/src/studio2d`, `client/src/game2d`, `shared/sim/sim2d.ts`) zostaje jako **silnik dawny**: wszystkie dotychczasowe
gry (Kopalnia Iskier, Tacos World, gry Ludzika, gry użytkowników, pliki `.pgame`) działają bez zmian.

## Budowanie
* `npm run build:engine2d` (Windows, PowerShell): MSYS2 (`C:\msys64\mingw64`: g++, cmake, ninja) i Emscripten w `%USERPROFILE%\emsdk`.
  Wynik: `client/public/engine2d/` (edytor, odtwarzacz, serwer gry `waternelo-server.wasm`, licencja czcionek `FONTS-LICENSE.txt`).
  `npm run build:engine2d -- -Tests` buduje też wersję natywną i uruchamia testy C++ (ctest).
* Na maszynie bez emsdk wystarczy zacommitować/skopiować gotowy `client/public/engine2d/` - serwer i klient używają tylko plików.

## Gdzie co jest
| co | gdzie |
|---|---|
| źródła silnika, testy C++, dokumentacja formatu i WaterScript | `engine2d/` (`docs/SCRIPT.md`, `docs/FORMAT.md`) |
| osadzenie w Predatorze: Studio, odtwarzacz, most postMessage | `client/src/studioWn`, `client/src/game/wnPlay.ts`, `client/src/wn/*`, `engine2d/web/wn-host.js` |
| rodzaj gry `wn` na serwerze: walidacja paczki, moderacja, API | `shared/wnGame.ts`, `server/src/wnPack.ts`, `server/src/api.ts` (`/worlds/:id/wn`, `/scores`) |
| gra wieloosobowa | `server/src/rooms/WnRoom.ts`, `server/src/wnServer.ts`, [engine2d-net.md](engine2d-net.md) |
| testy przeglądarkowe | `scripts/e2e/*.mjs` (CDP, bez dodatkowych pakietów) |

## Stary silnik: ścieżka przejścia
* Okno „Nowa gra”: **Gra 2D** tworzy projekt Waternelo; stare edytory są dalej dostępne jako „Gra 2D (stary silnik)”.
* Istniejące gry otwierają się w starym Studiu (z komunikatem o nowym silniku) i działają jak wcześniej.
* Automatycznej konwersji gier Lua -> WaterScript nie ma (inne API i model świata). Wzorcowe przeniesienie: szablon **Kopalnia** (`mine`)
  odtwarza pomysł Kopalni Iskier (niszczalny teren z kafelków, plecak odrzutowy, rudy, ciemność pod ziemią).

## Możliwości względem starego silnika
Niszczalny teren (mapy kafelków, `tile_dig`), plecak (skrypt), cząsteczki, światła i ciemność, nazwane klipy animacji,
platformy jednokierunkowe, drabiny, sprężyny, popychane skrzynie, tryb z góry (grawitacja 0), kamera (śledzenie, zoom, granice,
wstrząs), dźwięk z plików WAV/OGG/MP3 i muzyka, zapis gry (`save`/`load`), role i wieloosobowość z serwerem (gry sieciowe),
teksty w kilku językach (`t`), import PNG/WAV/OGG/MP3/TTF w edytorze, sterowanie dotykiem i klawiatura ekranowa, `check` wykrywający
niezdefiniowane nazwy.

## Wydajność renderera (pomiar)
Renderer programowy w WebAssembly, Edge bez GPU na komputerze deweloperskim, średnia z ms na klatkę (aplikacja + wysłanie obrazu):
640x360 ok. 1,2 ms, 1280x720 ok. 2,4 ms, 1920x1080 ok. 4,5 ms (`node scripts/e2e/engine2d-perf.mjs`). Typowa gra (640x360) mieści się
w ułamku budżetu 16 ms, także na telefonie (kilka razy wolniejszym). Dlatego **nie dodano renderera WebGL**; gdyby gry w pełnym HD
na słabych telefonach się dławiły, pierwszym krokiem będzie niższa rozdzielczość gry (`width`/`height` w `project.json`).

## Znane luki
Brak: malowania map kafelków w edytorze (mapy pisze się w JSON-ie albo skryptem), edytora klipów animacji i cząsteczek w interfejsie,
zaznaczania wielu obiektów i kopiuj/wklej w edytorze, historii wersji projektu i wspólnej edycji, dekodera OGG/MP3 w programie
na Windows (tam tylko WAV), pochyłości w fizyce, predykcji ruchu w sieci (patrz engine2d-net.md).
