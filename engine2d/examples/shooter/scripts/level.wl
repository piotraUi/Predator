// Skrypt sceny: fale wrogów, wynik, rekord i napisy.

var to_spawn = 0
var spawn_clock = 0
var pause = 0
var banner = 0

func start() {
  game.state = "title"
  game.score = 0
  game.wave = 0
  game.hp = 3
}

func begin() {
  game.state = "play"
  sfx("powerup")
  next_wave()
}

func next_wave() {
  game.wave += 1
  banner = 2
  spawn_clock = 1
  pause = 0
  if game.wave % 5 == 0 {
    to_spawn = 0
    spawn_boss()
  } else {
    to_spawn = 4 + game.wave * 2
  }
}

func spawn_enemy() {
  var kind = "drone"
  if game.wave >= 2 and random() < 0.28 { kind = "gunner" }
  var image = "assets/drone.png"
  var size = 28
  var hp = 1
  if kind == "gunner" {
    image = "assets/gunner.png"
    size = 34
    hp = 3
  }
  spawn({
    name: "Wróg", tags: ["enemy"], x: random(40, screen_width() - 40), y: -24, w: size, h: size, layer: 3,
    sprite: { image: image },
    script: "scripts/enemy.wl",
    body: { type: "kinematic", solid: false },
    props: { kind: kind, hp: hp }
  })
}

func spawn_boss() {
  var hp = 30 + game.wave * 6
  spawn({
    name: "Boss", tags: ["enemy", "boss"], x: screen_width() / 2, y: -60, w: 96, h: 72, layer: 3,
    sprite: { image: "assets/boss.png" },
    script: "scripts/enemy.wl",
    body: { type: "kinematic", solid: false },
    props: { kind: "boss", hp: hp }
  })
}

func update(dt) {
  if game.state == "title" {
    if pressed("space") or pressed("enter") or mouse_pressed(0) { begin() }
    return
  }
  if game.state == "over" {
    pause += dt
    if pause > 1 and (pressed("enter") or pressed("space") or mouse_pressed(0)) { restart() }
    return
  }
  if game.hp <= 0 {
    game_over()
    return
  }
  banner -= dt
  if to_spawn > 0 {
    spawn_clock -= dt
    if spawn_clock <= 0 {
      spawn_enemy()
      to_spawn -= 1
      spawn_clock = max(0.35, 1.3 - game.wave * 0.09)
    }
  } else if len(find_all("enemy")) == 0 {
    pause += dt
    if pause > 1.2 { next_wave() }
  }
}

func game_over() {
  game.state = "over"
  pause = 0
  if game.score > load("best", 0) {
    save("best", game.score)
    game.record = true
  } else {
    game.record = false
  }
}

func centered(line, y, color, size) {
  ui_text(line, (screen_width() - len(line) * 8 * size) / 2, y, color, size)
}

func draw() {
  if game.state == "title" {
    ui_rect(40, 150, 400, 300, "#020617d8")
    centered("GWIEZDNY", 180, "#38bdf8", 4)
    centered("OBROŃCA", 244, "#f472b6", 4)
    centered("Strzałki / WASD: lot", 330, "#e2e8f0", 1)
    centered("Spacja (przytrzymaj): ogień", 352, "#e2e8f0", 1)
    centered("Rekord: " + load("best", 0), 384, "#facc15", 1)
    if int(time() * 2) % 2 == 0 { centered("Naciśnij spację", 416, "#4ade80", 1) }
    return
  }
  ui_text("Wynik: " + game.score, 10, 8, "#fde68a")
  ui_text("Fala: " + game.wave, screen_width() - 80, 8, "#93c5fd")
  for i in range(game.hp) {
    ui_rect(10 + i * 20, 30, 14, 8, "#f43f5e")
  }
  var boss = find("Boss")
  if boss != nil and boss.props.max_hp != nil {
    ui_rect(90, 48, 300, 10, "#1e293b")
    ui_rect(90, 48, 300 * max(0, boss.props.hp) / boss.props.max_hp, 10, "#ef4444")
  }
  if banner > 0 and game.state == "play" {
    var line = "Fala " + game.wave
    if game.wave % 5 == 0 { line = "UWAGA: BOSS!" }
    centered(line, 270, "#ffffff", 3)
  }
  if game.state == "over" {
    ui_rect(60, 210, 360, 190, "#020617e0")
    centered("Koniec gry", 232, "#f87171", 3)
    centered("Wynik: " + game.score, 296, "#fde68a", 2)
    if game.record {
      centered("Nowy rekord!", 336, "#4ade80", 1)
    } else {
      centered("Rekord: " + load("best", 0), 336, "#94a3b8", 1)
    }
    centered("Enter: jeszcze raz", 368, "#e2e8f0", 1)
  }
}
