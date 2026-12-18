// Ekran końcowy: wynik, rekordy i nowa gra.

var best_coins = 0
var best_time = nil
var record = false

func start() {
  best_coins = load("best_coins", 0)
  best_time = load("best_time", nil)
  if game.won {
    var seconds = int(game.total_time or 0)
    if best_time == nil or seconds < best_time {
      best_time = seconds
      record = true
      save("best_time", seconds)
    }
    sfx("powerup")
  }
  if (game.coins or 0) > best_coins {
    best_coins = game.coins
    save("best_coins", best_coins)
  }
}

func update(dt) {
  if pressed("enter") or pressed("space") or mouse_pressed(0) {
    if time() > 0.5 {
      game.lives = 0
      load_scene("level1")
    }
  }
}

func draw() {
  if game.won {
    ui_text("Brawo! Wygrana!", 200, 60, "#4ade80", 2)
  } else {
    ui_text("Koniec gry", 240, 60, "#f87171", 2)
  }
  ui_text("Monety: " + (game.coins or 0), 260, 120, "#fde68a")
  if game.won { ui_text("Czas: " + int(game.total_time or 0) + " s", 260, 142) }
  ui_text("Najwięcej monet: " + best_coins, 236, 172, "#94a3b8")
  if best_time != nil { ui_text("Najlepszy czas: " + best_time + " s", 236, 192, "#94a3b8") }
  if record { ui_text("Nowy rekord czasu!", 248, 214, "#facc15") }
  if int(time() * 2) % 2 == 0 { ui_text("Naciśnij Enter, aby zagrać ponownie", 180, 314, "#e2e8f0") }
}
