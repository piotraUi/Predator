// Szablon "topdown": podziemia widziane z góry, kryształy, duchy i portal.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        const char* LevelScript = R"WL(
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
    ui_text(line, 320 - text_width(line) / 2, 68, "#ffffff")
  }
}
)WL";

        const char* PlayerScript = R"WL(
// Bohater: ruch w ośmiu kierunkach i zryw, który przepędza duchy.

var speed = self.props.speed or 150
var dir_x = 1
var dir_y = 0
var dash = 0
var cooldown = 0
var invulnerable = 1
var step_clock = 0
var finished = false

func start() {
  self.props.dash_ready = 1
  self.props.dashing = false
  follow_camera(1)
}

func follow_camera(amount) {
  var half_w = screen_width() / 2
  var half_h = screen_height() / 2
  var world_w = self.props.world_w or 1280
  var world_h = self.props.world_h or 720
  var tx = clamp(self.x, half_w, world_w - half_w)
  var ty = clamp(self.y, half_h, world_h - half_h)
  camera(lerp(camera_x(), tx, amount), lerp(camera_y(), ty, amount))
}

func update(dt) {
  if finished {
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
  if mx != 0 or my != 0 {
    var length = sqrt(mx * mx + my * my)
    mx = mx / length
    my = my / length
    dir_x = mx
    dir_y = my
    step_clock += dt * 8
    self.frame = int(step_clock) % 2
    if mx != 0 { self.flip_x = mx < 0 }
  }

  cooldown = max(0, cooldown - dt)
  if pressed("space") and cooldown <= 0 {
    dash = 0.18
    cooldown = 1.1
    sfx("laser")
  }
  if dash > 0 {
    dash -= dt
    self.vx = dir_x * speed * 3.2
    self.vy = dir_y * speed * 3.2
    spawn({
      name: "Smuga", x: self.x, y: self.y, w: 18, h: 18, layer: 2,
      sprite: { shape: "circle", color: "#38bdf880" },
      script: "scripts/spark.wl", props: { life: 0.22 }
    })
  } else {
    self.vx = mx * speed
    self.vy = my * speed
  }
  self.props.dashing = dash > 0
  self.props.dash_ready = 1 - cooldown / 1.1

  if invulnerable > 0 {
    invulnerable -= dt
    self.visible = invulnerable <= 0 or int(invulnerable * 12) % 2 == 0
  }
  follow_camera(min(1, dt * 6))
}

func hurt(from_x, from_y) {
  if invulnerable > 0 or finished { return }
  game.hearts -= 1
  invulnerable = 1.5
  sfx("hit")
  shake(7, 0.35)
  if game.hearts <= 0 {
    game.won = false
    load_scene("end")
  }
}

func win() {
  finished = true
}
)WL";

        const char* GhostScript = R"WL(
// Duch: błąka się po okolicy, a gdy zobaczy bohatera, rusza w pościg.
// Przenika przez ściany. Zryw bohatera odsyła go na chwilę w zaświaty.

var speed = self.props.speed or 62
var home_x = self.x
var home_y = self.y
var target_x = self.x
var target_y = self.y
var think = 0
var gone = 0
var float_clock = random(0, 6)

func update(dt) {
  float_clock += dt * 4
  if gone > 0 {
    gone -= dt
    if gone <= 0 {
      self.x = home_x
      self.y = home_y
      self.visible = true
    }
    return
  }
  var hero = find("Gracz")
  var chasing = hero != nil and distance(self.x, self.y, hero.x, hero.y) < (self.props.sight or 170)
  think -= dt
  if chasing {
    target_x = hero.x
    target_y = hero.y
  } else if think <= 0 {
    think = random(1.2, 2.8)
    target_x = home_x + random(-110, 110)
    target_y = home_y + random(-90, 90)
  }
  var dx = target_x - self.x
  var dy = target_y - self.y
  var length = sqrt(dx * dx + dy * dy)
  var pace = speed * 0.6
  if chasing { pace = speed }
  if length > 4 {
    self.vx = dx / length * pace
    self.vy = dy / length * pace + sin(float_clock) * 14
    self.flip_x = dx < 0
  } else {
    self.vx = 0
    self.vy = sin(float_clock) * 14
  }
  if chasing { self.frame = 1 } else { self.frame = 0 }
}

func on_collision(other) {
  if gone > 0 or not other.has_tag("player") { return }
  if other.props.dashing {
    gone = 5
    self.visible = false
    self.vx = 0
    self.vy = 0
    game.score += 50
    sfx("explode")
    shake(4, 0.2)
    for i in range(10) {
      spawn({
        name: "Iskra", x: self.x, y: self.y, w: 5, h: 5, layer: 6,
        vx: random(-120, 120), vy: random(-120, 120),
        sprite: { shape: "circle", color: "#e9d5ff" },
        body: { type: "kinematic", solid: false },
        script: "scripts/spark.wl", props: { life: 0.5 }
      })
    }
  } else {
    other.call("hurt", self.x, self.y)
  }
}
)WL";

        const char* GemScript = R"WL(
// Kryształ: pulsuje i daje punkty.

var clock = self.x * 0.1

func update(dt) {
  clock += dt * 4
  var size = 18 + sin(clock) * 2
  self.w = size
  self.h = size
}

func on_collision(other) {
  if not other.has_tag("player") { return }
  game.score += 100
  sfx("coin")
  for i in range(6) {
    spawn({
      name: "Iskra", x: self.x, y: self.y, w: 4, h: 4, layer: 6,
      vx: random(-90, 90), vy: random(-90, 90),
      sprite: { color: "#a5f3fc" },
      body: { type: "kinematic", solid: false },
      script: "scripts/spark.wl", props: { life: 0.4 }
    })
  }
  self.destroy()
}
)WL";

        const char* HeartScript = R"WL(
// Serce przywraca jedno życie.

func on_collision(other) {
  if other.has_tag("player") and game.hearts < 3 {
    game.hearts += 1
    sfx("powerup")
    self.destroy()
  }
}
)WL";

        const char* SparkScript = R"WL(
// Krótko żyjąca iskra.

var life = self.props.life or 0.4

func update(dt) {
  life -= dt
  if life <= 0 { self.destroy() }
}
)WL";

        const char* PortalScript = R"WL(
// Portal do następnej komnaty. Otwiera się po zebraniu wszystkich kryształów.

var active = false
var used = false
var clock = 0

func open() {
  active = true
  self.color = "#22d3ee"
}

func update(dt) {
  if active {
    clock += dt * 6
    var size = 40 + sin(clock) * 5
    self.w = size
    self.h = size
  }
}

func draw() {
  if active {
    draw_circle(self.x, self.y, self.w * 0.3, "#a5f3fc")
    draw_circle(self.x, self.y, self.w * 0.12, "#ffffff")
  }
}

func on_collision(other) {
  if not active or used or not other.has_tag("player") { return }
  used = true
  other.call("win")
  sfx("powerup")
  var next = self.props.next or "end"
  after(0.8, func() {
    if next == "end" { game.won = true }
    load_scene(next)
  })
}
)WL";

        const char* EndScript = R"WL(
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

func centered(line, y, color, size, font) {
  ui_text(line, 320 - text_width(line, size, font) / 2, y, color, size, font)
}

func draw() {
  if game.won {
    centered("Skarb odzyskany!", 62, "#22d3ee", 2.25, "righteous")
  } else {
    centered("Duchy wygrały...", 62, "#f87171", 2.25, "righteous")
  }
  centered("Wynik: " + (game.score or 0), 146, "#fde68a", 1.25)
  centered("Rekord: " + best, 176, "#94a3b8")
  if record { centered("Nowy rekord!", 206, "#4ade80") }
  if int(time() * 2) % 2 == 0 { centered("Naciśnij Enter, aby zagrać ponownie", 290) }
}
)WL";

        struct Box { double x, y, w, h; }; // lewy górny róg
        struct Point { double x, y; };

        struct Room
        {
            const char* next;
            const char* floor;
            const char* tile;
            const char* wall;
            const char* edge;
            double ghostSpeed;
            Point start, portal;
            std::vector<Box> walls;
            std::vector<Point> gems, ghosts, hearts;
        };

        Json buildRoom(const Room& room)
        {
            Json e = Json::array();
            // Kafle posadzki (tylko ozdoba)
            for (int row = 0; row < 11; row++)
                for (int column = 0; column < 20; column++)
                    if ((column + row) % 2 == 0)
                        e.push(Node("Kafel", 32 + column * 64.0, 32 + row * 64.0, 64, 64).rect(room.tile).layer(-10));
            std::vector<Box> walls = { { 0, 0, 1280, 24 }, { 0, 696, 1280, 24 }, { 0, 24, 24, 672 }, { 1256, 24, 24, 672 } };
            walls.insert(walls.end(), room.walls.begin(), room.walls.end());
            for (const Box& b : walls)
            {
                e.push(Node("Ściana", b.x + b.w / 2, b.y + b.h / 2, b.w, b.h).tag("wall").rect(room.wall).body("static"));
                e.push(Node("Krawędź", b.x + b.w / 2, b.y + 3, b.w, 6).rect(room.edge).layer(1));
            }
            e.push(Node("Portal", room.portal.x, room.portal.y, 40, 40).circle("#334155").layer(1)
                       .script("scripts/portal.wl").prop("next", room.next));
            for (const Point& p : room.gems)
                e.push(Node("Kryształ", p.x, p.y, 18, 18).tag("gem").image("assets/gem.png").layer(2).script("scripts/gem.wl"));
            for (const Point& p : room.hearts)
                e.push(Node("Serce", p.x, p.y, 18, 18).tag("heart").image("assets/heart.png").layer(2)
                           .script("scripts/heart.wl"));
            e.push(Node("Gracz", room.start.x, room.start.y, 22, 22).tag("player").image("assets/hero.png", 12, 12).layer(4)
                       .body("dynamic", false).script("scripts/player.wl").prop("speed", 155)
                       .prop("world_w", 1280).prop("world_h", 720));
            for (const Point& p : room.ghosts)
                e.push(Node("Duch", p.x, p.y, 24, 24).tag("ghost").image("assets/ghost.png", 12, 12).layer(5)
                           .body("kinematic", false, false).script("scripts/ghost.wl").prop("speed", room.ghostSpeed)
                           .prop("sight", 170));
            return makeScene(room.floor, 0, "scripts/level.wl", e);
        }
    }

    TemplateFiles buildTopdownTemplate()
    {
        TemplateFiles t;
        t.font = "rubik";
        t.mainScene = "scenes/level1.scene.json";
        const Room first{
            "level2", "#1e293b", "#243349", "#475569", "#94a3b8", 66,
            { 100, 100 }, { 1180, 620 },
            { { 220, 160, 32, 200 }, { 252, 328, 180, 32 }, { 520, 24, 32, 200 }, { 480, 460, 240, 32 },
              { 800, 200, 32, 240 }, { 832, 200, 160, 32 }, { 1000, 440, 160, 32 }, { 260, 540, 32, 156 } },
            { { 300, 100 }, { 340, 260 }, { 140, 460 }, { 600, 140 }, { 600, 560 }, { 700, 330 }, { 920, 320 },
              { 1160, 120 }, { 1080, 540 }, { 420, 630 } },
            { { 640, 280 }, { 960, 100 }, { 760, 600 } },
            { { 140, 640 } }
        };
        const Room second{
            "end", "#2e1f3d", "#37264a", "#6d4c8f", "#c4a1e8", 82,
            { 100, 620 }, { 640, 360 },
            { { 160, 140, 280, 32 }, { 160, 172, 32, 220 }, { 840, 140, 280, 32 }, { 1088, 172, 32, 220 },
              { 160, 520, 32, 100 }, { 192, 520, 248, 32 }, { 840, 520, 280, 32 }, { 520, 270, 80, 32 },
              { 680, 270, 80, 32 }, { 520, 450, 240, 32 }, { 624, 24, 32, 150 } },
            { { 90, 80 }, { 300, 240 }, { 480, 110 }, { 800, 80 }, { 980, 240 }, { 1200, 80 }, { 1200, 400 },
              { 1180, 640 }, { 760, 600 }, { 500, 640 }, { 300, 440 }, { 980, 440 } },
            { { 320, 80 }, { 960, 80 }, { 1000, 340 }, { 640, 600 }, { 320, 320 } },
            { { 640, 220 } }
        };
        t.json("scenes/level1.scene.json", buildRoom(first));
        t.json("scenes/level2.scene.json", buildRoom(second));

        Json end = Json::array();
        end.push(Node("Bohater", 320, 252, 48, 48).image("assets/hero.png", 12, 12));
        end.push(Node("Kryształ", 240, 252, 36, 36).image("assets/gem.png"));
        end.push(Node("Duch", 400, 252, 48, 48).image("assets/ghost.png", 12, 12));
        t.json("scenes/end.scene.json", makeScene("#0f172a", 0, "scripts/end.wl", end));

        t.text("scripts/level.wl", LevelScript);
        t.text("scripts/player.wl", PlayerScript);
        t.text("scripts/ghost.wl", GhostScript);
        t.text("scripts/gem.wl", GemScript);
        t.text("scripts/heart.wl", HeartScript);
        t.text("scripts/spark.wl", SparkScript);
        t.text("scripts/portal.wl", PortalScript);
        t.text("scripts/end.wl", EndScript);

        t.sprite("assets/hero.png",
            { { "...gggggg...", "..gggggggg..", ".gggsssssg..", ".ggsskssks..", ".ggsssssss..", "..gssssss...",
                ".ccggggggc..", "sccggyyggccs", "s.cggggggc.s", "..ggggggg...", "..bb...bb...", ".bbb...bbb.." },
              { "...gggggg...", "..gggggggg..", ".gggsssssg..", ".ggsskssks..", ".ggsssssss..", "..gssssss...",
                ".ccggggggc..", ".scggyyggcs.", ".scggggggcs.", "..ggggggg...", "...bb.bb....", "...bb.bbb..." } },
            { { 'g', 0x16a34a }, { 's', 0xfcd9b6 }, { 'k', 0x111827 }, { 'c', 0x15803d }, { 'y', 0xfacc15 },
              { 'b', 0x78350f } });
        t.sprite("assets/ghost.png",
            { { "....wwww....", "..wwwwwwww..", ".wwwwwwwwww.", ".wkkwwwkkww.", ".wkkwwwkkww.", "wwwwwwwwwwww",
                "wwwwwwwwwwww", "wwwwwkkwwwww", "wwwwwwwwwwww", "wwwwwwwwwwww", "wwwwwwwwwwww", "w.ww.ww.ww.w" },
              { "....pppp....", "..pppppppp..", ".pppppppppp.", ".prrppprrpp.", ".pprrprrppp.", "pppppppppppp",
                "ppppkkkkpppp", "pppkkkkkkppp", "ppppkkkkpppp", "pppppppppppp", "pppppppppppp", ".pp.pp.pp.pp" } },
            { { 'w', 0xe2e8f0 }, { 'k', 0x1e293b }, { 'p', 0xc084fc }, { 'r', 0xdc2626 } });
        t.sprite("assets/gem.png",
            { { "...cccc...", "..cwwccc..", ".cwwccccb.", "cwwccccccb", "cccccccbbb", ".cccccbbb.", "..cccbbb..",
                "...cbbb...", "....bb....", ".........." } },
            { { 'c', 0x22d3ee }, { 'w', 0xecfeff }, { 'b', 0x0e7490 } });
        t.sprite("assets/heart.png",
            { { "..........", ".rrr..rrr.", "rwwrrrrrrr", "rwrrrrrrrr", "rrrrrrrrrr", ".rrrrrrrr.", "..rrrrrr..",
                "...rrrr...", "....rr....", ".........." } },
            { { 'r', 0xf43f5e }, { 'w', 0xfecdd3 } });
        return t;
    }
}
