// Ślimak chodzi między granicami props.left i props.right.

var speed = self.props.speed or 50
var direction = -1
var walk = 0
var dead = false

func update(dt) {
  if dead { return }
  if self.x <= (self.props.left or self.x - 80) { direction = 1 }
  if self.x >= (self.props.right or self.x + 80) { direction = -1 }
  self.vx = direction * speed
  self.flip_x = direction > 0
  walk += dt * 5
  self.frame = int(walk) % 2
}

func squash() {
  if dead { return }
  dead = true
  sfx("explode")
  shake(3, 0.15)
  // Zgnieciony ślimak przestaje być groźny i po chwili znika
  spawn({
    name: "Plama", x: self.x, y: self.y + 7, w: self.w + 4, h: 6, layer: 2,
    sprite: { color: "#a855f7" },
    script: "scripts/popup.wl"
  })
  self.destroy()
}
