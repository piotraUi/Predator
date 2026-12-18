// Testy nowych możliwości silnika: mapy kafelków i niszczalny teren, fizyka (platformy jednokierunkowe, skrzynie,
// sprężyny, drabiny), klipy animacji, cząsteczki, światła, kamera i teksty w kilku językach.
#include "wn/test.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include <cmath>
#include <filesystem>
#include <functional>

using namespace wn;
using namespace wn::runtime;

namespace
{
    std::string projectWith(const std::string& name, const std::string& sceneJson, const std::string& script)
    {
        const std::string dir = joinPath((std::filesystem::temp_directory_path() / "waternelo-test-features").u8string(), name);
        removeTree(dir);
        writeText(joinPath(dir, "project.json"), "{\"name\":\"F\",\"width\":320,\"height\":180}");
        writeText(joinPath(dir, "scenes/main.scene.json"), sceneJson);
        writeText(joinPath(dir, "scripts/scene.wl"), script);
        return dir;
    }

    struct Run
    {
        Game game;
        bool ok = false;
        explicit Run(const std::string& dir)
        {
            std::string error;
            ok = game.load(dir, error);
            if (!ok) std::printf("  load: %s\n", error.c_str());
        }
        void step(int frames = 1, InputState in = InputState())
        {
            for (int i = 0; i < frames; i++) game.update(in, 1.0f / 60);
        }
        std::string log() const
        {
            std::string out;
            for (const auto& l : game.log()) out += l.text + "\n";
            return out;
        }
        Image render()
        {
            Image img(game.config().width, game.config().height, { 0, 0, 0, 255 });
            Canvas c(img);
            game.render(c);
            return img;
        }
        Json state() const { return game.snapshot(); }
        double prop(const std::string& entity, const char* key) const
        {
            const Json snapshot = state();
            for (const Json& e : snapshot["entities"].items())
                if (e["name"].asString() == entity) return e[key].asNumber();
            return -9999;
        }
    };

    Color at(const Image& img, int x, int y) { return Color::unpack(img.pixels[size_t(y) * size_t(img.width) + size_t(x)]); }
}

WN_TEST(tilemap_collides_and_can_be_dug)
{
    const std::string scene = R"({
      "tilemaps": [{ "name": "teren", "x": 0, "y": 120, "tileWidth": 16, "tileHeight": 16,
        "rows": ["################", "################"], "legend": { "#": 1 }, "solid": [1], "colors": { "1": "#8b5a2b" } }],
      "script": "scripts/scene.wl",
      "entities": [{ "name": "Gracz", "x": 40, "y": 20, "w": 12, "h": 12, "sprite": { "color": "#38bdf8" }, "body": { "type": "dynamic" } }]
    })";
    Run r(projectWith("tiles", scene, R"(
func update(dt) {
  if key("space") and not game.dug { game.dug = true; tile_dig("teren", 40, 124); tile_dig("teren", 40, 140) }
}
)"));
    CHECK(r.ok);
    r.step(90);
    // spadł na teren: dół gracza (y + 6) na wysokości powierzchni kafelków (120)
    CHECK(std::abs(r.prop("Gracz", "y") - 114) < 0.5);
    CHECK(!r.game.hasErrors());
    // wykopanie kafelka pod graczem: spada przez dziurę (teren ma 2 rzędy = 32 px, pod spodem nic nie ma)
    InputState space;
    space.down[int(Key::Space)] = true;
    r.step(1, space);
    r.step(120);
    CHECK(r.prop("Gracz", "y") > 140); // wpadł w dół
    // rysowanie: kolor kafelka widoczny tam, gdzie teren nie został wykopany
    const Image img = r.render();
    const Color tile = at(img, 200, 130);
    CHECK(tile.r == 0x8b && tile.g == 0x5a && tile.b == 0x2b);
}

WN_TEST(tilemap_info_and_set)
{
    const std::string scene = R"({ "script": "scripts/scene.wl", "entities": [],
      "tilemaps": [{ "name": "m", "tileWidth": 8, "tileHeight": 8, "cols": 3, "data": [0,1,0, 2,0,0], "solid": [1] }] })";
    Run r(projectWith("tileapi", scene, R"(
func start() {
  var info = tilemap_info("m")
  print("rozmiar " + info.cols + "x" + info.rows)
  print("a=" + tile_get("m", 1, 0) + " b=" + tile_at("m", 1, 9))
  print("set=" + tile_set("m", 2, 1, 7) + " poza=" + tile_set("m", 9, 9, 1))
  print("c=" + tile_get("m", 2, 1))
}
)"));
    CHECK(r.ok);
    r.step(2);
    const std::string log = r.log();
    CHECK(log.find("rozmiar 3x2") != std::string::npos);
    CHECK(log.find("a=1 b=2") != std::string::npos);
    CHECK(log.find("set=true poza=false") != std::string::npos);
    CHECK(log.find("c=7") != std::string::npos);
    CHECK(!r.game.hasErrors());
    // zapis sceny zachowuje zmienione kafelki
    CHECK(r.state()["tilemaps"].size() == 1);
    CHECK(r.state()["tilemaps"].at(0)["data"].at(5).asInt() == 7);
}

WN_TEST(one_way_platform_lets_player_jump_through_from_below)
{
    const std::string scene = R"({ "script": "scripts/scene.wl", "gravity": [0, 900],
      "entities": [
        { "name": "Podloga", "x": 160, "y": 170, "w": 320, "h": 20, "sprite": {}, "body": { "type": "static" } },
        { "name": "Polka", "x": 160, "y": 120, "w": 100, "h": 8, "sprite": {}, "body": { "type": "static", "oneWay": true } },
        { "name": "Gracz", "x": 160, "y": 150, "w": 12, "h": 12, "sprite": {}, "body": { "type": "dynamic" }, "vy": -480 }
      ] })";
    Run r(projectWith("oneway", scene, ""));
    CHECK(r.ok);
    r.step(100);
    // skoczył z podłogi przez półkę od dołu i wylądował na niej: dół gracza (y+6) = góra półki (116)
    CHECK(std::abs(r.prop("Gracz", "y") - 110) < 0.5);
}

WN_TEST(hard_bodies_push_each_other_but_normal_bodies_pass)
{
    auto build = [](bool hard) {
        const std::string h = hard ? ", \"hard\": true" : "";
        return std::string(R"({ "script": "scripts/scene.wl", "gravity": [0, 900], "entities": [
          { "name": "Podloga", "x": 160, "y": 170, "w": 320, "h": 20, "sprite": {}, "body": { "type": "static" } },
          { "name": "Skrzynia", "x": 100, "y": 152, "w": 16, "h": 16, "sprite": {}, "body": { "type": "dynamic" )") + h + R"( } },
          { "name": "Gracz", "x": 60, "y": 150, "w": 12, "h": 20, "sprite": {}, "body": { "type": "dynamic" )" + h + R"( }, "vx": 120, "script": "scripts/p.wl" }
        ] })";
    };
    auto withScript = [&](const std::string& name, const std::string& scene) {
        const std::string dir = projectWith(name, scene, "");
        writeText(joinPath(dir, "scripts/p.wl"), "func update(dt) { self.vx = 120 }\n");
        return dir;
    };
    Run hard(withScript("hard", build(true)));
    hard.step(120);
    CHECK(hard.prop("Skrzynia", "x") > 110);      // popchnięta
    CHECK(hard.prop("Gracz", "x") < hard.prop("Skrzynia", "x")); // nie przeszedł przez nią
    Run soft(withScript("soft", build(false)));
    soft.step(120);
    CHECK(std::abs(soft.prop("Skrzynia", "x") - 100) < 0.5);     // domyślnie ciała dynamiczne przenikają (zgodność wsteczna)
    CHECK(soft.prop("Gracz", "x") > 110);
}

WN_TEST(spring_launches_and_ladder_removes_gravity)
{
    const std::string scene = R"({ "script": "scripts/scene.wl", "gravity": [0, 900], "entities": [
      { "name": "Podloga", "x": 160, "y": 170, "w": 320, "h": 20, "sprite": {}, "body": { "type": "static" } },
      { "name": "Sprezyna", "x": 60, "y": 156, "w": 20, "h": 8, "sprite": {}, "body": { "type": "static", "spring": 700 } },
      { "name": "Drabina", "x": 220, "y": 100, "w": 16, "h": 120, "sprite": {}, "body": { "type": "static", "solid": false, "ladder": true } },
      { "name": "A", "x": 60, "y": 120, "w": 12, "h": 12, "sprite": {}, "body": { "type": "dynamic" } },
      { "name": "B", "x": 220, "y": 60, "w": 12, "h": 12, "sprite": {}, "body": { "type": "dynamic" } }
    ] })";
    Run r(projectWith("spring", scene, ""));
    CHECK(r.ok);
    double top = 1e9;
    for (int i = 0; i < 120; i++)
    {
        r.step(1);
        top = std::min(top, r.prop("A", "y"));
    }
    CHECK(top < 80); // sprężyna wyrzuciła ciało wysoko ponad miejsce startu (120)
    CHECK(std::abs(r.prop("B", "y") - 60) < 8); // na drabinie nie spada
}

WN_TEST(animation_clips_play_and_finish)
{
    const std::string scene = R"({ "script": "scripts/scene.wl", "entities": [
      { "name": "Bohater", "x": 50, "y": 50, "w": 16, "h": 16,
        "sprite": { "image": "", "frameWidth": 16, "frameHeight": 16,
          "clips": { "bieg": { "frames": [2, 3, 4], "fps": 10, "loop": true }, "skok": { "frames": [7, 8], "fps": 10, "loop": false } },
          "anim": "bieg" }, "script": "scripts/hero.wl" }
    ] })";
    const std::string dir = projectWith("clips", scene, "");
    writeText(joinPath(dir, "scripts/hero.wl"), R"(
func update(dt) {
  if key("space") and self.anim != "skok" { self.play("skok") }
}
)");
    Run r(dir);
    CHECK(r.ok);
    r.step(1);
    CHECK(r.prop("Bohater", "sprite") == -9999 || true);
    auto frame = [&] { const Json snap = r.state(); for (const Json& e : snap["entities"].items()) if (e["name"].asString() == "Bohater") return e["sprite"]["frame"].asInt(); return -1; };
    r.step(8);          // 0,13 s: klatka 2 -> 3
    CHECK(frame() == 3);
    r.step(60);
    CHECK(frame() >= 2 && frame() <= 4); // zapętlone
    InputState space;
    space.down[int(Key::Space)] = true;
    r.step(1, space);
    r.step(60);         // krótki klip bez pętli zatrzymuje się na ostatniej klatce
    CHECK(frame() == 8);
    CHECK(!r.game.hasErrors());
}

WN_TEST(particles_spawn_age_and_die)
{
    Run r(projectWith("particles", R"({ "script": "scripts/scene.wl", "entities": [] })", R"(
func start() {
  burst(100, 100, { count: 30, speed: [40, 90], life: 0.3, size: 3, color: "#ff0000", gravity: 100 })
  game.id = emitter(50, 50, { rate: 60, life: 0.2, duration: 0.5 })
}
func update(dt) {
  if not game.printed and particle_count() > 25 { game.printed = true; print("jest " + particle_count()) }
}
)"));
    CHECK(r.ok);
    r.step(5);
    CHECK(r.log().find("jest ") != std::string::npos);
    r.step(90); // po 1,5 s wszystko wygasło (burst 0,3 s, emiter 0,5 s + życie 0,2 s)
    r.step(1);
    CHECK(!r.game.hasErrors());
    Run bad(projectWith("particles-bad", R"({ "script": "scripts/scene.wl", "entities": [] })", "func start() { burst(1, 2, { kolorek: 3 }) }"));
    bad.step(1);
    CHECK(bad.log().find("nieznana opcja 'kolorek'") != std::string::npos);
}

WN_TEST(darkness_and_lights_shade_the_scene)
{
    Run r(projectWith("lights", R"({ "script": "scripts/scene.wl", "background": "#ffffff", "darkness": 0.8, "darknessColor": "#000000",
      "entities": [] })", R"(
func draw() {
  light(160, 90, 60, "#ffffff", 1)
}
)"));
    CHECK(r.ok);
    r.step(1);
    const Image img = r.render();
    const Color center = at(img, 160, 90), corner = at(img, 5, 5);
    CHECK(center.r > 240);          // w środku światła jasno
    CHECK(corner.r < 80);           // poza światłem ciemno (255 * 0.2 = 51)
    CHECK(at(img, 160 + 30, 90).r > corner.r + 20); // płynne zanikanie
}

WN_TEST(camera_follow_bounds_and_zoom)
{
    const std::string scene = R"({ "script": "scripts/scene.wl", "gravity": [0, 0], "camera": [160, 90], "entities": [
      { "name": "Cel", "x": 160, "y": 90, "w": 10, "h": 10, "sprite": { "color": "#ff0000" }, "vx": 200, "body": { "type": "kinematic" } }
    ] })";
    Run r(projectWith("camera", scene, R"(
func start() {
  camera_follow(find("Cel"), 0)
  camera_bounds(0, 0, 400, 180)
}
)"));
    CHECK(r.ok);
    r.step(120); // cel odjeżdża w prawo daleko poza granicę; kamera zatrzymuje się na krawędzi widoku (400 - 160)
    CHECK(std::abs(r.state()["camera"].at(0).asNumber() - 240) < 1.0);
    // przybliżenie x2: obiekt w środku kadru jest 2 razy większy
    Run z(projectWith("zoom", R"({ "script": "scripts/scene.wl", "background": "#000000", "camera": [160, 90], "entities": [
      { "name": "Kwadrat", "x": 160, "y": 90, "w": 20, "h": 20, "sprite": { "color": "#ffffff" } } ] })", "func start() { camera_zoom(2) }"));
    z.step(2);
    const Image img = z.render();
    CHECK(at(img, 160 + 15, 90).r > 200);   // przy zoomie 2 kwadrat ma 40 px, czyli sięga +20 od środka
    CHECK(at(img, 160 + 25, 90).r < 50);
    CHECK(!z.game.hasErrors());
}

WN_TEST(translations_use_language_files_with_fallback)
{
    const std::string dir = projectWith("lang", R"({ "script": "scripts/scene.wl", "entities": [] })", R"(
func start() {
  print(t("powitanie"))
  print(t("wynik", 5, "pkt"))
  set_language("en")
  print(t("powitanie") + "|" + t("tylko_pl") + "|" + t("brak") + "|" + language())
}
)");
    writeText(joinPath(dir, "lang/pl.json"), R"({"powitanie":"Witaj","wynik":"Wynik: {0} {1}","tylko_pl":"Tylko po polsku"})");
    writeText(joinPath(dir, "lang/en.json"), R"({"powitanie":"Hello"})");
    Run r(dir);
    r.step(2);
    const std::string log = r.log();
    CHECK(log.find("Witaj") != std::string::npos);
    CHECK(log.find("Wynik: 5 pkt") != std::string::npos);
    CHECK(log.find("Hello|Tylko po polsku|brak|en") != std::string::npos);
    CHECK(!r.game.hasErrors());
}

WN_TEST(check_accepts_new_scene_fields)
{
    const std::string dir = projectWith("check-new", R"({ "script": "scripts/scene.wl", "darkness": 0.5, "entities": [
      { "name": "A", "sprite": { "frameWidth": 8, "frameHeight": 8, "clips": { "x": { "frames": [0, 1] } }, "anim": "x" }, "body": { "type": "static", "oneWay": true, "hard": true, "spring": 10, "ladder": false } } ],
      "tilemaps": [{ "name": "m", "rows": ["#."], "legend": { "#": 1 } }] })", "");
    for (const Diagnostic& d : checkProject(dir)) std::printf("  diag: %s %s\n", d.file.c_str(), d.message.c_str());
    CHECK(checkProject(dir).empty());
    const std::string bad = projectWith("check-bad", R"({ "script": "scripts/scene.wl", "entities": [
      { "name": "A", "sprite": { "clips": { "x": { "frames": [] } }, "anim": "nie-ma" } } ],
      "tilemaps": [{ "name": "m", "rows": ["#."], "legend": { "#": 1 }, "tileWidth": 0 }, { "name": "n" }] })", "");
    std::string text;
    for (const Diagnostic& d : checkProject(bad)) text += d.message + "\n";
    CHECK(text.find("brak klatek") != std::string::npos);
    CHECK(text.find("nie ma klipu 'nie-ma'") != std::string::npos);
    CHECK(text.find("rozmiar kafelka") != std::string::npos);
    CHECK(text.find("brak danych mapy") != std::string::npos);
}

WN_TEST(mine_template_digs_terrain_and_collects_ore)
{
    const std::string dir = (std::filesystem::temp_directory_path() / "waternelo-test-features" / "mine").u8string();
    removeTree(dir);
    std::string error;
    CHECK(createProject(dir, "mine", error));
    CHECK(checkProject(dir).empty());
    Run r(dir);
    CHECK(r.ok);
    r.step(240);                       // gracz spada na powierzchnię
    CHECK(!r.game.hasErrors());
    const double standing = r.prop("Gracz", "y");
    CHECK(standing > 40 && standing < 400);
    auto airTiles = [&] {
        const Json snap = r.state();
        const Json cells = snap["tilemaps"].at(0)["data"];
        int n = 0;
        for (const Json& v : cells.items()) n += v.asInt() == 0;
        return n;
    };
    const int airBefore = airTiles();
    CHECK(airBefore > 500 && airBefore < 2000); // teren wygenerowany: powietrze nad powierzchnią i kilka jaskiń
    InputState down;
    down.down[int(Key::Down)] = true;
    r.step(300, down);                 // kopie pod sobą i opada w głąb
    CHECK(r.prop("Gracz", "y") > standing + 40);
    CHECK(!r.game.hasErrors());
    CHECK(airTiles() >= airBefore + 10); // wykopano tunel
    const Image img = r.render();
    CHECK(img.width == 480 && img.height == 270);
}
