---
name: predator-waternelo-scenes
description: Format scen Waternelo (*.scene.json), obiekty, fizyka i gotowe przepisy na gry. Używaj przed tworzeniem lub zmianą sceny, gdy użytkownik mówi "dodaj poziom", "nowa scena", "dodaj platformy / ściany / obiekt", "zrób platformówkę", "gra z widokiem z góry", "strzelanka", "menu główne", "przyciski / interfejs / GUI / HUD", "suwak", "ustawienia", "menu pauzy", "zmień czcionkę", "monety / zbieranie przedmiotów", "przejście do następnego poziomu", "fizyka, grawitacja, kolizje nie działają", "level in Waternelo".
---

# Sceny Waternelo

Pełny opis pól: [format.md](format.md). Przepisy z gotowymi plikami:

- [platformer.md](platformer.md) : platformówka, skok, przeciwnik, kamera
- [topdown.md](topdown.md) : widok z góry, ściany, goniący przeciwnik
- [shooter.md](shooter.md) : strzelanka, pociski, fale przeciwników
- [gui.md](gui.md) : interfejs gry (pole `ui`), menu, ustawienia, HUD, pauza, czcionki
- [ui-levels.md](ui-levels.md) : zbieranie, poziomy, zapis

Skrypty opisuje skill `predator-waternelo-script`.

## Minimalna scena

```json
{
  "background": "#1d2b3a",
  "gravity": [0, 900],
  "camera": [320, 180],
  "entities": [
    { "name": "Gracz", "tags": ["player"], "x": 100, "y": 200, "w": 16, "h": 24,
      "sprite": { "shape": "rect", "color": "#38bdf8" },
      "body": { "type": "dynamic", "gravity": true, "bounce": 0, "solid": true },
      "script": "scripts/player.wl", "props": { "speed": 160 } },
    { "name": "Ziemia", "tags": ["ground"], "x": 320, "y": 344, "w": 640, "h": 32,
      "sprite": { "shape": "rect", "color": "#475569" },
      "body": { "type": "static", "solid": true } }
  ]
}
```

## Najważniejsze zasady

- `x,y` to ŚRODEK obiektu; piksele, y rośnie w dół. Lewy górny róg to `x - w/2, y - h/2`.
  Podłoga szeroka na cały ekran 640 ma `x: 320`, nie `x: 0`.
- Wymagane jest tylko `name`. Domyślnie `w` i `h` to 32.
- Bez `sprite` obiekt nie ma kształtu (może mieć sam tekst). Bez `body` nie ma fizyki.
- Ustawiaj jawnie `gravity` sceny i pola `body`, zamiast liczyć na domyślne.
- Plik to czysty JSON: bez komentarzy i przecinków na końcu.

## Fizyka

| `body.type` | Zachowanie | Do czego |
|---|---|---|
| `static` | nieruchomy | ziemia, ściany, platformy |
| `dynamic` | prędkość, grawitacja, zderza się z solid | gracz, skrzynie, chodzący po ziemi |
| `kinematic` | porusza się o `vx,vy`, nic go nie zatrzymuje | pociski, ruchome zagrożenia |
| brak `body` | bez fizyki, kolizje wykrywane na prostokątach | monety, wyjścia, dekoracje, przyciski |

- `solid: false` : czujnik, przenikalny.
- Dwa obiekty `dynamic` NIE blokują się nawzajem, tylko zgłaszają kolizję. Przeszkoda nie do przejścia
  musi być `static` (albo `kinematic`) i `solid`.
- Obiekty `dynamic` steruj przez `vx/vy`. Ręczne ustawianie `x/y` to teleport (np. odrodzenie).
- Skok: wysokość to około `v*v / (2*g)`. Przy `jump = 360` i grawitacji 900 to około 70 px.
  Różnica wysokości między platformami powinna być wyraźnie mniejsza (do ok. 60 px).
  Zasięg w poziomie przy lądowaniu na tej samej wysokości to około `speed * 2 * v / g`.
- Szybkie małe obiekty mogą przeskoczyć cienkie: trzymaj `prędkość / 60` mniejsze niż rozmiar celu.
- Traktuj kolizje jak prostokąty wyrównane do osi: nie opieraj rozgrywki na kształcie koła ani obrocie.

## Mapy kafelków, pochylnie, animacje i cząsteczki

Teren buduje się z kafelków (`tilemaps` w scenie), nie z setek prostokątów. Użytkownik maluje je w edytorze (karta Kafelki: pędzel,
wypełnienie, prostokąt, gumka, warstwy, paleta z arkusza PNG), a ty możesz je napisać w pliku sceny:

```json
"tilemaps": [{ "name": "teren", "x": 0, "y": 0, "tileWidth": 16, "tileHeight": 16, "layer": -1,
  "cols": 4, "data": [0,0,0,0, 0,2,2,0, 1,1,1,1], "solid": [1, 2], "oneWay": [], "slopes": { "3": "ramp-right" },
  "colors": { "1": "#8b5a2b", "2": "#4ade80", "3": "#8b5a2b" } }]
```
- Id 0 to pustka, id od 1: numer kafelka w arkuszu (`image`, kafelki wierszami) albo kolor z `colors`. `solid` blokuje, `oneWay` to platformy
  jednokierunkowe. Układ prostszy do pisania: `rows` (napisy) + `legend` (znak -> id).
- **Pochylnie**: `"slopes": {"3": "ramp-right"}`. Kształty: `ramp-right` (45 stopni w górę w prawo), `ramp-left`, a łagodna rampa to dwa kafelki
  obok siebie: `ramp-right-low` + `ramp-right-high` (albo `ramp-left-high` + `ramp-left-low`); własny kształt to `[wysokość lewej krawędzi, prawej]` (0-1).
  Gracz i ciała z fizyką wchodzą po nich płynnie i stoją bez drżenia, skok z rampy działa. Pochylnia z obiektu: `body: {"type":"static","slope":"ramp-right"}`.
  Pochylnie działają przy grawitacji w dół; w widoku z góry to zwykłe bloki. Pod pochylnią jest płaski sufit.
- **Schody**: `body.step` (px) pozwala ciału samo wejść na stopnie niższe niż ta wartość (np. 8).
- **Animacje**: `sprite.clips` `{"bieg": {"frames":[2,3,4], "fps":10, "loop":true}}` + `sprite.anim`; w skrypcie `self.play("bieg")`. Karta Animacje w edytorze
  układa klipy z klatek arkusza z podglądem.
- **Cząsteczki**: pole obiektu `"emitter": {"asset": "particles/ogien.json"}` albo wprost `{"rate": 40, "life": [0.5, 1], "color": "#fbbf24", "gravity": -30}`;
  ze skryptu `particles("particles/ogien.json", x, y)`, `burst`, `emitter`. Karta Cząsteczki ma ogień, iskry, dym, kurz i magię z podglądem.
- Edytor: zaznaczanie wielu obiektów (ramka, Shift), Ctrl+C/X/V także między scenami, wyrównywanie. Szczegóły: `wn_docs` tematy `format` i `script`.

## Przebieg pracy

1. Zaplanuj układ w liczbach (rozmiar ekranu z `project.json`).
2. Zapisz scenę i skrypty, sprawdź projekt.
3. Zrób zrzut ekranu i obejrzyj układ; uruchom z wejściem i sprawdź, że poziom da się przejść
   (skill `predator-waternelo-testing`).
