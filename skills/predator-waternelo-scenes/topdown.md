# Przepis: widok z góry

Grawitacja `[0, 0]`, ściany `static`, gracz i przeciwnik `dynamic` (ściany ich zatrzymują, a między sobą
tylko zgłaszają kolizję).

## scenes/main.scene.json

```json
{
  "background": "#14532d",
  "gravity": [0, 0],
  "camera": [320, 180],
  "entities": [
    { "name": "Gracz", "tags": ["player"], "x": 80, "y": 180, "w": 16, "h": 16, "layer": 2,
      "sprite": { "shape": "circle", "color": "#38bdf8" },
      "body": { "type": "dynamic", "gravity": false, "solid": true },
      "script": "scripts/player.wl", "props": { "speed": 130 } },
    { "name": "Straznik", "tags": ["enemy"], "x": 540, "y": 180, "w": 18, "h": 18, "layer": 1,
      "sprite": { "shape": "rect", "color": "#ef4444" },
      "body": { "type": "dynamic", "gravity": false, "solid": true },
      "script": "scripts/chaser.wl", "props": { "speed": 60, "sight": 200 } },
    { "name": "Gora", "x": 320, "y": 8, "w": 640, "h": 16,
      "sprite": { "shape": "rect", "color": "#3f3f46" }, "body": { "type": "static", "solid": true } },
    { "name": "Dol", "x": 320, "y": 352, "w": 640, "h": 16,
      "sprite": { "shape": "rect", "color": "#3f3f46" }, "body": { "type": "static", "solid": true } },
    { "name": "Lewa", "x": 8, "y": 180, "w": 16, "h": 328,
      "sprite": { "shape": "rect", "color": "#3f3f46" }, "body": { "type": "static", "solid": true } },
    { "name": "Prawa", "x": 632, "y": 180, "w": 16, "h": 328,
      "sprite": { "shape": "rect", "color": "#3f3f46" }, "body": { "type": "static", "solid": true } },
    { "name": "Murek", "x": 320, "y": 180, "w": 24, "h": 140,
      "sprite": { "shape": "rect", "color": "#3f3f46" }, "body": { "type": "static", "solid": true } }
  ]
}
```

## scripts/player.wl

Ruch w 8 kierunkach bez przyspieszenia po skosie.

```
var speed = 130

func start() {
  speed = self.props.speed or speed
}

func update(dt) {
  var dx = 0
  var dy = 0
  if key("left") or key("a") { dx -= 1 }
  if key("right") or key("d") { dx += 1 }
  if key("up") or key("w") { dy -= 1 }
  if key("down") or key("s") { dy += 1 }
  if dx != 0 and dy != 0 {
    dx *= 0.7071
    dy *= 0.7071
  }
  self.vx = dx * speed
  self.vy = dy * speed
}
```

## scripts/chaser.wl

```
var speed = 60
var sight = 200

func start() {
  speed = self.props.speed or speed
  sight = self.props.sight or sight
}

func update(dt) {
  self.vx = 0
  self.vy = 0
  var target = find("Gracz")
  if target == nil { return }
  var d = distance(self.x, self.y, target.x, target.y)
  if d > 1 and d < sight {
    self.vx = (target.x - self.x) / d * speed
    self.vy = (target.y - self.y) / d * speed
  }
}

func on_collision(other) {
  if other.has_tag("player") { restart() }
}
```

## Warianty

- Duża mapa: w `update` gracza `camera(self.x, self.y)`.
- Klucz i drzwi: klucz ustawia `game.has_key = true`; drzwi (`static`) w `update` sprawdzają flagę i
  wołają `self.destroy()`. Flagę zeruj w `start()` skryptu sceny.
- Interakcja klawiszem: `if self.touching(npc) and pressed("e") { ... }`. Uwaga: solidne obiekty
  zatrzymują się na krawędzi, więc strefę rozmowy zrób osobnym, większym obiektem bez `body`.
