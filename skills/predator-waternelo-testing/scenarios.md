# Scenariusze testowe

Przykłady dla `waternelo_run`. Podmień `project` i liczby na własne.

## Ruch w prawo

60 klatek ruchu przy `speed = 160` to około 160 px.

```json
{ "project": "mojagra", "frames": 100,
  "inputs": [ { "from": 30, "to": 90, "keys": ["right"] } ] }
```

Sprawdź: `x` gracza wzrosło o ok. 160, `y` bez zmian, brak błędów.

## Skok

Dwa przebiegi: szczyt i lądowanie.

```json
{ "project": "mojagra", "frames": 55,
  "inputs": [ { "from": 30, "to": 34, "keys": ["space"] } ], "screenshot": true }
```

```json
{ "project": "mojagra", "frames": 120,
  "inputs": [ { "from": 30, "to": 34, "keys": ["space"] } ] }
```

Sprawdź: w pierwszym `y` jest wyraźnie mniejsze niż przed skokiem, w drugim wróciło na ziemię.

## Ściana zatrzymuje

```json
{ "project": "mojagra", "frames": 240,
  "inputs": [ { "from": 10, "to": 230, "keys": ["left"] } ] }
```

Sprawdź: `x` gracza to najmniej `prawa_krawędź_ściany + w/2`; gracz nie wypadł z mapy.

## Strzelanie

```json
{ "project": "mojagra", "frames": 200,
  "inputs": [ { "from": 10, "to": 190, "keys": ["space"] } ], "seed": 7, "screenshot": true }
```

Sprawdź: w stanie są pociski, stare znikają (ich liczba nie rośnie bez końca), punkty w HUD.
Powtórz z innym `seed`.

## Kliknięcie przycisku

Przycisk o środku (320, 190), kamera domyślna, więc ekran = świat.

```json
{ "project": "mojagra", "frames": 40,
  "inputs": [
    { "from": 5, "to": 9, "mouseX": 320, "mouseY": 190, "mouseDown": false },
    { "from": 10, "to": 13, "mouseX": 320, "mouseY": 190, "mouseDown": true }
  ], "screenshot": true }
```

Sprawdź: w stanie są obiekty sceny docelowej.

Przy przesuniętej kamerze: `ekran = świat - kamera + rozmiar_ekranu / 2`.

## Konkretny poziom

```json
{ "project": "mojagra", "frames": 60, "scene": "scenes/level2.scene.json", "screenshot": true }
```

## Przejście całego poziomu

Układaj wejście krok po kroku: dodaj jeden przedział, uruchom, odczytaj pozycję, dopisz następny.
Aby sprawdzić samą logikę drzwi lub monety, zrób tymczasową kopię sceny (np.
`scenes/test.scene.json`) z graczem ustawionym tuż obok celu, uruchom ją przez `scene`, a potem usuń.

## Stabilność

```json
{ "project": "mojagra", "frames": 1800, "seed": 3 }
```

30 sekund bez wejścia: brak błędów w logu (wychwytuje błędy w timerach i przy usuwaniu obiektów).
