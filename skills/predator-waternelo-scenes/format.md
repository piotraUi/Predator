# Format projektu i sceny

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
  "font": "nunito", "fullscreen": false }
```

`font`, `fullscreen` i `icon` są opcjonalne. `font`: domyślna czcionka gry (pusta = `pixel`).
`fullscreen`: start na pełnym ekranie. `icon`: ścieżka PNG w projekcie (np. `"assets/ikona.png"`), ikona
pliku .exe.

## Scena

```json
{
  "background": "#1d2b3a",
  "gravity": [0, 900],
  "camera": [320, 180],
  "script": "scripts/level.wl",
  "entities": [
    {
      "name": "Gracz", "tags": ["player"],
      "x": 100, "y": 100, "w": 16, "h": 24, "rotation": 0, "visible": true, "layer": 0,
      "sprite": { "shape": "rect", "color": "#38bdf8", "image": "", "frameWidth": 0, "frameHeight": 0, "frame": 0 },
      "text": { "value": "", "color": "#ffffff", "size": 1 },
      "body": { "type": "dynamic", "gravity": true, "bounce": 0, "solid": true },
      "script": "scripts/player.wl",
      "props": { "speed": 160 }
    }
  ]
}
```

| Pole sceny | Znaczenie |
|---|---|
| `background` | kolor tła |
| `gravity` | `[gx, gy]` |
| `camera` | środek widoku; domyślnie środek ekranu |
| `script` | skrypt sceny (te same wywołania zwrotne, bez `self`) |
| `uiTheme` | domyślny motyw interfejsu (`dark light neon wood candy retro glass`) |
| `entities` | lista obiektów |

| Pole obiektu | Znaczenie |
|---|---|
| `name` | jedyne wymagane |
| `tags` | lista napisów; `has_tag`, `find_all` |
| `x`, `y` | środek |
| `w`, `h` | domyślnie 32 |
| `rotation` | stopnie |
| `visible` | bool |
| `layer` | warstwa rysowania |
| `sprite.shape` | `rect` lub `circle` |
| `sprite.color` | kolor |
| `sprite.image` | np. `assets/hero.png`; niepusty zastępuje kształt |
| `sprite.frameWidth`, `frameHeight`, `frame` | siatka klatek (gdy > 0) i numer klatki |
| `text.value`, `color`, `size`, `font` | napis wyśrodkowany na obiekcie; `size` 1 = 16 px (może być ułamkiem), `font` pusty = domyślna gry |
| `ui` | element interfejsu na ekranie, patrz [gui.md](gui.md) |
| `body.type` | `static`, `dynamic`, `kinematic` |
| `body.gravity` | czy działa grawitacja |
| `body.bounce` | sprężystość |
| `body.solid` | `false` = czujnik |
| `script` | ścieżka skryptu |
| `props` | własne dane, w skrypcie `self.props` |

Mapa przekazana do `spawn(...)` w skrypcie ma te same pola co obiekt.

## Animacja klatkowa

Obraz z klatkami 16x24 ułożonymi w siatkę:

```json
{ "name": "Gracz", "x": 100, "y": 100, "w": 16, "h": 24,
  "sprite": { "image": "assets/hero.png", "frameWidth": 16, "frameHeight": 24, "frame": 0 },
  "script": "scripts/anim.wl" }
```

`scripts/anim.wl`:

```
var clock = 0

func update(dt) {
  clock += dt
  self.frame = int(clock * 8) % 4
}
```

Nie wskazuj w `image` pliku, którego nie ma: `check` zgłosi brak. Bez grafik używaj kształtów.
