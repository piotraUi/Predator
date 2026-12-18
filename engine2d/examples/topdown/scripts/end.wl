// Ekran końcowy.

var best = 0
var record = false

func start() {
  best = load("best", 0)
  if (game.score or 0) > best {
    best = game.score
    record = true
    save("best", best)
  }
}

func update(dt) {
  if time() > 0.5 and (pressed("enter") or pressed("space") or mouse_pressed(0)) {
    game.hearts = 0
    load_scene("level1")
  }
}

func draw() {
  if game.won {
    ui_text("Skarb odzyskany!", 192, 70, "#22d3ee", 2)
  } else {
    ui_text("Duchy wygrały...", 192, 70, "#f87171", 2)
  }
  ui_text("Wynik: " + (game.score or 0), 276, 150, "#fde68a")
  ui_text("Rekord: " + best, 276, 176, "#94a3b8")
  if record { ui_text("Nowy rekord!", 272, 206, "#4ade80") }
  if int(time() * 2) % 2 == 0 { ui_text("Naciśnij Enter, aby zagrać ponownie", 180, 290) }
}
