// Szablon "coop": wieloosobowa zbierajka monet. Pokazuje model sieciowy silnika (docs/engine2d-net.md):
// ruch i rysowanie są u gracza, a monety, punkty i nagrody liczy SERWER (net_is_server()) - ten sam skrypt działa po obu stronach.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        const char* CoopLevel = R"WL(
// Skrypt sceny: wieloosobowa zbierajka monet.
//  - klient: porusza własnym kółkiem (strzałki / WASD / joystick), wysyła swój stan (net_set_state) i rysuje wszystko;
//  - serwer: trzyma prawdziwą listę monet, sprawdza, kto jest blisko monety, i dopiero wtedy daje nagrodę
//    (give_coins, score_add, player_set). Klient nie może sam sobie niczego przyznać.
//  - ruch: serwer sprawdza prędkość i teleporty (project.json: net.movement); oszusta cofa, a klient
//    stosuje korektę w on_net_correct.

var coins = {}        // klucz: numer monety jako napis, wartość: { id, x, y }
var next_id = 1
var me_x = 320
var me_y = 180
var score = 0         // klient: moje zebrane monety (liczy serwer)
var banner = 6

func spawn_coin() {
  var c = { id: next_id, x: random_int(40, 600), y: random_int(70, 330) }
  coins[str(next_id)] = c
  next_id += 1
  net_send("coin+", c)
}

func start() {
  if net_is_server() {
    for i in range(6) { spawn_coin() }
  }
}

func on_player_join(p) {
  if net_is_server() {
    var list = []
    for k in keys(coins) { push(list, coins[k]) }
    net_send_to(p.id, "coins", { list: list, score: player_get(p.id, "zebrane", 0) })
    net_chat(p.name + " dołączył(a) do gry")
  }
}

// klient: serwer odrzucił nasz ruch (za szybko, teleport, poza planszą) - przesuwamy się o podaną różnicę
func on_net_correct(c) {
  me_x += c.dx
  me_y += c.dy
}

// serwer: ktoś próbował oszukać (info.reason: speed, teleport albo bounds)
func on_net_violation(p, info) {
  if info.count == 1 { print("Korekta ruchu gracza " + p.name + ": " + info.reason) }
}

func on_net(name, data, from) {
  if net_is_server() { return }
  if name == "coins" {
    coins = {}
    for c in data.list { coins[str(c.id)] = c }
    score = data.score
  }
  if name == "coin+" { coins[str(data.id)] = data }
  if name == "coin-" {
    remove(coins, str(data.id))
    var me = net_me()
    if me != nil and data.by == me.id { score = data.score; sfx("coin") }
  }
}

func serve(dt) {
  for p in net_players() {
    if p.x == nil or p.y == nil { continue }
    for k in keys(coins) {
      var c = coins[k]
      if distance(c.x, c.y, p.x, p.y) < 26 {
        remove(coins, k)
        give_coins(p.id, 1)
        score_add("monety", p.id, 1)
        var total = player_get(p.id, "zebrane", 0) + 1
        player_set(p.id, "zebrane", total)
        if total == 1 { give_badge(p.id, "pierwsza") }
        net_send("coin-", { id: c.id, by: p.id, score: total })
        spawn_coin()
      }
    }
  }
}

func update(dt) {
  banner -= dt
  if net_is_server() {
    serve(dt)
    return
  }
  var dx = 0
  var dy = 0
  if key("left") or key("a") { dx -= 1 }
  if key("right") or key("d") { dx += 1 }
  if key("up") or key("w") { dy -= 1 }
  if key("down") or key("s") { dy += 1 }
  me_x = clamp(me_x + dx * 180 * dt, 12, 628)
  me_y = clamp(me_y + dy * 180 * dt, 12, 348)
  net_set_state({ x: me_x, y: me_y })
}

func draw() {
  for k in keys(coins) {
    var c = coins[k]
    draw_circle(c.x, c.y, 9, "#facc15")
    draw_circle(c.x, c.y, 5, "#fde68a")
  }
  for p in net_remote_players() {
    if p.x != nil and p.y != nil {
      draw_circle(p.x, p.y, 12, "#38bdf8")
      var tag = p.name
      if net_host() == p.id { tag = "[gospodarz] " + p.name }
      draw_text(tag, p.x - text_width(tag) / 2, p.y - 28, "#e2e8f0")
    }
  }
  var me = net_me()
  var label = "Ty"
  if me != nil { label = me.name }
  if net_is_host() { label = "[gospodarz] " + label }
  draw_circle(me_x, me_y, 12, "#4ade80")
  draw_text(label, me_x - text_width(label) / 2, me_y - 28, "#ffffff")

  ui_rect(8, 8, 190, 28, "#020617c0")
  ui_text("Twoje monety: " + score, 16, 14, "#fde68a")
  var total = len(net_players())
  var line = "Graczy: " + total
  if not net_connected() { line = "Tryb jednoosobowy (brak serwera)" }
  ui_text(line, 450, 14, "#94a3b8")
  if banner > 0 {
    ui_rect(120, 322, 400, 28, "#020617d0")
    var tip = "Zbieraj monety. Serwer liczy nagrody, nie da się ich oszukać!"
    ui_text(tip, 320 - text_width(tip) / 2, 328, "#e2e8f0")
  }
}
)WL";
    }

    TemplateFiles buildCoopTemplate()
    {
        TemplateFiles t;
        t.net = Json::object();
        t.net.set("enabled", true).set("maxPlayers", 8);
        // gracz idzie 180 px/s w każdej osi (po skosie ok. 255 px/s); szybciej się nie da
        Json movement = Json::object();
        movement.set("maxSpeed", 270);
        Json bounds = Json::array();
        for (int v : { 0, 0, 640, 360 }) bounds.push(v);
        movement.set("bounds", bounds);
        t.net.set("movement", movement);
        Json badge = Json::object();
        badge.set("id", "pierwsza").set("name", "Pierwsza moneta").set("description", "Zbierz pierwszą monetę w grze wieloosobowej")
            .set("icon", "🪙").set("reward", 5);
        t.badges = Json::array();
        t.badges.push(badge);
        t.json("scenes/main.scene.json", makeScene("#0b1220", 0, "scripts/level.wl", Json::array()));
        t.text("scripts/level.wl", CoopLevel);
        return t;
    }
}
