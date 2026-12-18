// Skrypt komnaty: licznik kryształów, portal, napisy i koniec gry.

var total = 0
var open = false
var banner = 3.5

func start() {
  if game.hearts == nil or game.hearts <= 0 {
    game.hearts = 3
    game.score = 0
  }
  total = len(find_all("gem"))
}

func update(dt) {
  banner -= dt
  if not open and len(find_all("gem")) == 0 {
    open = true
    banner = 3
    sfx("powerup")
    var portal = find("Portal")
    if portal != nil { portal.call("open") }
  }
  if pressed("r") {
    game.hearts = 0
    restart()
  }
}

func draw() {
  var left = len(find_all("gem"))
  ui_rect(8, 8, 250, 40, "#020617c0")
  for i in range(3) {
    var color = "#334155"
    if i < game.hearts { color = "#f43f5e" }
    ui_rect(18 + i * 22, 18, 7, 7, color)
    ui_rect(27 + i * 22, 18, 7, 7, color)
    ui_rect(18 + i * 22, 23, 16, 6, color)
    ui_rect(22 + i * 22, 29, 8, 4, color)
  }
  ui_text("Kryształy: " + (total - left) + "/" + total, 96, 19, "#67e8f9")
  ui_rect(520, 8, 112, 40, "#020617c0")
  ui_text("Wynik: " + game.score, 530, 19, "#fde68a")

  var hero = find("Gracz")
  if hero != nil {
    var ready = hero.props.dash_ready or 0
    ui_rect(8, 340, 104, 12, "#020617c0")
    var color = "#38bdf8"
    if ready < 1 { color = "#475569" }
    ui_rect(10, 342, 100 * ready, 8, color)
    ui_text("Zryw (spacja)", 120, 338, "#94a3b8")
  }

  if banner > 0 {
    var line = "Zbierz wszystkie kryształy!"
    if open { line = "Portal otwarty! Biegnij do niego!" }
    ui_rect(150, 62, 340, 32, "#020617d0")
    ui_text(line, 320 - len(line) * 4, 70, "#ffffff")
  }
}
