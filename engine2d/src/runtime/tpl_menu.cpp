// Szablon "menu": menu główne, ustawienia, mała gra z paskiem HUD i menu pauzy.
#include "templates.h"

namespace wn::runtime
{
    namespace
    {
        Json options(std::initializer_list<std::pair<const char*, Json>> fields)
        {
            Json j = Json::object();
            for (const auto& f : fields) j.set(f.first, f.second);
            return j;
        }

        Json strings(std::initializer_list<const char*> items)
        {
            Json j = Json::array();
            for (const char* item : items) j.push(item);
            return j;
        }

        const char* MenuScript = R"WL(
// Menu główne: przełączanie paneli i ustawienia zapisywane na stałe.

var themes = ["predator", "predator-light", "dark", "light", "neon", "wood", "candy", "retro", "glass"]

func show_settings(on) {
  find("Menu").visible = not on
  find("Ustawienia").visible = on
  if on { ui_focus("Głośność") } else { ui_focus("Ustaw") }
}

func start() {
  volume(load("volume", 0.7))
  var theme = load("theme", "predator")
  ui_theme(theme)
  if load("fullscreen", false) { set_fullscreen(true) }

  find("Głośność").value = volume() * 100
  find("Motyw").selected = max(0, index_of(themes, theme))
  find("Pełny ekran").checked = is_fullscreen()
  find("Wstrząsy").checked = load("shake", true)
  find("Imię").text = load("name", "")
  update_volume_label()
  var best = load("best", 0)
  if best > 0 { find("Rekord").text = "Rekord: " + best }
}

func update_volume_label() {
  find("Głośność").text = "Głośność " + int(volume() * 100 + 0.5) + "%"
}

func on_ui(element, event, value) {
  var name = element.name
  if event == "click" {
    sfx("click")
    if name == "Graj" { load_scene("game") }
    if name == "Ustaw" { show_settings(true) }
    if name == "Wróć" { show_settings(false) }
    if name == "Wyjście" { quit() }
  }
  if event == "change" {
    if name == "Głośność" {
      volume(value / 100)
      save("volume", volume())
      update_volume_label()
    }
    if name == "Pełny ekran" {
      set_fullscreen(value)
      save("fullscreen", value)
    }
    if name == "Motyw" {
      ui_theme(themes[value])
      save("theme", themes[value])
    }
    if name == "Wstrząsy" { save("shake", value) }
    if name == "Imię" { save("name", value) }
  }
  if event == "submit" and name == "Imię" { load_scene("game") }
}

func update(dt) {
  if pressed("escape") and find("Ustawienia").visible { show_settings(false) }
}
)WL";

        const char* SkyScript = R"WL(
// Tło: spokojnie opadające gwiazdy.

var stars = []

func start() {
  for i in range(70) {
    push(stars, { x: random(0, 640), y: random(0, 360), speed: random(6, 34) })
  }
}

func update(dt) {
  for s in stars {
    s.y += s.speed * dt
    if s.y > 360 {
      s.y = 0
      s.x = random(0, 640)
    }
  }
}

func draw() {
  for s in stars {
    var color = "#475569"
    if s.speed > 16 { color = "#94a3b8" }
    if s.speed > 27 { color = "#fde68a" }
    draw_circle(s.x, s.y, s.speed / 22, color)
  }
}
)WL";

        const char* GameScript = R"WL(
// Łap gwiazdy do koszyka. Escape albo P: pauza.

var goal = 15
var score = 0
var lives = 3
var over = false
var wait = 0.4

func start() {
  game.caught = 0
  game.missed = 0
  volume(load("volume", 0.7))
  ui_theme(load("theme", "predator"))
  find("PauzaGłośność").value = volume() * 100
  var name = load("name", "")
  if name != "" { find("Gracz imię").text = name }
  refresh()
}

func refresh() {
  find("Wynik").text = "Gwiazdy: " + score
  find("Życia").text = "Życia: " + lives
  find("Postęp").value = score
  find("Postęp").text = min(score, goal) + " / " + goal
}

func set_pause(on) {
  paused(on)
  find("Pauza").visible = on
  if on { ui_focus("Wznów") }
}

func finish(title) {
  over = true
  paused(true)
  if score > load("best", 0) { save("best", score) }
  find("Koniec").visible = true
  find("Okno końca").text = title
  find("Wynik końcowy").text = "Zebrane gwiazdy: " + score + "   Rekord: " + load("best", 0)
  ui_focus("Jeszcze raz")
}

func caught() {
  game.caught -= 1
  score += 1
  sfx("coin")
  refresh()
  if score >= goal { finish("Wygrana!") }
}

func missed() {
  game.missed -= 1
  lives -= 1
  sfx("hit")
  if load("shake", true) { shake(6, 0.25) }
  refresh()
  if lives <= 0 { finish("Koniec gry") }
}

func update(dt) {
  if not over and (pressed("escape") or pressed("p")) { set_pause(not paused()) }
  if paused() { return }
  while game.caught > 0 and not over { caught() }
  while game.missed > 0 and not over { missed() }
  if over { return }
  wait -= dt
  if wait <= 0 {
    wait = max(0.55, 1.15 - score * 0.04)
    spawn({
      name: "Gwiazda", tags: ["star"], x: random(40, 600), y: 46, w: 16, h: 16,
      vy: 95 + score * 6 + random(0, 30),
      sprite: { shape: "circle", color: choice(["#facc15", "#fde68a", "#f9a8d4", "#67e8f9"]) },
      body: { type: "kinematic", solid: false },
      script: "scripts/star.wl"
    })
  }
}

func on_ui(element, event, value) {
  var name = element.name
  if event == "click" {
    sfx("click")
    if name == "Przycisk pauzy" { set_pause(true) }
    if name == "Wznów" { set_pause(false) }
    if name == "Od nowa" or name == "Jeszcze raz" { restart() }
    if name == "Do menu" or name == "Koniec menu" { load_scene("main") }
  }
  if event == "change" and name == "PauzaGłośność" {
    volume(value / 100)
    save("volume", volume())
  }
}
)WL";

        const char* BasketScript = R"WL(
// Koszyk: strzałki, A / D albo mysz.

var last_mouse = nil

func update(dt) {
  var move = 0
  if key("left") or key("a") { move -= 1 }
  if key("right") or key("d") { move += 1 }
  self.x += move * 380 * dt
  if last_mouse != nil and abs(mouse_x() - last_mouse) > 0.5 and not mouse_over_ui() {
    self.x = mouse_x()
  }
  last_mouse = mouse_x()
  self.x = clamp(self.x, 44, 596)
}

func draw() {
  draw_rect(self.x - 44, self.y - 12, 8, 14, "#38bdf8")
  draw_rect(self.x + 36, self.y - 12, 8, 14, "#38bdf8")
}
)WL";

        const char* StarScript = R"WL(
// Spadająca gwiazda.

func update(dt) {
  if self.y > 372 {
    game.missed += 1
    self.destroy()
  }
}

func on_collision(other) {
  if other.has_tag("basket") {
    game.caught += 1
    self.destroy()
  }
}
)WL";
    }

    TemplateFiles buildMenuTemplate()
    {
        TemplateFiles t;
        t.font = "nunito";

        // ---- menu główne ----
        Json m = Json::array();
        m.push(Node("Niebo", 320, 180, 640, 360).layer(-10).script("scripts/sky.wl"));
        m.push(Node("Poświata", 0, -126, 460, 60).label("Zbieracz Gwiazd").font("bungee", 2.5, "#7c2d92")
                   .ui("label", "center"));
        m.push(Node("Tytuł", 0, -129, 460, 60).label("Zbieracz Gwiazd").font("bungee", 2.5, "#fde047")
                   .ui("label", "center"));
        m.push(Node("Podtytuł", 0, -88, 420, 30).label("łap wszystko, co spada z nieba").font("caveat", 1.6, "#a5f3fc")
                   .ui("label", "center"));
        m.push(Node("Menu", 0, 48, 290, 220).ui("panel", "center"));
        m.push(Node("Imię", 0, -76, 240, 38).ui("input", "center",
                   options({ { "parent", "Menu" }, { "placeholder", "Twoje imię" } })));
        m.push(Node("Graj", 0, -24, 240, 46).label("Graj").font("baloo", 1.5)
                   .ui("button", "center", options({ { "parent", "Menu" }, { "background", "#16a34a" } })));
        m.push(Node("Ustaw", 0, 31, 240, 42).label("Ustawienia", "").ui("button", "center", options({ { "parent", "Menu" } })));
        m.push(Node("Wyjście", 0, 81, 240, 38).label("Wyjście", "").ui("button", "center", options({ { "parent", "Menu" } })));

        m.push(Node("Ustawienia", 0, 52, 380, 236).label("Ustawienia").font("baloo", 1.35).visible(false)
                   .ui("panel", "center"));
        m.push(Node("Głośność", 0, -50, 330, 28).label("Głośność", "").ui("slider", "center",
                   options({ { "parent", "Ustawienia" }, { "value", 70 }, { "min", 0 }, { "max", 100 }, { "step", 5 } })));
        m.push(Node("Pełny ekran", 0, -17, 330, 28).label("Pełny ekran", "").ui("checkbox", "center",
                   options({ { "parent", "Ustawienia" } })));
        m.push(Node("Wstrząsy", 0, 17, 330, 28).label("Wstrząsy ekranu", "").ui("toggle", "center",
                   options({ { "parent", "Ustawienia" }, { "checked", true } })));
        m.push(Node("Motyw", 0, 54, 330, 34).label("Motyw", "").ui("dropdown", "center", options({
                   { "parent", "Ustawienia" },
                   { "items", strings({ "Predator", "Predator jasny", "Ciemny", "Jasny", "Neonowy", "Drewno", "Cukierkowy", "Retro", "Szkło" }) },
                   { "selected", 0 } })));
        m.push(Node("Wróć", 0, 94, 160, 32).label("Wróć", "").ui("button", "center", options({ { "parent", "Ustawienia" } })));

        m.push(Node("Rekord", 12, -16, 200, 22).ui("label", "bottom-left", options({ { "align", "left" } }))
                   .label("").font("jetbrains-mono", 0.8, "#fde68a"));
        // x,y to środek elementu liczony od punktu zaczepienia
        m.push(Node("Wersja", -62, -16, 100, 22).label("wersja 1.0").font("jetbrains-mono", 0.75, "#64748b")
                   .ui("label", "bottom-right", options({ { "align", "right" } })));
        t.json("scenes/main.scene.json", makeScene("#0b1026", 0, "scripts/menu.wl", m));

        // ---- gra ----
        Json g = Json::array();
        g.push(Node("Niebo", 320, 180, 640, 360).layer(-10).script("scripts/sky.wl"));
        g.push(Node("Ziemia", 320, 352, 640, 16).rect("#1e293b"));
        g.push(Node("Koszyk", 320, 326, 88, 12).tag("basket").rect("#0ea5e9").body("kinematic", false, false)
                   .script("scripts/basket.wl"));

        g.push(Node("Pasek", 0, 23, 640, 46).ui("panel", "top", options({ { "background", "#0f172acc" }, { "radius", 0 } })));
        g.push(Node("Wynik", 80, 23, 140, 30).label("Gwiazdy: 0").font("baloo", 1.15, "#fde047")
                   .ui("label", "top-left", options({ { "align", "left" } })));
        g.push(Node("Postęp", -6, 23, 220, 22).font("nunito", 0.8).ui("progress", "top",
                   options({ { "min", 0 }, { "max", 15 }, { "value", 0 } })));
        g.push(Node("Życia", -118, 23, 100, 30).label("Życia: 3").font("baloo", 1.15, "#fda4af")
                   .ui("label", "top-right", options({ { "align", "right" } })));
        g.push(Node("Przycisk pauzy", -30, 23, 40, 32).label("II").font("russo-one", 0.9)
                   .ui("button", "top-right"));
        g.push(Node("Gracz imię", 12, -16, 200, 22).label("").font("caveat", 1.3, "#a5f3fc").layer(1)
                   .ui("label", "bottom-left", options({ { "align", "left" } })));

        g.push(Node("Pauza", 0, 0, 640, 360).layer(10).visible(false)
                   .ui("panel", "center", options({ { "background", "#030712b0" } })));
        g.push(Node("Okno pauzy", 0, 0, 320, 264).label("Pauza").font("bungee", 1.5)
                   .ui("panel", "center", options({ { "parent", "Pauza" } })));
        g.push(Node("Wznów", 0, -54, 240, 44).label("Wznów").font("baloo", 1.35)
                   .ui("button", "center", options({ { "parent", "Okno pauzy" }, { "background", "#16a34a" } })));
        g.push(Node("Od nowa", 0, -4, 240, 40).label("Od nowa", "").ui("button", "center", options({ { "parent", "Okno pauzy" } })));
        g.push(Node("PauzaGłośność", 0, 40, 240, 28).label("Dźwięk", "").ui("slider", "center",
                   options({ { "parent", "Okno pauzy" }, { "value", 70 }, { "min", 0 }, { "max", 100 }, { "step", 5 } })));
        g.push(Node("Do menu", 0, 86, 240, 40).label("Menu główne", "").ui("button", "center",
                   options({ { "parent", "Okno pauzy" } })));

        g.push(Node("Koniec", 0, 0, 640, 360).layer(20).visible(false)
                   .ui("panel", "center", options({ { "background", "#030712c0" } })));
        g.push(Node("Okno końca", 0, 0, 420, 210).label("Koniec gry").font("bungee", 1.6)
                   .ui("panel", "center", options({ { "parent", "Koniec" } })));
        g.push(Node("Wynik końcowy", 0, -8, 380, 30).label("").ui("label", "center", options({ { "parent", "Okno końca" } })));
        g.push(Node("Jeszcze raz", -96, 55, 176, 44).label("Jeszcze raz").font("baloo", 1.2)
                   .ui("button", "center", options({ { "parent", "Okno końca" }, { "background", "#16a34a" } })));
        g.push(Node("Koniec menu", 96, 55, 176, 44).label("Menu główne", "").ui("button", "center",
                   options({ { "parent", "Okno końca" } })));
        t.json("scenes/game.scene.json", makeScene("#0b1026", 0, "scripts/game.wl", g));

        t.text("scripts/menu.wl", MenuScript);
        t.text("scripts/sky.wl", SkyScript);
        t.text("scripts/game.wl", GameScript);
        t.text("scripts/basket.wl", BasketScript);
        t.text("scripts/star.wl", StarScript);
        return t;
    }
}
