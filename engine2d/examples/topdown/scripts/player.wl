// Bohater: ruch w ośmiu kierunkach i zryw, który przepędza duchy.

var speed = self.props.speed or 150
var dir_x = 1
var dir_y = 0
var dash = 0
var cooldown = 0
var invulnerable = 1
var step_clock = 0
var finished = false

func start() {
  self.props.dash_ready = 1
  self.props.dashing = false
  follow_camera(1)
}

func follow_camera(amount) {
  var half_w = screen_width() / 2
  var half_h = screen_height() / 2
  var world_w = self.props.world_w or 1280
  var world_h = self.props.world_h or 720
  var tx = clamp(self.x, half_w, world_w - half_w)
  var ty = clamp(self.y, half_h, world_h - half_h)
  camera(lerp(camera_x(), tx, amount), lerp(camera_y(), ty, amount))
}

func update(dt) {
  if finished {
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
  if mx != 0 or my != 0 {
    var length = sqrt(mx * mx + my * my)
    mx = mx / length
    my = my / length
    dir_x = mx
    dir_y = my
    step_clock += dt * 8
    self.frame = int(step_clock) % 2
    if mx != 0 { self.flip_x = mx < 0 }
  }

  cooldown = max(0, cooldown - dt)
  if pressed("space") and cooldown <= 0 {
    dash = 0.18
    cooldown = 1.1
    sfx("laser")
  }
  if dash > 0 {
    dash -= dt
    self.vx = dir_x * speed * 3.2
    self.vy = dir_y * speed * 3.2
    spawn({
      name: "Smuga", x: self.x, y: self.y, w: 18, h: 18, layer: 2,
      sprite: { shape: "circle", color: "#38bdf880" },
      script: "scripts/spark.wl", props: { life: 0.22 }
    })
  } else {
    self.vx = mx * speed
    self.vy = my * speed
  }
  self.props.dashing = dash > 0
  self.props.dash_ready = 1 - cooldown / 1.1

  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 12) % 2 == 0
  }
  follow_camera(min(1, dt * 6))
}

func hurt(from_x, from_y) {
  if invulnerable > 0 or finished { return }
  game.hearts -= 1
  invulnerable = 1.5
  sfx("hit")
  shake(7, 0.35)
  if game.hearts <= 0 {
    game.won = false
    load_scene("end")
  }
}

func win() {
  finished = true
}
