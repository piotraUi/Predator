---
name: predator-waternelo-testing
description: Weryfikacja gry Waternelo bez okna - sprawdzanie projektu, uruchamianie z symulowanym wejściem, zrzut ekranu, odczyt logu i stanu sceny (narzędzia waternelo_check i waternelo_run). Używaj po każdej zmianie gry oraz gdy użytkownik mówi "sprawdź czy działa", "przetestuj grę", "zrób zrzut ekranu", "nie działa skok / kolizja / przycisk", "znajdź błąd", "debuguj grę", "test my Waternelo game". Nie ogłaszaj, że gra działa, bez tego sprawdzenia.
---

# Testowanie gry Waternelo

Gotowe scenariusze wejścia: [scenarios.md](scenarios.md).

## Pętla weryfikacji

1. **Check.** `waternelo_check {project}`. Zero błędów, zanim cokolwiek uruchomisz. Przeczytaj też
   ostrzeżenia.
2. **Uruchomienie bez wejścia.** Ok. 60 klatek (1 s). Log bez błędów, zrzut zgodny z zamierzonym układem.
3. **Uruchomienie z wejściem.** Po jednym scenariuszu na mechanikę: ruch, skok, strzał, zbieranie,
   porażka, przejście poziomu.
4. **Porównanie z oczekiwaniem.** Przed uruchomieniem zapisz, co ma się zmienić (np. `x` rośnie o ok.
   160 px), potem sprawdź w stanie sceny i logu.
5. Popraw, powtórz od kroku 1.

`check` wykrywa błędy JSON, błędy w skryptach i brakujące pliki. Błędy wykonania (np. pole `nil`)
pojawiają się tylko w uruchomionym kodzie: gałąź, której żaden scenariusz nie wywołał, jest niesprawdzona.

## waternelo_run

```json
{
  "project": "mojagra",
  "frames": 120,
  "inputs": [
    { "from": 30, "to": 90, "keys": ["right"] },
    { "from": 50, "to": 54, "keys": ["space"] }
  ],
  "seed": 1,
  "screenshot": true
}
```

| Argument | Znaczenie |
|---|---|
| `frames` | liczba klatek, każda 1/60 s (60 klatek = 1 s) |
| `inputs` | przedziały klatek `from`..`to` z wejściem |
| `inputs[].keys` | nazwy klawiszy jak w skryptach: `"left"`, `"space"`, `"a"`, `"enter"` |
| `inputs[].mouseX`, `mouseY` | pozycja myszy w pikselach ekranu gry (nie świata) |
| `inputs[].mouseDown` | trzymany lewy przycisk |
| `scene` | start od wskazanej sceny, np. `"scenes/level2.scene.json"`; pomiń dla sceny startowej |
| `seed` | powtarzalne `random()`; domyślnie 1 |
| `screenshot` | `true` dołącza obraz PNG ostatniej klatki |

Uruchomienie bez okna (`waternelo_run`, `screenshot`) nie czyta ani nie nadpisuje zapisu gracza:
`load` zwraca wartości domyślne, a `save` działa tylko do końca przebiegu. Bardzo wolna gra zostaje
przerwana z błędem.

Wynik: log (z `print` i błędami), końcowy stan sceny w formacie pliku sceny i opcjonalnie obraz.

Zasady układania wejścia:

- Zostaw na początku kilkadziesiąt klatek, aby obiekty opadły na ziemię.
- `pressed(...)` reaguje na początek naciśnięcia. Aby nacisnąć dwa razy, użyj dwóch przedziałów
  z przerwą co najmniej kilku klatek.
- Nie opieraj testu na dokładnej klatce granicznej: dawaj kilka klatek zapasu.
- Każde uruchomienie zaczyna grę od nowa. Aby zobaczyć chwilę pośrednią (np. szczyt skoku), uruchom
  z mniejszym `frames`.

## Odczyt stanu

- Stan to migawka na koniec przebiegu: szukaj obiektu po `name` i sprawdź `x`, `y`, czy w ogóle istnieje
  (zniszczone znikają), ile obiektów ma dany tag.
- `currentScene` nie musi być widoczne w stanie: zmianę sceny potwierdzaj po obecnych obiektach i zrzucie,
  albo przez `print` w `start()` skryptu sceny.
- Zmiennych skryptów, mapy `game` i prędkości nie zakładaj w migawce: wypisz je przez `print`.

Tymczasowa diagnostyka (co pół sekundy zamiast co klatkę):

```
var ticks = 0

func update(dt) {
  ticks += 1
  if ticks % 30 == 0 {
    print("DBG x=" + self.x + " y=" + self.y + " vy=" + self.vy + " ziemia=" + str(self.on_ground))
  }
}
```

Dodaj te linie do istniejącego `update`, nie twórz drugiej funkcji. Usuń `DBG` po zakończeniu.

## Zrzut ekranu

Zawsze go obejrzyj, nie tylko wygeneruj. Sprawdź: obiekty w kadrze, nic nie jest przesunięte o pół
rozmiaru (`x,y` to środek), teksty się mieszczą i są czytelne na tle, HUD nie zasłania gry.

## Bez MCP (CLI)

```
waternelo check mojagra
waternelo screenshot mojagra zrzut.png --frames 60
```

`screenshot` nie przyjmuje wejścia. Mechaniki wymagające klawiszy da się sprawdzić tylko przez
`waternelo_run` (albo poprosić użytkownika o `waternelo run mojagra`). Jeśli czegoś nie dało się
sprawdzić, powiedz to wprost. Zrzuty zapisuj poza katalogiem projektu.

## Czego te testy nie pokazują

Dźwięku, płynności i wygody sterowania. Poproś użytkownika o zagranie.

## Interfejs gry

Klik w element `ui` symuluj przez `mouseX`/`mouseY` w pikselach ekranu gry: najpierw kilka klatek z
`mouseDown: false`, potem 3-4 klatki `true`, potem znów bez wejścia. Środek elementu to punkt `anchor`
plus `x,y` (dla `center` na ekranie 640x360: `320 + x, 180 + y`; dziecko panelu liczy się od panelu).
Z klawiatury: `ui_focus` w skrypcie i klawisz `"enter"`. Stan końcowy zawiera pola elementów
(np. `ui.value`, `ui.checked`, `ui.selected`, `visible`, `text.value`).

## Eksport

Po udanych testach: Windows `waternelo_export_windows {project, out}` albo
`waternelo export-windows <dir> [plik.exe]`; przeglądarka `waternelo_export_web {project, out}` albo
`waternelo export-web <dir> <out>`, podgląd przez `waternelo serve <out>` (serwer działa do przerwania,
uruchamiaj w tle). Sam eksport nie uruchamia gry: najpierw `check` i testy.
