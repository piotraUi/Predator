// Szablon "platformer": dwa poziomy, monety, ślimaki, kolce, ruchome platformy i ekran końcowy.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        const char* LevelScript = R"WL(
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

func centered(line, y, color, size, font) {
  ui_text(line, 320 - text_width(line, size, font) / 2, y, color, size, font)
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
  ui_text("x " + game.coins, 114, 17, "#fde68a", 1.125, "baloo")
  ui_text("Czas: " + int(game.total_time) + " s", 154, 17, "#e2e8f0")
  var title = find("Poziom")
  if title != nil and level_time < 3.5 {
    var name = title.props.title
    var half = text_width(name, 2, "baloo") / 2 + 22
    ui_rect(320 - half, 70, half * 2, 70, "#0f172ac0")
    centered(name, 72, "#ffffff", 2, "baloo")
    centered("Dojdź do flagi!", 112, "#86efac")
  }
}
)WL";

        const char* PlayerScript = R"WL(
// Sterowanie bohaterem: bieg, skok z "czasem kojota" i buforem, deptanie wrogów.

var speed = self.props.speed or 180
var jump_power = self.props.jump or 450
var coyote = 0      // jeszcze chwilę po zejściu z krawędzi można skoczyć
var buffer = 0      // skok naciśnięty tuż przed lądowaniem też się liczy
var invulnerable = 0
var walk = 0
var fall_speed = 0
var spawn_x = self.x
var spawn_y = self.y
var finished = false

func start() {
  follow_camera(1)
}

func follow_camera(amount) {
  var half = screen_width() / 2
  var limit = self.props.level_width or 2400
  var target = clamp(self.x + (self.props.look or 0), half, limit - half)
  camera(lerp(camera_x(), target, amount), screen_height() / 2)
}

func update(dt) {
  if finished {
    self.vx = lerp(self.vx, 0, min(1, dt * 8))
    self.frame = 0
    return
  }
  var move = 0
  if key("left") or key("a") { move -= 1 }
  if key("right") or key("d") { move += 1 }
  var grip = 16
  if not self.on_ground { grip = 10 }
  self.vx = lerp(self.vx, move * speed, min(1, dt * grip))
  if move != 0 {
    self.flip_x = move < 0
    self.props.look = lerp(self.props.look or 0, move * 60, min(1, dt * 2))
  }

  if self.on_ground { coyote = 0.1 } else { coyote -= dt }
  if pressed("space") or pressed("up") or pressed("w") { buffer = 0.12 } else { buffer -= dt }
  if buffer > 0 and coyote > 0 {
    self.vy = -jump_power
    buffer = 0
    coyote = 0
    sfx("jump")
  }
  if self.vy < -120 and (released("space") or released("up") or released("w")) {
    self.vy = self.vy * 0.5
  }
  if self.vy > 620 { self.vy = 620 }
  fall_speed = self.vy

  // Animacja: 0 stoi, 1-2 biegnie, 3 w powietrzu
  if not self.on_ground {
    self.frame = 3
  } else if move != 0 {
    walk += dt * 10
    self.frame = 1 + int(walk) % 2
  } else {
    self.frame = 0
  }

  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 12) % 2 == 0
  }
  if self.y > screen_height() + 60 { hurt(true) }
  follow_camera(min(1, dt * 8))
}

func hurt(fell) {
  if invulnerable > 0 and not fell { return }
  game.lives -= 1
  sfx("hit")
  shake(6, 0.35)
  if game.lives <= 0 {
    game.won = false
    load_scene("end")
    return
  }
  invulnerable = 1.6
  if fell {
    self.x = spawn_x
    self.y = spawn_y
    self.vx = 0
    self.vy = 0
    self.props.look = 0
  } else {
    self.vy = -280
  }
}

func win() {
  finished = true
}

func on_collision(other) {
  if finished { return }
  if other.has_tag("enemy") {
    if (fall_speed > 30 or self.vy > 30) and self.y < other.y - 6 {
      other.call("squash")
      self.vy = -330
      if key("space") or key("up") or key("w") { self.vy = -430 }
    } else {
      hurt(false)
    }
  } else if other.has_tag("spike") {
    hurt(false)
  } else if other.has_tag("checkpoint") and spawn_x < other.x {
    spawn_x = other.x
    spawn_y = other.y - 8
    other.color = "#4ade80"
    sfx("powerup")
  }
}
)WL";

        const char* CoinScript = R"WL(
// Moneta: obraca się i lekko unosi.

var base_y = self.y
var phase = self.x * 0.05

func update(dt) {
  phase += dt * 4
  self.frame = int(phase * 1.5) % 4
  self.y = base_y + sin(phase) * 2
}

func on_collision(other) {
  if not other.has_tag("player") { return }
  game.coins += 1
  sfx("coin")
  spawn({
    name: "Błysk", x: self.x, y: self.y - 10, w: 24, h: 16, layer: 6,
    text: { value: "+1", color: "#fde68a" },
    script: "scripts/popup.wl"
  })
  self.destroy()
}
)WL";

        const char* PopupScript = R"WL(
// Napis unoszący się i znikający.

var life = 0.6

func update(dt) {
  self.y -= 40 * dt
  life -= dt
  if life <= 0 { self.destroy() }
}
)WL";

        const char* EnemyScript = R"WL(
// Ślimak chodzi między granicami props.left i props.right.

var speed = self.props.speed or 50
var direction = -1
var walk = 0
var dead = false

func update(dt) {
  if dead { return }
  if self.x <= (self.props.left or self.x - 80) { direction = 1 }
  if self.x >= (self.props.right or self.x + 80) { direction = -1 }
  self.vx = direction * speed
  self.flip_x = direction > 0
  walk += dt * 5
  self.frame = int(walk) % 2
}

func squash() {
  if dead { return }
  dead = true
  sfx("explode")
  shake(3, 0.15)
  // Zgnieciony ślimak przestaje być groźny i po chwili znika
  spawn({
    name: "Plama", x: self.x, y: self.y + 7, w: self.w + 4, h: 6, layer: 2,
    sprite: { color: "#a855f7" },
    script: "scripts/popup.wl"
  })
  self.destroy()
}
)WL";

        const char* MoverScript = R"WL(
// Ruchoma platforma: kursuje poziomo o props.range pikseli w obie strony.

var center_x = self.x
var center_y = self.y
var range_x = self.props.range_x or 0
var range_y = self.props.range_y or 0
var rate = self.props.rate or 1.2
var clock = self.props.phase or 0

func update(dt) {
  clock += dt * rate
  // Prędkość zamiast przeskoków: dzięki temu platforma zabiera gracza ze sobą
  var target_x = center_x + sin(clock) * range_x
  var target_y = center_y + sin(clock) * range_y
  self.vx = (target_x - self.x) / dt
  self.vy = (target_y - self.y) / dt
}
)WL";

        const char* FlagScript = R"WL(
// Flaga na końcu poziomu.

var reached = false
var wave = 0

func update(dt) {
  wave += dt * 5
  self.frame = int(wave) % 2
}

func on_collision(other) {
  if reached or not other.has_tag("player") { return }
  reached = true
  other.call("win")
  sfx("powerup")
  shake(2, 0.2)
  var next = self.props.next or "end"
  after(1.2, func() {
    if next == "end" { game.won = true }
    load_scene(next)
  })
}
)WL";

        const char* CloudScript = R"WL(
// Tło przesuwa się wolniej niż poziom (paralaksa).

var base_x = self.x
var factor = self.props.factor or 0.6

func update(dt) {
  self.x = base_x + (camera_x() - screen_width() / 2) * factor
}
)WL";

        const char* EndScript = R"WL(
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

func centered(line, y, color, size, font) {
  ui_text(line, 320 - text_width(line, size, font) / 2, y, color, size, font)
}

func draw() {
  if game.won {
    centered("Brawo! Wygrana!", 52, "#4ade80", 2.25, "baloo")
  } else {
    centered("Koniec gry", 52, "#f87171", 2.25, "baloo")
  }
  centered("Monety: " + (game.coins or 0), 116, "#fde68a", 1.25)
  if game.won { centered("Czas: " + int(game.total_time or 0) + " s", 142) }
  centered("Najwięcej monet: " + best_coins, 172, "#94a3b8")
  if best_time != nil { centered("Najlepszy czas: " + best_time + " s", 192, "#94a3b8") }
  if record { centered("Nowy rekord czasu!", 216, "#facc15") }
  if int(time() * 2) % 2 == 0 { centered("Naciśnij Enter, aby zagrać ponownie", 314, "#e2e8f0") }
}
)WL";

        struct Box { double x, y, w, h; };            // lewy górny róg
        struct Point { double x, y; };
        struct Walker { double x, y, left, right, speed; };
        struct Mover { double x, y, rangeX, rangeY, rate; };

        struct Level
        {
            const char* title;
            const char* next;
            const char* sky;
            double width;
            std::vector<Box> ground;
            std::vector<Point> coins, spikes;
            std::vector<Walker> enemies;
            std::vector<Mover> movers;
            Point checkpoint, flag;
        };

        Json buildLevel(const Level& level)
        {
            Json e = Json::array();
            e.push(Node("Poziom", -200, -200, 1, 1).prop("title", level.title));
            e.push(Node("Słońce", 540, 70, 56, 56).circle("#fde047").layer(-12).script("scripts/cloud.wl").prop("factor", 0.95));
            for (int i = 0; i * 190 < level.width; i++)
            {
                const double x = 80 + i * 190.0;
                const double size = 180 + (i * 53) % 110;
                e.push(Node("Wzgórze", x, 345, size, size).circle(i % 2 ? "#4d9f8a" : "#5fb39a").layer(-10)
                           .script("scripts/cloud.wl").prop("factor", 0.5));
            }
            for (int i = 0; i * 260 < level.width * 0.6 + 640; i++)
            {
                const double x = 60 + i * 260.0, y = 56 + (i * 47) % 70;
                e.push(Node("Chmura", x, y, 74, 24).circle("#ffffffd0").layer(-9)
                           .script("scripts/cloud.wl").prop("factor", 0.7));
                e.push(Node("Chmura", x + 18, y - 8, 40, 28).circle("#ffffffd0").layer(-9)
                           .script("scripts/cloud.wl").prop("factor", 0.7));
            }
            for (const Box& b : level.ground)
            {
                e.push(Node("Ziemia", b.x + b.w / 2, b.y + b.h / 2, b.w, b.h).tag("ground").rect("#8b5a3c").body("static"));
                e.push(Node("Trawa", b.x + b.w / 2, b.y + 4, b.w, 8).rect("#4ade80").layer(1));
                e.push(Node("Cień trawy", b.x + b.w / 2, b.y + 10, b.w, 4).rect("#16a34a").layer(1));
            }
            e.push(Node("Granica lewa", -10, 80, 20, 560).body("static"));
            e.push(Node("Granica prawa", level.width + 10, 80, 20, 560).body("static"));
            for (const Mover& m : level.movers)
                e.push(Node("Platforma", m.x, m.y, 72, 14).tag("ground").rect("#f59e0b").layer(1).body("kinematic")
                           .script("scripts/mover.wl").prop("range_x", m.rangeX).prop("range_y", m.rangeY).prop("rate", m.rate));
            for (const Point& p : level.spikes)
                e.push(Node("Kolce", p.x, p.y - 7, 32, 14).tag("spike").image("assets/spikes.png").layer(2));
            for (const Point& p : level.coins)
                e.push(Node("Moneta", p.x, p.y, 16, 16).tag("coin").image("assets/coin.png", 8, 8).layer(2)
                           .script("scripts/coin.wl"));
            for (const Walker& w : level.enemies)
                e.push(Node("Ślimak", w.x, w.y - 10, 28, 20).tag("enemy").image("assets/slime.png", 14, 10).layer(3)
                           .body("dynamic").script("scripts/enemy.wl").prop("left", w.left).prop("right", w.right)
                           .prop("speed", w.speed));
            e.push(Node("Punkt kontrolny", level.checkpoint.x, level.checkpoint.y - 20, 8, 40).tag("checkpoint")
                       .rect("#94a3b8").layer(1));
            e.push(Node("Flaga", level.flag.x, level.flag.y - 32, 32, 64).tag("goal").image("assets/flag.png", 16, 32).layer(2)
                       .script("scripts/flag.wl").prop("next", level.next));
            e.push(Node("Gracz", 80, 290, 22, 28).tag("player").image("assets/hero.png", 12, 14).layer(5).body("dynamic")
                       .script("scripts/player.wl").prop("speed", 180).prop("jump", 450).prop("level_width", level.width));
            return makeScene(level.sky, 1100, "scripts/level.wl", e);
        }
    }

    TemplateFiles buildPlatformerTemplate()
    {
        TemplateFiles t;
        t.font = "nunito";
        t.mainScene = "scenes/level1.scene.json";

        // Poziom 1: spokojne wprowadzenie
        const Level first{
            "Poziom 1: Zielone wzgórza", "level2", "#7dd3fc", 2400,
            { { 0, 320, 640, 60 }, { 720, 320, 480, 60 }, { 1296, 320, 404, 60 }, { 1900, 320, 500, 60 },
              { 360, 248, 112, 16 }, { 832, 248, 96, 16 }, { 976, 184, 96, 16 }, { 1400, 244, 128, 16 },
              { 2040, 252, 96, 16 } },
            { { 200, 292 }, { 240, 292 }, { 280, 292 }, { 392, 220 }, { 440, 220 }, { 680, 240 }, { 860, 220 },
              { 900, 220 }, { 1004, 156 }, { 1044, 156 }, { 1248, 250 }, { 1430, 216 }, { 1496, 216 }, { 1760, 252 },
              { 1840, 252 }, { 2060, 224 }, { 2116, 224 }, { 2200, 292 } },
            { { 520, 320 }, { 1560, 320 } },
            { { 1000, 320, 760, 1150, 50 }, { 1380, 320, 1330, 1500, 45 }, { 2120, 320, 1960, 2200, 60 } },
            { { 1800, 304, 66, 0, 1.3 } },
            { 1330, 320 }, { 2320, 320 }
        };
        // Poziom 2: więcej przepaści i ruchomych platform
        const Level second{
            "Poziom 2: Nad przepaścią", "end", "#fdba74", 2500,
            { { 0, 320, 352, 60 }, { 432, 320, 128, 60 }, { 640, 276, 112, 104 }, { 832, 320, 320, 60 },
              { 1360, 320, 224, 60 }, { 1856, 320, 160, 60 }, { 2104, 320, 396, 60 }, { 916, 244, 80, 16 },
              { 1040, 180, 96, 16 }, { 2190, 248, 96, 16 } },
            { { 180, 292 }, { 392, 244 }, { 496, 284 }, { 600, 220 }, { 696, 244 }, { 792, 240 }, { 956, 212 },
              { 1068, 150 }, { 1108, 150 }, { 1210, 250 }, { 1290, 250 }, { 1470, 280 }, { 1680, 220 }, { 1760, 190 },
              { 1936, 284 }, { 2060, 244 }, { 2210, 220 }, { 2260, 220 }, { 2330, 292 } },
            { { 150, 320 }, { 1096, 320 } },
            { { 270, 320, 190, 320, 55 }, { 900, 320, 856, 968, 55 }, { 1420, 320, 1380, 1560, 75 },
              { 2260, 320, 2140, 2330, 80 } },
            { { 1252, 304, 70, 0, 1.4 }, { 1720, 278, 0, 52, 1.6 } },
            { 1385, 320 }, { 2440, 320 }
        };

        t.json("scenes/level1.scene.json", buildLevel(first));
        t.json("scenes/level2.scene.json", buildLevel(second));

        Json end = Json::array();
        end.push(Node("Bohater", 320, 268, 44, 56).image("assets/hero.png", 12, 14));
        end.push(Node("Moneta", 250, 268, 24, 24).image("assets/coin.png", 8, 8));
        end.push(Node("Moneta", 390, 268, 24, 24).image("assets/coin.png", 8, 8));
        t.json("scenes/end.scene.json", makeScene("#1e293b", 0, "scripts/end.wl", end));

        t.text("scripts/level.wl", LevelScript);
        t.text("scripts/player.wl", PlayerScript);
        t.text("scripts/coin.wl", CoinScript);
        t.text("scripts/popup.wl", PopupScript);
        t.text("scripts/enemy.wl", EnemyScript);
        t.text("scripts/mover.wl", MoverScript);
        t.text("scripts/flag.wl", FlagScript);
        t.text("scripts/cloud.wl", CloudScript);
        t.text("scripts/end.wl", EndScript);

        t.sprite("assets/hero.png",
            { // stoi
              { "...rrrrrr...", "..rrrrrrrr..", "..hhsssss...", ".hshsskss...", ".hshhssskss.", ".hhsssskkkk.",
                "...sssssss..", "..bbrbbb....", ".bbbrbbrbbb.", "ssbbrrrrbbss", "sssrrrrrrsss", "..rrr..rrr..",
                ".ooo....ooo.", "oooo....oooo" },
              // bieg 1
              { "...rrrrrr...", "..rrrrrrrr..", "..hhsssss...", ".hshsskss...", ".hshhssskss.", ".hhsssskkkk.",
                "...sssssss..", ".bbbrbbbss..", "ssbbbrrbbss.", "ss.rrrrrr...", "..rrrrrrr...", "oorrr.rrr...",
                "oo.....ooo..", ".......oooo." },
              // bieg 2
              { "...rrrrrr...", "..rrrrrrrr..", "..hhsssss...", ".hshsskss...", ".hshhssskss.", ".hhsssskkkk.",
                "...sssssss..", "...brbbb....", "..bbbrbbs...", "..bbrrrss...", "..rrrrrr....", "...rrrrr....",
                "...ooorr....", "..oooooo...." },
              // skok
              { "...rrrrrr.ss", "..rrrrrrrrss", "..hhsssss.bb", ".hshsskss.bb", ".hshhssskssb", ".hhsssskkkk.",
                "...sssssss..", "..bbrbbbbb..", "ssbbbrbbr...", "ssbbrrrrrroo", "..rrrrrrrroo", ".rrrr...rooo",
                "ooo.........", "oo.........." } },
            { { 'r', 0xf97316 }, { 'h', 0x78350f }, { 's', 0xfcd9b6 }, { 'k', 0x1e1b18 }, { 'b', 0x0f766e },
              { 'o', 0x451a03 } });

        t.sprite("assets/coin.png",
            { { "..yyyy..", ".yooooy.", "yoowyooy", "yoowyooy", "yoowyooy", "yoowyooy", ".yooooy.", "..yyyy.." },
              { "...yy...", "..yooy..", "..ywoy..", "..ywoy..", "..ywoy..", "..ywoy..", "..yooy..", "...yy..." },
              { "...yy...", "...yy...", "...wy...", "...wy...", "...wy...", "...wy...", "...yy...", "...yy..." },
              { "...yy...", "..yooy..", "..yowy..", "..yowy..", "..yowy..", "..yowy..", "..yooy..", "...yy..." } },
            { { 'y', 0xb45309 }, { 'o', 0xfacc15 }, { 'w', 0xfef9c3 } });

        t.sprite("assets/slime.png",
            { { "..............", "....pppppp....", "..pplllllppp..", ".pllpppppppp..", ".plwwppwwpppp.",
                "pppwkppwkppppp", "pppppppppppppp", "ppppdddddppppp", "pppppppppppppp", ".dddddddddddd." },
              { "..............", "..............", "....pppppp....", "..pplllllppp..", ".plwwppwwpppp.",
                "pllwkppwkppppp", "pppppppppppppp", "ppppdddddppppp", "pppppppppppppp", "dddddddddddddd" } },
            { { 'p', 0xa855f7 }, { 'l', 0xd8b4fe }, { 'w', 0xffffff }, { 'k', 0x1e1b18 }, { 'd', 0x6b21a8 } });

        t.sprite("assets/spikes.png",
            { { "...w.......w....", "...g.......g....", "..wgd.....wgd...", "..ggd.....ggd...", ".wgggd...wgggd..",
                ".ggggd...ggggd..", "wgggggddwgggggdd", "dddddddddddddddd" } },
            { { 'w', 0xf8fafc }, { 'g', 0x94a3b8 }, { 'd', 0x475569 } });

        std::vector<const char*> flagOne = { "yy..............", "yyrrrrrr........", "gprrrrrrrrrr....", "gprrrwwrrrrrrrr.",
                                             "gprrwwwwrrrrrrrr", "gprrrwwrrrrrrr..", "gprrrrrrrrr.....", "gprrrrr........." };
        std::vector<const char*> flagTwo = { "yy..............", "yy..............", "gprrrrr.........", "gprrrrrrrrr.....",
                                             "gprrrwwrrrrrrr..", "gprrwwwwrrrrrrrr", "gprrrwwrrrrrrrr.", "gprrrrrrrrrr...." };
        for (int i = 0; i < 24; i++)
        {
            flagOne.push_back(i < 22 ? "gp.............." : "dddd............");
            flagTwo.push_back(i < 22 ? "gp.............." : "dddd............");
        }
        t.sprite("assets/flag.png", { flagOne, flagTwo },
            { { 'y', 0xfacc15 }, { 'r', 0xef4444 }, { 'w', 0xffffff }, { 'g', 0xe2e8f0 }, { 'p', 0x64748b },
              { 'd', 0x334155 } });
        return t;
    }
}
