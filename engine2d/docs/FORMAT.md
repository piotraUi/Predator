# Format projektu Waternelo

```
mojagra/
  project.json
  scenes/main.scene.json
  scripts/*.wl
  assets/*.png
```

## project.json
```json
{ "name": "Moja gra", "width": 640, "height": 360, "mainScene": "scenes/main.scene.json",
  "font": "nunito", "fullscreen": false, "icon": "assets/ikona.png" }
```
`font` (opcjonalnie): domyślna czcionka gry, pusta = `pixel`. `fullscreen`: start na pełnym ekranie.
`icon`: PNG względem projektu (ikona pliku .exe).
`touch`: sterowanie ekranowe na telefonie (`mode` auto/on/off, `stick`, `buttons`) - patrz SCRIPT.md.
`net`: `{"enabled": true, "maxPlayers": 8, "movement": {"maxSpeed": 270, "bounds": [0,0,640,360]}}` - gra wieloosobowa w Predatorze (pokój na serwerze, skrypty serwera; `movement` to kontrola ruchu, opcje w SCRIPT.md).
`badges`: odznaki gry wieloosobowej `[{"id","name","description","icon","reward"}]` przyznawane przez `give_badge` na serwerze.

## Czcionki
Wszędzie, gdzie można podać czcionkę: identyfikator wbudowanej albo własny plik `assets/nazwa.ttf`.
Wbudowane: `pixel` (domyślna), `inter roboto nunito rubik montserrat open-sans work-sans` (interfejs),
`jetbrains-mono fira-code space-mono roboto-mono` (kod), `press-start vt323 pixelify tiny5 jersey` (pikselowe),
`bebas-neue anton righteous russo-one bungee oswald audiowide` (tytułowe),
`caveat pacifico dancing-script patrick-hand kalam great-vibes` (pismo),
`baloo bangers comic-neue grandstander itim rubik-bubbles` (zabawne).
`size`: 1 = 16 px, może być ułamkiem (0.25-32); dla `pixel` skala jest zaokrąglana do całkowitej.
Nieznana lub uszkodzona czcionka: rysowana jest `pixel`, a w logu pojawia się jedno ostrzeżenie.

## Scena (`*.scene.json`)
```json
{
  "background": "#1d2b3a",
  "gravity": [0, 900],
  "camera": [320, 180],
  "script": "scripts/level.wl",
  "uiTheme": "dark",
  "entities": [
    {
      "name": "Gracz", "tags": ["player"],
      "x": 100, "y": 100, "w": 16, "h": 24, "rotation": 0, "visible": true, "layer": 0,
      "sprite": { "shape": "rect", "color": "#38bdf8", "image": "", "frameWidth": 0, "frameHeight": 0, "frame": 0 },
      "text": { "value": "", "color": "#ffffff", "size": 1, "font": "" },
      "body": { "type": "dynamic", "gravity": true, "bounce": 0, "solid": true },
      "script": "scripts/player.wl",
      "props": { "speed": 160 }
    }
  ]
}
```

Zasady:
- `x,y` to ŚRODEK obiektu; piksele, y w dół. `camera` to środek widoku (domyślnie środek ekranu).
- Wszystkie pola obiektu poza `name` są opcjonalne. Domyślnie w=h=32.
- Brak `sprite`: obiekt niewidoczny kształtem (może mieć tylko tekst). `shape`: `rect` lub `circle`.
  Gdy `image` niepusty, rysowany jest obraz (klatka `frame` z siatki frameWidth x frameHeight, jeśli > 0).
- `text` rysowany wyśrodkowany na obiekcie; `size` to skala czcionki, `font` czcionka (pusta = domyślna gry).
- Brak `body`: obiekt bez fizyki (ale `on_collision` i `touching` działają na prostokątach).
- `body.type`: `dynamic` (prędkość, grawitacja, zderza się z solid), `static` (nieruchomy),
  `kinematic` (porusza się o vx,vy, nic go nie zatrzymuje). `solid:false` = czujnik, przenikalny.
- Dwa obiekty `dynamic` nie blokują się nawzajem (tylko zgłaszają kolizję).
- Skrypt sceny (`script` na poziomie sceny) ma te same wywołania zwrotne, bez `self`.
- Wartości z `props` skrypt czyta przez `self.props`.
- Ścieżki względne od katalogu projektu, z `/`.

## Cząsteczki z danych: pole `emitter` i zasoby `particles/*.json`
Obiekt może sam emitować cząsteczki, bez skryptu. Pole `emitter` ma te same opcje co `burst`/`emitter` w skrypcie
(`count speed angle spread life size size_end color color_end gravity fade shape`, patrz SCRIPT.md) oraz:
`rate` (cząsteczek na sekundę; 0 = bez strumienia), `duration` (s, 0 albo brak = bez końca), `burst` (true: jednorazowy wybuch
`count` cząsteczek po starcie sceny), `offsetX`, `offsetY` (przesunięcie punktu emisji względem środka obiektu) i
`asset`: ścieżka pliku `particles/nazwa.json`, z którego bierze się wartości domyślne (pola obiektu je nadpisują).
```json
{ "name": "Pochodnia", "x": 100, "y": 100, "emitter": { "asset": "particles/ogien.json", "offsetY": -8 } }
```
Plik zasobu to ten sam opis (`{"name":"Ogień","rate":45,"life":[0.5,1],"speed":[20,60],"angle":-90,"spread":40,"size":8,"size_end":1,"color":"#fbbf24","color_end":"#dc2626","gravity":-30}`).
Emiter działa, dopóki obiekt jest na scenie i `visible` (ukryty obiekt nie emituje). Edytor (karta Cząsteczki) ma gotowe efekty:
ogień, iskry, dym, kurz, magia, podgląd na żywo i zapis jako zasób.

## Mapy kafelków w scenie
`tilemaps` (patrz SCRIPT.md, "Mapy kafelków"): edytor (karta Kafelki) zapisuje je jako `data` + `cols`, z listami `solid` (pełne kafelki),
`oneWay` (platformy jednokierunkowe), `slopes` (pochylnie: `{"5": "ramp-right"}`, patrz SCRIPT.md "Pochylnie i schody") i `colors` (kolory kafelków bez obrazu). Starsze mapy z `rows` + `legend` działają bez zmian.

## Interfejs gry (pole `ui`)
Obiekt z polem `ui` to element interfejsu: współrzędne ekranu (kamera i wstrząsy go nie ruszają), rysowany
nad światem i nad `ui_rect`/`ui_text`, bez fizyki (`body` jest pomijane). `x,y` to przesunięcie ŚRODKA
elementu od punktu `anchor`, `w,h` to rozmiar. `layer` ustala kolejność; dzieci panelu są nad panelem.
Napis elementu, czcionka i rozmiar są w `text`.

```json
{ "name": "Start", "x": 0, "y": 20, "w": 200, "h": 48,
  "text": { "value": "Graj", "font": "inter", "size": 1.25, "color": "#ffffff" },
  "ui": { "type": "button", "anchor": "center", "theme": "", "background": "", "hover": "", "pressed": "",
          "border": "", "borderWidth": 0, "radius": 8, "enabled": true, "align": "center", "parent": "" } }
```

| pole `ui` | znaczenie (domyślnie) |
| --- | --- |
| `type` | `button label panel image slider checkbox progress input toggle dropdown list` (`button`) |
| `anchor` | `top-left top top-right left center right bottom-left bottom bottom-right` (`top-left`) |
| `theme` | `dark light neon wood candy retro glass`; pusty: z panelu nadrzędnego, potem `uiTheme` sceny, potem `dark` |
| `background hover pressed border` | kolory; puste biorą się z motywu |
| `borderWidth`, `radius` | grubość ramki (0 = z motywu), zaokrąglenie rogów (brak pola = z motywu) |
| `enabled` | wyłączony element jest wyszarzony i nie reaguje; dotyczy też dzieci panelu (true) |
| `align` | `left center right` (domyślnie zależnie od typu) |
| `parent` | nazwa panelu: położenie względem panelu; dziecko ukrywa się i jest usuwane razem z nim |
| `value min max step` | `slider`, `progress` (domyślnie value=min, 0, 1, 0; `step` 0 = płynnie) |
| `checked` | `checkbox`, `toggle` (false) |
| `items`, `selected` | `dropdown`, `list`: lista napisów i numer od 0 (-1 = brak; domyślnie 0) |
| `placeholder` | `input` (podpowiedź), `dropdown` bez wyboru |
| `image` | PNG: obraz elementu `image`, ikona przycisku, grafika panelu |

- Kolor tekstu: `text.color`; pusty lub brak = z motywu. Czcionka: `text.font`, potem `font` projektu,
  potem czcionka motywu.
- `input`: treść to `text.value`. `slider`, `checkbox`, `toggle`, `dropdown`: `text.value` to podpis w widżecie.
- `panel`: `text.value` to nagłówek panelu.
- Panel zakrywający cały ekran działa jak okno dialogowe: przyciemnia tło, blokuje kliknięcia i klawiaturę
  dla elementów pod nim.
- Kliknięcie w element nie przechodzi do świata. Przepuszczają je tylko `label` i `progress` bez `background`
  i bez funkcji `on_click`.
- Klawiatura: Tab i Shift+Tab przenoszą fokus, Enter i spacja aktywują, strzałki przenoszą fokus (suwak:
  lewo/prawo zmienia wartość, lista: góra/dół wybiera), Escape zamyka rozwijane menu i porzuca pole tekstowe.
  Strzałki dają pierwszy fokus tylko w menu (pauza albo scena bez obiektów z `body`); w trakcie gry
  trzeba zacząć od Tab lub `ui_focus`, a kliknięcie myszą nie zostawia fokusu (poza polem `input`).
