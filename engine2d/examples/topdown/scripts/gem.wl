// Kryształ: pulsuje i daje punkty.

var clock = self.x * 0.1

func update(dt) {
  clock += dt * 4
  var size = 18 + sin(clock) * 2
  self.w = size
  self.h = size
}

func on_collision(other) {
  if not other.has_tag("player") { return }
  game.score += 100
  sfx("coin")
  for i in range(6) {
    spawn({
      name: "Iskra", x: self.x, y: self.y, w: 4, h: 4, layer: 6,
      vx: random(-90, 90), vy: random(-90, 90),
      sprite: { color: "#a5f3fc" },
      body: { type: "kinematic", solid: false },
      script: "scripts/spark.wl", props: { life: 0.4 }
    })
  }
  self.destroy()
}
