// Tło: gwiazdy w trzech warstwach, rysowane pod wszystkimi obiektami.

var stars = []

func start() {
  for i in range(90) {
    var depth = i % 3 + 1
    push(stars, { x: random(0, screen_width()), y: random(0, screen_height()), depth: depth })
  }
}

func update(dt) {
  for s in stars {
    s.y += s.depth * 35 * dt
    if s.y > screen_height() {
      s.y = 0
      s.x = random(0, screen_width())
    }
  }
}

func draw() {
  var shades = ["#475569", "#94a3b8", "#f8fafc"]
  for s in stars {
    draw_rect(s.x, s.y, s.depth, s.depth, shades[s.depth - 1])
  }
}
