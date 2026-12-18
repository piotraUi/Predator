# 💧 Silnik Waternelo

Silnik gier 2D w C++ z graficznym edytorem, własnym językiem WaterScript, eksportem do pliku .exe, wersją w przeglądarce,
serwerem MCP i skillami do Claude Code. Bez zewnętrznych bibliotek.

## Szybki start

1. Uruchom `dist\waternelo-editor.exe`.
2. Wybierz szablon (pusty, platformówka, widok z góry, strzelanka, gra z menu) i podaj nazwę.
3. Kliknij **▶ Graj** albo naciśnij F5.
4. Gotową grę zapisz przyciskiem **Eksport Windows**.

## Eksport na Windows

Przycisk **Eksport Windows** w edytorze (albo `waternelo.exe export-windows`) tworzy **jeden plik .exe**,
który działa na innym komputerze z Windows bez instalowania czegokolwiek. Obok powstaje plik
`...-licencje.txt` z licencjami czcionek: dołącz go, gdy udostępniasz grę. Zapis gracza trafia do
`%APPDATA%\Waternelo\<nazwa gry>\`, a F11 lub Alt+Enter przełącza pełny ekran. Ikonę (PNG) i start na
pełnym ekranie ustawisz w oknie eksportu. Plik nie jest podpisany cyfrowo, więc Windows SmartScreen może
na innym komputerze pokazać ostrzeżenie („Więcej informacji” → „Uruchom mimo to”).

## Interfejs w grach i czcionki

Przyciski, suwaki, pola wyboru, listy, paski postępu i pola tekstowe dodajesz w edytorze przyciskiem
**Dodaj** (są też gotowe zestawy: menu główne, menu pauzy, ustawienia, HUD). Do wyboru jest ponad 30
czcionek z polskimi literami; własne pliki TTF zaimportujesz w oknie wyboru czcionki.

## Terminal

W folderze `dist`:

```powershell
.\waternelo.exe new C:\gry\mojagra --template menu
.\waternelo.exe run C:\gry\mojagra
.\waternelo.exe edit C:\gry\mojagra
.\waternelo.exe check C:\gry\mojagra
.\waternelo.exe screenshot C:\gry\mojagra obraz.png --frames 60
.\waternelo.exe serve C:\gry\mojagra                  # gra w przeglądarce
.\waternelo.exe export-web C:\gry\mojagra C:\gry\www  # pliki do wrzucenia na stronę
.\waternelo.exe export-windows C:\gry\mojagra         # jeden plik .exe w mojagra\export
```

Wyeksportowaną grę trzeba otwierać przez serwer WWW (nie dwuklikiem w `index.html`).

## Edytor w przeglądarce

Udostępnij folder `dist\web` dowolnym serwerem WWW, np. `python -m http.server -d dist\web 8000 --bind 127.0.0.1`,
i otwórz <http://127.0.0.1:8000>. Projekty zapisują się w pamięci przeglądarki, dlatego ważne gry
pobieraj przyciskiem „Pobierz projekt”. Plik .exe można zbudować tylko w edytorze na Windows.

## Claude Code (AI)

```powershell
.\waternelo.exe install        # skille
.\waternelo.exe mcp enable     # MCP; domyślny folder gier: Dokumenty\Waternelo
.\waternelo.exe mcp disable
.\waternelo.exe uninstall --mcp
```

Po instalacji uruchom Claude Code od nowa. Jeśli przeniesiesz folder `dist`, włącz MCP ponownie.

## WaterScript

```
var speed = 160

func update(dt) {
  if key("left")  { self.x -= speed * dt }
  if key("right") { self.x += speed * dt }
  if pressed("space") and self.on_ground {
    self.vy = -380
    sfx("jump")
  }
}
```

Pełny opis: [docs/SCRIPT.md](docs/SCRIPT.md), format scen: [docs/FORMAT.md](docs/FORMAT.md).
Wbudowane czcionki mają otwarte licencje (SIL OFL, Apache 2.0).

## Budowanie

Potrzebne: MSYS2 (g++, ninja), CMake, a dla WWW Emscripten w `%USERPROFILE%\emsdk`.

```powershell
.\build.ps1 -Web
```

Przed budową zamknij programy Waternelo, także Claude Code korzystający z MCP.

## Znane ograniczenia

- Brak ogólnego limitu pamięci skryptów.
- Edytor w przeglądarce nie usuwa projektów; na telefonach nie działa wpisywanie tekstu.
- Nie testowano Firefoksa, Safari ani ekranów dotykowych.
