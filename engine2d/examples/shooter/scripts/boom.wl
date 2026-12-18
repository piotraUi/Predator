// Wybuch: chmura iskier rysowana ręcznie (szybciej niż osobne obiekty).

var sparks = []
var life = 0.7

func start() {
  self.layer = 5
  for i in range(self.props.amount or 12) {
    var angle = random(0, PI * 2)
    var power = random(30, 190)
    push(sparks, {
      x: self.x, y: self.y, vx: cos(angle) * power, vy: sin(angle) * power,
      color: choice(["#fde047", "#fb923c", "#f87171", "#ffffff"])
    })
  }
}

func update(dt) {
  life -= dt
  for s in sparks {
    s.x += s.vx * dt
    s.y += s.vy * dt
  }
  if life <= 0 { self.destroy() }
}

func draw() {
  for s in sparks {
    draw_circle(s.x, s.y, max(1, life * 5), s.color)
  }
}
