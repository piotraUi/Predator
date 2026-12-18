// Wrogowie: drony lecą falą, strzelcy zawisają i strzelają, boss atakuje salwami.

var kind = self.props.kind or "drone"
var hp = self.props.hp or 1
var clock = random(0, 6)
var shoot_clock = random(1, 2.2)
var flash = 0
var speed = 80 + (game.wave or 1) * 7
var hover_y = random(70, 220)
var base_x = self.x
var volleys = 0

func start() {
  self.props.max_hp = hp
}

func fire(vx, vy) {
  spawn({
    name: "Kula wroga", tags: ["enemy_bullet"], x: self.x, y: self.y + self.h / 2, w: 9, h: 9, layer: 4,
    vx: vx, vy: vy,
    sprite: { shape: "circle", color: "#fb7185" },
    body: { type: "kinematic", solid: false },
    script: "scripts/bullet.wl"
  })
}

func aim(power) {
  var hero = find("Gracz")
  if hero == nil { return }
  var dx = hero.x - self.x
  var dy = hero.y - self.y
  var length = sqrt(dx * dx + dy * dy)
  if length > 0 { fire(dx / length * power, dy / length * power) }
}

func update(dt) {
  if game.state != "play" { return }
  clock += dt
  if flash > 0 {
    flash -= dt
    self.visible = int(flash * 30) % 2 == 0
    if flash <= 0 { self.visible = true }
  }
  if kind == "drone" {
    self.y += speed * dt
    self.x = clamp(base_x + sin(clock * 2.4) * 55, 16, screen_width() - 16)
  } else if kind == "gunner" {
    if self.y < hover_y {
      self.y += speed * dt
    } else {
      self.x = clamp(base_x + sin(clock * 1.2) * 80, 20, screen_width() - 20)
      shoot_clock -= dt
      if shoot_clock <= 0 {
        shoot_clock = max(0.9, 2.4 - game.wave * 0.1)
        aim(170 + game.wave * 6)
        tone(220, 0.08, "square")
      }
    }
  } else {
    if self.y < 130 {
      self.y += 70 * dt
    } else {
      self.x = screen_width() / 2 + sin(clock * 0.8) * 150
      shoot_clock -= dt
      if shoot_clock <= 0 {
        shoot_clock = 1.1
        volleys += 1
        if volleys % 3 == 0 {
          for i in range(-4, 5) { fire(i * 55, 190) }
        } else {
          aim(230)
          fire(-90, 200)
          fire(90, 200)
        }
        tone(150, 0.12, "square")
      }
    }
  }
  if self.y > screen_height() + 30 { self.destroy() }
}

func damage(amount) {
  if not self.alive { return }
  hp -= amount
  self.props.hp = hp
  if hp > 0 {
    flash = 0.12
    tone(500, 0.03, "triangle")
    return
  }
  var points = 100
  if kind == "gunner" { points = 250 }
  if kind == "boss" { points = 2000 }
  game.score += points
  var amount_of_sparks = 14
  if kind == "boss" {
    amount_of_sparks = 60
    shake(12, 0.7)
    drop("heart", self.x - 30)
    drop("triple", self.x + 30)
  } else {
    shake(3, 0.15)
    if random() < 0.13 { drop(choice(["triple", "shield", "heart"]), self.x) }
  }
  sfx("explode")
  spawn({ name: "Wybuch", x: self.x, y: self.y, script: "scripts/boom.wl", props: { amount: amount_of_sparks } })
  self.destroy()
}

func drop(bonus, x) {
  var color = "#facc15"
  var letter = "3"
  if bonus == "shield" {
    color = "#22d3ee"
    letter = "T"
  }
  if bonus == "heart" {
    color = "#f43f5e"
    letter = "+"
  }
  spawn({
    name: "Bonus", tags: ["bonus"], x: x, y: self.y, w: 22, h: 22, layer: 4, vy: 90,
    sprite: { shape: "circle", color: color },
    text: { value: letter, color: "#0f172a" },
    body: { type: "kinematic", solid: false },
    script: "scripts/bonus.wl", props: { kind: bonus }
  })
}

func on_collision(other) {
  if other.has_tag("bullet") and self.y > -10 {
    other.destroy()
    damage(1)
  }
}
