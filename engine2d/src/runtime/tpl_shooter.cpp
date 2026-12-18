// Szablon "shooter": kosmiczna strzelanka z falami wrogów, bossem i ulepszeniami.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        const char* LevelScript = R"WL(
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

// Napis wyśrodkowany w poziomie; font opcjonalny (domyślnie czcionka gry)
func centered(line, y, color, size, font) {
  ui_text(line, (screen_width() - text_width(line, size, font)) / 2, y, color, size, font)
}

func draw() {
  if game.state == "title" {
    ui_rect(40, 150, 400, 300, "#020617d8")
    centered("GWIEZDNY", 178, "#38bdf8", 3, "audiowide")
    centered("OBROŃCA", 240, "#f472b6", 3, "audiowide")
    centered("Strzałki / WASD: lot", 330, "#e2e8f0", 1)
    centered("Spacja (przytrzymaj): ogień", 352, "#e2e8f0", 1)
    centered("Rekord: " + load("best", 0), 384, "#facc15", 1)
    if int(time() * 2) % 2 == 0 { centered("Naciśnij spację", 416, "#4ade80", 1) }
    return
  }
  ui_text("Wynik: " + game.score, 10, 8, "#fde68a")
  var wave = "Fala: " + game.wave
  ui_text(wave, screen_width() - 10 - text_width(wave), 8, "#93c5fd")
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
    centered(line, 270, "#ffffff", 2.5, "audiowide")
  }
  if game.state == "over" {
    ui_rect(60, 210, 360, 190, "#020617e0")
    centered("Koniec gry", 228, "#f87171", 2.5, "audiowide")
    centered("Wynik: " + game.score, 296, "#fde68a", 2)
    if game.record {
      centered("Nowy rekord!", 336, "#4ade80", 1)
    } else {
      centered("Rekord: " + load("best", 0), 336, "#94a3b8", 1)
    }
    centered("Enter: jeszcze raz", 368, "#e2e8f0", 1)
  }
}
)WL";

        const char* PlayerScript = R"WL(
// Statek gracza.

var speed = self.props.speed or 270
var reload = 0
var triple = 0
var shield = 0
var invulnerable = 0

func shot(x, vx) {
  spawn({
    name: "Pocisk", tags: ["bullet"], x: x, y: self.y - 22, w: 5, h: 14, layer: 2,
    vx: vx, vy: -560,
    sprite: { color: "#fde047" },
    body: { type: "kinematic", solid: false },
    script: "scripts/bullet.wl"
  })
}

func update(dt) {
  if game.state != "play" {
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
  self.x = clamp(self.x + mx * speed * dt, 20, screen_width() - 20)
  self.y = clamp(self.y + my * speed * dt, screen_height() * 0.45, screen_height() - 24)
  self.frame = 0
  if mx < 0 { self.frame = 1 }
  if mx > 0 { self.frame = 2 }

  reload -= dt
  triple = max(0, triple - dt)
  shield = max(0, shield - dt)
  if (key("space") or mouse_down(0)) and reload <= 0 {
    reload = 0.19
    shot(self.x, 0)
    if triple > 0 {
      shot(self.x - 10, -120)
      shot(self.x + 10, 120)
    }
    sfx("laser")
  }
  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 14) % 2 == 0
  }
}

func draw() {
  if shield > 0 and (shield > 2 or int(shield * 8) % 2 == 0) {
    for i in range(24) {
      var angle = i * PI / 12 + time() * 2
      draw_circle(self.x + cos(angle) * 28, self.y + sin(angle) * 28, 2, "#67e8f9")
    }
  }
  if game.state == "play" {
    draw_circle(self.x, self.y + 21 + random(0, 3), random(2, 5), "#fb923c")
  }
}

func hurt() {
  if invulnerable > 0 or game.state != "play" { return }
  if shield > 0 {
    shield = 0
    invulnerable = 0.8
    sfx("hit")
    return
  }
  game.hp -= 1
  triple = 0
  invulnerable = 1.6
  shake(9, 0.4)
  sfx("hit")
  if game.hp <= 0 {
    spawn({ name: "Wybuch", x: self.x, y: self.y, script: "scripts/boom.wl", props: { amount: 40 } })
    self.visible = false
    self.x = -500
  }
}

func collect(kind) {
  sfx("powerup")
  if kind == "triple" { triple = 9 }
  if kind == "shield" { shield = 9 }
  if kind == "heart" {
    if game.hp < 5 { game.hp += 1 } else { game.score += 250 }
  }
}

func on_collision(other) {
  if other.has_tag("enemy_bullet") {
    other.destroy()
    hurt()
  } else if other.has_tag("enemy") {
    hurt()
    if not other.has_tag("boss") { other.call("damage", 99) }
  }
}
)WL";

        const char* EnemyScript = R"WL(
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
)WL";

        const char* BulletScript = R"WL(
// Pocisk znika po opuszczeniu ekranu.

func update(dt) {
  if self.y < -20 or self.y > screen_height() + 20 or self.x < -20 or self.x > screen_width() + 20 {
    self.destroy()
  }
}
)WL";

        const char* BonusScript = R"WL(
// Spadające ulepszenie.

func update(dt) {
  if self.y > screen_height() + 20 { self.destroy() }
}

func on_collision(other) {
  if other.has_tag("player") {
    other.call("collect", self.props.kind)
    self.destroy()
  }
}
)WL";

        const char* BoomScript = R"WL(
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
)WL";

        const char* SkyScript = R"WL(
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
)WL";
    }

    TemplateFiles buildShooterTemplate()
    {
        TemplateFiles t;
        t.font = "russo-one";
        t.width = 480;
        t.height = 640;

        Json e = Json::array();
        e.push(Node("Tło", 240, 320, 480, 640).layer(-10).script("scripts/sky.wl"));
        e.push(Node("Planeta", 400, 130, 120, 120).circle("#312e81").layer(-9));
        e.push(Node("Blask planety", 385, 115, 70, 70).circle("#3730a3").layer(-9));
        e.push(Node("Gracz", 240, 570, 30, 34).tag("player").image("assets/ship.png", 15, 17).layer(3)
                   .script("scripts/player.wl").prop("speed", 270));
        t.json("scenes/main.scene.json", makeScene("#050816", 0, "scripts/level.wl", e));

        t.text("scripts/level.wl", LevelScript);
        t.text("scripts/player.wl", PlayerScript);
        t.text("scripts/enemy.wl", EnemyScript);
        t.text("scripts/bullet.wl", BulletScript);
        t.text("scripts/bonus.wl", BonusScript);
        t.text("scripts/boom.wl", BoomScript);
        t.text("scripts/sky.wl", SkyScript);

        t.sprite("assets/ship.png",
            { { ".......w.......", "......www......", "......wcw......", ".....wcccw.....", ".....wcccw.....",
                "....wwwcwww....", "....wwwwwww....", "...bwwwwwwwb...", "..bbwwbbbwwbb..", ".bbwwwbbbwwwbb.",
                "bbwwwwbbbwwwwbb", "bwwwwwwbwwwwwwb", "rww.wwwwwww.wwr", "rr..wwwwwww..rr", "r....ggggg....r",
                ".....oo.oo.....", "..............." },
              { ".......w.......", "......ww.......", "......wcw......", ".....bccw......", ".....bcccw.....",
                "....bwwcwww....", "....bwwwwww....", "...bbwwwwwwb...", "..bbbwbbbwwbb..", "..bbwwbbbwwwbb.",
                ".bbwwwbbbwwwwb.", ".bwwwwwbwwwwwb.", ".rw.wwwwwww.wr.", ".r..wwwwwww..r.", ".....ggggg.....",
                ".....oo.oo.....", "..............." },
              { ".......w.......", ".......ww......", "......wcw......", "......wccb.....", ".....wcccb.....",
                "....wwwcwwb....", "....wwwwwwb....", "...bwwwwwwbb...", "..bbwwbbbwbbb..", ".bbwwwbbbwwbb..",
                ".bwwwwbbbwwwbb.", ".bwwwwwbwwwwwb.", ".rw.wwwwwww.wr.", ".r..wwwwwww..r.", ".....ggggg.....",
                ".....oo.oo.....", "..............." } },
            { { 'w', 0xe2e8f0 }, { 'c', 0x22d3ee }, { 'b', 0x3b82f6 }, { 'r', 0xef4444 }, { 'g', 0x64748b },
              { 'o', 0xfb923c } });
        t.sprite("assets/drone.png",
            { { "..g........g..", "..gg......gg..", "...gggggggg...", "..gGGGGGGGGg..", ".gGGkkGGkkGGg.",
                "ggGGkrGGrkGGgg", "g.gGGGGGGGGg.g", "g..gGGkkGGg..g", "...ggGGGGgg...", "....g.gg.g....",
                "...g......g...", ".............." } },
            { { 'g', 0x166534 }, { 'G', 0x4ade80 }, { 'k', 0x052e16 }, { 'r', 0xfef08a } });
        t.sprite("assets/gunner.png",
            { { "o...oooooo...o", "oo.oOOOOOOo.oo", "oooOOOOOOOOooo", "oOOOwwOOwwOOOo", "oOOOwkOOkwOOOo",
                "ooOOOOOOOOOOoo", ".oOOOooooOOOo.", ".ooOOOOOOOOoo.", "..o.oOOOOo.o..", "..o..oOOo..o..",
                "......oo......", "......rr......" } },
            { { 'o', 0x9a3412 }, { 'O', 0xfb923c }, { 'w', 0xffffff }, { 'k', 0x1c1917 }, { 'r', 0xef4444 } });
        t.sprite("assets/boss.png",
            { { "..........pppp..........", "......ppppPPPPpppp......", "....ppPPPPPPPPPPPPpp....",
                "...pPPPPPPPPPPPPPPPPp...", "..pPPwwwPPPPPPPPwwwPPp..", ".pPPwwkkPPPPPPPPkkwwPPp.",
                "pPPPPwwwPPyyyyPPwwwPPPPp", "pPPPPPPPPyyrryyPPPPPPPPp", "pPpPPPPPPPyyyyPPPPPPPpPp",
                "pPp.pPPPPPPPPPPPPPPp.pPp", "pp..pPPkwkwkwkwkwPPp..pp", "rr...pPPPPPPPPPPPPp...rr",
                "rr...ppp.pPPPPp.ppp...rr", ".....pp...pppp...pp.....", ".....rr...p..p...rr.....",
                "..........r..r..........", "........................", "........................" } },
            { { 'p', 0x6b21a8 }, { 'P', 0xa855f7 }, { 'w', 0xffffff }, { 'k', 0x2e1065 }, { 'y', 0xfacc15 },
              { 'r', 0xef4444 } });
        return t;
    }
}
