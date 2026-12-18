// Portal do następnej komnaty. Otwiera się po zebraniu wszystkich kryształów.

var active = false
var used = false
var clock = 0

func open() {
  active = true
  self.color = "#22d3ee"
}

func update(dt) {
  if active {
    clock += dt * 6
    var size = 40 + sin(clock) * 5
    self.w = size
    self.h = size
  }
}

func draw() {
  if active {
    draw_circle(self.x, self.y, self.w * 0.3, "#a5f3fc")
    draw_circle(self.x, self.y, self.w * 0.12, "#ffffff")
  }
}

func on_collision(other) {
  if not active or used or not other.has_tag("player") { return }
  used = true
  other.call("win")
  sfx("powerup")
  var next = self.props.next or "end"
  after(0.8, func() {
    if next == "end" { game.won = true }
    load_scene(next)
  })
}
