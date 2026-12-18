// Testy edytora: model dokumentu oraz prawdziwe klatki EditorApp z syntetycznym wejściem.
// Zrzuty ekranu trafiają do <katalog testu>/editor-test/shots.
#define WN_TEST_MAIN
#include "wn/test.h"
#include "../../src/editor/common.h"
#include "../../src/editor/document.h"
#include "../../src/editor/import.h"
#include "../../src/editor/presets.h"
#include "../../src/editor/tilemap_edit.h"
#include "wn/canvas.h"
#include "wn/editor.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <memory>
#include <string>

using namespace wn;
using namespace wn::editor;
namespace fs = std::filesystem;

namespace
{
    void setEnvironment(const char* name, const std::string& value)
    {
#if defined(_WIN32)
        std::wstring pair;
        for (const char* p = name; *p; p++) pair += wchar_t(*p);
        pair += L"=" + fs::u8path(value).wstring();
        _wputenv(pair.c_str());
#else
        setenv(name, value.c_str(), 1);
#endif
    }

    // Wszystko, co testy zapisują, leży obok pliku wykonywalnego
    const std::string& root()
    {
        static const std::string dir = [] {
            const std::string d = normalizePath(joinPath(executableDirectory(), "editor-test"));
            removeDirectoryTree(d);
            std::error_code ec;
            fs::create_directories(fs::u8path(d + "/tmp"), ec);
            fs::create_directories(fs::u8path(d + "/shots"), ec);
            setEnvironment("WATERNELO_HOME", d + "/home");
            setEnvironment("TMP", d + "/tmp");
            setEnvironment("TEMP", d + "/tmp");
            return d;
        }();
        return dir;
    }

    Json readJson(const std::string& path)
    {
        std::string text, error;
        Json j;
        if (!readText(path, text) || !Json::parse(text, j, error)) std::printf("  nie można odczytać %s %s\n", path.c_str(), error.c_str());
        return j;
    }

    std::string mainScene(const std::string& dir) { return readJson(dir + "/project.json")["mainScene"].asString(); }

    std::string fileText(const std::string& path)
    {
        std::string text;
        readText(path, text);
        return text;
    }

    int findEntity(const Json& scene, const std::string& name)
    {
        for (size_t i = 0; i < scene["entities"].size(); i++)
            if (scene["entities"].at(i)["name"].asString() == name) return int(i);
        return -1;
    }

    struct Driver
    {
        std::unique_ptr<EditorApp> app;
        Image screen;
        InputState in;

        explicit Driver(const std::string& project = "", int w = 1280, int h = 720)
        {
            root();
            app = std::make_unique<EditorApp>(project);
            screen = Image(w, h, { 0, 0, 0, 255 });
            frames(3);
        }
        void resize(int w, int h)
        {
            screen = Image(w, h, { 0, 0, 0, 255 });
            frames(3);
        }
        void frame()
        {
            app->frame(in, screen, 1.0f / 60.0f);
            in.endFrame();
        }
        void frames(int n)
        {
            for (int i = 0; i < n; i++) frame();
        }
        void move(float x, float y)
        {
            in.mouseX = x;
            in.mouseY = y;
            frame();
        }
        void press(int button = 0)
        {
            in.mouseDown[button] = in.mousePressed[button] = true;
            frame();
        }
        void release(int button = 0)
        {
            in.mouseDown[button] = false;
            in.mouseReleased[button] = true;
            frame();
        }
        void clickAt(float x, float y)
        {
            move(x, y);
            press();
            release();
            frames(3);
        }
        Rect rect(const std::string& id)
        {
            Rect r;
            if (!hooks::find(id, r))
            {
                std::printf("  brak widżetu '%s'\n", id.c_str());
                wn::test::failures()++;
                r = { -100, -100, 0, 0 };
            }
            return r;
        }
        bool has(const std::string& id)
        {
            Rect r;
            return hooks::find(id, r);
        }
        void click(const std::string& id)
        {
            const Rect r = rect(id);
            clickAt(std::floor(r.x + r.w / 2), std::floor(r.y + r.h / 2));
        }
        void drag(float x0, float y0, float x1, float y1, int button = 0)
        {
            move(x0, y0);
            press(button);
            for (int i = 1; i <= 8; i++) move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8);
            release(button);
            frames(2);
        }
        void key(Key k, bool ctrl = false, bool shift = false)
        {
            in.down[int(Key::Ctrl)] = ctrl;
            in.down[int(Key::Shift)] = shift;
            in.down[int(k)] = in.pressed[int(k)] = in.repeated[int(k)] = true;
            frame();
            in.down[int(k)] = in.down[int(Key::Ctrl)] = in.down[int(Key::Shift)] = false;
            in.released[int(k)] = true;
            frames(3);
        }
        void type(const std::string& text)
        {
            in.text = text;
            frame();
        }
        // Zastępuje zawartość pola i zatwierdza Enterem
        void fill(const std::string& id, const std::string& text)
        {
            click(id);
            key(Key::A, true);
            type(text);
            key(Key::Enter);
        }
        void scroll(float x, float y, float amount)
        {
            move(x, y);
            in.wheel = amount;
            frame();
            frames(2);
        }
        void treeTop()
        {
            const Rect list = rect("tree.list");
            scroll(list.x + 20, list.y + 20, 100);
        }
        void shot(const std::string& name)
        {
            frames(2);
            writeFile(root() + "/shots/" + name + ".png", encodePng(screen));
        }
    };

    void removeFileIfAny(const std::string& path)
    {
        std::error_code ec;
        fs::remove(fs::u8path(path), ec);
    }

    std::string makeProject(const std::string& name, const std::string& templateName = "platformer")
    {
        const std::string dir = root() + "/projects-src/" + name;
        removeDirectoryTree(dir);
        std::string error;
        if (!runtime::createProject(dir, templateName, error)) std::printf("  createProject: %s\n", error.c_str());
        return dir;
    }
}

// ---------------------------------------------------------------- model

WN_TEST(document_preserves_unknown_fields_and_history)
{
    const std::string dir = root() + "/doc";
    writeText(dir + "/project.json", "{\"name\":\"D\",\"width\":320,\"height\":200,\"mainScene\":\"scenes/main.scene.json\",\"autor\":\"x\"}");
    writeText(dir + "/scenes/main.scene.json",
        "{\"mojePole\":[1,2],\"entities\":[{\"name\":\"A\",\"x\":5,\"tajne\":{\"k\":true},\"sprite\":{\"extra\":7}}]}");
    Document d;
    std::string error;
    CHECK(d.open(dir, error));
    CHECK(!d.dirty());
    CHECK(d.entityCount() == 1);
    d.entity(0)->set("x", 9);
    setNested(*d.entity(0), "sprite", "color", "#ff0000");
    d.scene().touch();
    CHECK(d.scene().commit());
    CHECK(d.dirty());
    CHECK(d.scene().undoStep());
    CHECK(!d.dirty());
    CHECK(d.entityAt(0)["x"].asInt() == 5);
    CHECK(d.scene().redoStep());
    CHECK(d.entityAt(0)["x"].asInt() == 9);
    std::vector<std::string> written, errors;
    CHECK(d.saveAll(written, errors));
    CHECK(written.size() == 1);
    const Json scene = readJson(dir + "/scenes/main.scene.json");
    CHECK(scene["mojePole"].size() == 2);
    CHECK(scene["entities"].at(0)["tajne"]["k"].asBool());
    CHECK(scene["entities"].at(0)["sprite"]["extra"].asInt() == 7);
    CHECK(scene["entities"].at(0)["sprite"]["color"].asString() == "#ff0000");
    CHECK(!d.dirty());
}

WN_TEST(document_external_changes_and_conflicts)
{
    const std::string dir = makeProject("konflikt", "empty");
    Document d;
    std::string error;
    CHECK(d.open(dir, error));
    const std::string scenePath = d.scenePath();
    // Zmiana z zewnątrz przy czystym dokumencie: przeładowanie
    writeText(dir + "/" + scenePath, "{\"background\":\"#010203\",\"entities\":[]}");
    CHECK(d.pollDisk().size() == 1);
    CHECK(d.scene().data["background"].asString() == "#010203");
    CHECK(!d.dirty());
    // Zmiana z zewnątrz przy własnych zmianach: konflikt, nic nie ginie
    d.scene().data.set("background", "#aaaaaa");
    d.scene().touch();
    d.scene().commit();
    writeText(dir + "/" + scenePath, "{\"background\":\"#bbbbbb\",\"entities\":[]}");
    CHECK(d.pollDisk().empty());
    CHECK(d.conflicts().size() == 1);
    CHECK(d.scene().data["background"].asString() == "#aaaaaa");
    d.discardChanges(scenePath);
    CHECK(d.scene().data["background"].asString() == "#bbbbbb");
    CHECK(d.conflicts().empty());
    // Usunięty z zewnątrz, niezmieniony skrypt znika z listy
    writeText(dir + "/scripts/x.wl", "// x");
    CHECK(d.script("scripts/x.wl") != nullptr);
    std::filesystem::remove(std::filesystem::u8path(dir + "/scripts/x.wl"));
    d.pollDisk();
    CHECK(d.script("scripts/x.wl") == nullptr);
    for (const std::string& path : d.scriptPaths()) CHECK(path != "scripts/x.wl");
}

WN_TEST(document_broken_scene_is_never_overwritten)
{
    const std::string dir = makeProject("zepsuta", "empty");
    const std::string scenePath = dir + "/" + mainScene(dir);
    writeText(scenePath, "{ to nie jest json");
    Document d;
    std::string error;
    CHECK(d.open(dir, error));
    CHECK(!d.scene().editable());
    CHECK(d.addEntity(Json::object()) < 0);
    std::vector<std::string> written, errors;
    d.saveAll(written, errors);
    CHECK(fileText(scenePath) == "{ to nie jest json");
}

WN_TEST(presets_create_scripts_that_compile)
{
    const std::string dir = makeProject("presety", "empty");
    Document d;
    std::string error;
    CHECK(d.open(dir, error));
    for (const Preset& p : presets()) CHECK(d.addEntity(makePreset(d, p.id, 100, 100)) >= 0);
    CHECK(d.uniqueName("Moneta") == "Moneta 2");
    d.scene().commit();
    std::vector<std::string> written, errors;
    CHECK(d.saveAll(written, errors));
    for (const runtime::Diagnostic& problem : runtime::checkProject(dir))
    {
        std::printf("  %s:%d %s\n", problem.file.c_str(), problem.line, problem.message.c_str());
        CHECK(!problem.isError);
    }
    const runtime::HeadlessResult result = runtime::runHeadless(dir, 120, {});
    CHECK(result.ok);
    for (auto& line : result.log) CHECK(!line.isError);
}

// ---------------------------------------------------------------- aplikacja

WN_TEST(start_screen_creates_project)
{
    Driver d;
    d.shot("01-start-1280");
    d.resize(900, 600);
    d.shot("02-start-900");
    d.resize(1280, 720);
    d.fill("start.name", "Żabka w lesie");
    d.click("start.template.platformer");
    d.click("start.create");
    d.frames(5);
    const std::string dir = projectsDirectory() + "/Żabka w lesie";
    CHECK(fileExists(dir + "/project.json"));
    CHECK(readJson(dir + "/project.json")["name"].asString() == "Żabka w lesie");
    CHECK(d.has("toolbar.save"));
    d.shot("03-editor-new");

    // Ostatnie projekty pamiętane między uruchomieniami
    Driver again;
    CHECK(again.has("start.project.0"));
    again.shot("04-start-recent");
    again.click("start.project.0");
    CHECK(again.has("toolbar.save"));
}

WN_TEST(start_screen_reports_errors)
{
    Driver d;
    d.fill("start.path", "Z:/nie/ma/takiego");
    d.click("start.open");
    d.frames(3);
    CHECK(d.has("start.error"));
    d.shot("05-start-error");
}

WN_TEST(edit_scene_with_mouse_and_keyboard)
{
    const std::string dir = makeProject("edycja");
    const std::string scenePath = dir + "/" + mainScene(dir);
    Json original = readJson(scenePath);
    original.set("poleZewnetrzne", "zostaje");
    writeText(scenePath, original.dump(2));
    const int before = int(original["entities"].size());

    Driver d(dir);
    d.shot("10-editor-1280");
    d.click("tree.add");
    CHECK(d.has("add.coin"));
    d.shot("11-add-menu");
    d.click("add.circle");
    d.shot("12-circle-added");
    CHECK(d.has("view.handle.1.1"));

    // Przeciągnięcie środka zaznaczonego obiektu
    auto center = [&] {
        const Rect a = d.rect("view.handle.-1.-1"), b = d.rect("view.handle.1.1");
        return Vec2{ (a.x + b.x + 8) / 2, (a.y + b.y + 8) / 2 };
    };
    d.key(Key::S, true);
    Json scene = readJson(scenePath);
    const int index = findEntity(scene, "Koło");
    CHECK(index == before);
    CHECK(scene["poleZewnetrzne"].asString() == "zostaje");
    const double x0 = scene["entities"].at(index)["x"].asNumber(), y0 = scene["entities"].at(index)["y"].asNumber();
    const Vec2 c = center();
    d.drag(c.x, c.y, c.x + 90, c.y - 50);
    d.key(Key::S, true);
    scene = readJson(scenePath);
    const double x1 = scene["entities"].at(index)["x"].asNumber(), y1 = scene["entities"].at(index)["y"].asNumber();
    CHECK(x1 > x0);
    CHECK(y1 < y0);
    CHECK(std::fmod(x1 - 16 + 1600, 16.0) == 0); // lewa krawędź na siatce

    // Zmiana rozmiaru uchwytem
    const Rect handle = d.rect("view.handle.1.1");
    d.drag(handle.x + 4, handle.y + 4, handle.x + 70, handle.y + 40);
    d.key(Key::S, true);
    scene = readJson(scenePath);
    CHECK(scene["entities"].at(index)["w"].asNumber() > 32);
    CHECK(scene["entities"].at(index)["h"].asNumber() > 32);
    const double w1 = scene["entities"].at(index)["w"].asNumber();
    CHECK(std::fmod(w1, 16.0) == 0);

    // Cofnij / ponów
    d.key(Key::Z, true);
    d.key(Key::S, true);
    CHECK(readJson(scenePath)["entities"].at(index)["w"].asNumber() == 32);
    d.key(Key::Y, true);
    d.key(Key::S, true);
    CHECK(readJson(scenePath)["entities"].at(index)["w"].asNumber() == w1);

    // Strzałki
    const double xa = readJson(scenePath)["entities"].at(index)["x"].asNumber();
    d.key(Key::Right);
    d.key(Key::Right, false, true);
    d.key(Key::S, true);
    CHECK(readJson(scenePath)["entities"].at(index)["x"].asNumber() == xa + 17);

    // Pola inspektora
    d.fill("insp.x", "123");
    d.fill("insp.name", "Piłka");
    d.fill("insp.tags", "ball, bouncy");
    d.key(Key::S, true);
    scene = readJson(scenePath);
    CHECK(scene["entities"].at(index)["x"].asNumber() == 123);
    CHECK(scene["entities"].at(index)["name"].asString() == "Piłka");
    CHECK(scene["entities"].at(index)["tags"].size() == 2);

    // Wpisywany tekst nie ginie przy Ctrl+S ani przy kliknięciu innego obiektu
    d.click("insp.y");
    d.key(Key::A, true);
    d.type("77");
    d.key(Key::S, true);
    CHECK(readJson(scenePath)["entities"].at(index)["y"].asNumber() == 77);
    d.click("insp.w");
    d.key(Key::A, true);
    d.type("48");
    d.treeTop();
    d.click("tree.item.0");
    d.key(Key::S, true);
    scene = readJson(scenePath);
    CHECK(scene["entities"].at(index)["w"].asNumber() == 48);
    CHECK(scene["entities"].at(0).dump() == original["entities"].at(0).dump());

    // Duplikowanie, kolejność, usuwanie
    const Rect tree = d.rect("tree.list");
    d.scroll(tree.x + 20, tree.y + 20, -100);
    d.click("tree.item." + std::to_string(index));
    d.key(Key::D, true);
    d.key(Key::S, true);
    CHECK(int(readJson(scenePath)["entities"].size()) == before + 2);
    CHECK(findEntity(readJson(scenePath), "Piłka 2") == index + 1);
    d.click("tree.up");
    d.key(Key::S, true);
    CHECK(findEntity(readJson(scenePath), "Piłka 2") == index);
    d.key(Key::Delete);
    d.key(Key::S, true);
    CHECK(int(readJson(scenePath)["entities"].size()) == before + 1);
    CHECK(findEntity(readJson(scenePath), "Piłka 2") < 0);

    // Przeciąganie na liście
    d.treeTop();
    d.click("tree.item.0");
    const std::string first = readJson(scenePath)["entities"].at(0)["name"].asString();
    const Rect a = d.rect("tree.item.0"), b = d.rect("tree.item.2");
    d.drag(a.x + 40, a.y + 12, b.x + 40, b.y + 20);
    d.key(Key::S, true);
    CHECK(findEntity(readJson(scenePath), first) == 2);

    // Własne dane i fizyka
    const Rect list = d.rect("tree.list");
    d.scroll(list.x + 20, list.y + 20, -100);
    d.click("tree.item." + std::to_string(findEntity(readJson(scenePath), "Piłka")));
    for (int i = 0; i < 40; i++)
    {
        d.move(1150, 400);
        d.in.wheel = -3;
        d.frame();
    }
    d.frames(3);
    d.shot("13-inspector-bottom");
    d.fill("insp.prop.new", "punkty");
    d.click("insp.prop.add");
    d.fill("insp.prop.value.punkty", "25");
    d.key(Key::S, true);
    scene = readJson(scenePath);
    CHECK(scene["entities"].at(findEntity(scene, "Piłka"))["props"]["punkty"].asNumber() == 25);

    // Ustawienia sceny i projektu
    for (int i = 0; i < 40; i++)
    {
        d.in.wheel = 3;
        d.frame();
    }
    d.click("tree.scene");
    d.fill("insp.gravity.y", "500");
    d.fill("insp.project.name", "Nowa nazwa");
    d.key(Key::S, true);
    CHECK(readJson(scenePath)["gravity"].at(1).asNumber() == 500);
    CHECK(readJson(dir + "/project.json")["name"].asString() == "Nowa nazwa");
    d.shot("14-scene-settings");
    CHECK(d.app->canClose());
}

WN_TEST(play_inside_viewport_without_saving)
{
    const std::string dir = makeProject("granie");
    const std::string scenePath = dir + "/" + mainScene(dir);
    Driver d(dir);
    d.click("tree.add");
    d.click("add.text");
    const std::string disk = fileText(scenePath);
    d.click("toolbar.play");
    d.frames(5);
    CHECK(d.has("game.view"));
    d.shot("20-play");
    const Image still = d.screen;
    d.in.down[int(Key::Right)] = d.in.pressed[int(Key::Right)] = true;
    d.frames(40);
    d.in.down[int(Key::Right)] = false;
    d.in.released[int(Key::Right)] = true;
    d.frames(5);
    CHECK(still.pixels != d.screen.pixels);
    d.shot("21-play-moved");
    d.click("game.view");
    std::vector<float> audio(512);
    d.app->audio(audio.data(), 512, 44100);
    d.key(Key::F6);
    d.frames(3);
    CHECK(d.has("game.view"));
    d.key(Key::F5);
    CHECK(!d.has("game.view"));
    CHECK(fileText(scenePath) == disk); // granie niczego nie zapisało
    CHECK(!d.app->canClose());
}

WN_TEST(game_receives_mapped_mouse)
{
    const std::string dir = makeProject("mysz", "empty");
    writeText(dir + "/scripts/m.wl",
        "func update(dt) {\n  if mouse_pressed() { print(\"klik \" + int(mouse_x() / 10) + \" \" + int(mouse_y() / 10)) \n save(\"x\", int(mouse_x())) }\n}\n");
    Json scene = readJson(dir + "/" + mainScene(dir));
    scene.set("script", "scripts/m.wl");
    writeText(dir + "/" + mainScene(dir), scene.dump(2));
    Driver d(dir);
    d.key(Key::F5);
    d.frames(5);
    const Rect game = d.rect("game.view");
    const Json project = readJson(dir + "/project.json");
    const float w = float(project["width"].asNumber());
    d.clickAt(std::floor(game.x + game.w * 0.25f), std::floor(game.y + game.h * 0.5f));
    d.frames(3);
    const Json saved = readJson(dir + "/.save.json");
    CHECK(std::fabs(saved["x"].asNumber() - w * 0.25f) <= 3);
    d.shot("22-play-log");
    d.key(Key::F5);
}

WN_TEST(scripts_and_errors)
{
    const std::string dir = makeProject("skrypty");
    Driver d(dir);
    d.click("files.newscript");
    d.fill("dialog.field", "wrog"); // Enter zatwierdza
    d.frames(3);
    CHECK(d.has("script.editor"));
    d.shot("30-script-new");
    const Rect editorRect = d.rect("script.editor");
    d.clickAt(editorRect.x + 200, editorRect.y + 12);
    d.key(Key::A, true);
    d.type("func update(dt) {");
    d.key(Key::Enter);
    d.type("self.x = (1 + ");
    d.frames(3);
    d.shot("31-script-error");
    d.key(Key::S, true);
    d.frames(3);
    CHECK(fileText(dir + "/scripts/wrog.wl").find("self.x = (1 + ") != std::string::npos);
    // Po zapisie edytor nadal przyjmuje tekst
    d.type("2)");
    d.key(Key::S, true);
    CHECK(fileText(dir + "/scripts/wrog.wl").find("(1 + 2)") != std::string::npos);

    // Błąd w czasie gry trafia do konsoli
    writeText(dir + "/scripts/boom.wl", "func update(dt) {\n  var a = nil\n  a.x = 1\n}\n");
    Json scene = readJson(dir + "/" + mainScene(dir));
    scene.set("script", "scripts/boom.wl");
    writeText(dir + "/" + mainScene(dir), scene.dump(2));
    Driver g(dir);
    g.key(Key::F5);
    g.frames(10);
    g.shot("32-runtime-error");
    g.key(Key::F5);
    g.click("files.scripts/boom.wl");
    g.frames(3);
    g.shot("33-runtime-error-script");
}

WN_TEST(new_scene_help_and_dialogs)
{
    const std::string dir = makeProject("okna", "topdown");
    Driver d(dir);
    d.click("toolbar.newscene");
    d.shot("40-new-scene");
    d.fill("dialog.field", "poziom2");
    d.frames(3);
    d.key(Key::S, true);
    CHECK(fileExists(dir + "/scenes/poziom2.scene.json"));
    d.shot("41-empty-scene");
    d.click("files." + mainScene(dir));
    d.click("toolbar.help");
    d.shot("42-help");
    d.click("help.tab.1");
    d.shot("43-help-objects");
    d.resize(900, 600);
    d.shot("44-help-900");
    d.key(Key::Escape);
    CHECK(!d.has("help.tab.1"));

    // Zamykanie z niezapisanymi zmianami
    d.click("tree.add");
    d.click("add.platform");
    d.app->closeRequested();
    CHECK(!d.app->canClose());
    CHECK(!d.app->wantsQuit());
    d.frames(3);
    d.shot("45-confirm-close");
    d.click("dialog.cancel");
    CHECK(!d.app->wantsQuit());
    d.click("toolbar.projects");
    d.frames(3);
    CHECK(d.has("dialog.discard"));
    d.click("dialog.cancel");
    d.app->closeRequested();
    d.frames(3);
    const std::string disk = fileText(dir + "/" + mainScene(dir));
    // W wąskim oknie wszystkie przyciski potwierdzenia muszą być widoczne
    d.resize(320, 240);
    for (const char* id : { "dialog.discard", "dialog.cancel" })
    {
        const Rect r = d.rect(id);
        CHECK(r.x >= 0 && r.y >= 0 && r.x + r.w <= 320 && r.y + r.h <= 240);
    }
    CHECK(d.rect("dialog.discard").y != d.rect("dialog.cancel").y);
    d.shot("46-confirm-narrow");
    d.click("dialog.discard");
    CHECK(d.app->wantsQuit());
    CHECK(fileText(dir + "/" + mainScene(dir)) == disk);
}

WN_TEST(save_conflict_asks_first)
{
    const std::string dir = makeProject("nadpisanie", "empty");
    const std::string scenePath = dir + "/" + mainScene(dir);
    Driver d(dir);
    d.click("tree.add");
    d.click("add.platform");
    writeText(scenePath, "{\"background\":\"#123456\",\"entities\":[]}");
    d.key(Key::S, true);
    CHECK(d.has("dialog.overwrite"));
    CHECK(fileText(scenePath).find("#123456") != std::string::npos);
    d.shot("46-conflict");
    d.click("dialog.overwrite");
    CHECK(findEntity(readJson(scenePath), "Platforma") >= 0);
}

WN_TEST(import_checks_files_from_user)
{
    root();
    const Bytes png = encodePng(Image(4, 4, { 255, 0, 0, 255 }));
    const std::string image(png.begin(), png.end());
    std::string target, error;
    CHECK(prepareImport("kot.PNG", image, target, error));
    CHECK(target == "assets/kot.png");
    CHECK(prepareImport("../../..\\C:\\zło/żaba?.png", image, target, error));
    CHECK(target == "assets/żaba_.png");
    CHECK(prepareImport("..png", image, target, error));
    CHECK(target == "assets/obraz.png");
    std::string longName;
    for (int i = 0; i < 100; i++) longName += "ą";
    CHECK(prepareImport(longName + ".png", image, target, error));
    CHECK(target.size() < 100 && isSafeRelativePath(target));
    CHECK(prepareImport("ruch.wl", "// zażółć\n", target, error));
    CHECK(target == "scripts/ruch.wl");
    CHECK(!prepareImport("kot.png", "to nie obraz", target, error));
    CHECK(!error.empty());
    CHECK(!prepareImport("kot.jpg", image, target, error));
    CHECK(!prepareImport("bez_rozszerzenia", image, target, error));
    CHECK(!prepareImport("zly.wl", std::string("a\0b", 3), target, error));
    CHECK(!prepareImport("zly.wl", "\xB9\xEA", target, error)); // Windows-1250
    CHECK(!prepareImport("duzy.wl", std::string(kMaxScriptBytes + 1, 'a'), target, error));
    CHECK(!prepareImport("duzy.png", std::string(kMaxImportBytes + 1, 'a'), target, error));
}

WN_TEST(import_pack_makes_new_project)
{
    const std::string source = makeProject("do-paczki", "topdown");
    std::string pack, error;
    CHECK(packDirectory(source, pack, error));
    const std::string projects = root() + "/zaimportowane";
    std::string first, second, third;
    CHECK(installPack(pack, "gra.wnpack", projects, first, error));
    CHECK(fileExists(first + "/project.json"));
    CHECK(installPack(pack, "gra.wnpack", projects, second, error));
    CHECK(first != second && fileExists(second + "/project.json"));
    // nazwa z paczki nie może wyprowadzić projektu poza folder
    CHECK(installPack("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{\"project.json\":\"" +
              base64Encode(Bytes{ '{', '"', 'n', 'a', 'm', 'e', '"', ':', '"', '.', '.', '/', '.', '.', '"', '}' }) + "\"}}",
        "../../x.wnpack", projects, third, error));
    CHECK(parentPath(third) == projects);
    std::string out;
    CHECK(!installPack("{}", "a.wnpack", projects, out, error));
    CHECK(!installPack("nie json", "a.wnpack", projects, out, error));
    CHECK(!installPack("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{}}", "a.wnpack", projects, out, error));
    CHECK(!installPack("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{\"../x\":\"\"}}", "a.wnpack", projects, out, error));
    CHECK(!installPack("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{\"project.json\":\"W10=\"}}", "a.wnpack", projects, out, error));
    CHECK(out.empty() && !error.empty());
}

WN_TEST(export_web)
{
    const std::string dir = makeProject("eksport", "shooter");
    const std::string player = joinPath(normalizePath(executableDirectory()), "web");
    const bool existed = isDirectory(player);
    if (!existed)
    {
        writeText(player + "/player.html", "<html></html>");
        writeText(player + "/waternelo-player.js", "//js");
        writeText(player + "/waternelo-player.wasm", "wasm");
    }
    Driver d(dir);
    d.click("toolbar.export");
    d.frames(3);
    d.shot("50-export");
    d.click("dialog.ok");
    d.frames(3);
    d.shot("51-export-done");
    CHECK(fileExists(dir + "/export/web/index.html"));
    CHECK(fileExists(dir + "/export/web/game.wnpack"));
    if (!existed) removeDirectoryTree(player);
}

WN_TEST(small_window_and_rich_scene)
{
    const std::string dir = makeProject("male", "platformer");
    Driver d(dir, 900, 600);
    d.shot("60-editor-900");
    d.click("tree.item.1");
    d.shot("61-editor-900-selected");
    d.click("tab.script");
    d.shot("62-script-900");
    d.click("tab.scene");
    d.key(Key::F5);
    d.frames(20);
    d.shot("63-play-900");
    d.key(Key::F5);
    d.resize(1280, 720);
    d.click("tab.script");
    d.shot("64-script-1280");
    d.click("tab.scene");
    d.click("tree.item.0");
    d.shot("65-selected-1280");
    d.resize(1600, 900);
    d.shot("66-editor-1600");
}

// ---------------------------------------------------------------- czcionki, interfejs gry, eksport Windows

namespace
{
    Json entityNamed(const std::string& dir, const std::string& name)
    {
        const Json scene = readJson(dir + "/" + mainScene(dir));
        const int i = findEntity(scene, name);
        if (i < 0)
        {
            std::printf("  brak obiektu %s\n", name.c_str());
            wn::test::failures()++;
            return Json();
        }
        return scene["entities"].at(size_t(i));
    }

    void addFromMenu(Driver& d, const std::string& id)
    {
        d.click("tree.add");
        d.click("add." + id);
    }

    void saveProject(Driver& d)
    {
        d.key(Key::S, true);
        d.frames(5);
    }

    // Przewija inspektor, aż widżet będzie widoczny
    void reveal(Driver& d, const std::string& id)
    {
        const float x = float(d.screen.width) - 100, y = float(d.screen.height) / 2;
        d.frames(1);
        if (d.has(id)) return;
        d.scroll(x, y, 100);
        for (int i = 0; i < 60 && !d.has(id); i++) d.scroll(x, y, -2);
    }

    // Zaznacza obiekt na liście po nazwie (według zapisanej sceny)
    void selectByName(Driver& d, const std::string& dir, const std::string& name)
    {
        const int index = findEntity(readJson(dir + "/" + mainScene(dir)), name);
        const std::string id = "tree.item." + std::to_string(index);
        d.treeTop();
        const Rect list = d.rect("tree.list");
        for (int i = 0; i < 60 && !d.has(id); i++) d.scroll(list.x + 20, list.y + 20, -2);
        d.click(id);
    }

    bool logHasError(const runtime::HeadlessResult& r)
    {
        bool bad = !r.ok;
        if (!r.ok) std::printf("  %s\n", r.error.c_str());
        for (const auto& line : r.log)
            if (line.isError)
            {
                std::printf("  %s\n", line.text.c_str());
                bad = true;
            }
        return bad;
    }

    const Json* stateEntity(const Json& state, const std::string& name)
    {
        const int i = findEntity(state, name);
        return i < 0 ? nullptr : &state["entities"].at(size_t(i));
    }
}

WN_TEST(ui_kits_work_in_game)
{
    const std::string dir = makeProject("zestawy", "platformer");
    {
        Driver d(dir);
        addFromMenu(d, "kit.pause");
        addFromMenu(d, "kit.hud");
        d.shot("70-kits-pause-hud");
        saveProject(d);
    }
    runtime::HeadlessResult idle = runtime::runHeadless(dir, 30, {});
    CHECK(!logHasError(idle));
    const Json* menu = stateEntity(idle.state, "Pauza");
    CHECK(menu && !(*menu)["visible"].asBool(true));
    writeFile(root() + "/shots/71-game-hud.png", encodePng(idle.screen));
    runtime::HeadlessResult paused = runtime::runHeadless(dir, 30, { { 5, 7, { "escape" } } });
    CHECK(!logHasError(paused));
    menu = stateEntity(paused.state, "Pauza");
    CHECK(menu && (*menu)["visible"].asBool(true));
    writeFile(root() + "/shots/72-game-paused.png", encodePng(paused.screen));
    // Escape, potem klik "Wznów" (środek ekranu 640x360, przesunięcie -28)
    runtime::HeadlessResult resumed = runtime::runHeadless(dir, 60,
        { { 5, 7, { "escape" } }, { 20, 22, {}, 320, 152, true }, { 23, 40, {}, 320, 152, false } });
    CHECK(!logHasError(resumed));
    menu = stateEntity(resumed.state, "Pauza");
    CHECK(menu && !(*menu)["visible"].asBool(true));

    const std::string other = makeProject("zestawy-menu", "empty");
    {
        Driver d(other);
        addFromMenu(d, "kit.settings");
        d.shot("73-kit-settings");
        addFromMenu(d, "kit.mainmenu");
        d.shot("74-kit-mainmenu");
        d.click("tree.scene");
        d.shot("74b-kit-mainmenu-clean");
        addFromMenu(d, "kit.mainmenu"); // druga kopia dostaje własne nazwy i odwołania
        saveProject(d);
        const Json second = entityNamed(other, "PrzyciskGraj 2");
        CHECK(second["ui"]["parent"].asString() == "MenuGlowne 2");
        CHECK(second["props"]["panel"].asString() == "MenuGlowne 2");
        d.key(Key::Z, true); // jedno cofnięcie usuwa cały zestaw
        saveProject(d);
        CHECK(findEntity(readJson(other + "/" + mainScene(other)), "MenuGlowne 2") < 0);
    }
    runtime::HeadlessResult start = runtime::runHeadless(other, 30, {});
    CHECK(!logHasError(start));
    writeFile(root() + "/shots/75-game-mainmenu.png", encodePng(start.screen));
    const Json* settings = stateEntity(start.state, "Ustawienia");
    CHECK(settings && !(*settings)["visible"].asBool(true));
    // klik "Ustawienia" w menu otwiera panel, potem "Graj" po zamknięciu chowa menu
    runtime::HeadlessResult opened = runtime::runHeadless(other, 40,
        { { 10, 12, {}, 320, 246, true }, { 13, 30, {}, 320, 246, false } });
    CHECK(!logHasError(opened));
    settings = stateEntity(opened.state, "Ustawienia");
    CHECK(settings && (*settings)["visible"].asBool(false));
    writeFile(root() + "/shots/75b-game-settings.png", encodePng(opened.screen));
    runtime::HeadlessResult played = runtime::runHeadless(other, 40,
        { { 10, 12, {}, 320, 190, true }, { 13, 30, {}, 320, 190, false } });
    CHECK(!logHasError(played));
    const Json* menuPanel = stateEntity(played.state, "MenuGlowne");
    CHECK(menuPanel && !(*menuPanel)["visible"].asBool(true));
}

WN_TEST(ui_elements_edit_in_viewport_and_inspector)
{
    const std::string dir = makeProject("interfejs", "empty");
    Driver d(dir);
    d.click("tree.scene");
    addFromMenu(d, "ui.panel");
    addFromMenu(d, "ui.button"); // zaznaczony panel zostaje rodzicem
    d.shot("76-ui-button-in-panel");
    saveProject(d);
    Json button = entityNamed(dir, "Przycisk");
    CHECK(button["ui"]["parent"].asString() == "Panel");
    CHECK(button["ui"]["anchor"].asString() == "center");
    CHECK(!button["text"].has("color"));
    CHECK(!button["ui"].has("radius"));

    // przeciąganie w kadrze: przesunięcie w pikselach gry zgodne z powiększeniem
    const int index = findEntity(readJson(dir + "/" + mainScene(dir)), "Przycisk");
    const std::string hook = "view.ui." + std::to_string(index);
    Rect q = d.rect(hook);
    const float zoom = q.w / 160.0f;
    d.drag(q.x + q.w / 2, q.y + q.h / 2, q.x + q.w / 2 + 40 * zoom, q.y + q.h / 2 + 20 * zoom);
    saveProject(d);
    button = entityNamed(dir, "Przycisk");
    CHECK(std::fabs(button["x"].asNumber() - 40) <= 3);
    CHECK(std::fabs(button["y"].asNumber() - 20) <= 3);
    // uchwyt w prawym dolnym rogu zmienia rozmiar
    const Rect handle = d.rect("view.handle.1.1");
    d.drag(handle.x + 4, handle.y + 4, handle.x + 4 + 40 * zoom, handle.y + 4);
    saveProject(d);
    button = entityNamed(dir, "Przycisk");
    CHECK(std::fabs(button["w"].asNumber() - 200) <= 4);

    // zmiana kotwicy nie przesuwa elementu na ekranie
    q = d.rect(hook);
    reveal(d, "insp.ui.anchor.top-left");
    d.click("insp.ui.anchor.top-left");
    d.frames(3);
    const Rect moved = d.rect(hook);
    CHECK(std::fabs(moved.x - q.x) <= 2 && std::fabs(moved.y - q.y) <= 2);
    d.shot("77-ui-anchor");
    saveProject(d);
    CHECK(entityNamed(dir, "Przycisk")["ui"]["anchor"].asString() == "top-left");

    // zmiana nazwy panelu przenosi odwołanie dzieci
    selectByName(d, dir, "Panel");
    reveal(d, "insp.name");
    d.fill("insp.name", "Okno");
    saveProject(d);
    CHECK(entityNamed(dir, "Przycisk")["ui"]["parent"].asString() == "Okno");

    // skrypt z funkcją on_click
    selectByName(d, dir, "Przycisk");
    reveal(d, "insp.script.stub");
    d.click("insp.script.stub");
    d.frames(5);
    saveProject(d);
    button = entityNamed(dir, "Przycisk");
    CHECK(button["script"].asString() == "scripts/Przycisk.wl");
    CHECK(fileText(dir + "/scripts/Przycisk.wl").find("func on_click()") != std::string::npos);

    // wszystkie rodzaje dają się dodać i gra je wczytuje bez błędów
    d.click("tab.scene");
    for (const Preset& p : uiPresets())
    {
        d.click("tree.scene");
        addFromMenu(d, p.id);
    }
    d.shot("78-ui-all");
    saveProject(d);
    for (const char* name : { "Suwak", "Lista rozwijana", "Pole tekstowe" })
    {
        selectByName(d, dir, name);
        d.frames(2);
    }
    d.shot("79-ui-inspector");
    const runtime::HeadlessResult result = runtime::runHeadless(dir, 10, {});
    CHECK(!logHasError(result));
    for (const auto& problem : runtime::checkProject(dir))
        if (problem.isError)
        {
            std::printf("  %s: %s\n", problem.file.c_str(), problem.message.c_str());
            CHECK(false);
        }

    // usunięcie panelu usuwa jego zawartość
    selectByName(d, dir, "Okno");
    d.key(Key::Delete);
    saveProject(d);
    const Json scene = readJson(dir + "/" + mainScene(dir));
    CHECK(findEntity(scene, "Okno") < 0);
    CHECK(findEntity(scene, "Przycisk") < 0);
}

WN_TEST(font_picker_project_and_text_fonts)
{
    const std::string dir = makeProject("czcionki", "empty");
    Driver d(dir);
    d.click("tree.scene");
    reveal(d, "insp.project.font");
    d.click("insp.project.font");
    d.shot("80-font-picker");
    d.click("fontcat.4");
    d.shot("81-font-picker-script");
    d.click("font.pacifico");
    saveProject(d);
    CHECK(readJson(dir + "/project.json")["font"].asString() == "pacifico");

    addFromMenu(d, "text");
    reveal(d, "insp.text.size");
    d.fill("insp.text.size", "2,5");
    reveal(d, "insp.text.font");
    d.click("insp.text.font");
    d.click("fontcat.3");
    d.click("font.bungee");
    d.shot("82-text-font");
    saveProject(d);
    Json text = entityNamed(dir, "Tekst");
    CHECK(text["text"]["font"].asString() == "bungee");
    CHECK(std::fabs(text["text"]["size"].asNumber() - 2.5) < 1e-9);

    // import TTF z dysku (natywnie: ścieżka)
    const std::string source = root() + "/moja czcionka ąę.ttf";
    Bytes ttf;
    if (readFile("C:/Windows/Fonts/arial.ttf", ttf))
    {
        CHECK(writeFile(source, ttf));
        reveal(d, "insp.text.font");
        d.click("insp.text.font");
        d.fill("fonts.path", "\"" + source + "\"");
        d.frames(5);
        saveProject(d);
        text = entityNamed(dir, "Tekst");
        const std::string id = text["text"]["font"].asString();
        CHECK(id.rfind("assets/", 0) == 0);
        CHECK(fileExists(dir + "/" + id));
        d.shot("83-text-ttf");
        reveal(d, "insp.text.font");
        d.click("insp.text.font");
        d.click("fontcat.7");
        d.shot("84-font-project");
        CHECK(d.has("font." + id));
        d.key(Key::Escape);
    }
    std::string target, error;
    CHECK(!prepareImport("zla.ttf", "to nie czcionka", target, error));
}

WN_TEST(windows_export_dialog)
{
    const std::string dir = makeProject("winexport", "platformer");
    const std::string player = joinPath(normalizePath(executableDirectory()), "player/waternelo-game.exe");
    removeFileIfAny(player);
    Driver d(dir);
    d.click("toolbar.exportwin");
    d.frames(4);
    d.shot("85-export-win");
    d.click("dialog.ok");
    d.frames(4);
    d.shot("86-export-win-no-player");
    CHECK(!fileExists(dir + "/export/winexport.exe"));
    d.click("dialog.ok");

    Bytes data;
    const std::string built = normalizePath(executableDirectory()) + "/waternelo-game.exe";
    if (!readFile(built, data))
    {
        std::printf("  pominięto eksport: brak %s (zbuduj cel waternelo-game)\n", built.c_str());
        return;
    }
    CHECK(writeFile(player, data));
    // niezapisana zmiana musi trafić do pliku przed eksportem
    d.click("tree.scene");
    reveal(d, "insp.project.fullscreen");
    d.click("insp.project.fullscreen");
    d.click("toolbar.exportwin");
    d.frames(4);
    d.click("dialog.ok");
    d.frames(6);
    d.shot("87-export-win-done");
    CHECK(readJson(dir + "/project.json")["fullscreen"].asBool(false));
    const std::string exe = dir + "/export/winexport.exe";
    CHECK(fileExists(exe));
    std::string pack, error;
    CHECK(runtime::readEmbeddedPack(exe, pack, error));
    CHECK(d.has("dialog.folder"));
    d.click("dialog.ok");
    removeFileIfAny(player);
}

WN_TEST(screens_v2_small)
{
    const std::string dir = makeProject("male-v2", "menu");
    Driver d(dir, 900, 600);
    d.shot("90-menu-900");
    d.click("tree.item.1");
    d.shot("91-menu-900-selected");
    d.click("tree.add");
    d.shot("92-add-900");
    d.key(Key::Escape);
    d.click("toolbar.exportwin");
    d.frames(4);
    d.shot("93-export-900");
    d.key(Key::Escape);
    d.click("tree.scene");
    reveal(d, "insp.project.font");
    d.click("insp.project.font");
    d.shot("94-fonts-900");
    d.key(Key::Escape);
    d.key(Key::F1);
    d.click("help.tab.4");
    d.shot("95-help-900");
    d.key(Key::Escape);
    d.resize(1280, 720);
    d.shot("96-menu-1280");
    d.click("tree.item.2");
    d.shot("97-menu-1280-selected");
    // przeciąganie elementu odświeża podgląd w każdej klatce
    int index = 0;
    Rect q = d.rect("view.ui.2");
    const auto begin = std::chrono::steady_clock::now();
    d.move(q.x + q.w / 2, q.y + q.h / 2);
    d.press();
    for (; index < 60; index++) d.move(q.x + q.w / 2 + index, q.y + q.h / 2);
    d.release();
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count() / 62;
    std::printf("  przeciąganie elementu UI: %.1f ms na klatkę\n", ms);
}

// ---------------------------------------------------------------- narzędzia: kafelki, animacje, cząsteczki, zaznaczanie wielu

namespace
{
    // Lista rozwijana obsługiwana klawiaturą: otwórz, strzałkami do pozycji, Enter
    void choose(Driver& d, const std::string& id, int index)
    {
        d.click(id);
        for (int i = 0; i < index; i++) d.key(Key::Down);
        d.key(Key::Enter);
        d.frames(3);
    }

    void openTool(Driver& d, int which) // 1 kafelki, 2 animacje, 3 cząsteczki
    {
        choose(d, "tab.tools", which);
        d.frames(4);
    }

    Json savedScene(Driver& d, const std::string& dir)
    {
        d.key(Key::S, true);
        d.frames(3);
        return readJson(dir + "/" + mainScene(dir));
    }

    int countTiles(const Json& map, int id = -1)
    {
        int n = 0;
        for (const Json& v : map["data"].items())
            if (id < 0 ? v.asInt(0) > 0 : v.asInt(0) == id) n++;
        return n;
    }
}

WN_TEST(tilemap_model_paint_fill_rect_grow_and_flags)
{
    Json map = newTilemap("teren", 100, 50, 16, 16, 8, 6, 0, "");
    CHECK(map["cols"].asInt() == 8 && map["data"].size() == 48);
    CHECK(tilePut(map, 2, 3, 5, false));
    CHECK(tileAt(map, 2, 3) == 5 && tileAt(map, 0, 0) == 0 && tileAt(map, 99, 99) == 0);
    CHECK(!tilePut(map, 20, 3, 5, false)); // poza mapą bez rośnięcia
    CHECK(tilePut(map, 12, 3, 4, true));   // rośnie w prawo
    CHECK(tilemapInfo(map).cols == 13 && tileAt(map, 12, 3) == 4 && tileAt(map, 2, 3) == 5);
    CHECK(tilePut(map, -2, 1, 7, true));   // rośnie w lewo: początek mapy się przesuwa, kafelki zostają w świecie
    TileInfo info = tilemapInfo(map);
    CHECK(info.cols == 15 && info.x == 100 - 2 * 16);
    CHECK(tileAt(map, 0, 1) == 7 && tileAt(map, 4, 3) == 5 && tileAt(map, 14, 3) == 4);
    CHECK(tilePut(map, 3, -3, 9, true));   // rośnie w górę
    info = tilemapInfo(map);
    CHECK(info.rows == 9 && info.y == 50 - 3 * 16 && tileAt(map, 3, 0) == 9 && tileAt(map, 4, 6) == 5);
    CHECK(!tilePut(map, -5, -5, 0, true)); // gumka poza mapą nic nie robi
    CHECK(tilePut(map, 4, 6, 0, false) && tileAt(map, 4, 6) == 0);

    Json block = newTilemap("b", 0, 0, 16, 16, 6, 6, 0, "");
    CHECK(tileRect(block, 1, 1, 4, 3, 2, false) == 12);
    CHECK(countTiles(block, 2) == 12);
    CHECK(tileFill(block, 0, 0, 3) == 36 - 12); // wypełnia pustą resztę, nie wchodzi w prostokąt
    CHECK(tileAt(block, 2, 2) == 2 && tileAt(block, 0, 0) == 3);
    CHECK(tileFill(block, 2, 2, 2) == 0); // ten sam kafelek: nic do zmiany
    CHECK(tileRect(block, -2, -2, 0, 0, 8, true) > 0 && tilemapInfo(block).x == -32);
    CHECK(tilemapResize(block, 4, 4) && tilemapInfo(block).cols == 4 && tilemapInfo(block).rows == 4);
    CHECK(!tilemapResize(block, 0, 4) && !tilemapResize(block, 5000, 4));

    tileSetFlag(block, "solid", 3, true);
    tileSetFlag(block, "solid", 2, true);
    tileSetFlag(block, "solid", 3, true);
    CHECK(tileFlag(block, "solid", 3) && block["solid"].size() == 2);
    tileSetFlag(block, "solid", 3, false);
    CHECK(!tileFlag(block, "solid", 3) && tileFlag(block, "solid", 2));

    // rows/legend dostaje postać data/cols bez zmiany znaczenia
    Json legacy;
    std::string error;
    CHECK(Json::parse(R"({"name":"x","tileWidth":8,"tileHeight":8,"rows":["#..#",".##."],"legend":{"#":3}})", legacy, error));
    CHECK(tilemapNormalize(legacy, error));
    CHECK(!legacy.has("rows") && legacy["cols"].asInt() == 4 && tileAt(legacy, 0, 0) == 3 && tileAt(legacy, 1, 0) == 0 && tileAt(legacy, 2, 1) == 3);
    Json broken = Json::object();
    CHECK(!tilemapNormalize(broken, error));
    int col = 0, row = 0;
    tileCellAt(map, map["x"].asNumber() + 40, map["y"].asNumber() + 17, col, row);
    CHECK(col == 2 && row == 1);
}

WN_TEST(tiles_tab_paints_layers_palette_and_collision)
{
    const std::string dir = makeProject("kafelki");
    Driver d(dir);
    openTool(d, 1);
    CHECK(d.has("tiles.tool.0") && d.has("tiles.add"));
    d.shot("100-tiles-empty");
    d.click("tiles.add");
    d.frames(3);
    CHECK(d.has("tiles.pal.1") && d.has("tiles.pal.8"));
    d.shot("101-tiles-layer-added");

    Json scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].size() == 1 && countTiles(scene["tilemaps"].at(0)) == 0);

    // Pędzel: pociągnięcie myszą maluje ciągłą kreskę
    const Rect view = d.rect("view");
    d.click("tiles.pal.2");
    d.drag(view.x + 60, view.y + 90, view.x + 220, view.y + 90);
    scene = savedScene(d, dir);
    const int brushed = countTiles(scene["tilemaps"].at(0), 2);
    CHECK(brushed >= 4);
    d.shot("102-tiles-brushed");

    // Prostokąt
    d.click("tiles.tool.2");
    d.click("tiles.pal.3");
    d.drag(view.x + 60, view.y + 140, view.x + 180, view.y + 200);
    scene = savedScene(d, dir);
    CHECK(countTiles(scene["tilemaps"].at(0), 3) >= 6);

    // Wypełnienie pustego obszaru kafelkiem 4: nie rusza istniejących kafelków 2 i 3
    d.click("tiles.tool.1");
    d.click("tiles.pal.4");
    d.clickAt(view.x + view.w - 40, view.y + 40);
    scene = savedScene(d, dir);
    CHECK(countTiles(scene["tilemaps"].at(0), 4) > 100);
    CHECK(countTiles(scene["tilemaps"].at(0), 2) == brushed);

    // Gumka
    const int before = countTiles(scene["tilemaps"].at(0));
    d.click("tiles.tool.3");
    d.drag(view.x + 60, view.y + 90, view.x + 100, view.y + 90);
    scene = savedScene(d, dir);
    CHECK(countTiles(scene["tilemaps"].at(0)) < before);

    // Kolizja kafelka i platforma jednokierunkowa
    d.click("tiles.pal.2");
    d.click("tiles.solid");
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].at(0)["solid"].size() == 1 && scene["tilemaps"].at(0)["solid"].at(0).asInt() == 2);
    d.click("tiles.pal.3");
    d.click("tiles.oneway");
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].at(0)["oneWay"].size() == 1);
    d.shot("103-tiles-painted");

    // Pochylnia: kafelek 5 staje się rampą 45 stopni (nie jest już "pełny"), a silnik czyta ten zapis
    d.click("tiles.pal.5");
    choose(d, "tiles.slope", 1);
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].at(0)["slopes"]["5"].asString() == "ramp-right");
    CHECK(!tileFlag(scene["tilemaps"].at(0), "solid", 5));
    d.shot("1031-tiles-slope");
    {
        bool errors = false;
        for (const auto& l : runtime::runHeadless(dir, 3, {}).log) errors |= l.isError;
        CHECK(!errors);
    }
    d.click("tiles.slope");
    d.key(Key::Up);
    d.key(Key::Enter);
    d.frames(3);
    scene = savedScene(d, dir);
    CHECK(!scene["tilemaps"].at(0).has("slopes"));

    // Cofnięcie ostatniej zmiany
    d.click("tiles.pal.3");
    d.key(Key::Z, true);
    d.key(Key::Z, true);
    d.key(Key::Z, true);
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].at(0)["oneWay"].size() == 0);

    // Druga warstwa i kasowanie
    d.click("tiles.add");
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].size() == 2);
    d.click("tiles.del");
    scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].size() == 1);

    // Gra z namalowaną mapą: kafelek 2 jest pełny, więc gracz na nim stanie
    const runtime::HeadlessResult run = runtime::runHeadless(dir, 5, {});
    CHECK(run.ok);
    d.shot("104-tiles-end");
}

WN_TEST(tiles_tab_on_phone_layout)
{
    const std::string dir = makeProject("kafelki-tel");
    Driver d(dir, 390, 844);
    d.click("toolbar.more");
    d.shot("105-phone-more");
    d.click("dialog.tool.tiles");
    d.frames(3);
    CHECK(d.has("tiles.tool.0"));
    d.click("tiles.add");
    d.frames(3);
    d.shot("106-phone-tiles");
    const Rect view = d.rect("view");
    d.click("tiles.pal.2");
    d.drag(view.x + 40, view.y + 60, view.x + 200, view.y + 60);
    const Json scene = savedScene(d, dir);
    CHECK(countTiles(scene["tilemaps"].at(0), 2) >= 4);
    d.shot("107-phone-tiles-painted");
}

WN_TEST(anim_tab_builds_clips_from_sheet)
{
    const std::string dir = makeProject("animacje", "empty");
    // arkusz 4 klatek 16x16, każda w innym kolorze
    Image sheet(64, 16, { 0, 0, 0, 0 });
    Canvas sc(sheet);
    const Color colors[4] = { { 255, 80, 80, 255 }, { 80, 255, 80, 255 }, { 80, 80, 255, 255 }, { 255, 255, 80, 255 } };
    for (int i = 0; i < 4; i++) sc.fillRect({ float(i * 16 + 2), 2, 12, 12 }, colors[i]);
    CHECK(writeFile(dir + "/assets/arkusz.png", encodePng(sheet)));
    Json scene = readJson(dir + "/" + mainScene(dir));
    Json hero = Json::object(), sprite = Json::object();
    sprite.set("image", "assets/arkusz.png").set("frameWidth", 16).set("frameHeight", 16).set("shape", "rect");
    hero.set("name", "Bohater").set("x", 100).set("y", 100).set("w", 16).set("h", 16).set("sprite", sprite);
    scene.set("entities", Json(Json::Array{ hero }));
    writeText(dir + "/" + mainScene(dir), scene.dump(2));
    const int player = 0;

    Driver d(dir);
    d.click("tree.item.0");
    openTool(d, 2);
    CHECK(d.has("anim.add") && d.has("anim.sheetview"));
    d.click("anim.add");
    d.frames(3);
    const Rect sheetView = d.rect("anim.sheetview");
    CHECK(sheetView.w >= 64);
    // klatki 1 i 2 z arkusza dołączają do klipu (nowy klip startuje od klatki 0)
    const float fw = sheetView.w / 4;
    d.clickAt(sheetView.x + fw * 1.5f, sheetView.y + sheetView.h / 2);
    d.clickAt(sheetView.x + fw * 2.5f, sheetView.y + sheetView.h / 2);
    d.shot("110-anim-editor");
    d.fill("anim.fps", "12");
    d.click("anim.start");
    scene = savedScene(d, dir);
    const Json& sp = scene["entities"].at(player)["sprite"];
    CHECK(sp["clips"].isObject() && sp["clips"].members().size() == 1);
    const Json& clip = sp["clips"].members().front().second;
    CHECK(clip["frames"].size() == 3 && clip["frames"].at(0).asInt() == 0 && clip["frames"].at(1).asInt() == 1 && clip["frames"].at(2).asInt() == 2);
    CHECK(clip["fps"].asNumber() == 12 && clip["loop"].asBool(false));
    CHECK(sp["anim"].asString() == sp["clips"].members().front().first);

    // usunięcie klatki z klipu i odwrócenie
    d.click("anim.chip.0");
    scene = savedScene(d, dir);
    CHECK(scene["entities"].at(player)["sprite"]["clips"].members().front().second["frames"].size() == 2);
    d.click("anim.reverse");
    scene = savedScene(d, dir);
    const Json& clip2 = scene["entities"].at(player)["sprite"]["clips"].members().front().second;
    CHECK(clip2["frames"].size() == 2 && clip2["frames"].at(0).asInt() == 2 && clip2["frames"].at(1).asInt() == 1);
    d.shot("111-anim-edited");
    // silnik czyta ten klip bez błędów
    const runtime::HeadlessResult run = runtime::runHeadless(dir, 30, {});
    CHECK(run.ok);
    bool errors = false;
    for (const auto& l : run.log) errors |= l.isError;
    CHECK(!errors);
    CHECK(runtime::checkProject(dir).empty() || [&] { for (auto& p : runtime::checkProject(dir)) if (p.isError) return false; return true; }());
}

WN_TEST(particles_tab_presets_asset_and_assign)
{
    const std::string dir = makeProject("czastki", "empty");
    {
        Json scene = readJson(dir + "/" + mainScene(dir));
        Json thing = Json::object();
        thing.set("name", "Pochodnia").set("x", 100).set("y", 100).set("w", 16).set("h", 32);
        scene.set("entities", Json(Json::Array{ thing }));
        writeText(dir + "/" + mainScene(dir), scene.dump(2));
    }
    Driver d(dir);
    d.click("tree.item.0");
    openTool(d, 3);
    CHECK(d.has("particles.preset.fire") && d.has("particles.save"));
    d.frames(30);
    d.shot("120-particles-fire");
    d.click("particles.preset.sparks");
    d.frames(10);
    d.shot("121-particles-sparks");
    d.click("particles.preset.magic");
    d.fill("particles.name", "magiczny blysk");
    d.click("particles.save");
    d.click("particles.assign");
    d.key(Key::S, true);
    d.frames(3);
    const std::string asset = dir + "/particles/magiczny blysk.json";
    CHECK(fileExists(asset));
    const Json saved = readJson(asset);
    CHECK(saved["rate"].asNumber() == 30 && saved["shape"].asString() == "spark");
    CHECK(runtime::checkParticleOptions(saved).empty());
    const Json scene = readJson(dir + "/" + mainScene(dir));
    CHECK(scene["entities"].at(0)["emitter"]["asset"].asString() == "particles/magiczny blysk.json");
    // Zmiana parametru
    d.fill("particles.rate", "100");
    d.frames(5);
    d.shot("122-particles-rate");
    d.click("particles.unassign");
    d.key(Key::S, true);
    CHECK(!readJson(dir + "/" + mainScene(dir))["entities"].at(0).has("emitter"));
}

WN_TEST(multi_select_box_shift_move_align_copy_paste_across_scenes)
{
    const std::string dir = makeProject("wiele");
    const int count = int(readJson(dir + "/" + mainScene(dir))["entities"].size());
    CHECK(count >= 4);
    Driver d(dir);
    d.key(Key::A, true); // zaznacz wszystko
    CHECK(d.has("sel.align.0"));
    d.shot("130-select-all");
    // strzałki ruszają wszystkimi
    const Json before = readJson(dir + "/" + mainScene(dir));
    d.key(Key::Right, false, true);
    Json after = savedScene(d, dir);
    int moved = 0;
    for (int i = 0; i < count; i++)
        if (!before["entities"].at(i).has("ui") && after["entities"].at(i)["x"].asNumber() == before["entities"].at(i)["x"].asNumber() + 16) moved++;
    CHECK(moved >= count - 2);
    // cofnięcie przywraca wszystkie jednym krokiem
    d.key(Key::Z, true);
    after = savedScene(d, dir);
    CHECK(after["entities"].at(0)["x"].asNumber() == before["entities"].at(0)["x"].asNumber());

    // zaznaczanie z Shiftem na liście: dwa pierwsze obiekty
    d.key(Key::Escape);
    d.treeTop();
    d.click("tree.item.0");
    d.in.down[int(Key::Shift)] = true;
    d.click("tree.item.1");
    d.in.down[int(Key::Shift)] = false;
    CHECK(d.has("sel.align.0"));
    // wyrównanie do lewej: oba mają tę samą lewą krawędź
    d.click("sel.align.0");
    after = savedScene(d, dir);
    const EntityBox a = boxOf(after["entities"].at(0)), b = boxOf(after["entities"].at(1));
    CHECK(std::fabs((a.x - a.w / 2) - (b.x - b.w / 2)) < 0.01);

    // kopiuj i wklej do innej sceny (to samo miejsce), z cofaniem
    d.click("sel.copy");
    d.click("toolbar.newscene");
    d.fill("dialog.field", "druga");
    d.frames(3);
    CHECK(d.has("sel.paste"));
    d.click("sel.paste");
    Json second = savedScene(d, dir);
    (void)second;
    const Json other = readJson(dir + "/scenes/druga.scene.json");
    CHECK(other["entities"].size() == 2);
    CHECK(other["entities"].at(0)["name"].asString() == after["entities"].at(0)["name"].asString());
    CHECK(other["entities"].at(0)["x"].asNumber() == after["entities"].at(0)["x"].asNumber());
    d.key(Key::V, true); // drugie wklejenie: nowe nazwy i przesunięcie o oczko
    d.key(Key::S, true);
    const Json twice = readJson(dir + "/scenes/druga.scene.json");
    CHECK(twice["entities"].size() == 4);
    CHECK(twice["entities"].at(2)["name"].asString() != twice["entities"].at(0)["name"].asString());
    CHECK(twice["entities"].at(2)["x"].asNumber() == twice["entities"].at(0)["x"].asNumber() + 16);
    d.key(Key::Z, true);
    d.key(Key::S, true);
    CHECK(readJson(dir + "/scenes/druga.scene.json")["entities"].size() == 2);

    // usuwanie wielu naraz, duplikowanie wielu
    d.key(Key::A, true);
    d.key(Key::D, true);
    d.key(Key::S, true);
    CHECK(readJson(dir + "/scenes/druga.scene.json")["entities"].size() == 4);
    d.key(Key::A, true);
    d.key(Key::Delete);
    d.key(Key::S, true);
    CHECK(readJson(dir + "/scenes/druga.scene.json")["entities"].size() == 0);
    d.key(Key::Z, true);
    d.key(Key::S, true);
    CHECK(readJson(dir + "/scenes/druga.scene.json")["entities"].size() == 4);
    d.shot("131-multi-after");
}

WN_TEST(multi_select_box_with_mouse)
{
    const std::string dir = makeProject("ramka");
    Driver d(dir);
    const Rect view = d.rect("view");
    // Shift + przeciągnięcie po całym widoku zaznacza obiekty świata (ramka)
    d.in.down[int(Key::Shift)] = true;
    d.drag(view.x + view.w / 2, view.y + 30, view.x + view.w - 12, view.y + view.h - 4);
    d.shot("132-box-select");
    d.in.down[int(Key::Shift)] = false;
    CHECK(d.has("sel.align.0"));
    // tryb "Wiele" dla dotyku: stuknięcie w pusty obszar niczego nie zmienia, przeciągnięcie rysuje ramkę
    d.key(Key::Escape);
    CHECK(!d.has("sel.align.0"));
    d.click("sel.multi");
    d.drag(view.x + view.w / 2, view.y + 30, view.x + view.w - 12, view.y + view.h - 4);
    d.shot("133-box-select-touch-mode");
    CHECK(d.has("sel.align.0"));
}

WN_TEST(tiles_tab_palette_comes_from_tileset_image)
{
    const std::string dir = makeProject("kafelki-arkusz", "empty");
    // arkusz 4 x 2 kafelków 16 x 16 (8 kafelków), każdy w innym kolorze
    Image sheet(64, 32, { 0, 0, 0, 0 });
    Canvas sc(sheet);
    for (int i = 0; i < 8; i++) sc.fillRect({ float(i % 4 * 16), float(i / 4 * 16), 16, 16 }, { uint8_t(40 + i * 25), uint8_t(200 - i * 20), uint8_t(60 + i * 10), 255 });
    CHECK(writeFile(dir + "/assets/kafelki.png", encodePng(sheet)));
    Driver d(dir);
    openTool(d, 1);
    d.click("tiles.add");
    choose(d, "tiles.sheet", 1);
    CHECK(d.has("tiles.pal.8") && !d.has("tiles.pal.9") && !d.has("tiles.newcolor"));
    d.shot("108-tiles-sheet-palette");
    const Rect view = d.rect("view");
    d.click("tiles.pal.6");
    d.drag(view.x + 40, view.y + 60, view.x + 120, view.y + 60);
    Json scene = savedScene(d, dir);
    CHECK(scene["tilemaps"].at(0)["image"].asString() == "assets/kafelki.png");
    CHECK(countTiles(scene["tilemaps"].at(0), 6) >= 3);
    // własności kafelka z arkusza: pełny i pochylnia (nie ma koloru)
    d.click("tiles.solid");
    scene = savedScene(d, dir);
    CHECK(tileFlag(scene["tilemaps"].at(0), "solid", 6));
    // narzędzia na telefonie nie przesłaniają planszy: ten sam arkusz w małym oknie
    d.resize(390, 844);
    CHECK(d.has("tiles.pal.6"));
    d.shot("109-tiles-sheet-phone");
}
