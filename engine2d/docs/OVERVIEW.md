# Waternelo: przegląd

Waternelo to silnik gier 2D z edytorem, własnym językiem skryptowym WaterScript (pliki `.wl`),
uruchamianiem bez okna (do testów) oraz eksportem na Windows (jeden plik .exe) i do przeglądarki.
Gry mogą korzystać z gotowego interfejsu (menu, przyciski, suwaki, HUD) i ponad 30 czcionek.

## Projekt

Projekt to katalog:

```
mojagra/
  project.json              nazwa, rozmiar ekranu, scena startowa
  scenes/main.scene.json    sceny z obiektami
  scripts/*.wl              skrypty WaterScript
  assets/*.png, *.ttf       obrazy i własne czcionki
```

Szczegóły: temat `format` (pliki) i temat `script` (język i API gry).

## Sposób pracy przez MCP

1. Przeczytaj `waternelo_docs` z tematami `format` i `script`. WaterScript to nie Lua ani JavaScript.
2. Znajdź projekt (`waternelo_list_projects`) albo utwórz go z szablonu (`waternelo_create_project`).
   Szablony: `empty`, `platformer`, `topdown`, `shooter`, `menu`.
3. Poznaj pliki: `waternelo_list_files`, `waternelo_read_file`.
4. Zmieniaj pliki przez `waternelo_write_file` (zawsze cała zawartość). Odpowiedź zawiera diagnostykę:
   popraw błędy, zanim pójdziesz dalej.
5. Testuj przez `waternelo_run`: podaj liczbę klatek i wejście, obejrzyj log, stan sceny i zrzut ekranu.
6. Na koniec `waternelo_export_windows` (plik .exe) albo `waternelo_export_web`.

Ścieżki `project`, `path` i `out` są względne wobec katalogu głównego serwera, a `file` i `scene`
względem katalogu projektu. Pliki i katalogi zaczynające się od kropki są niedostępne.

## Testowanie gry (`waternelo_run`)

Jedna klatka to 1/60 sekundy. Klatki liczy się od 0, `to` należy do przedziału. Przykład: przez
pierwszą sekundę idź w prawo, a w klatkach 30-35 trzymaj skok:

```json
{
  "project": "mojagra",
  "frames": 90,
  "inputs": [
    { "from": 0, "to": 59, "keys": ["right"] },
    { "from": 30, "to": 35, "keys": ["space"] }
  ]
}
```

## Eksport na Windows

Powstaje jeden samodzielny plik .exe (przez CLI domyślnie `<projekt>/export/<Nazwa>.exe`) i plik
z licencjami czcionek. Zapis gracza trafia do `%APPDATA%\Waternelo\<nazwa gry>\`.

## Wiersz poleceń

```
waternelo                          otwiera edytor
waternelo new <katalog> [--template platformer]
waternelo run <katalog>
waternelo edit [katalog]
waternelo check <katalog>
waternelo screenshot <katalog> <obraz.png> [--frames N]
waternelo export-web <katalog> <wyjście>
waternelo export-windows <katalog> [plik.exe]
waternelo serve <katalog> [--port N]
waternelo install [--mcp]
waternelo uninstall [--mcp]
waternelo mcp [--root katalog]
waternelo mcp enable [--root katalog]
waternelo mcp disable
```
