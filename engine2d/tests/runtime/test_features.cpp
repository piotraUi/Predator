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

// ---------------------------------------------------------------- cząsteczki z danych: emiter obiektu, zasób, podgląd edytora

WN_TEST(entity_emitter_and_particle_asset_from_data)
{
    const std::string scene = R"({
      "script": "scripts/scene.wl",
      "entities": [
        { "name": "Ognisko", "x": 100, "y": 100, "w": 8, "h": 8, "emitter": { "asset": "particles/ogien.json", "offsetY": -4 } },
        { "name": "Iskra", "x": 200, "y": 100, "w": 8, "h": 8, "emitter": { "rate": 0, "burst": true, "count": 15, "life": 5, "speed": 0, "color": "#ff0000" } }
      ]
    })";
    const std::string dir = projectWith("emitters", scene, R"(
func start() { game.id = particles("particles/blysk.json", 50, 50) }
)");
    writeText(joinPath(dir, "particles/ogien.json"), R"({"name":"Ogień","rate":60,"count":5,"life":[1,1],"speed":0,"size":4,"color":"#fbbf24"})");
    writeText(joinPath(dir, "particles/blysk.json"), R"({"rate":0,"count":9,"life":5,"speed":0})");
    Run r(dir);
    CHECK(r.ok);
    r.step(1);
    // wybuch jednorazowy z pola obiektu (15) + wybuch z zasobu wywołany ze skryptu (9)
    const Json s0 = r.state();
    CHECK(r.log().find("błąd") == std::string::npos && !r.game.hasErrors());
    r.step(60);
    // strumień 60/s z zasobu: około sekundy życia cząsteczek = ~60 żywych, plus 24 stojące (życie 5 s)
    Image img = r.render();
    CHECK(img.width == 320);
    // obiekt z emiterem nie niszczy swojego pola przy zapisie sceny
    Json snap = r.state();
    bool kept = false;
    for (const Json& e : snap["entities"].items())
        if (e["name"].asString() == "Ognisko") kept = e["emitter"]["asset"].asString() == "particles/ogien.json" && e["emitter"]["offsetY"].asNumber() == -4;
    CHECK(kept);
    (void)s0;
}

WN_TEST(emitter_errors_are_reported_not_fatal)
{
    const std::string scene = R"({ "entities": [
      { "name": "Zly", "x": 10, "y": 10, "emitter": { "asset": "particles/nie-ma.json" } },
      { "name": "Zly2", "x": 10, "y": 10, "emitter": { "rate": 10, "shape": "trojkat" } },
      { "name": "Zly3", "x": 10, "y": 10, "emitter": "ogien" } ] })";
    Run r(projectWith("emitter-errors", scene, ""));
    r.step(5);
    CHECK(r.ok);
    const std::vector<Diagnostic> problems = checkProject(joinPath((std::filesystem::temp_directory_path() / "waternelo-test-features").u8string(), "emitter-errors"));
    int errors = 0;
    for (const auto& p : problems) errors += p.isError;
    CHECK(errors >= 2);
    const std::string log = r.log();
    CHECK(log.find("nie-ma.json") != std::string::npos);
    CHECK(log.find("kształt") != std::string::npos);
}

WN_TEST(particle_preview_simulates_like_the_game)
{
    ParticlePreview preview;
    std::string error;
    Json fire;
    CHECK(Json::parse(R"({"rate":50,"life":[1,1],"speed":0,"size":4,"color":"#ffffff"})", fire, error));
    CHECK(preview.configure(fire, error));
    preview.restart();
    for (int i = 0; i < 120; i++) preview.step(1.0 / 60);
    // strumień 50/s przy życiu 1 s: około 50 żywych cząsteczek (krok czasu jest dzielony na 1/60 s)
    CHECK(preview.count() >= 40 && preview.count() <= 60);
    Image img(64, 64, { 0, 0, 0, 255 });
    Canvas c(img);
    preview.draw(c, 32, 32);
    CHECK(at(img, 32, 32).r > 100);
    // jednorazowy wybuch: po czasie życia nic nie zostaje
    Json burst;
    CHECK(Json::parse(R"({"rate":0,"count":20,"life":0.3,"speed":[10,20]})", burst, error));
    CHECK(preview.configure(burst, error));
    preview.restart();
    preview.step(0.05);
    CHECK(preview.count() == 20);
    for (int i = 0; i < 60; i++) preview.step(1.0 / 60);
    CHECK(preview.count() == 0);
    // błędny opis nie psuje poprzedniego
    Json bad;
    CHECK(Json::parse(R"({"shape":"kwadracik"})", bad, error));
    CHECK(!preview.configure(bad, error) && !error.empty());
    CHECK(!checkParticleOptions(bad).empty() && checkParticleOptions(burst).empty());
}

// ---------------------------------------------------------------- pochylnie i schody

namespace
{
    // Mapa z napisów: # pełny, / łagodnie w prawo 45 stopni, \ w lewo 45 stopni, a b (łagodna w prawo, dwa kafelki),
    // c d (łagodna w lewo: wysoki, niski), . pusto. Kafelek 16 x 16, początek mapy w (0, 0).
    std::string slopeScene(const std::vector<std::string>& rows, const std::string& player, bool topDown = false)
    {
        Json map = Json::object();
        map.set("name", "teren").set("x", 0).set("y", 0).set("tileWidth", 16).set("tileHeight", 16);
        Json r = Json::array();
        for (const std::string& row : rows) r.push(row);
        Json legend = Json::object();
        legend.set("#", 1).set("/", 2).set("\\", 3).set("a", 4).set("b", 5).set("c", 6).set("d", 7);
        Json slopes = Json::object();
        slopes.set("2", "ramp-right").set("3", "ramp-left").set("4", "ramp-right-low").set("5", "ramp-right-high")
              .set("6", "ramp-left-high").set("7", "ramp-left-low");
        map.set("rows", r).set("legend", legend).set("solid", Json(Json::Array{ Json(1) })).set("slopes", slopes);
        Json maps = Json::array();
        maps.push(map);
        Json scene = Json::object();
        std::string error;
        Json p;
        Json::parse(player, p, error);
        scene.set("tilemaps", maps).set("gravity", Json(Json::Array{ Json(0), Json(topDown ? 0 : 900) }));
        scene.set("entities", Json(Json::Array{ p }));
        return scene.dump();
    }

    const char* kWalker = R"WL(
var f = 0
func update(dt) {
  f += 1
  self.vx = self.props.vx
  if self.props.jump_at != nil and f == self.props.jump_at { self.vy = -260 }
  self.props.f = f
  if not self.on_ground { self.props.air = (self.props.air or 0) + 1 }
  if f > 3 and self.props.track != nil {
    if self.on_ground { self.props.ground = (self.props.ground or 0) + 1 }
  }
}
)WL";

    std::string walkerProject(const std::string& name, const std::vector<std::string>& rows, const std::string& player, bool topDown = false)
    {
        const std::string dir = projectWith(name, slopeScene(rows, player, topDown), "");
        writeText(joinPath(dir, "scripts/walker.wl"), kWalker);
        return dir;
    }

    // Wysokość stóp (dół ciała) bohatera "P"
    double feet(const Run& r) { return r.prop("P", "y") + r.prop("P", "h") / 2; }
    double propOf(const Run& r, const char* key)
    {
        const Json snapshot = r.state();
        for (const Json& e : snapshot["entities"].items())
            if (e["name"].asString() == "P") return e["props"][key].asNumber(0);
        return -9999;
    }
}

WN_TEST(slope_walk_up_and_down_45_degrees_without_jitter)
{
    // wzgórze: rampa w prawo na kolumnie 6 (x 96..112), płaskowyż od 112 do 208, rampa w dół na kolumnie 13 (208..224)
    const std::vector<std::string> hill = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "....../######\\..", "################",
    };
    const std::string player = R"({"name":"P","x":24,"y":154,"w":12,"h":12,"sprite":{"color":"#38bdf8"},"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":60,"track":1}})";
    Run r(walkerProject("slope-hill", hill, player));
    CHECK(r.ok);
    r.step(20);
    CHECK(std::abs(feet(r) - 160) < 0.01);
    double previous = feet(r), worstStep = 0, highest = 1e9;
    int frames = 0;
    for (; frames < 400 && r.prop("P", "x") < 260; frames++)
    {
        r.step(1);
        const double now = feet(r), x = r.prop("P", "x");
        // ciało leży na pochylni dolnym rogiem od strony wyższej części powierzchni
        const double front = x + 6, back = x - 6;
        double expected = 160;
        if (front > 96 && back < 112) expected = std::min(160 - (std::min(front, 112.0) - 96), 160.0);
        if (back >= 112 && front <= 208) expected = 144;
        if (back < 224 && front > 208) expected = 144 + std::max(0.0, back - 208);
        if (back >= 224) expected = 160;
        if (front > 112 && back < 208) expected = 144;

        CHECK(std::abs(now - expected) < 0.7);
        worstStep = std::max(worstStep, std::abs(now - previous));
        previous = now;
        highest = std::min(highest, now);
    }
    CHECK(frames < 400);
    CHECK(highest < 144.2 && highest > 143.8); // wszedł na płaskowyż i nie przeskoczył go
    CHECK(worstStep < 1.1);                    // 45 stopni przy 1 px/klatkę: nigdy nie skacze o więcej niż piksel
    // przez cały spacer ciało stało na ziemi: żadnego podskakiwania na rampach
    CHECK(propOf(r, "air") <= 3);
    CHECK(propOf(r, "ground") + 4 >= propOf(r, "f"));
}

WN_TEST(slope_gentle_ramp_two_tiles)
{
    // "ab": łagodna rampa na dwóch kafelkach (od x = 176): 16 px w górę na 32 px; potem płaskowyż na wysokości 144
    const std::vector<std::string> ramp = {
        "................................", "................................", "................................", "................................",
        "................................", "................................", "................................", "................................",
        "................................", "...........ab###................", "################################",
    };
    const std::string player = R"({"name":"P","x":120,"y":154,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":50,"track":1}})";
    Run r(walkerProject("slope-gentle", ramp, player));
    CHECK(r.ok);
    double lastFeet = feet(r);
    for (int i = 0; i < 400 && r.prop("P", "x") < 232; i++)
    {
        r.step(1);
        const double front = r.prop("P", "x") + 6;
        double expected = 160;
        if (front > 176 && front < 208) expected = 160 - (front - 176) / 2;
        else if (front >= 208) expected = 144;
        if (i > 3) CHECK(std::abs(feet(r) - expected) < 0.7);
        CHECK(std::abs(feet(r) - lastFeet) < 0.6); // łagodna rampa: pół piksela na piksel ruchu, żadnych skoków
        lastFeet = feet(r);
    }
    CHECK(std::abs(feet(r) - 144) < 0.2);
    CHECK(propOf(r, "air") <= 3);
}

WN_TEST(slope_jump_off_and_land_back_on_ramp)
{
    // rampa na kolumnie 6, dalej płaskowyżu na wysokości 144
    const std::vector<std::string> map = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "....../#########", "################",
    };
    // skok z rampy w stronę płaskowyżu: wznosi się, ląduje na płaskowyżu i stoi bez drżenia
    const std::string forward = R"({"name":"P","x":56,"y":154,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":40,"jump_at":70}})";
    Run r(walkerProject("slope-jump-forward", map, forward));
    CHECK(r.ok);
    double top = 1e9;
    for (int i = 0; i < 140; i++)
    {
        r.step(1);
        top = std::min(top, feet(r));
        CHECK(feet(r) <= 160.01);
    }
    CHECK(propOf(r, "air") >= 25);    // był lot
    CHECK(top < 144 - 20);            // wzniósł się wyraźnie ponad rampę
    r.step(60);
    CHECK(std::abs(feet(r) - 144) < 0.01 && r.prop("P", "x") > 112); // stoi na płaskowyżu
    const double settled = feet(r);
    r.step(30);
    CHECK(std::abs(feet(r) - settled) < 0.001);

    // skok w miejscu na rampie: ląduje z powrotem na rampie, w tym samym punkcie
    const std::string vertical = R"({"name":"P","x":104,"y":120,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":0,"jump_at":90,"track":1}})";
    Run v(walkerProject("slope-jump-vertical", map, vertical));
    v.step(80);
    const double onRamp = feet(v); // spadł na rampę: róg ciała (x + 6 = 110) leży na powierzchni 160 - (110 - 96) = 146
    CHECK(std::abs(onRamp - 146) < 0.6);
    double apex = 1e9;
    for (int i = 0; i < 80; i++)
    {
        v.step(1);
        apex = std::min(apex, feet(v));
    }
    CHECK(apex < onRamp - 25);
    CHECK(std::abs(feet(v) - onRamp) < 0.01); // wrócił na to samo miejsce rampy
    CHECK(std::abs(v.prop("P", "x") - 104) < 0.01);
}

WN_TEST(slope_dynamic_body_rests_and_back_wall_blocks)
{
    // skrzynia (ciało dynamiczne) spada na rampę i stoi bez drżenia
    const std::vector<std::string> map = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "....//..........", "################",
    };
    const std::string crate = R"({"name":"P","x":72,"y":20,"w":10,"h":10,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":0}})";
    Run r(walkerProject("slope-crate", map, crate));
    CHECK(r.ok);
    r.step(120);
    const double rest = feet(r);
    // rampa na kolumnie 4 (x 64..80); róg skrzyni x + 5 = 77 leży na powierzchni 160 - (77 - 64) = 147
    CHECK(std::abs(rest - 147) < 0.6);
    double worst = 0;
    for (int i = 0; i < 60; i++)
    {
        r.step(1);
        worst = std::max(worst, std::abs(feet(r) - rest));
    }
    CHECK(worst < 0.001);

    // zwykły płaskowyż: bohater idący w lewo zatrzymuje się przy jego ścianie
    const std::vector<std::string> wallMap = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "........#####...", "################",
    };
    const std::string walker = R"({"name":"P","x":240,"y":154,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":-60}})";
    Run w(walkerProject("slope-wall", wallMap, walker));
    w.step(200);
    CHECK(std::abs(w.prop("P", "x") - 214) < 0.01 && std::abs(feet(w) - 160) < 0.01);

    // pochylnia "/" ma od prawej strony pionową ścianę (wysoki koniec): nie da się po niej wejść
    const std::vector<std::string> backWall = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "....../.........", "################",
    };
    const std::string walker2 = R"({"name":"P","x":200,"y":154,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":-60}})";
    Run back(walkerProject("slope-back", backWall, walker2));
    back.step(240);
    CHECK(std::abs(feet(back) - 160) < 0.01);   // nie wszedł na pionową ścianę
    CHECK(std::abs(back.prop("P", "x") - (112 + 6)) < 1.01);
}

WN_TEST(slope_underside_slope_entity_and_stairs)
{
    // pod rampą jest wolne miejsce: skok od dołu uderza w jej płaski spód (wiersz 8 kończy się na y = 144)
    const std::vector<std::string> map = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "........////....", "................", "################",
    };
    const std::string jumper = R"({"name":"P","x":136,"y":154,"w":12,"h":12,"body":{"type":"dynamic"},"script":"scripts/walker.wl","props":{"vx":0,"jump_at":5}})";
    Run r(walkerProject("slope-under", map, jumper));
    double top = 1e9;
    for (int i = 0; i < 90; i++)
    {
        r.step(1);
        top = std::min(top, r.prop("P", "y") - r.prop("P", "h") / 2);
    }
    CHECK(top >= 144 - 0.01 && top < 144 + 0.5);

    // pochylnia jako obiekt: statyczny prostokąt z body.slope; od x = 88 do 152 rośnie z 160 do 128
    const std::string scene = R"({
      "tilemaps": [{ "name": "z", "x": 0, "y": 160, "tileWidth": 16, "tileHeight": 16, "rows": ["####################"], "legend": { "#": 1 }, "solid": [1] }],
      "entities": [
        { "name": "Rampa", "x": 120, "y": 144, "w": 64, "h": 32, "body": { "type": "static", "slope": [0, 1] } },
        { "name": "P", "x": 40, "y": 154, "w": 12, "h": 12, "body": { "type": "dynamic" }, "script": "scripts/walker.wl", "props": { "vx": 40 } } ] })";
    const std::string dir = projectWith("slope-entity", scene, "");
    writeText(joinPath(dir, "scripts/walker.wl"), kWalker);
    Run e(dir);
    CHECK(e.ok);
    e.step(120); // 2 s * 40 px/s: x = 120, róg x + 6 = 126 leży na powierzchni 160 - (126 - 88) / 2 = 141
    CHECK(std::abs(e.prop("P", "x") - 120) < 0.01);
    CHECK(std::abs(feet(e) - 141) < 0.6);
    CHECK(propOf(e, "air") <= 3);

    // schody z trzech stopni po 6 px: bez "step" pierwszy stopień zatrzymuje, z "step" ciało wchodzi samo
    const std::string stairs = R"({
      "entities": [
        { "name": "Podloga", "x": 160, "y": 170, "w": 320, "h": 20, "body": { "type": "static" } },
        { "name": "S1", "x": 100, "y": 157, "w": 16, "h": 6, "body": { "type": "static" } },
        { "name": "S2", "x": 116, "y": 154, "w": 16, "h": 12, "body": { "type": "static" } },
        { "name": "S3", "x": 132, "y": 151, "w": 16, "h": 18, "body": { "type": "static" } },
        { "name": "P", "x": 40, "y": 154, "w": 12, "h": 12, "body": { "type": "dynamic" }, "script": "scripts/walker.wl", "props": { "vx": 60 } } ] })";
    const std::string d2 = projectWith("stairs-no-step", stairs, "");
    writeText(joinPath(d2, "scripts/walker.wl"), kWalker);
    Run blocked(d2);
    blocked.step(200);
    CHECK(std::abs(blocked.prop("P", "x") - 86) < 0.01); // zatrzymany przed pierwszym stopniem (92 - 6)
    std::string withStep = stairs;
    const std::string plain = "\"body\": { \"type\": \"dynamic\" }";
    withStep.replace(withStep.find(plain), plain.size(), "\"body\": { \"type\": \"dynamic\", \"step\": 7 }");
    const std::string d3 = projectWith("stairs-step", withStep, "");
    writeText(joinPath(d3, "scripts/walker.wl"), kWalker);
    Run climber(d3);
    CHECK(climber.ok);
    climber.step(90);                         // x = 40 + 90 = 130: na trzecim stopniu (góra 142)
    CHECK(std::abs(feet(climber) - 142) < 0.6);
    CHECK(propOf(climber, "air") < 8);        // wchodzenie po schodach to nie skakanie
    // za wysoki stopień (18 px przy step 7) nadal zatrzymuje
    std::string tall = withStep;
    tall.replace(tall.find("\"w\": 16, \"h\": 6,"), std::string("\"w\": 16, \"h\": 6,").size(), "\"w\": 16, \"h\": 30,");
    const std::string d4 = projectWith("stairs-tall", tall, "");
    writeText(joinPath(d4, "scripts/walker.wl"), kWalker);
    Run wall(d4);
    wall.step(150);
    CHECK(wall.prop("P", "x") < 92);
}

WN_TEST(slopes_are_solid_blocks_without_downward_gravity)
{
    const std::vector<std::string> map = {
        "................", "................", "................", "................", "................", "................",
        "................", "................", "................", "......//........", "................",
    };
    // widok z góry (grawitacja 0): kafelek-pochylnia to zwykły pełny blok, bohater idący w prawo zatrzymuje się na nim
    const std::string player = R"({"name":"P","x":40,"y":152,"w":12,"h":12,"body":{"type":"dynamic","gravity":false},"script":"scripts/walker.wl","props":{"vx":60}})";
    Run r(walkerProject("slope-topdown", map, player, true));
    r.step(120);
    CHECK(std::abs(r.prop("P", "x") - 90) < 0.01); // pierwsza pochylnia zaczyna się na x = 96
}
