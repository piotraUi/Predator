# Przepis: platformówka

Ekran 640x360, poziom szeroki na 1280 px, kamera śledzi gracza.

## scenes/main.scene.json

```json
{
  "background": "#1d2b3a",
  "gravity": [0, 900],
  "camera": [320, 180],
  "entities": [
    { "name": "Gracz", "tags": ["player"], "x": 60, "y": 300, "w": 16, "h": 24, "layer": 2,
      "sprite": { "shape": "rect", "color": "#38bdf8" },
      "body": { "type": "dynamic", "gravity": true, "bounce": 0, "solid": true },
      "script": "scripts/player.wl", "props": { "speed": 160, "jump": 360, "levelWidth": 1280 } },
    { "name": "Ziemia", "tags": ["ground"], "x": 640, "y": 344, "w": 1280, "h": 32,
      "sprite": { "shape": "rect", "color": "#475569" },
      "body": { "type": "static", "solid": true } },
    { "name": "Platforma", "tags": ["ground"], "x": 260, "y": 280, "w": 96, "h": 16,
      "sprite": { "shape": "rect", "color": "#64748b" },
      "body": { "type": "static", "solid": true } },
    { "name": "SciankaLewa", "x": -8, "y": 180, "w": 16, "h": 360,
      "body": { "type": "static", "solid": true } },
    { "name": "Wrog", "tags": ["enemy"], "x": 520, "y": 320, "w": 16, "h": 16, "layer": 1,
      "sprite": { "shape": "rect", "color": "#ef4444" },
      "body": { "type": "kinematic", "solid": false },
      "script": "scripts/enemy.wl", "props": { "speed": 50, "range": 80 } }
  ]
}
```

## scripts/player.wl

```
var speed = 160
var jump = 360
var level_width = 640
var spawn_x = 0
var spawn_y = 0

func start() {
  speed = self.props.speed or speed
  jump = self.props.jump or jump
  level_width = self.props.levelWidth or screen_width()
  spawn_x = self.x
  spawn_y = self.y
}

func respawn() {
  self.x = spawn_x
  self.y = spawn_y
  self.vx = 0
  self.vy = 0
  shake(4, 0.2)
  sfx("hit")
}

func update(dt) {
  var dir = 0
  if key("left") or key("a") { dir -= 1 }
  if key("right") or key("d") { dir += 1 }
  self.vx = dir * speed
  if dir != 0 { self.flip_x = dir < 0 }

  var jump_pressed = pressed("space") or pressed("up") or pressed("w")
  if self.on_ground and jump_pressed {
    self.vy = -jump
    sfx("jump")
  }

  // spadł poza poziom
  if self.y > screen_height() + 64 { respawn() }

  var half = screen_width() / 2
  camera(clamp(self.x, half, level_width - half), screen_height() / 2)
}
```

## scripts/enemy.wl

```
var origin = 0
var span = 80
var speed = 50
var dead = false

func start() {
  origin = self.x
  span = self.props.range or span
  speed = self.props.speed or speed
  self.vx = speed
}

func update(dt) {
  if self.x > origin + span { self.vx = -speed }
  if self.x < origin - span { self.vx = speed }
}

func on_collision(other) {
  if dead or not other.has_tag("player") { return }
  if other.vy > 0 and other.y < self.y - 4 {
    // skok na głowę
    dead = true
    other.vy = -250
    sfx("explode")
    self.destroy()
  } else {
    other.call("respawn")
  }
}
```

## Warianty

- Przepaść: dwa osobne kawałki ziemi z odstępem mniejszym niż zasięg skoku.
- Kolce: obiekt bez `body` z tagiem; skrypt jak u wroga woła `other.call("respawn")`.
- Wygodniejszy skok (czas kojota): trzymaj licznik `coyote`, ustawiaj 0.1 gdy `self.on_ground`,
  zmniejszaj o `dt`, skacz gdy `coyote > 0` i po skoku wyzeruj.
- Krótki skok po puszczeniu klawisza: `if released("space") and self.vy < 0 { self.vy *= 0.5 }`.

Monety i drzwi do następnego poziomu: [ui-levels.md](ui-levels.md).
