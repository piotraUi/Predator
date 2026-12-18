// Duch: błąka się po okolicy, a gdy zobaczy bohatera, rusza w pościg.
// Przenika przez ściany. Zryw bohatera odsyła go na chwilę w zaświaty.

var speed = self.props.speed or 62
var home_x = self.x
var home_y = self.y
var target_x = self.x
var target_y = self.y
var think = 0
var gone = 0
var float_clock = random(0, 6)

func update(dt) {
  float_clock += dt * 4
  if gone > 0 {
    gone -= dt
    if gone <= 0 {
      self.x = home_x
      self.y = home_y
      self.visible = true
    }
    return
  }
  var hero = find("Gracz")
  var chasing = hero != nil and distance(self.x, self.y, hero.x, hero.y) < (self.props.sight or 170)
  think -= dt
  if chasing {
    target_x = hero.x
    target_y = hero.y
  } else if think <= 0 {
    think = random(1.2, 2.8)
    target_x = home_x + random(-110, 110)
    target_y = home_y + random(-90, 90)
  }
  var dx = target_x - self.x
  var dy = target_y - self.y
  var length = sqrt(dx * dx + dy * dy)
  var pace = speed * 0.6
  if chasing { pace = speed }
  if length > 4 {
    self.vx = dx / length * pace
    self.vy = dy / length * pace + sin(float_clock) * 14
    self.flip_x = dx < 0
  } else {
    self.vx = 0
    self.vy = sin(float_clock) * 14
  }
  if chasing { self.frame = 1 } else { self.frame = 0 }
}

func on_collision(other) {
  if gone > 0 or not other.has_tag("player") { return }
  if other.props.dashing {
    gone = 5
    self.visible = false
    self.vx = 0
    self.vy = 0
    game.score += 50
    sfx("explode")
    shake(4, 0.2)
    for i in range(10) {
      spawn({
        name: "Iskra", x: self.x, y: self.y, w: 5, h: 5, layer: 6,
        vx: random(-120, 120), vy: random(-120, 120),
        sprite: { shape: "circle", color: "#e9d5ff" },
        body: { type: "kinematic", solid: false },
        script: "scripts/spark.wl", props: { life: 0.5 }
      })
    }
  } else {
    other.call("hurt", self.x, self.y)
  }
}
