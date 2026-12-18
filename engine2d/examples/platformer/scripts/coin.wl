// Moneta: obraca się i lekko unosi.

var base_y = self.y
var phase = self.x * 0.05

func update(dt) {
  phase += dt * 4
  self.frame = int(phase * 1.5) % 4
  self.y = base_y + sin(phase) * 2
}

func on_collision(other) {
  if not other.has_tag("player") { return }
  game.coins += 1
  sfx("coin")
  spawn({
    name: "Błysk", x: self.x, y: self.y - 10, w: 24, h: 16, layer: 6,
    text: { value: "+1", color: "#fde68a" },
    script: "scripts/popup.wl"
  })
  self.destroy()
}
