// Flaga na końcu poziomu.

var reached = false
var wave = 0

func update(dt) {
  wave += dt * 5
  self.frame = int(wave) % 2
}

func on_collision(other) {
  if reached or not other.has_tag("player") { return }
  reached = true
  other.call("win")
  sfx("powerup")
  shake(2, 0.2)
  var next = self.props.next or "end"
  after(1.2, func() {
    if next == "end" { game.won = true }
    load_scene(next)
  })
}
