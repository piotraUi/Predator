#include "presets.h"

namespace wn::editor
{
    const std::vector<Preset>& presets()
    {
        static const std::vector<Preset> list = {
            { "player", "Gracz", "ruch i skok, ze skryptem" },
            { "platform", "Platforma", "nieruchoma, można na niej stać" },
            { "coin", "Moneta", "do zbierania, ze skryptem" },
            { "circle", "Koło", "spada i się odbija" },
            { "text", "Tekst", "napis na scenie" },
            { "empty", "Pusty", "sam prostokąt bez wyglądu" },
        };
        return list;
    }

    static const char* kPlayerScript =
        "// Sterowanie graczem: strzałki lub A/D, skok spacją\n"
        "func update(dt) {\n"
        "  var speed = self.props.speed or 160\n"
        "  var move = 0\n"
        "  if key(\"left\") or key(\"a\") { move -= 1 }\n"
        "  if key(\"right\") or key(\"d\") { move += 1 }\n"
        "  self.vx = move * speed\n"
        "  if move != 0 { self.flip_x = move < 0 }\n"
        "  if (pressed(\"space\") or pressed(\"up\") or pressed(\"w\")) and self.on_ground {\n"
        "    self.vy = -(self.props.jump or 330)\n"
        "    sfx(\"jump\")\n"
        "  }\n"
        "  // wypadnięcie poza planszę\n"
        "  if self.y > screen_height() + 200 { restart() }\n"
        "}\n";

    static const char* kCoinScript =
        "// Moneta znika po dotknięciu przez gracza\n"
        "func on_collision(other) {\n"
        "  if other.has_tag(\"player\") and self.alive {\n"
        "    sfx(\"coin\")\n"
        "    game.coins = (game.coins or 0) + 1\n"
        "    self.destroy()\n"
        "  }\n"
        "}\n";

    Json makePreset(Document& doc, const std::string& id, float x, float y)
    {
        Json e = Json::object();
        auto base = [&](const char* name, double w, double h) {
            e.set("name", doc.uniqueName(name));
            e.set("x", double(x));
            e.set("y", double(y));
            e.set("w", w);
            e.set("h", h);
        };
        auto sprite = [&](const char* shape, const char* color) {
            setNested(e, "sprite", "shape", shape);
            setNested(e, "sprite", "color", color);
        };
        auto body = [&](const char* type, bool solid) {
            setNested(e, "body", "type", type);
            if (!solid) setNested(e, "body", "solid", false);
        };
        auto tag = [&](const char* t) { e.set("tags", Json(Json::Array{ Json(t) })); };

        if (id == "player")
        {
            base("Gracz", 16, 24);
            tag("player");
            sprite("rect", "#38bdf8");
            body("dynamic", true);
            if (doc.createScript("scripts/player.wl", kPlayerScript)) e.set("script", "scripts/player.wl");
            setNested(e, "props", "speed", 160);
            setNested(e, "props", "jump", 330);
        }
        else if (id == "platform")
        {
            base("Platforma", 96, 16);
            tag("platform");
            sprite("rect", "#4ade80");
            body("static", true);
        }
        else if (id == "coin")
        {
            base("Moneta", 12, 12);
            tag("coin");
            sprite("circle", "#facc15");
            body("static", false);
            if (doc.createScript("scripts/coin.wl", kCoinScript)) e.set("script", "scripts/coin.wl");
        }
        else if (id == "circle")
        {
            base("Koło", 32, 32);
            sprite("circle", "#f472b6");
            body("dynamic", true);
            setNested(e, "body", "bounce", 0.6);
        }
        else if (id == "text")
        {
            base("Tekst", 96, 16);
            setNested(e, "text", "value", "Witaj!");
            setNested(e, "text", "color", "#ffffff");
            setNested(e, "text", "size", 1);
        }
        else
        {
            base("Obiekt", 32, 32);
        }
        return e;
    }

    std::string newScriptText(bool forScene)
    {
        if (forScene)
            return "// Skrypt sceny (bez self)\n"
                   "func start() {\n"
                   "}\n\n"
                   "func update(dt) {\n"
                   "}\n\n"
                   "func draw() {\n"
                   "  ui_text(\"Punkty: \" + (game.coins or 0), 8, 8)\n"
                   "}\n";
        return "// Skrypt obiektu: self to ten obiekt\n"
               "func start() {\n"
               "}\n\n"
               "func update(dt) {\n"
               "}\n\n"
               "func on_collision(other) {\n"
               "}\n";
    }

    const std::vector<CheatSection>& cheatSheet()
    {
        static const std::vector<CheatSection> sections = {
            { "Język",
              "# Zmienne i typy\n"
              "var speed = 120            // liczba\n"
              "var name = \"Ala\"           // napis\n"
              "var list = [\"a\", \"b\"]      // lista, indeksy od 0\n"
              "var stats = { hp: 3 }      // mapa: stats.hp\n"
              "\n"
              "# Warunki i pętle\n"
              "if hp > 0 { } else if hp == 0 { } else { }\n"
              "while hp > 0 { hp -= 1 }\n"
              "for i in range(3) { print(i) }\n"
              "for item in list { print(item) }\n"
              "\n"
              "# Funkcje\n"
              "func add(a, b) { return a + b }\n"
              "var twice = func(v) { return v * 2 }\n"
              "\n"
              "# Operatory\n"
              "+ - * / %   == != < <= > >=   and or not\n"
              "= += -= *= /=\n"
              "Fałszywe są tylko nil i false.\n"
              "\n"
              "# Wbudowane\n"
              "print len type str num int abs floor ceil round\n"
              "sqrt sin cos atan2 pow min max clamp lerp sign\n"
              "range push pop insert remove contains index_of\n"
              "sort keys join split upper lower substr  PI\n" },
            { "Obiekty",
              "# Zdarzenia (wszystkie opcjonalne)\n"
              "func start() { }             // raz na początku\n"
              "func update(dt) { }          // co klatkę\n"
              "func draw() { }              // własne rysowanie\n"
              "func on_collision(other) { } // dotyk\n"
              "func on_click() { }          // kliknięcie\n"
              "\n"
              "# self: pola do odczytu i zapisu\n"
              "x y (środek)  w h  vx vy  rotation  visible\n"
              "color  text  name  layer  flip_x  frame\n"
              "solid  gravity\n"
              "\n"
              "# tylko do odczytu\n"
              "on_ground  alive  id  props\n"
              "\n"
              "# metody\n"
              "self.destroy()\n"
              "self.has_tag(\"player\")   self.add_tag(\"x\")\n"
              "self.touching(other)\n"
              "other.call(\"nazwa_funkcji\", 1)\n"
              "\n"
              "# Przykład\n"
              "func update(dt) {\n"
              "  if key(\"right\") { self.x += 100 * dt }\n"
              "}\n" },
            { "Gra",
              "# Wejście\n"
              "key(n)  pressed(n)  released(n)\n"
              "  \"left\" \"right\" \"up\" \"down\" \"space\" \"a\" ...\n"
              "mouse_x()  mouse_y()\n"
              "mouse_down(b)  mouse_pressed(b)   // 0 lewy\n"
              "\n"
              "# Scena\n"
              "find(\"Gracz\")   find_all(\"coin\")\n"
              "spawn({ name: \"Kula\", x: 10, y: 10,\n"
              "        sprite: { shape: \"circle\" } })\n"
              "load_scene(\"level2\")   restart()   quit()\n"
              "camera(x, y)  camera_x()  camera_y()\n"
              "shake(sila, czas)\n"
              "screen_width()  screen_height()  time()\n"
              "set_gravity(gx, gy)\n"
              "after(2, func() { })   every(1, func() { })\n"
              "\n"
              "# Dane\n"
              "game.punkty = 5            // między scenami\n"
              "save(\"rekord\", 10)   load(\"rekord\", 0)\n"
              "\n"
              "# Losowość\n"
              "random()  random(a, b)  random_int(a, b)\n"
              "choice(lista)   distance(x1, y1, x2, y2)\n" },
            { "Grafika i dźwięk",
              "# Rysowanie (tylko w draw), świat gry\n"
              "draw_rect(x, y, w, h, color)   // lewy górny\n"
              "draw_circle(x, y, r, color)\n"
              "draw_line(x1, y1, x2, y2, color)\n"
              "draw_text(tekst, x, y, color, size)\n"
              "\n"
              "# Rysowanie na ekranie (HUD)\n"
              "ui_rect(x, y, w, h, color)\n"
              "ui_text(tekst, x, y, color, size)\n"
              "\n"
              "# Kolory\n"
              "\"#38bdf8\"  \"red\"  \"white\"  \"#00000080\"\n"
              "\n"
              "# Dźwięk\n"
              "sfx(\"jump\")  // coin hit explode laser\n"
              "             // powerup click\n"
              "tone(440, 0.2, \"square\")\n"
              "             // sine square triangle noise\n" },
            { "Interfejs",
              "# Element interfejsu: obiekt z polem ui\n"
              "func on_click() { }          // przycisk\n"
              "func on_change(value) { }    // suwak, pola, listy\n"
              "func on_submit(text) { }     // Enter w polu tekstowym\n"
              "func on_hover() { }\n"
              "// skrypt sceny:\n"
              "func on_ui(element, event, value) { }\n"
              "\n"
              "# self\n"
              "text value checked selected items\n"
              "enabled focused visible x y w h font size\n"
              "\n"
              "# Funkcje\n"
              "ui_button(nazwa, tekst, x, y, w, h, kotwica)\n"
              "ui_focus(nazwa)   ui_theme(nazwa)\n"
              "ui_label ui_panel ui_slider ui_input ... (tak samo)\n"
              "paused(true)      paused()\n"
              "mouse_over_ui()   is_fullscreen()\n"
              "volume(0.5)       volume()\n"
              "\n"
              "# Czcionki\n"
              "ui_text(tekst, x, y, color, size, font)\n"
              "text_width(tekst, size, font)   fonts()\n"
              "set_fullscreen(true)\n"
              "\n"
              "# Motywy\n"
              "dark light neon wood candy retro glass\n" },
            { "Skróty edytora",
              "# Projekt\n"
              "Ctrl+S        zapisz wszystko\n"
              "F5            graj / zatrzymaj\n"
              "F6            uruchom od nowa\n"
              "F1            ta ściąga\n"
              "\n"
              "# Edycja\n"
              "Ctrl+Z        cofnij\n"
              "Ctrl+Y        ponów\n"
              "Ctrl+D        duplikuj obiekt\n"
              "Delete        usuń obiekt\n"
              "Strzałki      przesuń o 1 px\n"
              "Shift+strzałki  przesuń o oczko siatki\n"
              "Esc           odznacz / zamknij okno\n"
              "\n"
              "# Widok sceny\n"
              "Kółko myszy   przybliż / oddal\n"
              "Prawy lub środkowy przycisk: przesuwanie\n"
              "F             pokaż zaznaczony obiekt\n"
              "Alt           chwilowo bez przyciągania\n" },
        };
        return sections;
    }
}
