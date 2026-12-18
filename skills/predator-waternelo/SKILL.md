---
name: predator-waternelo
description: Punkt wejścia do pracy z silnikiem gier 2D Waternelo (projekty z project.json, scenami *.scene.json i skryptami WaterScript .wl). Używaj, gdy użytkownik mówi "zrób grę w Waternelo", "nowy projekt Waternelo", "uruchom moją grę", "otwórz edytor", "wyeksportuj grę na stronę / do przeglądarki", "wyeksportuj na Windows / zrób plik .exe", "menu / przyciski w grze", "zmień czcionkę", "włącz MCP Waternelo", "komendy waternelo", "make a Waternelo game", albo gdy w katalogu jest project.json z mainScene lub pliki .wl / .scene.json. Opisuje przebieg pracy, CLI, narzędzia MCP i wskazuje właściwy skill szczegółowy.
---

# Silnik 2D (Waternelo) w Predatorze

**W Predatorze** nowe gry 2D powstają w tym silniku (Twórz -> Nowa gra -> Gra 2D). Edytor działa w Studio, a projekt (project.json, sceny, skrypty,
obrazy) jest zapisywany na serwerze jako paczka. Narzędzia MCP `wn_list_files`, `wn_read_file`, `wn_write_file`, `wn_delete_file`, `wn_check`,
`wn_run` (uruchomienie bez okna z wejściem i zrzutem ekranu) i `wn_docs` pracują na otwartej grze. Gra wieloosobowa (`net`, `give_coins`...), dźwięk z plików,
mapy kafelków, cząsteczki, światła, klipy animacji, kamera i `t()` opisuje `wn_docs` (temat `script`). Stary silnik 2D z Lua to inny skill: `predator-2d-games`.
Zasady pracy: najpierw `wn_docs`, potem pliki, po każdej większej zmianie `wn_check`, a ruch i wygląd sprawdzaj `wn_run` ze zrzutem ekranu.

# Waternelo

Silnik gier 2D z edytorem GUI, własnym językiem WaterScript, wersją w przeglądarce i serwerem MCP.
Użytkownik mówi po polsku: odpowiedzi i teksty widoczne w grze pisz po polsku, nazwy w kodzie po angielsku.

## Który skill kiedy

| Zadanie | Skill |
|---|---|
| Pisanie i poprawianie skryptów `.wl`, błąd skryptu | `predator-waternelo-script` |
| Sceny, obiekty, fizyka, interfejs gry (GUI), czcionki, przepisy na platformówkę, grę z góry, strzelankę, menu, poziomy | `predator-waternelo-scenes` |
| Sprawdzenie, czy gra działa (check, uruchomienie bez okna, zrzut ekranu, log, stan) | `predator-waternelo-testing` |

Przy tworzeniu gry zwykle potrzebne są wszystkie trzy. Załaduj je przed pisaniem plików.

## Budowa projektu

```
mojagra/
  project.json              { "name", "width", "height", "mainScene" }
  scenes/main.scene.json
  scripts/*.wl
  assets/*.png, *.ttf       obrazy i własne czcionki
```

```json
{ "name": "Moja gra", "width": 640, "height": 360, "mainScene": "scenes/main.scene.json" }
```

Opcjonalne pola `project.json`: `"font"` (domyślna czcionka gry), `"fullscreen"`, `"icon"` (PNG, ikona .exe).

Ścieżki w plikach projektu są względne od katalogu projektu i używają `/`.

## Przebieg pracy

1. Nowy projekt z szablonu najbliższego pomysłowi: `empty`, `platformer`, `topdown`, `shooter`,
   `menu` (menu główne, ustawienia, mała gra z HUD i pauzą).
   Istniejący projekt nie zostanie nadpisany. `platformer` i `topdown` startują w
   `scenes/level1.scene.json` (mają też `level2` i `end`), `empty`, `shooter` i `menu` w `scenes/main.scene.json`.
2. Przeczytaj to, co już jest (pliki projektu). Nie zgaduj zawartości szablonu.
3. Zmieniaj małymi krokami: scena, potem skrypt.
4. Po każdej zmianie sprawdź projekt (`check`). Napraw wszystkie błędy.
5. Uruchom bez okna z symulowanym wejściem, obejrzyj log, stan i zrzut ekranu.
6. Dopiero potem powiedz użytkownikowi, że działa, i podaj jak uruchomić: `waternelo run <dir>`.
7. Na życzenie: eksport na Windows (jeden plik .exe) albo WWW.

## CLI

| Komenda | Działanie |
|---|---|
| `waternelo new <dir> [--template empty\|platformer\|topdown\|shooter\|menu]` | nowy projekt |
| `waternelo run <dir>` | gra w oknie (Ctrl+R restartuje) |
| `waternelo edit [dir]` | edytor graficzny; bez `dir` ekran startowy |
| `waternelo check <dir>` | sprawdza JSON, sceny, skrypty i brakujące pliki |
| `waternelo screenshot <dir> <out.png> [--frames N]` | zrzut ekranu bez okna po N klatkach |
| `waternelo export-web <dir> <out>` | eksport gry do przeglądarki |
| `waternelo export-windows <dir> [plik.exe]` | gra w jednym pliku .exe (domyślnie `<dir>/export/<Nazwa>.exe`) |
| `waternelo serve <dir> [--port N]` | lokalny serwer HTTP dla katalogu (np. podgląd eksportu) |
| `waternelo install [--mcp]` | kopiuje skille do `~/.claude/skills`; `--mcp` rejestruje też serwer MCP |
| `waternelo uninstall [--mcp]` | usuwa skille `waternelo*`; serwer MCP wyłącza tylko z `--mcp` (albo `waternelo mcp disable`) |
| `waternelo mcp` | serwer MCP na stdio (uruchamia go klient MCP, nie człowiek) |
| `waternelo mcp enable [--root dir]` | włącza MCP dla Claude Code |
| `waternelo mcp disable` | wyłącza MCP |

`run` i `edit` otwierają okno i blokują do zamknięcia. Do weryfikacji używaj `check`, `screenshot`
albo narzędzia `waternelo_run`. Komendy `install`, `uninstall`, `mcp enable` i `mcp disable`
zmieniają konfigurację użytkownika: wykonuj je tylko na jego prośbę.

## Narzędzia MCP

Gdy dostępne są narzędzia `waternelo_*`, używaj ich zamiast powłoki. Działają tylko wewnątrz
katalogu głównego serwera; ścieżki projektów są względne od niego.

| Narzędzie | Argumenty | Wynik / uwagi |
|---|---|---|
| `waternelo_docs` | `{topic: "script" \| "format" \| "overview"}` | dokumentacja silnika |
| `waternelo_list_projects` | `{}` | projekty pod katalogiem głównym |
| `waternelo_create_project` | `{path, template}` | nowy projekt |
| `waternelo_list_files` | `{project}` | pliki projektu |
| `waternelo_read_file` | `{project, file}` | treść pliku; `file` to ścieżka w projekcie, np. `scripts/player.wl` |
| `waternelo_write_file` | `{project, file, content}` | zapisuje cały plik, sprawdza i zwraca diagnostykę |
| `waternelo_delete_file` | `{project, file}` | usuwa plik |
| `waternelo_check` | `{project}` | diagnostyka: plik, linia, komunikat, błąd/ostrzeżenie |
| `waternelo_run` | `{project, frames, inputs: [{from, to, keys, mouseX, mouseY, mouseDown}], scene, seed, screenshot}` | log, końcowy stan sceny, opcjonalnie obraz PNG |
| `waternelo_export_web` | `{project, out}` | eksport WWW |
| `waternelo_export_windows` | `{project, out}` | jeden plik .exe; `out` to plik albo katalog |

Po `waternelo_write_file` zawsze przeczytaj diagnostykę. Przy dodawaniu kilku zależnych plików
przejściowe błędy o brakującym pliku są normalne; po ostatnim zapisie `waternelo_check` ma być czysty.

## Eksport na Windows

`waternelo export-windows <dir>`, narzędzie MCP `waternelo_export_windows` albo przycisk „Eksport Windows”
w edytorze (tylko edytor na Windows; w przeglądarce nie da się zbudować .exe).

- Wynik to jeden samodzielny plik .exe (bez konsoli, z tytułem i ikoną z `icon`) oraz plik
  `<nazwa pliku>-licencje.txt` z licencjami czcionek, który warto dołączyć przy udostępnianiu.
- Zapis gracza (`save`) trafia do `%APPDATA%\Waternelo\<nazwa gry>\save.json`.
- F11 i Alt+Enter przełączają pełny ekran.
- Istniejący plik jest nadpisywany tylko wtedy, gdy jest wcześniejszym eksportem.
- Po zmianach w projekcie trzeba wyeksportować grę ponownie.

## Zasady

- Korzystaj tylko z funkcji opisanych w tych skillach lub w `waternelo_docs`. Silnik nie ma API z innych
  silników (Godot, Unity, Love2D, Phaser).
- Menu, przyciski, suwaki i HUD buduj elementami `ui` (są gotowe), nie ręcznie z prostokątów.
- Silnik rysuje prostokąty, koła, napisy (wiele czcionek) i obrazy PNG, więc pełną grę da się zrobić bez plików graficznych.
- Dźwięk: gotowe efekty `sfx(...)` i `tone(...)` albo pliki z projektu `sound("assets/x.wav")` i `music(...)`
  (WAV wszędzie, MP3 w przeglądarce i na Windows, OGG tylko w przeglądarce).
- Gra wieloosobowa: ruch liczy gracz, więc ustaw `net.movement` w `project.json` i obsłuż `on_net_correct` (dokumentacja `script`).
