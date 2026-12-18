// Inspektor: wszystkie pola z docs/FORMAT.md. Zapisujemy tylko to, co użytkownik zmienił.
#include "app.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    constexpr float kRow = 30, kField = 24;

    std::string escapeLines(const std::string& s)
    {
        std::string out;
        for (char c : s)
        {
            if (c == '\n') out += "\\n";
            else out += c;
        }
        return out;
    }

    std::string unescapeLines(const std::string& s)
    {
        std::string out;
        for (size_t i = 0; i < s.size(); i++)
        {
            if (s[i] == '\\' && i + 1 < s.size() && s[i + 1] == 'n')
            {
                out += '\n';
                i++;
            }
            else out += s[i];
        }
        return out;
    }

    // Wartość z "props" wpisana przez użytkownika
    Json parseValue(const std::string& text, const Json& previous)
    {
        if (previous.isString()) return Json(text);
        const std::string t = trim(text);
        Json j;
        std::string error;
        if (!t.empty() && Json::parse(t, j, error)) return j;
        // przecinek dziesiętny
        std::string dotted = t;
        std::replace(dotted.begin(), dotted.end(), ',', '.');
        if (!dotted.empty() && Json::parse(dotted, j, error) && j.isNumber()) return j;
        return Json(text);
    }

    // Układ wierszy inspektora
    struct Rows
    {
        ui::Context& ui;
        std::string prefix;
        float x, y, w;
        float label = 96;

        std::string id(const std::string& name) const { return prefix + name; }
        Rect field() const { return { x + label, y, w - label, kField }; }

        // Rysuje etykietę i zwraca miejsce na pole
        Rect row(const std::string& text)
        {
            ui.label(x, y + 4, fitText(text, label - 4), ui.theme.textDim);
            const Rect r = field();
            y += kRow;
            return r;
        }
    };
}

void EditorApp::Impl::drawInspector(Rect r)
{
    Canvas& c = *canvas;
    ui.panel(r, "Właściwości");
    const Rect body{ r.x + 1, r.y + 25, r.w - 2, r.h - 26 };
    const bool entityMode = selected >= 0 && selected < doc->entityCount();
    // Identyfikator pól obejmuje obiekt, żeby wpisywany tekst nie przeskoczył na inny
    const std::string prefix = "insp." + std::to_string(generation) + "." + doc->directory() + "/" + doc->scenePath() + "." +
        (entityMode ? "obj" + std::to_string(selected) : std::string("scene")) + ".";
    const float offset = ui.beginScroll("insp", body, inspectorHeight);
    Rows rows{ ui, prefix, r.x + 10, body.y + 8 - offset, r.w - 28 };
    rows.label = r.w < 290 ? 96.0f : 108.0f;
    const float startY = rows.y;

    auto rec = [&](const std::string& name, Rect field) {
        if (field.y >= body.y && field.y + field.h <= body.y + body.h) hooks::record("insp." + name, field);
        return field;
    };
    auto section = [&](const std::string& title, bool* enabled, const std::string& key) {
        rows.y += 6;
        const Rect bar{ r.x + 4, rows.y, r.w - 16, 24 };
        c.fillRoundRect(bar, 4, ui.theme.panelHeader);
        bool changed = false;
        if (enabled)
        {
            const Rect box{ bar.x + 6, bar.y + 2, bar.w - 12, 20 };
            changed = ui.checkbox(rows.id(key + ".on"), rec(key, box), title, *enabled);
        }
        else ui::drawText(c, bar.x + 8, bar.y + 4, fitText(title, bar.w - 12), ui.theme.accent);
        rows.y += 30;
        return changed;
    };
    auto note = [&](const std::string& text, Color color) {
        for (auto& line : wrapText(text, rows.w, ui::SmallSize))
        {
            ui::drawText(c, rows.x, rows.y, line, color, ui::SmallSize);
            rows.y += 17;
        }
        rows.y += 4;
    };

    if (playing()) note("Gra działa. Zmiany zobaczysz po restarcie (F6).", ui.theme.success);
    if (selection().size() > 1)
        note("Zaznaczono " + std::to_string(selection().size()) + " obiektów. Przeciąganie, strzałki, Delete, Ctrl+D i wyrównanie działają na wszystkich; pola poniżej dotyczą obiektu głównego.", ui.theme.accent);

    const std::vector<std::string> scripts = doc->scriptPaths();

    if (entityMode)
    {
        JsonDoc& scene = doc->scene();
        Json* e = doc->entity(selected);
        if (!e || !e->isObject())
        {
            ui.endScroll();
            return;
        }

        // Pole liczbowe: group pusty = pole obiektu
        auto number = [&](const std::string& group, const std::string& key, Rect field, double def, double step,
                          double low = -1e9, double high = 1e9) {
            const Json& source = group.empty() ? *e : (*e)[group];
            double value = source[key].asNumber(def);
            const std::string name = group.empty() ? key : group + "." + key;
            if (ui.numberField(rows.id(name), rec(name, field), value, step))
            {
                value = std::clamp(value, low, high);
                if (group.empty()) e->set(key, value);
                else setNested(*e, group, key, value);
                scene.touch();
            }
        };
        auto pair = [&](const std::string& label, const char* a, const char* b, const char* la, const char* lb, double def, double low) {
            const Rect f = rows.row(label);
            const float half = std::floor((f.w - 6) / 2);
            ui::drawText(c, f.x, f.y + 4, la, ui.theme.textDim);
            number("", a, { f.x + 15, f.y, half - 15, f.h }, def, 1, low);
            ui::drawText(c, f.x + half + 8, f.y + 4, lb, ui.theme.textDim);
            number("", b, { f.x + half + 22, f.y, f.w - half - 22, f.h }, def, 1, low);
        };
        auto check = [&](const std::string& group, const std::string& key, const std::string& label, bool def) {
            const Json& source = group.empty() ? *e : (*e)[group];
            bool value = source[key].asBool(def);
            const std::string name = group.empty() ? key : group + "." + key;
            const Rect f = rows.row("");
            if (ui.checkbox(rows.id(name), rec(name, { f.x, f.y + 2, f.w, 20 }), label, value))
            {
                if (group.empty()) e->set(key, value);
                else setNested(*e, group, key, value);
                scene.touch();
            }
        };
        auto color = [&](const std::string& group, const std::string& label) {
            std::string value = (*e)[group]["color"].asString("#ffffff");
            if (ui.colorField(rows.id(group + ".color"), rec(group + ".color", rows.row(label)), value))
            {
                setNested(*e, group, "color", value);
                scene.touch();
            }
        };

        std::string name = (*e)["name"].asString();
        if (ui.textField(rows.id("name"), rec("name", rows.row("Nazwa")), name) && !trim(name).empty())
        {
            renameEntity(selected, trim(name));
        }
        std::string tags;
        for (const Json& t : (*e)["tags"].items())
            if (t.isString()) tags += (tags.empty() ? "" : ", ") + t.asString();
        const Rect tagRect = rec("tags", rows.row("Znaczniki"));
        if (ui.textField(rows.id("tags"), tagRect, tags))
        {
            Json list = Json::array();
            size_t start = 0;
            while (start <= tags.size())
            {
                size_t end = tags.find(',', start);
                if (end == std::string::npos) end = tags.size();
                const std::string t = trim(tags.substr(start, end - start));
                if (!t.empty()) list.push(t);
                start = end + 1;
            }
            e->set("tags", std::move(list));
            scene.touch();
        }
        ui.tooltip(tagRect, "Po przecinku, np. player, enemy");
        const bool element = isUi(*e);
        pair(element ? "Od kotwicy" : "Pozycja", "x", "y", "X", "Y", 0, -1e9);
        pair("Rozmiar", "w", "h", "W", "H", 32, 0);
        if (!element) number("", "rotation", rows.row("Obrót"), 0, 1);
        number("", "layer", rows.row("Warstwa"), 0, 0.1, -100000, 100000);
        if (double layer = (*e)["layer"].asNumber(0); layer != std::floor(layer))
        {
            e->set("layer", std::round(layer));
            scene.touch();
        }
        check("", "visible", "Widoczny", true);

        // ---------------- interfejs gry
        bool hasUi = element;
        if (section("Element interfejsu (ui)", &hasUi, "ui"))
        {
            if (hasUi)
            {
                setNested(*e, "ui", "type", "button");
                setNested(*e, "ui", "anchor", "center");
                e->set("x", 0);
                e->set("y", 0);
                e->erase("body");
                e->erase("rotation");
            }
            else
            {
                const Json& camera = scene.data["camera"];
                const bool set = camera.isArray() && camera.size() == 2;
                e->erase("ui");
                e->set("x", set ? camera.at(0).asNumber() : doc->viewWidth() / 2.0);
                e->set("y", set ? camera.at(1).asNumber() : doc->viewHeight() / 2.0);
            }
            scene.touch();
        }
        if (isUi(*e)) drawUiFields(*e, rows.id(""), rows.x, rows.y, rows.w, rows.label, body);

        // ---------------- wygląd
        bool hasSprite = (*e)["sprite"].isObject();
        if ((!isUi(*e) || hasSprite) && section("Wygląd (sprite)", &hasSprite, "sprite"))
        {
            if (hasSprite)
            {
                setNested(*e, "sprite", "shape", "rect");
                setNested(*e, "sprite", "color", "#38bdf8");
            }
            else e->erase("sprite");
            scene.touch();
        }
        if ((*e)["sprite"].isObject())
        {
            int shape = (*e)["sprite"]["shape"].asString("rect") == "circle" ? 1 : 0;
            if (ui.dropdown(rows.id("sprite.shape"), rec("sprite.shape", rows.row("Kształt")), shape, { "Prostokąt", "Koło" }))
            {
                setNested(*e, "sprite", "shape", shape == 1 ? "circle" : "rect");
                scene.touch();
            }
            color("sprite", "Kolor");
            check("", "flipX", "Lustro (flipX)", false);
            const std::string current = (*e)["sprite"]["image"].asString();
            std::vector<std::string> images_ = doc->imagePaths();
            if (!current.empty() && std::find(images_.begin(), images_.end(), current) == images_.end()) images_.push_back(current);
            std::vector<std::string> items{ "(brak)" };
            int index = 0;
            for (size_t i = 0; i < images_.size(); i++)
            {
                items.push_back(images_[i]);
                if (images_[i] == current) index = int(i) + 1;
            }
            if (ui.dropdown(rows.id("sprite.image"), rec("sprite.image", rows.row("Obraz")), index, items))
            {
                setNested(*e, "sprite", "image", index == 0 ? std::string() : items[size_t(index)]);
                scene.touch();
            }
            if (!(*e)["sprite"]["image"].asString().empty())
            {
                number("sprite", "frameWidth", rows.row("Szer. klatki"), 0, 1, 0, 8192);
                number("sprite", "frameHeight", rows.row("Wys. klatki"), 0, 1, 0, 8192);
                number("sprite", "frame", rows.row("Klatka"), 0, 0.1, 0, 100000);
            }
        }

        // ---------------- napis
        bool hasText = (*e)["text"].isObject();
        if (section(isUi(*e) ? "Napis i czcionka" : "Napis (text)", &hasText, "text"))
        {
            if (hasText)
            {
                setNested(*e, "text", "value", "Napis");
                if (!isUi(*e)) setNested(*e, "text", "color", "#ffffff");
                setNested(*e, "text", "size", 1);
            }
            else e->erase("text");
            scene.touch();
        }
        if ((*e)["text"].isObject())
        {
            std::string value = escapeLines((*e)["text"]["value"].asString());
            const Rect field = rec("text.value", rows.row("Treść"));
            if (ui.textField(rows.id("text.value"), field, value))
            {
                setNested(*e, "text", "value", unescapeLines(value));
                scene.touch();
            }
            ui.tooltip(field, "\\n zaczyna nową linię");
            if (isUi(*e))
            {
                const Rect f = rows.row("Kolor");
                optionalColor(*e, "text", "color", rows.id("text.color"), "text.color", f, body, "#ffffff");
            }
            else color("text", "Kolor");
            {
                const Rect f = rec("text.font", rows.row("Czcionka"));
                const std::string current = (*e)["text"]["font"].asString();
                const int index = selected;
                if (fontButton(ui, rows.id("text.font"), f, current, "domyślna gry"))
                    openFontPicker(current, "Domyślna gry", [this, index](const std::string& id) {
                        if (Json* target = doc ? doc->entity(index) : nullptr)
                        {
                            if (id.empty())
                            {
                                if (Json* text = target->find("text")) text->erase("font");
                            }
                            else setNested(*target, "text", "font", id);
                            doc->scene().touch();
                        }
                    });
                hooks::record("insp.text.font", f);
            }
            number("text", "size", rows.row("Rozmiar"), 1, 0.05, 0.25, 32);
            const double px = 16 * std::clamp((*e)["text"]["size"].asNumber(1), 0.25, 32.0);
            note("1 = 16 px; teraz " + formatNumber(std::round(px * 10) / 10) + " px", ui.theme.textDim);
        }

        // ---------------- fizyka
        bool hasBody = (*e)["body"].isObject();
        if ((!isUi(*e) || hasBody) && section("Fizyka (body)", &hasBody, "body"))
        {
            if (hasBody) setNested(*e, "body", "type", "dynamic");
            else e->erase("body");
            scene.touch();
        }
        if ((*e)["body"].isObject())
        {
            const std::vector<std::string> types{ "dynamic", "static", "kinematic" };
            std::vector<std::string> items{ "Dynamiczne", "Nieruchome", "Kinematyczne" };
            const std::string type = (*e)["body"]["type"].asString("dynamic");
            int index = -1;
            for (size_t i = 0; i < types.size(); i++)
                if (types[i] == type) index = int(i);
            if (index < 0)
            {
                items.push_back(type);
                index = 3;
            }
            const Rect field = rec("body.type", rows.row("Rodzaj"));
            if (ui.dropdown(rows.id("body.type"), field, index, items) && index >= 0 && index < 3)
            {
                setNested(*e, "body", "type", types[size_t(index)]);
                scene.touch();
            }
            ui.tooltip(field, "dynamiczne spada i zderza się, kinematyczne porusza się samo");
            check("body", "gravity", "Grawitacja", true);
            check("body", "solid", "Twardy (solid)", true);
            number("body", "bounce", rows.row("Odbicie"), 0, 0.01, 0, 2);
            if (type == "static")
            {
                // Pochylnia z obiektu: powierzchnia od lewej do prawej krawędzi prostokąta
                static const std::vector<std::string> names{ "ramp-right", "ramp-left", "ramp-right-low", "ramp-right-high", "ramp-left-high", "ramp-left-low" };
                std::vector<std::string> shapes{ "Brak (prostokąt)", "45° w górę w prawo", "45° w górę w lewo", "łagodna w prawo, dolna połowa",
                    "łagodna w prawo, górna połowa", "łagodna w lewo, górna połowa", "łagodna w lewo, dolna połowa" };
                int shape = 0;
                const Json& cur = (*e)["body"]["slope"];
                if (cur.isString())
                    for (size_t i = 0; i < names.size(); i++)
                        if (names[i] == cur.asString()) shape = int(i) + 1;
                if (cur.isArray())
                {
                    shapes.push_back("własna [" + formatNumber(cur.at(0).asNumber()) + ", " + formatNumber(cur.at(1).asNumber()) + "]");
                    shape = 7;
                }
                const Rect slopeField = rec("body.slope", rows.row("Pochylnia"));
                if (ui.dropdown(rows.id("body.slope"), slopeField, shape, shapes) && shape < 7)
                {
                    if (shape == 0) (*e)["body"].isObject() ? (void)e->find("body")->erase("slope") : (void)0;
                    else setNested(*e, "body", "slope", names[size_t(shape - 1)]);
                    scene.touch();
                }
                ui.tooltip(slopeField, "Powierzchnia biegnie skosem przez prostokąt obiektu; ciała z fizyką wchodzą po niej płynnie");
            }
            if (type == "dynamic") number("body", "step", rows.row("Schody (px)"), 0, 1, 0, 64);
            // Prędkość początkowa
            const Rect velocity = rows.row("Prędkość");
            const float half = std::floor((velocity.w - 6) / 2);
            ui::drawText(c, velocity.x, velocity.y + 4, "X", ui.theme.textDim);
            number("", "vx", { velocity.x + 15, velocity.y, half - 15, velocity.h }, 0, 1);
            ui::drawText(c, velocity.x + half + 8, velocity.y + 4, "Y", ui.theme.textDim);
            number("", "vy", { velocity.x + half + 22, velocity.y, velocity.w - half - 22, velocity.h }, 0, 1);
        }

        // ---------------- skrypt
        section("Skrypt", nullptr, "script");
        const std::string script = (*e)["script"].asString();
        std::vector<std::string> items{ "(brak)" };
        int index = 0;
        for (auto& s : scripts)
        {
            items.push_back(s);
            if (s == script) index = int(items.size()) - 1;
        }
        if (!script.empty() && index == 0)
        {
            items.push_back(script + " (brak pliku)");
            index = int(items.size()) - 1;
        }
        if (ui.dropdown(rows.id("script"), rec("script", { rows.x, rows.y, rows.w, kField }), index, items) && index < int(scripts.size()) + 1)
        {
            if (index == 0) e->erase("script");
            else e->set("script", items[size_t(index)]);
            scene.touch();
        }
        rows.y += kRow;
        if (isUi(*e) && (*e)["script"].asString().empty())
        {
            const std::string type = (*e)["ui"]["type"].asString("button");
            const std::string callback = type == "input" ? "on_submit"
                : type == "slider" || type == "checkbox" || type == "toggle" || type == "dropdown" || type == "list" ? "on_change"
                : "on_click";
            if (iconButton(ui, rows.id("script.stub"), rec("script.stub", { rows.x, rows.y, rows.w, 28 }), Icon::Script,
                    "Utwórz skrypt (" + callback + ")", "Nowy skrypt z gotową funkcją " + callback + " dla tego elementu"))
            {
                std::string base = sanitizeFileName((*e)["name"].asString("element"));
                std::replace(base.begin(), base.end(), ' ', '_');
                if (base.empty()) base = "element";
                // Wolna nazwa: istniejących skryptów nie przejmujemy po cichu
                std::string name2 = base;
                for (int n = 2; doc->script("scripts/" + name2 + ".wl"); n++) name2 = base + "_" + std::to_string(n);
                const int index = selected;
                later.push_back({ 1, [this, name2, index] {
                    if (selected == index) createScriptFile(name2, true, false);
                } });
            }
            rows.y += 34;
        }
        {
            const float half = std::floor((rows.w - 6) / 2);
            if (iconButton(ui, rows.id("script.new"), rec("script.new", { rows.x, rows.y, half, kField }), Icon::Plus, "Nowy", "Utwórz skrypt i przypisz do obiektu"))
            {
                openModal(Modal::NewScript);
                std::string base = sanitizeFileName((*e)["name"].asString("skrypt"));
                std::replace(base.begin(), base.end(), ' ', '_');
                dialogField = base.empty() ? "skrypt" : base;
                dialogFlag = true;
            }
            const std::string path = (*e)["script"].asString();
            if (iconButton(ui, rows.id("script.edit"), rec("script.edit", { rows.x + half + 6, rows.y, rows.w - half - 6, kField }),
                    Icon::Script, "Edytuj", "Otwórz skrypt", !path.empty() && std::find(scripts.begin(), scripts.end(), path) != scripts.end()))
                later.push_back({ 1, [this, path] { showScript(path); } });
            rows.y += kRow;
        }

        // ---------------- własne dane
        section("Własne dane (props)", nullptr, "props");
        {
            const Json props = (*e)["props"];
            std::string removeKey, renameFrom, renameTo, changeKey;
            Json changed;
            const float keyW = std::floor((rows.w - 30) * 0.45f);
            const float valueW = rows.w - keyW - 34;
            for (const auto& member : props.members())
            {
                std::string key = member.first;
                if (ui.textField(rows.id("prop.key." + member.first), rec("prop.key." + member.first, { rows.x, rows.y, keyW, kField }), key))
                {
                    renameFrom = member.first;
                    renameTo = trim(key);
                }
                std::string value = member.second.isString() ? member.second.asString() : member.second.dump();
                if (ui.textField(rows.id("prop.value." + member.first), rec("prop.value." + member.first, { rows.x + keyW + 4, rows.y, valueW, kField }), value))
                {
                    changeKey = member.first;
                    changed = parseValue(value, member.second);
                }
                if (iconButton(ui, rows.id("prop.remove." + member.first), rec("prop.remove." + member.first, { rows.x + rows.w - 26, rows.y, 26, kField }),
                        Icon::Trash, "", "Usuń tę daną"))
                    removeKey = member.first;
                rows.y += kRow;
            }
            if (props.members().empty()) note("Np. speed = 160. Skrypt czyta je przez self.props.", ui.theme.textDim);
            ui.textField(rows.id("prop.new"), rec("prop.new", { rows.x, rows.y, rows.w - 82, kField }), newPropName);
            if (button(ui, rows.id("prop.add"), rec("prop.add", { rows.x + rows.w - 76, rows.y, 76, kField }), "Dodaj"))
            {
                std::string key = trim(newPropName);
                if (key.empty())
                    for (int n = 1; key.empty() || props.has(key); n++) key = "pole" + std::to_string(n);
                if (!props.has(key))
                {
                    setNested(*e, "props", key, 0);
                    scene.touch();
                    newPropName.clear();
                }
                else status("Taka dana już istnieje", LogKind::Error);
            }
            rows.y += kRow;
            if (!changeKey.empty())
            {
                setNested(*e, "props", changeKey, std::move(changed));
                scene.touch();
            }
            if (!renameFrom.empty() && !renameTo.empty() && renameTo != renameFrom && !(*e)["props"].has(renameTo))
            {
                // Zmiana nazwy bez zmiany kolejności
                Json rebuilt = Json::object();
                for (const auto& member : (*e)["props"].members())
                    rebuilt.set(member.first == renameFrom ? renameTo : member.first, member.second);
                e->set("props", std::move(rebuilt));
                scene.touch();
            }
            if (!removeKey.empty())
            {
                e->find("props")->erase(removeKey);
                scene.touch();
            }
        }

        // Pola, których edytor nie zna
        std::string unknown;
        for (const auto& member : e->members())
        {
            static const char* known[] = { "name", "tags", "x", "y", "w", "h", "rotation", "visible", "layer", "sprite", "text", "body", "script", "props", "vx", "vy", "flipX", "ui" };
            if (std::find_if(std::begin(known), std::end(known), [&](const char* k) { return member.first == k; }) == std::end(known))
                unknown += (unknown.empty() ? "" : ", ") + member.first;
        }
        if (!unknown.empty())
        {
            rows.y += 6;
            note("Dodatkowe pola (zachowane): " + unknown, ui.theme.textDim);
        }
    }
    else
    {
        JsonDoc& scene = doc->scene();
        JsonDoc& project = doc->project();
        section("Scena", nullptr, "scene");
        ui::drawText(c, rows.x, rows.y, fitPath(doc->scenePath(), rows.w), ui.theme.textDim);
        rows.y += 24;
        if (!scene.editable()) note(scene.loadError, ui.theme.error);
        else
        {
            std::string background = scene.data["background"].asString("#000000");
            if (ui.colorField(rows.id("background"), rec("background", rows.row("Tło")), background))
            {
                scene.data.set("background", background);
                scene.touch();
            }
            auto vector = [&](const std::string& key, const std::string& label, double dx, double dy, double step) {
                const Json& v = scene.data[key];
                double a = v.size() == 2 ? v.at(0).asNumber(dx) : dx;
                double b = v.size() == 2 ? v.at(1).asNumber(dy) : dy;
                const Rect f = rows.row(label);
                const float half = std::floor((f.w - 6) / 2);
                bool changed = false;
                ui::drawText(c, f.x, f.y + 4, "X", ui.theme.textDim);
                changed |= ui.numberField(rows.id(key + ".x"), rec(key + ".x", { f.x + 15, f.y, half - 15, f.h }), a, step);
                ui::drawText(c, f.x + half + 8, f.y + 4, "Y", ui.theme.textDim);
                changed |= ui.numberField(rows.id(key + ".y"), rec(key + ".y", { f.x + half + 22, f.y, f.w - half - 22, f.h }), b, step);
                if (changed)
                {
                    scene.data.set(key, Json(Json::Array{ Json(a), Json(b) }));
                    scene.touch();
                }
            };
            vector("gravity", "Grawitacja", 0, 900, 5);
            vector("camera", "Kamera", doc->viewWidth() / 2, doc->viewHeight() / 2, 1);
            if (button(ui, rows.id("camera.here"), rec("camera.here", { rows.x, rows.y, rows.w, kField }), "Kamera na środek widoku",
                    view().initialized))
            {
                scene.data.set("camera", Json(Json::Array{ Json(std::round(double(view().center.x))), Json(std::round(double(view().center.y))) }));
                scene.touch();
            }
            rows.y += kRow;
            {
                std::vector<std::string> themes{ "(dark)" };
                int theme = 0;
                const std::string current = scene.data["uiTheme"].asString();
                for (const std::string& t : uiThemes())
                {
                    themes.push_back(t);
                    if (t == current) theme = int(themes.size()) - 1;
                }
                const Rect f = rec("scene.uiTheme", rows.row("Motyw UI"));
                if (ui.dropdown(rows.id("scene.uiTheme"), f, theme, themes))
                {
                    if (theme == 0) scene.data.erase("uiTheme");
                    else scene.data.set("uiTheme", themes[size_t(theme)]);
                    scene.touch();
                }
                ui.tooltip(f, "Wygląd przycisków i paneli w tej scenie");
            }

            const std::string script = scene.data["script"].asString();
            std::vector<std::string> items{ "(brak)" };
            int index = 0;
            for (auto& s : scripts)
            {
                items.push_back(s);
                if (s == script) index = int(items.size()) - 1;
            }
            if (!script.empty() && index == 0)
            {
                items.push_back(script + " (brak pliku)");
                index = int(items.size()) - 1;
            }
            if (ui.dropdown(rows.id("scene.script"), rec("scene.script", rows.row("Skrypt")), index, items) && index < int(scripts.size()) + 1)
            {
                if (index == 0) scene.data.erase("script");
                else scene.data.set("script", items[size_t(index)]);
                scene.touch();
            }
            const float half = std::floor((rows.w - 6) / 2);
            if (iconButton(ui, rows.id("scene.script.new"), rec("scene.script.new", { rows.x, rows.y, half, kField }), Icon::Plus, "Nowy", "Nowy skrypt sceny"))
            {
                openModal(Modal::NewScript);
                std::string base = fileName(doc->scenePath());
                if (endsWith(base, ".scene.json")) base.resize(base.size() - 11);
                dialogField = base;
                dialogFlag = true;
            }
            if (iconButton(ui, rows.id("scene.script.edit"), rec("scene.script.edit", { rows.x + half + 6, rows.y, rows.w - half - 6, kField }),
                    Icon::Script, "Edytuj", "", !script.empty() && std::find(scripts.begin(), scripts.end(), script) != scripts.end()))
                later.push_back({ 1, [this, script] { showScript(script); } });
            rows.y += kRow;
            const bool isMain = doc->mainScene() == doc->scenePath();
            if (button(ui, rows.id("scene.main"), rec("scene.main", { rows.x, rows.y, rows.w, kField }),
                    isMain ? "To jest scena startowa" : "Ustaw jako startową", !isMain))
            {
                project.data.set("mainScene", doc->scenePath());
                project.touch();
            }
            rows.y += kRow;
        }

        section("Projekt", nullptr, "project");
        std::string name = project.data["name"].asString();
        if (ui.textField(rows.id("project.name"), rec("project.name", rows.row("Nazwa")), name))
        {
            project.data.set("name", name);
            project.touch();
        }
        auto size = [&](const std::string& key, const std::string& label, int def) {
            double value = project.data[key].asNumber(def);
            if (ui.numberField(rows.id("project." + key), rec("project." + key, rows.row(label)), value, 1))
            {
                project.data.set(key, std::clamp(std::round(value), 64.0, 4096.0));
                project.touch();
            }
        };
        size("width", "Szerokość", 640);
        size("height", "Wysokość", 360);
        std::vector<std::string> scenes = doc->scenePaths();
        int index = -1;
        for (size_t i = 0; i < scenes.size(); i++)
            if (scenes[i] == doc->mainScene()) index = int(i);
        if (index < 0)
        {
            scenes.push_back(doc->mainScene() + " (brak)");
            index = int(scenes.size()) - 1;
        }
        const Rect mainRect = rec("project.mainScene", rows.row("Start"));
        if (ui.dropdown(rows.id("project.mainScene"), mainRect, index, scenes) && !endsWith(scenes[size_t(index)], " (brak)"))
        {
            project.data.set("mainScene", scenes[size_t(index)]);
            project.touch();
        }
        ui.tooltip(mainRect, "Scena, od której zaczyna się gra");
        {
            const std::string current = project.data["font"].asString();
            const Rect f = rec("project.font", rows.row("Czcionka"));
            if (fontButton(ui, rows.id("project.font"), f, current, "pixel (domyślna)") && project.editable())
                openFontPicker(current, "Domyślna (pixel)", [this](const std::string& id) {
                    if (!doc) return;
                    if (id.empty()) doc->project().data.erase("font");
                    else doc->project().data.set("font", id);
                    doc->project().touch();
                });
            hooks::record("insp.project.font", f);

            bool full = project.data["fullscreen"].asBool(false);
            const Rect box = rows.row("Ekran");
            if (ui.checkbox(rows.id("project.fullscreen"), rec("project.fullscreen", { box.x, box.y + 2, box.w, 20 }),
                    "Pełny ekran", full))
            {
                if (full) project.data.set("fullscreen", true);
                else project.data.erase("fullscreen");
                project.touch();
            }

            // Gra wieloosobowa: pokój na serwerze Predatora z autorytatywnym skryptem (docs/engine2d-net.md)
            {
                Json& net = project.data;
                const bool multi = net["net"]["enabled"].asBool(false);
                bool value = multi;
                const Rect netBox = rows.row("Sieć");
                if (ui.checkbox(rows.id("project.net"), rec("project.net", { netBox.x, netBox.y + 2, netBox.w, 20 }), "Wieloosobowa", value)
                    && project.editable())
                {
                    Json cfg = Json::object();
                    cfg.set("enabled", value).set("maxPlayers", net["net"]["maxPlayers"].asInt(8));
                    net.set("net", cfg);
                    project.touch();
                }
                ui.tooltip(netBox, "Gra działa na serwerze Predatora: gracze się widzą, skrypty dostają net_send/net_players, a monety i odznaki przyznaje serwer");
                if (multi)
                {
                    double players = net["net"]["maxPlayers"].asInt(8);
                    const Rect pr = rec("project.maxplayers", rows.row("Graczy"));
                    if (ui.numberField(rows.id("project.maxplayers"), pr, players, 1) && project.editable())
                    {
                        Json cfg = Json::object();
                        cfg.set("enabled", true).set("maxPlayers", int(std::clamp(players, 1.0, 30.0)));
                        net.set("net", cfg);
                        project.touch();
                    }
                }
            }

            std::vector<std::string> icons{ "(domyślna)" };
            int icon = 0;
            const std::string path = project.data["icon"].asString();
            std::vector<std::string> images_ = doc->imagePaths();
            if (!path.empty() && std::find(images_.begin(), images_.end(), path) == images_.end()) images_.push_back(path);
            for (const std::string& p : images_)
            {
                icons.push_back(p);
                if (p == path) icon = int(icons.size()) - 1;
            }
            const Rect iconRect = rec("project.icon", rows.row("Ikona"));
            if (ui.dropdown(rows.id("project.icon"), iconRect, icon, icons))
            {
                if (icon == 0) project.data.erase("icon");
                else project.data.set("icon", icons[size_t(icon)]);
                project.touch();
            }
            ui.tooltip(iconRect, "Obraz PNG z assets/ jako ikona pliku .exe i okna");
            const Color widget = ui.theme.widget, hover = ui.theme.widgetHover;
            ui.theme.widget = { 74, 74, 80 };
            ui.theme.widgetHover = { 90, 90, 97 };
            if (!host && iconButton(ui, "project.export", rec("project.export", { rows.x, rows.y + 4, rows.w, 32 }), Icon::Window,
                    "Eksport Windows", "Zrób z gry samodzielny plik .exe", true, { 255, 255, 255 }))
                later.push_back({ 2, [this] { windowsExportDialog(); } });
            ui.theme.widget = widget;
            ui.theme.widgetHover = hover;
            rows.y += 44;
        }
        rows.y += 8;
        note("Kliknij obiekt na scenie lub na liście, aby go edytować.", ui.theme.textDim);
    }

    inspectorHeight = rows.y - startY + 20;
    ui.endScroll();
}
