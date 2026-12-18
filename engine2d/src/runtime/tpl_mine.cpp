// Szablon "mine": kopalnia - niszczalny teren z kafelków, plecak odrzutowy, rudy i ciemność pod ziemią.
// Pokazuje mapy kafelków (tile_dig, tile_set), kamerę z granicami, światła i cząsteczki.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        const char* MineLevel = R"WL(
// Kopalnia: generuje teren, liczy rudy i rysuje interfejs.
// Sterowanie: strzałki/WASD - chodzenie, góra/spacja - skok i plecak odrzutowy, kliknięcie albo dotknięcie - kopanie,
// strzałka w dół - kopanie pod sobą. Na telefonie: joystick i przyciski na ekranie.

var cols = 80
var rows = 40
var tile = 16

func generate() {
  for cx in range(cols) {
    var surface = 8 + floor(sin(cx * 0.21) * 2 + sin(cx * 0.07) * 3)
    for cy in range(rows) {
      var id = 0
      if cy >= surface {
        id = 1
        if cy > surface + 6 { id = 2 }
        if cy > surface + 3 and random() < 0.07 { id = 3 }
        if cy > surface + 8 and random() < 0.05 { id = 0 }   // jaskinie
        if cy == rows - 1 { id = 2 }
      }
      tile_set("teren", cx, cy, id)
    }
  }
}

func start() {
  if game.ore == nil { game.ore = 0 }
  generate()
  camera_follow(find("Gracz"), 8)
  camera_bounds(0, 0, cols * tile, rows * tile)
}

func draw() {
  var hero = find("Gracz")
  if hero == nil { return }
  var depth = clamp((hero.y - 150) / 380, 0, 0.88)
  darkness(depth, "#04050c")
  light(hero.x, hero.y - 4, 110, "#ffe9b0", 1)
  ui_rect(8, 8, 150, 26, "#020617c0")
  ui_text("Rudy: " + game.ore, 16, 13, "#fde68a")
  ui_rect(8, 38, 104, 12, "#020617c0")
  var fuel = hero.props.fuel or 0
  ui_rect(10, 40, 100 * fuel, 8, "#38bdf8")
  ui_text("Plecak", 118, 36, "#94a3b8")
}
)WL";

        const char* MinePlayer = R"WL(
// Górnik: chodzenie, skok, plecak odrzutowy (paliwo odnawia się na ziemi) i kopanie.

var speed = 130
var fuel = 1
var cooldown = 0

func dig(x, y) {
  if distance(self.x, self.y, x, y) > 60 { return }
  var id = tile_dig("teren", x, y)
  if id == 0 { return }
  cooldown = 0.12
  burst(x, y, { count: 8, color: "#a16207", size: 3, speed: [30, 90], life: 0.35, gravity: 300 })
  if id == 3 {
    game.ore += 1
    sfx("coin")
    burst(x, y, { count: 14, color: "#fde047", color_end: "#f59e0b", size: 4, speed: [40, 130], life: 0.5 })
  } else { sfx("click") }
}

func update(dt) {
  var dir = 0
  if key("left") or key("a") { dir -= 1 }
  if key("right") or key("d") { dir += 1 }
  self.vx = dir * speed
  cooldown -= dt
  var up = key("up") or key("w") or key("space")
  if up and self.on_ground { self.vy = -310 }
  else if up and fuel > 0 and not self.on_ground {
    self.vy = max(self.vy - 1500 * dt, -190)
    fuel -= dt * 0.45
    burst(self.x, self.y + 12, { count: 1, color: "#fb923c", size: 3, speed: [20, 50], angle: 90, spread: 30, life: 0.25 })
  }
  if self.on_ground { fuel = min(1, fuel + dt * 0.8) }
  self.props.fuel = fuel
  if cooldown <= 0 {
    if key("down") or key("s") {
      dig(self.x - 4, self.y + 18)   // gracz stoi na dwóch kafelkach naraz: kopiemy oba
      dig(self.x + 4, self.y + 18)
    }
    if mouse_down() { dig(mouse_x(), mouse_y()) }
  }
}
)WL";
    }

    TemplateFiles buildMineTemplate()
    {
        TemplateFiles t;
        t.width = 480;
        t.height = 270;
        Json map = Json::object();
        map.set("name", "teren").set("x", 0).set("y", 0).set("tileWidth", 16).set("tileHeight", 16).set("layer", 0).set("cols", 80);
        Json data = Json::array();
        for (int i = 0; i < 80 * 40; i++) data.push(0);
        map.set("data", data);
        Json solid = Json::array();
        for (int id : { 1, 2, 3 }) solid.push(id);
        map.set("solid", solid);
        Json colors = Json::object();
        colors.set("1", "#8b5a2b").set("2", "#556070").set("3", "#facc15");
        map.set("colors", colors);
        Json maps = Json::array();
        maps.push(map);
        Json entities = Json::array();
        entities.push(Node("Gracz", 640, 60, 12, 20).tag("player").rect("#4ade80").layer(3).body("dynamic").script("scripts/player.wl"));
        Json scene = makeScene("#7dd3fc", 900, "scripts/level.wl", entities);
        scene.set("tilemaps", maps);
        t.json("scenes/main.scene.json", scene);
        t.text("scripts/level.wl", MineLevel);
        t.text("scripts/player.wl", MinePlayer);
        return t;
    }
}
