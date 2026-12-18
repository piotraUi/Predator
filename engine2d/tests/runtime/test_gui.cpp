// Testy interfejsu gry i czcionek w scenach.
#include "wn/test.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <string>
#include <vector>

using namespace wn;
using namespace wn::runtime;

namespace
{
    std::string root() { return (std::filesystem::temp_directory_path() / "waternelo-test-gui").u8string(); }

    std::string element(const std::string& name, const std::string& type, int x, int y, int w, int h,
                        const std::string& ui = "", const std::string& more = "")
    {
        // bez 'anchor' x,y to lewy górny róg (w plikach scen x,y to zawsze środek)
        if (ui.find("anchor") == std::string::npos) { x += w / 2; y += h / 2; }
        return "{\"name\":\"" + name + "\",\"x\":" + std::to_string(x) + ",\"y\":" + std::to_string(y) + ",\"w\":"
            + std::to_string(w) + ",\"h\":" + std::to_string(h) + ",\"ui\":{\"type\":\"" + type + "\"" + ui + "}" + more + "}";
    }

    std::string project(const std::string& name, const std::string& entities, const std::string& script)
    {
        const std::string dir = joinPath(root(), name);
        removeTree(dir);
        writeText(joinPath(dir, "project.json"), "{\"name\":\"G\",\"width\":320,\"height\":240}");
        writeText(joinPath(dir, "scenes/main.scene.json"),
                  "{\"script\":\"scripts/scene.wl\",\"entities\":[" + entities + "]}");
        writeText(joinPath(dir, "scripts/scene.wl"), script);
        return dir;
    }

    // Gra sterowana klatka po klatce
    struct Driver
    {
        Game game;
        InputState input;
        Image screen;
        std::vector<std::string> log;

        explicit Driver(const std::string& dir)
        {
            std::string error;
            CHECK(game.load(dir, error));
            screen = Image(game.config().width, game.config().height);
            frame();
        }
        void frame()
        {
            game.update(input, 1.0f / 60);
            Canvas canvas(screen);
            game.render(canvas);
            for (const auto& l : game.log())
            {
                log.push_back(l.text);
                if (l.isError) std::printf("    log: %s\n", l.text.c_str());
            }
            game.clearLog();
            input.endFrame();
        }
        void press(Key k)
        {
            input.down[int(k)] = input.pressed[int(k)] = input.repeated[int(k)] = true;
            frame();
            input.down[int(k)] = false;
            input.released[int(k)] = true;
            frame();
        }
        void mouseDown(int x, int y)
        {
            input.mouseX = float(x);
            input.mouseY = float(y);
            input.mouseDown[0] = input.mousePressed[0] = true;
            frame();
        }
        void mouseUp()
        {
            input.mouseDown[0] = false;
            input.mouseReleased[0] = true;
            frame();
        }
        void click(int x, int y) { mouseDown(x, y); mouseUp(); }
        bool printed(const std::string& line) const { return std::find(log.begin(), log.end(), line) != log.end(); }
        int count(const std::string& part) const
        {
            return int(std::count_if(log.begin(), log.end(),
                [&](const std::string& l) { return l.find(part) != std::string::npos; }));
        }
        Json entity(const std::string& name) const
        {
            const Json state = game.snapshot();
            for (const Json& e : state["entities"].items())
                if (e["name"].asString() == name) return e;
            return Json();
        }
    };

    const char* Echo = "func on_ui(e, event, v) { print(e.name + \" \" + event + \" \" + str(v)) }\n";
}

WN_TEST(ui_click_does_not_reach_world)
{
    const auto dir = project("click",
        element("B", "button", 0, 0, 80, 30, ",\"anchor\":\"center\"", ",\"script\":\"scripts/b.wl\"")
        + ",{\"name\":\"W\",\"x\":160,\"y\":120,\"w\":300,\"h\":200,\"script\":\"scripts/w.wl\"}",
        std::string(Echo) + "func update() { if mouse_pressed() { print(\"world press\") }\n"
        " if mouse_down() { print(\"world down\") } }");
    writeText(joinPath(dir, "scripts/b.wl"), "func on_click() { print(\"button\") }\nfunc on_hover() { print(\"hover\") }");
    writeText(joinPath(dir, "scripts/w.wl"), "func on_click() { print(\"world click\") }");
    Driver d(dir);
    d.click(160, 120);
    CHECK(d.printed("hover"));
    CHECK(d.printed("button"));
    CHECK(d.printed("B click nil"));
    CHECK(d.count("world") == 0);
    d.click(20, 40); // poza przyciskiem
    CHECK(d.printed("world click"));
    CHECK(d.printed("world press"));
    // Puszczenie poza przyciskiem anuluje kliknięcie
    d.log.clear();
    d.mouseDown(160, 120);
    d.input.mouseX = 5;
    d.mouseUp();
    CHECK(!d.printed("button"));
    CHECK(!d.game.hasErrors());
}

WN_TEST(ui_widgets_respond_to_mouse)
{
    const auto dir = project("widgets",
        element("S", "slider", 10, 10, 200, 20, ",\"max\":100,\"step\":10") + ","
        + element("C", "checkbox", 10, 40, 100, 24) + "," + element("T", "toggle", 10, 70, 100, 24) + ","
        + element("D", "dropdown", 10, 100, 120, 28, ",\"items\":[\"a\",\"b\",\"c\"]") + ","
        + element("L", "list", 150, 100, 100, 100, ",\"items\":[\"1\",\"2\",\"3\",\"4\",\"5\",\"6\",\"7\",\"8\"]") + ","
        + element("X", "button", 220, 10, 60, 24, ",\"enabled\":false"), Echo);
    Driver d(dir);
    d.mouseDown(20, 20);
    d.input.mouseX = 400;
    d.frame();
    d.mouseUp();
    CHECK(d.entity("S")["ui"]["value"].asNumber() == 100);
    CHECK(d.printed("S change 100"));
    d.click(20, 52);
    d.click(20, 82);
    CHECK(d.printed("C change true"));
    CHECK(d.entity("T")["ui"]["checked"].asBool());
    d.click(60, 114);
    d.click(60, 128 + 4 + 5 + 28 * 2 + 10); // trzecia pozycja pod przyciskiem (albo nad nim)
    CHECK(d.printed("D change 2"));
    d.click(190, 100 + 5 + 28 + 10);
    CHECK(d.entity("L")["ui"]["selected"].asInt() == 1);
    d.input.wheel = -2;
    d.frame();
    d.click(190, 100 + 5 + 10);
    CHECK(d.entity("L")["ui"]["selected"].asInt() == 2);
    d.click(240, 20);
    CHECK(d.count("X click") == 0);
    CHECK(!d.game.hasErrors());
}

WN_TEST(ui_keyboard_input_and_dropdown)
{
    const auto dir = project("keys",
        element("B", "button", 10, 10, 80, 24) + "," + element("I", "input", 10, 50, 150, 28) + ","
        + element("D", "dropdown", 10, 90, 120, 28, ",\"items\":[\"a\",\"b\",\"c\"]"),
        std::string(Echo) + "func update() { if pressed(\"space\") { print(\"world space\") }\n"
        " if pressed(\"r\") { print(\"world r\") }\n if pressed(\"escape\") { print(\"esc\") } }");
    Driver d(dir);
    d.press(Key::Down); // scena bez fizyki to menu: strzałka daje fokus
    d.press(Key::Space);
    CHECK(d.printed("B click nil"));
    CHECK(d.count("world space") == 0);
    d.press(Key::Down);
    d.input.text = "Zż r";
    d.press(Key::R);
    CHECK(d.count("world r") == 0);
    d.press(Key::Backspace);
    d.press(Key::Home);
    d.input.text = "!";
    d.frame();
    d.press(Key::Enter);
    CHECK(d.entity("I")["text"]["value"].asString() == "!Zż ");
    CHECK(d.printed("I submit !Zż "));
    d.press(Key::Tab);
    d.press(Key::Enter);
    d.press(Key::Down);
    d.press(Key::Down);
    d.press(Key::Enter);
    CHECK(d.printed("D change 2"));
    d.press(Key::Enter);
    d.press(Key::Escape); // zamyka listę i nie dociera do gry
    CHECK(d.count("esc") == 0);
    CHECK(!d.game.hasErrors());
}

WN_TEST(ui_keyboard_leaves_gameplay_alone)
{
    const auto dir = project("play",
        element("B", "button", 10, 10, 80, 24) + ",{\"name\":\"P\",\"x\":100,\"y\":100,\"body\":{\"gravity\":false}}",
        std::string(Echo) + "func update() { if pressed(\"space\") { print(\"jump\") } }");
    Driver d(dir);
    d.click(30, 20);
    d.press(Key::Right);
    d.press(Key::Space);
    CHECK(d.printed("jump"));
    CHECK(d.count("B click") == 1);
    d.press(Key::Tab); // Tab daje fokus także w trakcie gry
    d.press(Key::Space);
    CHECK(d.count("B click") == 2);
    CHECK(d.count("jump") == 1);
}

WN_TEST(ui_panels_pause_and_script_api)
{
    const std::string script = std::string(Echo) + R"WL(
var ticks = 0
func start() {
  ui_panel("P", "Menu", 0, 0, 200, 150, "center")
  var b = ui_button("Ok", "OK", 0, 20, 100, 30, "center")
  var s = ui_slider("S", "", 0, 0, 100, 20)
  s.max = 50
  s.min = 10
  s.value = 999
  print(s.value)
  var d = ui_dropdown("D", ["x", "y"], 60, 30, 80, 24)
  d.selected = 7
  print(str(d.selected) + " " + join(d.items, ","))
  d.items = ["q"]
  print(d.selected)
  ui_theme("neon")
  print(ui_theme() + " " + b.theme + " " + str(b.focused))
  ui_focus("Ok")
  print(b.focused)
  print(paused())
}
func update(dt) {
  ticks += 1
  if pressed("p") { paused(not paused()) }
  if pressed("t") { print("ticks " + ticks + " " + str(find("W").x > 100) + " " + int(find("W").x) + " " + int(time() * 60)) }
  if pressed("k") { find("Panel").destroy() }
  if pressed("h") { find("Panel").visible = false }
}
)WL";
    const auto dir = project("pause",
        "{\"name\":\"W\",\"x\":100,\"y\":50,\"vx\":60,\"body\":{\"type\":\"kinematic\"}},"
        + element("Panel", "panel", 0, 0, 100, 100, ",\"anchor\":\"bottom-right\"") + ","
        + element("Child", "button", 0, 0, 40, 20, ",\"anchor\":\"top-left\",\"parent\":\"Panel\""), script);
    Driver d(dir);
    CHECK(d.printed("50"));
    CHECK(d.printed("1 x,y"));
    CHECK(d.printed("0"));
    CHECK(d.printed("neon neon false"));
    CHECK(d.printed("true"));
    CHECK(d.printed("false"));
    d.press(Key::P);
    const double x = d.entity("W")["x"].asNumber();
    for (int i = 0; i < 30; i++) d.frame();
    CHECK(d.entity("W")["x"].asNumber() == x);
    d.press(Key::T);
    CHECK(d.count("ticks 3") >= 1);
    // Dziecko leży względem panelu: jego środek w lewym górnym rogu panelu (x,y = 0)
    d.log.clear();
    d.click(320 - 50 + 5, 240 - 50 + 3);
    CHECK(d.printed("Child click nil"));
    d.press(Key::H);
    d.log.clear();
    d.click(320 - 50 + 5, 240 - 50 + 3);
    CHECK(d.count("Child click") == 0);
    d.press(Key::K);
    CHECK(d.entity("Child").isNull());
    CHECK(!d.game.hasErrors());
}

WN_TEST(ui_fonts_config_and_check)
{
    const auto dir = project("fonts",
        "{\"name\":\"N\",\"x\":10,\"y\":10,\"text\":{\"value\":\"a\",\"font\":\"nie-ma\",\"size\":1.5}},"
        "{\"name\":\"I\",\"x\":10,\"y\":40,\"text\":{\"value\":\"Zażółć\",\"font\":\"inter\"}}",
        R"WL(
func start() {
  var e = find("I")
  e.size = 2.25
  e.font = "jetbrains-mono"
  print(e.font + " " + e.size)
  print(text_width("abc"))
  print(text_width("abc", 2, "pixel"))
  print(text_width("abc", 1, "inter") > 0)
  print(contains(fonts(), "inter") and contains(fonts(), "pixel"))
  set_fullscreen(true)
  print(is_fullscreen())
  volume(7)
  print(volume())
}
func draw() { ui_text("x", 0, 0, "white", 1.5, "nie-ma")  draw_text("y", 0, 0, nil, nil, "assets/brak.ttf") }
)WL");
    Driver d(dir);
    d.frame();
    CHECK(d.printed("jetbrains-mono 2.25"));
    CHECK(d.printed("24"));
    CHECK(d.printed("48"));
    CHECK(d.printed("true"));
    CHECK(d.printed("1"));
    CHECK(d.count("nieznana czcionka 'nie-ma'") == 1);
    CHECK(d.count("brak pliku czcionki") == 1);
    CHECK(!d.game.hasErrors());

    ProjectConfig c;
    c.font = "inter";
    c.fullscreen = true;
    c.icon = "assets/i.png";
    const ProjectConfig back = ProjectConfig::fromJson(c.toJson());
    CHECK(back.font == "inter" && back.fullscreen && back.icon == "assets/i.png");
    CHECK(!ProjectConfig().toJson().has("font") && !ProjectConfig().toJson().has("fullscreen"));

    writeText(joinPath(dir, "project.json"), "{\"font\":\"assets/brak.ttf\",\"icon\":\"../x.png\",\"fullscreen\":1}");
    writeText(joinPath(dir, "assets/zla.ttf"), "to nie czcionka");
    writeText(joinPath(dir, "scenes/main.scene.json"),
        "{\"uiTheme\":\"zly\",\"entities\":[" + element("A", "guzik", 0, 0, 1, 1, ",\"anchor\":\"x\",\"parent\":\"Z\"") + ","
        + element("B", "list", 0, 0, 1, 1, ",\"items\":[1],\"foo\":1,\"background\":\"zz\"",
                  ",\"text\":{\"font\":\"assets/zla.ttf\"}") + "]}");
    const auto problems = checkProject(dir);
    for (const char* part : { "assets/brak.ttf", "ikony", "fullscreen", "uiTheme", "guzik", "ui.anchor", "panelu 'Z'",
                              "ui.items", "ui.foo", "'zz'", "niepoprawna czcionka" })
    {
        const bool found = std::any_of(problems.begin(), problems.end(),
            [&](const Diagnostic& p) { return p.message.find(part) != std::string::npos; });
        CHECK(found);
        if (!found) std::printf("    brak: %s\n", part);
    }
}

WN_TEST(ui_snapshot_reloads_and_menu_template_flows)
{
    const std::string dir = joinPath(root(), "menu");
    removeTree(dir);
    std::string error;
    CHECK(createProject(dir, "menu", error));
    CHECK(checkProject(dir).empty());
    Driver d(dir);
    d.click(320, 259); // Ustawienia
    CHECK(d.entity("Ustawienia")["visible"].asBool());
    // Stan gry zapisany jako scena wczytuje się bez problemów
    writeText(joinPath(dir, "scenes/copy.scene.json"), d.game.snapshot().dump(2));
    CHECK(checkProject(dir).empty());
    d.press(Key::Escape);
    CHECK(d.entity("Menu")["visible"].asBool());
    d.click(320, 204); // Graj
    d.frame();
    CHECK(d.game.currentScene() == "scenes/game.scene.json");
    d.press(Key::Escape);
    CHECK(d.entity("Pauza")["visible"].asBool());
    d.press(Key::Enter); // Wznów ma fokus
    CHECK(!d.entity("Pauza")["visible"].asBool());
    d.click(610, 23); // przycisk pauzy
    CHECK(d.entity("Pauza")["visible"].asBool());
    d.click(320, 266); // Menu główne
    d.frame();
    CHECK(d.game.currentScene() == "scenes/main.scene.json");
    CHECK(!d.game.hasErrors());
}
