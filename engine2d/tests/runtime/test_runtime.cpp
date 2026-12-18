#define WN_TEST_MAIN
#include "wn/test.h"
#include "wn/runtime.h"
#include "wn/script.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <string>
#include <vector>

using namespace wn;
using namespace wn::runtime;
namespace fs = std::filesystem;

namespace
{
    std::string tempRoot()
    {
        return (fs::temp_directory_path() / "waternelo-test-runtime").u8string();
    }

    // Świeży projekt testowy: scena z podanymi obiektami i skrypt sceny
    std::string project(const std::string& name, const std::string& entities, const std::string& sceneScript = "",
                        const std::vector<std::pair<std::string, std::string>>& files = {}, double gravity = 900)
    {
        const std::string dir = joinPath(tempRoot(), name);
        removeTree(dir);
        writeText(joinPath(dir, "project.json"), "{\"name\":\"Test\",\"width\":320,\"height\":240}");
        std::string scene = "{\"gravity\":[0," + std::to_string(gravity) + "],\"entities\":[" + entities + "]";
        if (!sceneScript.empty())
        {
            scene += ",\"script\":\"scripts/scene.wl\"";
            writeText(joinPath(dir, "scripts/scene.wl"), sceneScript);
        }
        writeText(joinPath(dir, "scenes/main.scene.json"), scene + "}");
        for (const auto& f : files) writeText(joinPath(dir, f.first), f.second);
        return dir;
    }

    const Json* entity(const Json& state, const std::string& name)
    {
        for (const Json& e : state["entities"].items())
            if (e["name"].asString() == name) return &e;
        return nullptr;
    }

    double field(const HeadlessResult& r, const std::string& name, const char* key)
    {
        const Json* e = entity(r.state, name);
        return e ? (*e)[key].asNumber(-99999) : -99999;
    }

    bool logged(const HeadlessResult& r, const std::string& part)
    {
        return std::any_of(r.log.begin(), r.log.end(),
            [&](const LogLine& l) { return l.text.find(part) != std::string::npos; });
    }

    HeadlessResult run(const std::string& dir, int frames, const std::vector<HeadlessInput>& in = {})
    {
        HeadlessResult r = runHeadless(dir, frames, in);
        for (const LogLine& l : r.log)
            if (l.isError) std::printf("    log: %s\n", l.text.c_str());
        return r;
    }

    const char* Floor = "{\"name\":\"Floor\",\"x\":160,\"y\":210,\"w\":320,\"h\":20,\"body\":{\"type\":\"static\"}}";
}

WN_TEST(falling_body_rests_without_jitter)
{
    const auto dir = project("rest", std::string(Floor) +
        ",{\"name\":\"Box\",\"x\":100,\"y\":20,\"w\":15,\"h\":17,\"body\":{},\"script\":\"scripts/box.wl\"}", "",
        { { "scripts/box.wl",
            "var frames = 0\nvar last = 0\nfunc update(dt) { frames += 1\n if frames > 60 {\n"
            " if not self.on_ground or self.y != last { print(\"jitter \" + self.y) } }\n last = self.y }" } });
    const auto r = run(dir, 200);
    CHECK(r.ok);
    CHECK(std::abs(field(r, "Box", "y") - 191.5) < 1e-6);
    CHECK(!logged(r, "jitter"));
}

WN_TEST(no_tunnelling_at_high_speed)
{
    const auto dir = project("tunnel", std::string(Floor) +
        ",{\"name\":\"Wall\",\"x\":250,\"y\":100,\"w\":2,\"h\":200,\"body\":{\"type\":\"static\"}}"
        ",{\"name\":\"Fast\",\"x\":20,\"y\":100,\"w\":8,\"h\":8,\"vx\":90000,\"body\":{\"gravity\":false}}"
        ",{\"name\":\"Drop\",\"x\":40,\"y\":-4000,\"w\":8,\"h\":8,\"vy\":50000,\"body\":{}}");
    const auto r = run(dir, 60);
    CHECK(std::abs(field(r, "Fast", "x") - 245) < 1e-6);
    CHECK(std::abs(field(r, "Drop", "y") - 196) < 1e-6);
}

WN_TEST(seams_between_tiles_do_not_snag)
{
    std::string tiles;
    for (int i = 0; i < 10; i++)
        tiles += "{\"name\":\"T\",\"x\":" + std::to_string(16 + i * 32) + ",\"y\":210,\"w\":32,\"h\":20,\"body\":{\"type\":\"static\"}},";
    const auto dir = project("seams", tiles +
        "{\"name\":\"P\",\"x\":10,\"y\":192,\"w\":16,\"h\":16,\"body\":{},\"script\":\"scripts/p.wl\"}", "",
        { { "scripts/p.wl", "func update(dt) { self.vx = 120 }" } });
    const auto r = run(dir, 120);
    CHECK(std::abs(field(r, "P", "x") - 250) < 0.01);
    CHECK(std::abs(field(r, "P", "y") - 192) < 1e-6);
}

WN_TEST(bounce_and_moving_platform)
{
    const auto dir = project("bounce", std::string(Floor) +
        ",{\"name\":\"Ball\",\"x\":280,\"y\":100,\"w\":10,\"h\":10,\"body\":{\"bounce\":0.8},\"script\":\"scripts/ball.wl\"}"
        ",{\"name\":\"Lift\",\"x\":60,\"y\":150,\"w\":60,\"h\":10,\"vx\":30,\"body\":{\"type\":\"kinematic\"}}"
        ",{\"name\":\"Rider\",\"x\":60,\"y\":140,\"w\":10,\"h\":10,\"body\":{}}", "",
        { { "scripts/ball.wl", "var bounced = false\nfunc update(dt) { if self.vy < -100 and not bounced { bounced = true\n print(\"bounced\") } }" } });
    const auto r = run(dir, 120);
    CHECK(logged(r, "bounced"));
    CHECK(std::abs(field(r, "Lift", "x") - 120) < 0.01);
    CHECK(std::abs(field(r, "Rider", "x") - field(r, "Lift", "x")) < 1.5);
    CHECK(std::abs(field(r, "Rider", "y") - 140) < 0.01);
}

WN_TEST(input_pressed_released_mouse_and_click)
{
    const auto dir = project("input",
        "{\"name\":\"Button\",\"x\":50,\"y\":50,\"w\":40,\"h\":40,\"script\":\"scripts/b.wl\"}",
        "var n = 0\nfunc update(dt) { if pressed(\"space\") { n += 1\n print(\"press \" + n) }\n"
        " if released(\"space\") { print(\"release\") }\n if mouse_pressed() { print(\"mouse \" + mouse_x() + \",\" + mouse_y()) } }",
        { { "scripts/b.wl", "func on_click() { print(\"clicked\") }" } });
    std::vector<HeadlessInput> in(3);
    in[0] = { 0, 2, { "space" }, -1, -1, false };
    in[1] = { 10, 10, { "space" }, 45, 55, false };
    in[2] = { 12, 14, {}, -1, -1, true };
    const auto r = run(dir, 20, in);
    CHECK(r.ok);
    CHECK(logged(r, "press 2"));
    CHECK(!logged(r, "press 3"));
    CHECK(logged(r, "release"));
    CHECK(logged(r, "mouse 45,55"));
    CHECK(logged(r, "clicked"));
}

WN_TEST(collisions_sensors_spawn_destroy_and_stale_objects)
{
    const auto dir = project("stale",
        "{\"name\":\"A\",\"x\":50,\"y\":50,\"script\":\"scripts/a.wl\"}"
        ",{\"name\":\"B\",\"tags\":[\"b\"],\"x\":60,\"y\":50,\"body\":{\"type\":\"kinematic\",\"solid\":false}}",
        "var kept = nil\nfunc start() { kept = spawn({ name: \"C\", x: 200, y: 50, vx: 60, body: { gravity: false } })\n"
        " print(\"vx \" + kept.vx)\n kept.color = \"red\"\n after(0.1, func() { kept.destroy()\n print(\"alive \" + kept.alive) })\n"
        " after(0.3, func() { print(kept.x) }) }",
        { { "scripts/a.wl",
            "var other_ref = nil\nfunc start() { print(\"same \" + (find(\"A\") == self)) }\n"
            "func on_collision(other) { if other.has_tag(\"b\") { print(\"hit \" + other.name)\n other.destroy()\n print(\"after \" + other.alive + \" \" + other.x) } }" } });
    const auto r = run(dir, 40);
    CHECK(logged(r, "same true"));
    CHECK(logged(r, "vx 60"));
    CHECK(logged(r, "hit B"));
    CHECK(logged(r, "after false 60"));
    CHECK(logged(r, "alive false"));
    CHECK(logged(r, "scripts/scene.wl:"));
    CHECK(logged(r, "nie istnieje"));
    CHECK(!r.ok);
    CHECK(entity(r.state, "B") == nullptr);
}

WN_TEST(callbacks_may_destroy_self_and_change_scene)
{
    const auto dir = project("change",
        "{\"name\":\"A\",\"x\":50,\"y\":50,\"script\":\"scripts/a.wl\"},{\"name\":\"B\",\"x\":55,\"y\":50}", "",
        { { "scripts/a.wl",
            "func on_collision(o) { save(\"n\", 7)\n game.kept = self\n load_scene(\"second\")\n self.destroy() }" },
          { "scenes/second.scene.json", "{\"script\":\"scripts/second.wl\",\"entities\":[{\"name\":\"Z\"}]}" },
          { "scripts/second.wl",
            "func start() { print(\"second \" + load(\"n\", 0))\n print(\"old \" + game.kept.alive)\n after(0.05, restart_me) }\n"
            "func restart_me() { if not game.again { game.again = true\n restart() } }" } });
    const auto r = run(dir, 30);
    CHECK(r.ok);
    CHECK(logged(r, "second 7"));
    CHECK(logged(r, "old false"));
    CHECK(entity(r.state, "Z") != nullptr);
    CHECK(!fileExists(joinPath(dir, ".save.json")));
}

WN_TEST(timers_and_recursive_spawn_are_safe)
{
    const auto dir = project("timers", "",
        "var n = 0\nfunc start() { every(0.1, func() { n += 1\n print(\"tick \" + n) })\n"
        " spawn({ name: \"R\", script: \"scripts/r.wl\" }) }",
        { { "scripts/r.wl", "func start() { if len(find_all(\"r\")) < 200 { self.add_tag(\"r\")\n spawn({ script: \"scripts/r.wl\" }) } }" } });
    const auto r = run(dir, 61);
    CHECK(r.ok);
    CHECK(logged(r, "tick 10"));
    CHECK(!logged(r, "tick 11"));
    CHECK(r.state["entities"].size() == 201);
}

WN_TEST(paths_cannot_escape_project)
{
    const auto dir = project("paths", "{\"name\":\"E\",\"sprite\":{\"image\":\"../secret.png\"}}",
        "func start() { load_scene(\"../../x\") }");
    const auto r = run(dir, 3);
    CHECK(!r.ok);
    CHECK(logged(r, "niedozwolona"));
    const auto dir2 = project("paths2", "",
        "func start() { spawn({ script: \"C:/Windows/win.ini\" }) }");
    const auto r2 = run(dir2, 3);
    CHECK(logged(r2, "niedozwolona"));
}

WN_TEST(save_load_writes_file_in_normal_game)
{
    const auto dir = project("save", "", "func start() { var n = load(\"runs\", 0)\n save(\"runs\", n + 1)\n save(\"m\", { a: [1, \"ż\"] })\n print(\"runs \" + (n + 1)) }");
    for (int i = 0; i < 2; i++)
    {
        Game game;
        std::string error;
        CHECK(game.load(dir, error));
    }
    std::string text;
    CHECK(readText(joinPath(dir, ".save.json"), text));
    Json j;
    std::string error;
    CHECK(Json::parse(text, j, error));
    CHECK(j["runs"].asInt() == 2);
}

WN_TEST(draw_functions_render_pixels_and_fail_outside_draw)
{
    const auto dir = project("draw", "{\"name\":\"D\",\"x\":0,\"y\":0,\"script\":\"scripts/d.wl\"}", "",
        { { "scripts/d.wl", "func draw() { draw_rect(10, 10, 20, 20, \"#ff0000\")\n ui_rect(100, 10, 20, 20, \"#00ff00\") }\n"
                            "func update(dt) { camera(170, 120) }" } });
    const auto r = run(dir, 3);
    CHECK(r.ok);
    CHECK(Color::unpack(r.screen.pixels[15 * 320 + 5]).r == 255);
    CHECK(Color::unpack(r.screen.pixels[15 * 320 + 105]).g == 255);
    const auto bad = run(project("draw2", "", "func start() { draw_rect(0, 0, 1, 1) }"), 1);
    CHECK(!bad.ok);
    CHECK(logged(bad, "draw()"));
}

WN_TEST(determinism_with_seed)
{
    const auto dir = project("seed", "", "func start() { print(\"r \" + random() + \" \" + random_int(1, 1000)) }");
    const auto a = runHeadless(dir, 1, {}, "", 5), b = runHeadless(dir, 1, {}, "", 5), c = runHeadless(dir, 1, {}, "", 6);
    CHECK(!a.log.empty() && a.log[0].text == b.log[0].text);
    CHECK(!c.log.empty() && a.log[0].text != c.log[0].text);
}

WN_TEST(audio_mixer_produces_bounded_sound)
{
    const auto dir = project("audio", "",
        "func start() { for n in [\"jump\", \"coin\", \"hit\", \"explode\", \"laser\", \"powerup\", \"click\"] { sfx(n) }\n tone(440, 0.2, \"sine\") }");
    Game game;
    std::string error;
    CHECK(game.load(dir, error));
    CHECK(!game.hasErrors());
    std::vector<float> buffer(4800);
    game.audio(buffer.data(), int(buffer.size()), 48000);
    float peak = 0;
    for (float v : buffer) peak = std::max(peak, std::abs(v));
    CHECK(peak > 0.1f && peak <= 1.0f);
    for (int i = 0; i < 20; i++) game.audio(buffer.data(), int(buffer.size()), 48000);
    CHECK(buffer[100] == 0);
}

WN_TEST(check_project_reports_problems)
{
    const auto dir = project("check", "{\"name\":\"E\",\"script\":\"scripts/none.wl\",\"sprite\":{\"image\":\"assets/none.png\"}}", "",
        { { "scripts/bad.wl", "var x = 1\nfunc f( {" }, { "scenes/broken.scene.json", "{\n \"entities\": [,]\n}" } });
    const auto d = checkProject(dir);
    auto has = [&](const std::string& file, const std::string& part) {
        return std::any_of(d.begin(), d.end(), [&](const Diagnostic& x) {
            return x.file == file && x.message.find(part) != std::string::npos; });
    };
    CHECK(has("scenes/main.scene.json", "scripts/none.wl"));
    CHECK(has("scenes/main.scene.json", "assets/none.png"));
    CHECK(has("scenes/broken.scene.json", "JSON"));
    CHECK(std::any_of(d.begin(), d.end(), [](const Diagnostic& x) { return x.file == "scripts/bad.wl" && x.line == 2; }));
}

WN_TEST(templates_create_check_and_run)
{
    for (const std::string& name : templateNames())
    {
        const std::string dir = joinPath(tempRoot(), "tpl-" + name);
        removeTree(dir);
        std::string error;
        CHECK(createProject(dir, name, error));
        CHECK(!createProject(dir, name, error));
        for (const Diagnostic& d : checkProject(dir))
        {
            std::printf("    %s %s:%d %s\n", name.c_str(), d.file.c_str(), d.line, d.message.c_str());
            CHECK(false);
        }
        std::vector<std::string> scenes = { "" };
        for (const std::string& f : listFiles(dir))
            if (f.size() > 11 && f.compare(f.size() - 11, 11, ".scene.json") == 0) scenes.push_back(f);
        for (const std::string& scene : scenes)
        {
            // Chaotyczne wejście: losowe klawisze i kliknięcia
            std::vector<HeadlessInput> inputs;
            const char* keys[] = { "left", "right", "up", "down", "space", "enter" };
            unsigned state = 12345;
            for (int f = 0; f < 1800; f += 12)
            {
                state = state * 1103515245u + 12345u;
                inputs.push_back({ f, f + 10, { keys[(state >> 16) % 6], keys[(state >> 20) % 6] },
                                   int((state >> 8) % 400), int((state >> 12) % 300), (state & 64) != 0 });
            }
            const HeadlessResult r = runHeadless(dir, 1800, inputs, scene, 3);
            CHECK(r.ok);
            if (!r.ok) std::printf("    %s %s: %s\n", name.c_str(), scene.c_str(), r.error.c_str());
        }
    }
}

WN_TEST(export_web_copies_player_and_pack)
{
    const auto dir = project("export", "");
    const std::string player = joinPath(tempRoot(), "player");
    writeText(joinPath(player, "waternelo-player.js"), "js");
    writeText(joinPath(player, "waternelo-player.wasm"), "wasm");
    writeText(joinPath(player, "player.html"), "<html></html>");
    std::string error;
    CHECK(exportWeb(dir, joinPath(dir, "export/web"), player, error));
    CHECK(fileExists(joinPath(dir, "export/web/index.html")));
    CHECK(fileExists(joinPath(dir, "export/web/game.wnpack")));
    CHECK(!exportWeb(dir, joinPath(dir, "scripts"), player, error));
    CHECK(!exportWeb(dir, joinPath(dir, "export/x"), joinPath(tempRoot(), "missing"), error));
}

WN_TEST(game_app_shows_errors_and_reloads)
{
    const auto dir = project("app", "", "func update(dt) { var a = nil\n a.x = 1 }");
    GameApp app(dir);
    CHECK(app.ok());
    Image screen(320, 240);
    InputState input;
    app.frame(input, screen, 1.0f / 60);
    CHECK(Color::unpack(screen.pixels[screen.pixels.size() - 2]).r > 30);
    writeText(joinPath(dir, "scripts/scene.wl"), "func update(dt) { }");
    input.down[int(Key::Ctrl)] = true;
    input.down[int(Key::R)] = input.pressed[int(Key::R)] = true;
    app.frame(input, screen, 1.0f / 60);
    CHECK(Color::unpack(screen.pixels[screen.pixels.size() - 2]).r == 29);
    GameApp missing(joinPath(tempRoot(), "nothing"));
    CHECK(!missing.ok() && !missing.error().empty());
    missing.frame(InputState(), screen, 0.016f);
}

namespace
{
    std::string scripted(const std::string& name, const std::string& source)
    {
        return project(name, "{\"name\":\"A\",\"x\":50,\"y\":50,\"script\":\"scripts/a.wl\"}", "",
            { { "scripts/a.wl", source } });
    }

    size_t errorCount(const HeadlessResult& r)
    {
        return size_t(std::count_if(r.log.begin(), r.log.end(), [](const LogLine& l) { return l.isError; }));
    }
}

WN_TEST(callbacks_may_omit_parameters)
{
    const auto r = run(scripted("noargs",
        "func start() { spawn({x: 50, y: 50}) }\n"
        "func update() { print(\"U\") }\n"
        "func on_collision() { print(\"C\") }"), 3);
    CHECK(r.ok);
    CHECK(logged(r, "U"));
    CHECK(logged(r, "C"));
}

WN_TEST(misspelled_callback_is_reported)
{
    const auto r = run(scripted("typo", "func Update(dt) { }\nfunc onClick() { }"), 2);
    CHECK(r.ok);
    CHECK(logged(r, "to 'update'"));
    CHECK(logged(r, "to 'on_click'"));
}

WN_TEST(nested_call_errors_are_logged_once)
{
    const auto r = run(scripted("callrec", "func f() { self.call(\"f\") }\nfunc start() { f() }"), 2);
    CHECK(!r.ok);
    CHECK(errorCount(r) == 1);
}

WN_TEST(hostile_data_is_limited)
{
    const auto r = run(scripted("limits",
        "func start() { var s = \"x\"\n for i in range(22) { s += s }\n print(s)\n"
        " var l = []\n for i in range(100) { push(l, s) }\n save(\"a\", l) }\n"
        "func update(dt) { for i in range(1000) { self.add_tag(\"t\" + i) } }\n"
        "func draw() { for i in range(20000) { save(\"k\" + i, i) } }"), 2);
    CHECK(!r.ok);
    CHECK(logged(r, "(skrócono)"));
    CHECK(logged(r, "zbyt duże"));
    CHECK(logged(r, "add_tag: zbyt wiele"));
    CHECK(logged(r, "save: zapis gry jest zbyt duży"));
    for (const LogLine& l : r.log) CHECK(l.text.size() < 17000);
    const auto p = run(scripted("props",
        "func start() { var m = {}\n for i in range(2000) { m[\"k\" + i] = i }\n spawn({props: m}) }"), 1);
    CHECK(logged(p, "zbyt wiele pól"));
    const auto t = run(scripted("longtext",
        "func start() { var s = \"x\"\n for i in range(17) { s += s }\n self.text = s }"), 1);
    CHECK(logged(t, "zbyt długi"));
}

WN_TEST(slow_frame_is_interrupted)
{
    // Wiele obiektów szukających w kółko: limit instrukcji sam by nie wystarczył
    const auto r = run(scripted("slow",
        "func start() { if self.name == \"A\" { for i in range(3000) { spawn({tags: [\"x\"]}) } } }\n"
        "func update() { while true { find_all(\"x\") } }"), 1);
    CHECK(!r.ok);
    CHECK(logged(r, "trwa zbyt długo"));
}
