// Elementy interfejsu gry i gotowe zestawy (menu, pauza, ustawienia, HUD) razem ze skryptami.
#include "presets.h"
#include "ui_layer.h"
#include <algorithm>

namespace wn::editor
{
    const std::vector<Preset>& uiPresets()
    {
        static const std::vector<Preset> list = {
            { "ui.button", "Przycisk", "klikalny, on_click" },
            { "ui.label", "Etykieta", "napis na ekranie" },
            { "ui.panel", "Panel", "tło i rodzic innych" },
            { "ui.image", "Obrazek", "grafika na ekranie" },
            { "ui.slider", "Suwak", "wartość od-do" },
            { "ui.checkbox", "Pole wyboru", "tak / nie" },
            { "ui.progress", "Pasek postępu", "np. zdrowie" },
            { "ui.input", "Pole tekstowe", "wpisywanie, on_submit" },
            { "ui.toggle", "Przełącznik", "włącz / wyłącz" },
            { "ui.dropdown", "Lista rozwijana", "wybór z listy" },
            { "ui.list", "Lista", "widoczne pozycje" },
        };
        return list;
    }

    const std::vector<Preset>& kitPresets()
    {
        static const std::vector<Preset> list = {
            { "kit.mainmenu", "Menu główne", "tytuł, Graj i Wyjdź" },
            { "kit.pause", "Menu pauzy", "przycisk i Esc" },
            { "kit.settings", "Ustawienia", "głośność, pełny ekran" },
            { "kit.hud", "HUD", "punkty, zdrowie, czas" },
        };
        return list;
    }

    namespace
    {
        Json element(Document& doc, const std::string& name, const std::string& type, const std::string& anchor, double x,
            double y, double w, double h, const std::string& text = "", const std::string& parent = "")
        {
            Json e = Json::object();
            e.set("name", doc.uniqueName(name)).set("x", x).set("y", y).set("w", w).set("h", h);
            if (!text.empty())
            {
                setNested(e, "text", "value", text);
                setNested(e, "text", "size", 1);
            }
            setNested(e, "ui", "type", type);
            setNested(e, "ui", "anchor", anchor);
            if (!parent.empty()) setNested(e, "ui", "parent", parent);
            return e;
        }

        const char* kPlayScript =
            "// Przycisk \"Graj\". props.scena to nazwa sceny z grą; pusta: menu znika i gra rusza w tej scenie\n"
            "func start() {\n"
            "  if (self.props.scena or \"\") == \"\" {\n"
            "    paused(true)\n"
            "    ui_focus(self)\n"
            "  }\n"
            "}\n\n"
            "func on_click() {\n"
            "  sfx(\"click\")\n"
            "  var scena = self.props.scena or \"\"\n"
            "  if scena != \"\" {\n"
            "    load_scene(scena)\n"
            "  } else {\n"
            "    var menu = find(self.props.panel)\n"
            "    if menu != nil { menu.visible = false }\n"
            "    paused(false)\n"
            "  }\n"
            "}\n";

        const char* kQuitScript =
            "// Zamyka grę\n"
            "func on_click() {\n"
            "  quit()\n"
            "}\n";

        const char* kPauseScript =
            "// Przycisk pauzy: klik albo Esc pokazuje i chowa menu pauzy\n"
            "func toggle() {\n"
            "  var menu = find(self.props.panel)\n"
            "  if menu == nil { return }\n"
            "  var open = not menu.visible\n"
            "  menu.visible = open\n"
            "  paused(open)\n"
            "  if open { ui_focus(self.props.wznow) } else { ui_focus(nil) }\n"
            "}\n\n"
            "func on_click() {\n"
            "  sfx(\"click\")\n"
            "  toggle()\n"
            "}\n\n"
            "func update(dt) {\n"
            "  if pressed(\"escape\") { toggle() }\n"
            "}\n";

        const char* kResumeScript =
            "// Wraca do gry\n"
            "func on_click() {\n"
            "  var menu = find(self.props.panel)\n"
            "  if menu != nil { menu.visible = false }\n"
            "  paused(false)\n"
            "  ui_focus(nil)\n"
            "}\n";

        const char* kRestartScript =
            "// Zaczyna scenę od nowa\n"
            "func on_click() {\n"
            "  restart()\n"
            "}\n";

        const char* kCloseScript =
            "// Chowa panel z props.panel\n"
            "func on_click() {\n"
            "  sfx(\"click\")\n"
            "  var menu = find(self.props.panel)\n"
            "  if menu != nil { menu.visible = false }\n"
            "}\n";

        const char* kOpenScript =
            "// Pokazuje panel z props.panel\n"
            "func on_click() {\n"
            "  sfx(\"click\")\n"
            "  var menu = find(self.props.panel)\n"
            "  if menu != nil { menu.visible = true }\n"
            "}\n";

        const char* kVolumeScript =
            "// Głośność gry, zapamiętywana między uruchomieniami\n"
            "func start() {\n"
            "  var v = load(\"glosnosc\", 1)\n"
            "  volume(v)\n"
            "  self.value = v\n"
            "}\n\n"
            "func on_change(value) {\n"
            "  volume(value)\n"
            "  save(\"glosnosc\", value)\n"
            "}\n";

        const char* kFullscreenScript =
            "// Pełny ekran\n"
            "func start() {\n"
            "  self.checked = is_fullscreen()\n"
            "}\n\n"
            "func on_change(value) {\n"
            "  set_fullscreen(value)\n"
            "}\n";

        const char* kScoreScript =
            "// Punkty: zmieniaj game.punkty (albo game.coins) w innych skryptach\n"
            "func update(dt) {\n"
            "  self.text = \"Punkty: \" + (game.punkty or game.coins or 0)\n"
            "}\n";

        const char* kHealthScript =
            "// Pasek zdrowia: ustawiaj game.zdrowie od 0 do 100\n"
            "func update(dt) {\n"
            "  self.value = game.zdrowie or 100\n"
            "}\n";

        const char* kClockScript =
            "// Czas od początku sceny\n"
            "func update(dt) {\n"
            "  var t = floor(time())\n"
            "  var s = t % 60\n"
            "  var zero = \"\"\n"
            "  if s < 10 { zero = \"0\" }\n"
            "  self.text = str(floor(t / 60)) + \":\" + zero + str(s)\n"
            "}\n";
    }

    Json makeUiElement(Document& doc, const std::string& type, const std::string& parent)
    {
        struct Default { const char* type; const char* name; double w, h; const char* text; };
        static const Default defaults[] = {
            { "button", "Przycisk", 160, 44, "Przycisk" },
            { "label", "Etykieta", 160, 28, "Etykieta" },
            { "panel", "Panel", 280, 200, "" },
            { "image", "Obrazek", 96, 96, "" },
            { "slider", "Suwak", 200, 24, "" },
            { "checkbox", "Pole wyboru", 180, 28, "Opcja" },
            { "progress", "Pasek", 200, 18, "" },
            { "input", "Pole tekstowe", 220, 36, "" },
            { "toggle", "Przełącznik", 180, 28, "Włączone" },
            { "dropdown", "Lista rozwijana", 200, 36, "" },
            { "list", "Lista", 200, 120, "" },
        };
        const Default* d = &defaults[0];
        for (const Default& item : defaults)
            if (type == item.type) d = &item;
        Json e = element(doc, d->name, d->type, "center", 0, 0, d->w, d->h, d->text, parent);
        if (type == "slider" || type == "progress")
        {
            setNested(e, "ui", "min", 0);
            setNested(e, "ui", "max", 1);
            setNested(e, "ui", "value", type == "slider" ? 0.5 : 0.6);
        }
        if (type == "input") setNested(e, "ui", "placeholder", "Wpisz tekst...");
        if (type == "dropdown" || type == "list")
        {
            setNested(e, "ui", "items", Json(Json::Array{ Json("Pierwsza"), Json("Druga"), Json("Trzecia") }));
            setNested(e, "ui", "selected", 0);
        }
        return e;
    }

    std::string newUiScriptText(const std::string& type)
    {
        std::string head = "// Skrypt elementu interfejsu: self to ten element\nfunc start() {\n}\n\n";
        if (type == "slider" || type == "checkbox" || type == "toggle" || type == "dropdown" || type == "list")
            return head + "func on_change(value) {\n  print(self.name, value)\n}\n";
        if (type == "input")
            return head + "func on_submit(text) {\n  print(self.name, text)\n}\n\nfunc on_change(value) {\n}\n";
        return head + "func on_click() {\n  print(\"Kliknięto: \" + self.name)\n}\n";
    }

    std::vector<Json> makeKit(Document& doc, const std::string& id)
    {
        std::vector<Json> out;
        const double vw = doc.viewWidth(), vh = doc.viewHeight();
        // Nazwy muszą być wolne także wśród elementów tworzonego zestawu (są różne z założenia)
        auto script = [&](Json& e, const char* path, const char* text) {
            doc.createScript(path, text); // istniejącego skryptu nie nadpisujemy
            e.set("script", path);
        };
        auto layer = [](Json& e, int value) { e.set("layer", value); };
        auto size = [](Json& e, double value) { setNested(e, "text", "size", value); };

        if (id == "kit.mainmenu")
        {
            Json panel = element(doc, "MenuGlowne", "panel", "center", 0, 0, vw, vh);
            layer(panel, 50);
            setNested(panel, "ui", "radius", 0);
            setNested(panel, "ui", "background", "#111a2e");
            const std::string menu = panel["name"].asString();
            out.push_back(panel);
            Json title = element(doc, "MenuTytul", "label", "top", 0, std::round(vh * 0.2), std::max(100.0, vw - 40), 56, doc.name(), menu);
            size(title, 2.5);
            layer(title, 51);
            out.push_back(title);
            Json play = element(doc, "PrzyciskGraj", "button", "center", 0, 10, 220, 44, "Graj", menu);
            size(play, 1.25);
            layer(play, 51);
            setNested(play, "props", "panel", menu);
            setNested(play, "props", "scena", "");
            script(play, "scripts/menu_graj.wl", kPlayScript);
            out.push_back(play);
            Json quit = element(doc, "PrzyciskWyjdz", "button", "center", 0, 66, 220, 44, "Wyjdź", menu);
            layer(quit, 51);
            script(quit, "scripts/menu_wyjdz.wl", kQuitScript);
            out.push_back(quit);
        }
        else if (id == "kit.pause")
        {
            Json panel = element(doc, "Pauza", "panel", "center", 0, 0, 260, 236);
            panel.set("visible", false);
            layer(panel, 60);
            const std::string menu = panel["name"].asString();
            Json resume = element(doc, "PrzyciskWznow", "button", "center", 0, -28, 200, 40, "Wznów", menu);
            setNested(resume, "props", "panel", menu);
            script(resume, "scripts/pauza_wznow.wl", kResumeScript);
            Json open = element(doc, "PrzyciskPauzy", "button", "top-right", -30, 24, 40, 32, "II");
            layer(open, 40);
            setNested(open, "props", "panel", menu);
            setNested(open, "props", "wznow", resume["name"].asString());
            script(open, "scripts/pauza.wl", kPauseScript);
            Json title = element(doc, "PauzaTytul", "label", "top", 0, 34, 220, 34, "Pauza", menu);
            size(title, 1.75);
            Json again = element(doc, "PrzyciskOdNowa", "button", "center", 0, 22, 200, 40, "Od nowa", menu);
            script(again, "scripts/pauza_od_nowa.wl", kRestartScript);
            Json quit = element(doc, "PrzyciskKoniec", "button", "center", 0, 72, 200, 40, "Wyjdź z gry", menu);
            script(quit, "scripts/menu_wyjdz.wl", kQuitScript);
            out.push_back(panel);
            for (Json* e : { &title, &resume, &again, &quit })
            {
                layer(*e, 61);
                out.push_back(*e);
            }
            out.push_back(open);
        }
        else if (id == "kit.settings")
        {
            Json panel = element(doc, "Ustawienia", "panel", "center", 0, 0, 340, 240);
            layer(panel, 70);
            const std::string menu = panel["name"].asString();
            out.push_back(panel);
            Json title = element(doc, "UstawieniaTytul", "label", "top", 0, 30, 300, 32, "Ustawienia", menu);
            size(title, 1.5);
            Json label = element(doc, "NapisGlosnosc", "label", "center", -94, -34, 110, 24, "Głośność", menu);
            Json volume = element(doc, "SuwakGlosnosci", "slider", "center", 52, -34, 170, 24, "", menu);
            setNested(volume, "ui", "min", 0);
            setNested(volume, "ui", "max", 1);
            setNested(volume, "ui", "value", 1);
            script(volume, "scripts/ustawienia_glosnosc.wl", kVolumeScript);
            Json full = element(doc, "PelnyEkran", "toggle", "center", 0, 14, 220, 28, "Pełny ekran", menu);
            script(full, "scripts/ustawienia_ekran.wl", kFullscreenScript);
            Json close = element(doc, "ZamknijUstawienia", "button", "bottom", 0, -38, 160, 40, "Zamknij", menu);
            setNested(close, "props", "panel", menu);
            script(close, "scripts/zamknij_panel.wl", kCloseScript);
            for (Json* e : { &title, &label, &volume, &full, &close })
            {
                layer(*e, 71);
                out.push_back(*e);
            }
        }
        else if (id == "kit.hud")
        {
            Json score = element(doc, "Punkty", "label", "top-left", 92, 22, 160, 28, "Punkty: 0");
            setNested(score, "ui", "align", "left");
            script(score, "scripts/hud_punkty.wl", kScoreScript);
            Json health = element(doc, "PasekZdrowia", "progress", "top-left", 92, 48, 160, 14);
            setNested(health, "ui", "min", 0);
            setNested(health, "ui", "max", 100);
            setNested(health, "ui", "value", 100);
            script(health, "scripts/hud_zdrowie.wl", kHealthScript);
            Json clock = element(doc, "Czas", "label", "top", 0, 22, 100, 28, "0:00");
            size(clock, 1.25);
            script(clock, "scripts/hud_czas.wl", kClockScript);
            for (Json* e : { &score, &health, &clock })
            {
                layer(*e, 30);
                out.push_back(*e);
            }
        }
        return out;
    }

    int linkSettingsMenu(Document& doc)
    {
        // Znajdujemy po skryptach: przycisk "Graj" wskazuje menu, suwak głośności leży w panelu ustawień
        std::string menu, settings;
        for (int i = 0; i < doc.entityCount(); i++)
        {
            const Json& e = doc.entityAt(i);
            if (e["script"].asString() == "scripts/menu_graj.wl") menu = e["props"]["panel"].asString();
            if (e["script"].asString() == "scripts/ustawienia_glosnosc.wl") settings = e["ui"]["parent"].asString();
        }
        if (menu.empty() || settings.empty()) return -1;
        for (int i = 0; i < doc.entityCount(); i++)
        {
            const Json& e = doc.entityAt(i);
            if (e["script"].asString() == "scripts/otworz_panel.wl" && e["ui"]["parent"].asString() == menu &&
                e["props"]["panel"].asString() == settings)
                return -1; // już połączone
        }
        int quit = -1, panel = -1;
        for (int i = 0; i < doc.entityCount(); i++)
        {
            const Json& e = doc.entityAt(i);
            if (e["name"].asString() == settings) panel = i;
            if (e["ui"]["parent"].asString() == menu && e["script"].asString() == "scripts/menu_wyjdz.wl") quit = i;
        }
        if (panel < 0) return -1;
        doc.entity(panel)->set("visible", false);
        // "Wyjdź" przesuwa się niżej i robi miejsce
        if (quit >= 0) doc.entity(quit)->set("y", doc.entityAt(quit)["y"].asNumber() + 56);
        Json open = element(doc, "PrzyciskUstawienia", "button", "center", 0, 66, 220, 44, "Ustawienia", menu);
        open.set("layer", 51);
        setNested(open, "props", "panel", settings);
        doc.createScript("scripts/otworz_panel.wl", kOpenScript);
        open.set("script", "scripts/otworz_panel.wl");
        return doc.addEntity(std::move(open));
    }
}
