// Statek gracza.

var speed = self.props.speed or 270
var reload = 0
var triple = 0
var shield = 0
var invulnerable = 0

func shot(x, vx) {
  spawn({
    name: "Pocisk", tags: ["bullet"], x: x, y: self.y - 22, w: 5, h: 14, layer: 2,
    vx: vx, vy: -560,
    sprite: { color: "#fde047" },
    body: { type: "kinematic", solid: false },
    script: "scripts/bullet.wl"
  })
}

func update(dt) {
  if game.state != "play" {
    self.vx = 0
    self.vy = 0
    return
  }
  var mx = 0
  var my = 0
  if key("left") or key("a") { mx -= 1 }
  if key("right") or key("d") { mx += 1 }
  if key("up") or key("w") { my -= 1 }
  if key("down") or key("s") { my += 1 }
  self.x = clamp(self.x + mx * speed * dt, 20, screen_width() - 20)
  self.y = clamp(self.y + my * speed * dt, screen_height() * 0.45, screen_height() - 24)
  self.frame = 0
  if mx < 0 { self.frame = 1 }
  if mx > 0 { self.frame = 2 }

  reload -= dt
  triple = max(0, triple - dt)
  shield = max(0, shield - dt)
  if (key("space") or mouse_down(0)) and reload <= 0 {
    reload = 0.19
    shot(self.x, 0)
    if triple > 0 {
      shot(self.x - 10, -120)
      shot(self.x + 10, 120)
    }
    sfx("laser")
  }
  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 14) % 2 == 0
  }
}

func draw() {
  if shield > 0 and (shield > 2 or int(shield * 8) % 2 == 0) {
    for i in range(24) {
      var angle = i * PI / 12 + time() * 2
      draw_circle(self.x + cos(angle) * 28, self.y + sin(angle) * 28, 2, "#67e8f9")
    }
  }
  if game.state == "play" {
    draw_circle(self.x, self.y + 21 + random(0, 3), random(2, 5), "#fb923c")
  }
}

func hurt() {
  if invulnerable > 0 or game.state != "play" { return }
  if shield > 0 {
    shield = 0
    invulnerable = 0.8
    sfx("hit")
    return
  }
  game.hp -= 1
  triple = 0
  invulnerable = 1.6
  shake(9, 0.4)
  sfx("hit")
  if game.hp <= 0 {
    spawn({ name: "Wybuch", x: self.x, y: self.y, script: "scripts/boom.wl", props: { amount: 40 } })
    self.visible = false
    self.x = -500
  }
}

func collect(kind) {
  sfx("powerup")
  if kind == "triple" { triple = 9 }
  if kind == "shield" { shield = 9 }
  if kind == "heart" {
    if game.hp < 5 { game.hp += 1 } else { game.score += 250 }
  }
}

func on_collision(other) {
  if other.has_tag("enemy_bullet") {
    other.destroy()
    hurt()
  } else if other.has_tag("enemy") {
    hurt()
    if not other.has_tag("boss") { other.call("damage", 99) }
  }
}
