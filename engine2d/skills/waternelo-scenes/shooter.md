# Przepis: strzelanka pionowa

Statek na dole, pociski i przeciwnicy tworzeni przez `spawn`. Wszystko `kinematic` i `solid: false`:
liczy się tylko wykrywanie kolizji.

## scenes/main.scene.json

```json
{
  "background": "#0b1020",
  "gravity": [0, 0],
  "camera": [320, 180],
  "script": "scripts/level.wl",
  "entities": [
    { "name": "Statek", "tags": ["player"], "x": 320, "y": 330, "w": 24, "h": 16, "layer": 2,
      "sprite": { "shape": "rect", "color": "#38bdf8" },
      "body": { "type": "kinematic", "solid": false },
      "script": "scripts/ship.wl" }
  ]
}
```

## scripts/ship.wl

```
var speed = 220
var cooldown = 0

func shoot() {
  spawn({
    name: "Pocisk", tags: ["bullet"],
    x: self.x, y: self.y - 16, w: 4, h: 10,
    sprite: { shape: "rect", color: "#fde047" },
    body: { type: "kinematic", solid: false },
    script: "scripts/bullet.wl"
  })
  sfx("laser")
}

func update(dt) {
  var dir = 0
  if key("left") or key("a") { dir -= 1 }
  if key("right") or key("d") { dir += 1 }
  self.vx = dir * speed
  self.x = clamp(self.x, self.w / 2, screen_width() - self.w / 2)

  cooldown = max(0, cooldown - dt)
  if key("space") and cooldown == 0 {
    cooldown = 0.2
    shoot()
  }
}
```

## scripts/bullet.wl

```
func start() {
  self.vy = -420
}

func update(dt) {
  if self.y < -20 { self.destroy() }
}
```

## scripts/enemy.wl

```
var dead = false

func start() {
  self.vy = random(50, 100)
}

func update(dt) {
  if self.y > screen_height() + 20 { self.destroy() }
}

func on_collision(other) {
  if dead { return }
  if other.has_tag("bullet") and other.alive {
    dead = true
    other.destroy()
    game.score = (game.score or 0) + 10
    sfx("explode")
    shake(3, 0.15)
    self.destroy()
  } else if other.has_tag("player") {
    dead = true
    save("best", max(game.score or 0, load("best", 0)))
    restart()
  }
}
```

## scripts/level.wl

Skrypt sceny: pojawianie się przeciwników i HUD.

```
func spawn_enemy() {
  spawn({
    name: "Wrog", tags: ["enemy"],
    x: random(20, screen_width() - 20), y: -16, w: 20, h: 20,
    sprite: { shape: "rect", color: "#ef4444" },
    body: { type: "kinematic", solid: false },
    script: "scripts/enemy.wl"
  })
}

func start() {
  game.score = 0
  every(0.9, spawn_enemy)
}

func draw() {
  ui_text("Punkty: " + (game.score or 0), 8, 8, "white", 1)
  ui_text("Rekord: " + load("best", 0), 8, 26, "gray", 1)
}
```

## Warianty

- Celowanie myszą: `var dx = mouse_x() - self.x`, `var dy = mouse_y() - self.y`, podziel przez długość
  (gdy > 0), po `spawn` ustaw `b.vx` i `b.vy` na zwróconym obiekcie.
- Punkty życia przeciwnika: `var hp = 3`, odejmuj przy trafieniu, a każdy pocisk zawsze niszcz.
- Trudność: zamiast `every` licz czas w `update` i skracaj odstęp wraz z `time()`.
- Pocisk szybszy niż około `wysokość_celu * 60` px/s może przeskoczyć cel.
