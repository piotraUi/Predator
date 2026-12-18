# Przepis: menu, HUD, zbieranie, poziomy

Menu, przyciski, HUD i pauzę rób elementami interfejsu (`ui`): pełne, gotowe przykłady są w
[gui.md](gui.md) (menu główne `scenes/menu.scene.json`, HUD i pauza w grze).

- Przycisk działa też przy ruchomej kamerze: współrzędne `ui` to ekran, nie świat.
- Menu startowe: w `project.json` ustaw `"mainScene": "scenes/menu.scene.json"`.
- Kontynuacja z menu: `load_scene(load("level", "level1"))`.

## Prosty licznik

Bez elementów `ui` można rysować w skrypcie sceny, we współrzędnych ekranu:

```
func draw() {
  ui_rect(4, 4, 170, 24, "#00000099")
  ui_text("Monety: " + (game.score or 0), 10, 8, "white", 1)
}
```

## Zbieranie

Obiekt w scenie (bez `body`):

```json
{ "name": "Moneta1", "tags": ["coin"], "x": 260, "y": 256, "w": 12, "h": 12,
  "sprite": { "shape": "circle", "color": "#facc15" }, "script": "scripts/coin.wl" }
```

`scripts/coin.wl`:

```
var taken = false
var base_y = 0

func start() {
  base_y = self.y
}

func update(dt) {
  self.y = base_y + sin(time() * 4) * 3
}

func on_collision(other) {
  if taken or not other.has_tag("player") { return }
  taken = true
  game.score = (game.score or 0) + 1
  sfx("coin")
  self.destroy()
}
```

## Zmiana poziomów

Drzwi otwierają się po zebraniu wszystkich monet. Cel zapisany w `props`.

```json
{ "name": "Drzwi", "tags": ["exit"], "x": 600, "y": 312, "w": 20, "h": 32,
  "sprite": { "shape": "rect", "color": "#7c2d12" },
  "script": "scripts/exit.wl", "props": { "next": "level2" } }
```

`scripts/exit.wl`:

```
var used = false

func update(dt) {
  if len(find_all("coin")) == 0 { self.color = "#22c55e" }
}

func on_collision(other) {
  if used or not other.has_tag("player") { return }
  if len(find_all("coin")) > 0 { return }
  used = true
  sfx("powerup")
  save("level", self.props.next)
  load_scene(self.props.next)
}
```

- `load_scene` przyjmuje ścieżkę (`"scenes/level2.scene.json"`) albo nazwę sceny (`"level2"`).
- Scena docelowa musi istnieć, zanim zaczniesz testować przejście.
- `game` przenosi punkty i życia; zmienne skryptów i obiekty powstają od nowa w każdej scenie.

## Pauza

`paused(true)` / `paused(false)`; `paused()` zwraca stan. Świat staje, a skrypt sceny i interfejs działają
dalej. Menu pauzy: [gui.md](gui.md).
