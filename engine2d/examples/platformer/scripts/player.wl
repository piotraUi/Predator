// Sterowanie bohaterem: bieg, skok z "czasem kojota" i buforem, deptanie wrogów.

var speed = self.props.speed or 180
var jump_power = self.props.jump or 450
var coyote = 0      // jeszcze chwilę po zejściu z krawędzi można skoczyć
var buffer = 0      // skok naciśnięty tuż przed lądowaniem też się liczy
var invulnerable = 0
var walk = 0
var fall_speed = 0
var spawn_x = self.x
var spawn_y = self.y
var finished = false

func start() {
  follow_camera(1)
}

func follow_camera(amount) {
  var half = screen_width() / 2
  var limit = self.props.level_width or 2400
  var target = clamp(self.x + (self.props.look or 0), half, limit - half)
  camera(lerp(camera_x(), target, amount), screen_height() / 2)
}

func update(dt) {
  if finished {
    self.vx = lerp(self.vx, 0, min(1, dt * 8))
    self.frame = 0
    return
  }
  var move = 0
  if key("left") or key("a") { move -= 1 }
  if key("right") or key("d") { move += 1 }
  var grip = 16
  if not self.on_ground { grip = 10 }
  self.vx = lerp(self.vx, move * speed, min(1, dt * grip))
  if move != 0 {
    self.flip_x = move < 0
    self.props.look = lerp(self.props.look or 0, move * 60, min(1, dt * 2))
  }

  if self.on_ground { coyote = 0.1 } else { coyote -= dt }
  if pressed("space") or pressed("up") or pressed("w") { buffer = 0.12 } else { buffer -= dt }
  if buffer > 0 and coyote > 0 {
    self.vy = -jump_power
    buffer = 0
    coyote = 0
    sfx("jump")
  }
  if self.vy < -120 and (released("space") or released("up") or released("w")) {
    self.vy = self.vy * 0.5
  }
  if self.vy > 620 { self.vy = 620 }
  fall_speed = self.vy

  // Animacja: 0 stoi, 1-2 biegnie, 3 w powietrzu
  if not self.on_ground {
    self.frame = 3
  } else if move != 0 {
    walk += dt * 10
    self.frame = 1 + int(walk) % 2
  } else {
    self.frame = 0
  }

  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 12) % 2 == 0
  }
  if self.y > screen_height() + 60 { hurt(true) }
  follow_camera(min(1, dt * 8))
}

func hurt(fell) {
  if invulnerable > 0 and not fell { return }
  game.lives -= 1
  sfx("hit")
  shake(6, 0.35)
  if game.lives <= 0 {
    game.won = false
    load_scene("end")
    return
  }
  invulnerable = 1.6
  if fell {
    self.x = spawn_x
    self.y = spawn_y
    self.vx = 0
    self.vy = 0
    self.props.look = 0
  } else {
    self.vy = -280
  }
}

func win() {
  finished = true
}

func on_collision(other) {
  if finished { return }
  if other.has_tag("enemy") {
    if (fall_speed > 30 or self.vy > 30) and self.y < other.y - 6 {
      other.call("squash")
      self.vy = -330
      if key("space") or key("up") or key("w") { self.vy = -430 }
    } else {
      hurt(false)
    }
  } else if other.has_tag("spike") {
    hurt(false)
  } else if other.has_tag("checkpoint") and spawn_x < other.x {
    spawn_x = other.x
    spawn_y = other.y - 8
    other.color = "#4ade80"
    sfx("powerup")
  }
}
