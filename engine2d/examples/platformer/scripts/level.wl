// Skrypt poziomu: dane gry i napisy na ekranie.

var level_time = 0

func start() {
  if game.lives == nil or game.lives <= 0 {
    game.lives = 3
    game.coins = 0
    game.total_time = 0
  }
  // Zapamiętane na wypadek restartu poziomu klawiszem R
  game.coins_at_start = game.coins
}

func update(dt) {
  level_time += dt
  game.total_time += dt
  if pressed("r") {
    game.coins = game.coins_at_start
    restart()
  }
}

func draw() {
  ui_rect(8, 8, 232, 40, "#0f172ab0")
  for i in range(3) {
    var color = "#475569"
    if i < game.lives { color = "#f43f5e" }
    ui_rect(18 + i * 22, 18, 7, 7, color)
    ui_rect(27 + i * 22, 18, 7, 7, color)
    ui_rect(18 + i * 22, 23, 16, 6, color)
    ui_rect(22 + i * 22, 29, 8, 4, color)
  }
  ui_rect(96, 20, 12, 14, "#facc15")
  ui_text("x " + game.coins, 114, 19, "#fde68a")
  ui_text("Czas: " + int(game.total_time) + " s", 160, 19, "#e2e8f0")
  var title = find("Poziom")
  if title != nil and level_time < 3.5 {
    var name = title.props.title
    var half = len(name) * 8 + 16
    ui_rect(320 - half, 70, half * 2, 64, "#0f172ac0")
    ui_text(name, 320 - len(name) * 8, 76, "#ffffff", 2)
    ui_text("Dojdź do flagi!", 260, 112, "#86efac")
  }
}
