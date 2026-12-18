// Format plików projektu i scen.
#include "internal.h"
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <set>

namespace wn::runtime
{
    using script::Value;

    bool Entity::hasTag(const std::string& tag) const
    {
        return std::find(tags.begin(), tags.end(), tag) != tags.end();
    }

    ProjectConfig ProjectConfig::fromJson(const Json& j)
    {
        ProjectConfig c;
        c.name = j["name"].asString(c.name);
        c.width = std::clamp(j["width"].asInt(c.width), 64, 4096);
        c.height = std::clamp(j["height"].asInt(c.height), 64, 4096);
        c.mainScene = j["mainScene"].asString(c.mainScene);
        c.fullscreen = j["fullscreen"].asBool(c.fullscreen);
        c.icon = j["icon"].asString(c.icon);
        c.font = j["font"].asString(c.font);
        if (j["touch"].isObject()) c.touch = j["touch"];
        if (j["net"].isObject()) c.net = j["net"];
        if (j["badges"].isArray()) c.badges = j["badges"];
        return c;
    }

    Json ProjectConfig::toJson() const
    {
        Json j = Json::object();
        j.set("name", name).set("width", width).set("height", height).set("mainScene", mainScene);
        if (!font.empty()) j.set("font", font);
        if (fullscreen) j.set("fullscreen", true);
        if (!icon.empty()) j.set("icon", icon);
        if (touch.isObject()) j.set("touch", touch);
        if (net.isObject()) j.set("net", net);
        if (badges.isArray()) j.set("badges", badges);
        return j;
    }

    bool loadProjectConfig(const std::string& projectDir, ProjectConfig& out, std::string& error)
    {
        const std::string path = joinPath(projectDir, "project.json");
        std::string text;
        if (!readText(path, text))
        {
            error = "Nie można odczytać pliku projektu: " + path;
            return false;
        }
        Json j;
        std::string parseError;
        if (!Json::parse(text, j, parseError))
        {
            error = "project.json:" + parseError;
            return false;
        }
        if (!j.isObject())
        {
            error = "project.json: oczekiwano obiektu JSON";
            return false;
        }
        out = ProjectConfig::fromJson(j);
        if (!isSafeRelativePath(out.mainScene))
        {
            error = "project.json: niedozwolona ścieżka sceny startowej: " + out.mainScene;
            return false;
        }
        return true;
    }

    namespace
    {
        // Odczyt pól z kontrolą typów
        struct Reader
        {
            const Json& j;
            std::string where;
            std::vector<Problem>& problems;

            void fail(const std::string& message, bool isError = true) const
            {
                problems.push_back({ where + message, isError });
            }
            void known(std::initializer_list<const char*> keys, const std::string& group) const
            {
                for (const auto& member : j.members())
                {
                    bool found = false;
                    for (const char* k : keys) found = found || member.first == k;
                    if (!found) fail("nieznane pole '" + group + member.first + "'", false);
                }
            }
            void number(const char* key, double& out) const
            {
                if (!j.has(key)) return;
                const Json& v = j[key];
                if (!v.isNumber() || !std::isfinite(v.asNumber())) fail(std::string("pole '") + key + "' musi być liczbą");
                else out = v.asNumber();
            }
            void integer(const char* key, int& out) const
            {
                double d = out;
                number(key, d);
                out = int(std::clamp(d, -1000000.0, 1000000.0));
            }
            void boolean(const char* key, bool& out) const
            {
                if (!j.has(key)) return;
                if (!j[key].isBool()) fail(std::string("pole '") + key + "' musi mieć wartość true lub false");
                else out = j[key].asBool();
            }
            void string(const char* key, std::string& out) const
            {
                if (!j.has(key)) return;
                if (!j[key].isString()) fail(std::string("pole '") + key + "' musi być napisem");
                else out = j[key].asString();
            }
            void color(const char* key, std::string& text, Color& out) const
            {
                if (!j.has(key)) return;
                std::string s;
                string(key, s);
                Color c;
                if (!j[key].isString()) return;
                if (!parseColor(s, c)) fail("nieznany kolor '" + s + "'");
                else { text = s; out = c; }
            }
            void path(const char* key, std::string& out) const
            {
                std::string s = out;
                string(key, s);
                if (!s.empty() && !isSafeRelativePath(s))
                    fail("niedozwolona ścieżka '" + s + "' (musi być względna i leżeć w projekcie)");
                else out = s;
            }
            bool object(const char* key) const
            {
                if (!j.has(key) || j[key].isNull()) return false;
                if (!j[key].isObject()) { fail(std::string("pole '") + key + "' musi być obiektem"); return false; }
                return true;
            }
        };
    }

    namespace
    {
        bool oneOf(const std::vector<std::string>& list, const std::string& value)
        {
            return std::find(list.begin(), list.end(), value) != list.end();
        }

        std::string joined(const std::vector<std::string>& list)
        {
            std::string out;
            for (const auto& s : list) out += (out.empty() ? "" : ", ") + s;
            return out;
        }

        void choiceField(const Reader& r, const char* key, std::string& out, const std::vector<std::string>& allowed)
        {
            std::string s;
            r.string(key, s);
            if (s.empty()) return;
            if (!oneOf(allowed, s))
                r.fail(std::string("pole 'ui.") + key + "': nieznana wartość '" + s + "' (dostępne: " + joined(allowed) + ")");
            else out = s;
        }

        void optionalColorField(const Reader& r, const char* key, std::string& out)
        {
            std::string s;
            r.string(key, s);
            Color c;
            if (!s.empty() && !parseColor(s, c)) r.fail("nieznany kolor '" + s + "'");
            else out = s;
        }

        void parseUi(const Reader& r, UiData& ui)
        {
            r.known({ "type", "anchor", "theme", "background", "hover", "pressed", "border", "borderWidth", "radius",
                      "enabled", "align", "value", "min", "max", "step", "checked", "placeholder", "image", "items",
                      "selected", "parent" }, "ui.");
            std::string type = "button";
            choiceField(r, "type", type, uiTypeNames());
            ui.type = UiType(std::find(uiTypeNames().begin(), uiTypeNames().end(), type) - uiTypeNames().begin());
            choiceField(r, "anchor", ui.anchor, uiAnchorNames());
            choiceField(r, "theme", ui.theme, uiThemeNames());
            choiceField(r, "align", ui.align, { "left", "center", "right" });
            optionalColorField(r, "background", ui.background);
            optionalColorField(r, "hover", ui.hover);
            optionalColorField(r, "pressed", ui.pressed);
            optionalColorField(r, "border", ui.border);
            r.number("borderWidth", ui.borderWidth);
            r.number("radius", ui.radius);
            ui.borderWidth = std::clamp(ui.borderWidth, 0.0, 64.0);
            r.boolean("enabled", ui.enabled);
            r.boolean("checked", ui.checked);
            r.number("min", ui.min);
            r.number("max", ui.max);
            r.number("step", ui.step);
            ui.value = ui.min;
            r.number("value", ui.value);
            r.string("placeholder", ui.placeholder);
            r.path("image", ui.image);
            r.string("parent", ui.parent);
            if (r.j.has("items"))
            {
                if (!r.j["items"].isArray()) r.fail("pole 'ui.items' musi być listą napisów");
                else
                    for (const Json& item : r.j["items"].items())
                    {
                        if (!item.isString()) r.fail("pozycje w 'ui.items' muszą być napisami");
                        else if (ui.items.size() >= MaxItems || item.asString().size() > MaxTextBytes)
                        {
                            r.fail("lista 'ui.items' jest zbyt duża");
                            break;
                        }
                        else ui.items.push_back(item.asString());
                    }
            }
            r.integer("selected", ui.selected);
            if (ui.placeholder.size() > MaxTextBytes) ui.placeholder.clear();
            if (ui.max < ui.min) r.fail("'ui.max' nie może być mniejsze niż 'ui.min'");
            if (ui.step < 0) r.fail("'ui.step' nie może być ujemne");
            ui.clampValue();
        }
    }

    void parseEntity(const Json& j, Entity& e, std::vector<Problem>& problems)
    {
        if (!j.isObject())
        {
            problems.push_back({ "opis obiektu musi być obiektem JSON", true });
            return;
        }
        e.name = j["name"].asString(e.name);
        const Reader r{ j, "obiekt '" + e.name + "': ", problems };
        r.known({ "name", "tags", "x", "y", "w", "h", "rotation", "visible", "layer", "sprite", "text", "body",
                  "script", "props", "vx", "vy", "flipX", "ui", "emitter" }, "");
        if (j.has("name") && !j["name"].isString()) r.fail("pole 'name' musi być napisem");
        if (e.name.size() > MaxTextBytes) { r.fail("pole 'name' jest zbyt długie"); e.name.clear(); }
        if (j.has("tags"))
        {
            if (!j["tags"].isArray()) r.fail("pole 'tags' musi być listą");
            else
                for (const Json& t : j["tags"].items())
                    if (t.isString()) e.tags.push_back(t.asString());
                    else r.fail("znaczniki w 'tags' muszą być napisami");
        }
        r.number("x", e.x);
        r.number("y", e.y);
        r.number("w", e.w);
        r.number("h", e.h);
        r.number("vx", e.vx);
        r.number("vy", e.vy);
        r.number("rotation", e.rotation);
        r.boolean("visible", e.visible);
        r.boolean("flipX", e.flipX);
        r.integer("layer", e.layer);
        if (e.w < 0 || e.h < 0) r.fail("rozmiar 'w' i 'h' nie może być ujemny");
        e.w = std::max(e.w, 0.0);
        e.h = std::max(e.h, 0.0);

        if (r.object("sprite"))
        {
            const Reader s{ j["sprite"], r.where, problems };
            s.known({ "shape", "color", "image", "frameWidth", "frameHeight", "frame", "clips", "anim" }, "sprite.");
            e.hasSprite = true;
            std::string shape = "rect";
            s.string("shape", shape);
            if (shape == "circle") e.shape = Shape::Circle;
            else if (shape != "rect" && !shape.empty()) s.fail("nieznany kształt '" + shape + "' (rect albo circle)");
            s.color("color", e.colorText, e.color);
            s.path("image", e.image);
            s.integer("frameWidth", e.frameWidth);
            s.integer("frameHeight", e.frameHeight);
            s.integer("frame", e.frame);
            if (j["sprite"].has("clips"))
            {
                if (!j["sprite"]["clips"].isObject()) s.fail("pole 'sprite.clips' musi być obiektem {nazwa: {frames: [...], fps: 8, loop: true}}");
                else
                    for (const auto& m : j["sprite"]["clips"].members())
                    {
                        AnimClip clip;
                        const Json& c = m.second;
                        for (const Json& f : c["frames"].items())
                            if (f.isNumber() && clip.frames.size() < 512) clip.frames.push_back(int(f.asNumber()));
                        clip.fps = std::clamp(c["fps"].asNumber(8), 0.1, 120.0);
                        clip.loop = c["loop"].asBool(true);
                        if (clip.frames.empty()) s.fail("klip '" + m.first + "': brak klatek ('frames' musi być niepustą listą liczb)");
                        else e.clips[m.first] = std::move(clip);
                    }
            }
            std::string anim;
            s.string("anim", anim);
            if (!anim.empty())
            {
                if (e.clips.count(anim)) e.animName = anim;
                else s.fail("sprite.anim: nie ma klipu '" + anim + "'");
            }
        }
        if (r.object("text"))
        {
            const Reader t{ j["text"], r.where, problems };
            t.known({ "value", "color", "size", "font" }, "text.");
            t.string("value", e.text);
            if (e.text.size() > MaxTextBytes) { t.fail("napis 'text.value' jest zbyt długi (limit 64 KB)"); e.text.clear(); }
            const Json& color = j["text"]["color"];
            if (!(color.isString() && color.asString().empty()))
            {
                e.textColorSet = j["text"].has("color");
                t.color("color", e.textColorText, e.textColor);
            }
            t.number("size", e.textSize);
            e.textSize = std::clamp(e.textSize, MinTextSize, MaxTextSize);
            t.string("font", e.font);
            if (e.font.size() > 512) e.font.clear();
        }
        if (r.object("body"))
        {
            const Reader b{ j["body"], r.where, problems };
            b.known({ "type", "gravity", "bounce", "solid", "oneWay", "ladder", "spring", "hard", "slope", "step" }, "body.");
            std::string type = "dynamic";
            b.string("type", type);
            if (type == "dynamic") e.body = BodyType::Dynamic;
            else if (type == "static") e.body = BodyType::Static;
            else if (type == "kinematic") e.body = BodyType::Kinematic;
            else b.fail("nieznany typ ciała '" + type + "' (dynamic, static albo kinematic)");
            b.boolean("gravity", e.gravity);
            b.number("bounce", e.bounce);
            b.boolean("solid", e.solid);
            b.boolean("oneWay", e.oneWay);
            b.boolean("hard", e.hard);
            b.boolean("ladder", e.ladder);
            b.number("spring", e.spring);
            e.spring = std::clamp(e.spring, 0.0, 5000.0);
            if (j["body"].has("slope"))
            {
                if (!slopeShapeFromJson(j["body"]["slope"], e.slopeL, e.slopeR))
                    b.fail("pole 'slope': kształt to [lewa, prawa] (wysokości 0-1) albo ramp-right, ramp-left, ramp-right-low, ramp-right-high, ramp-left-high, ramp-left-low");
                else e.hasSlope = true;
            }
            b.number("step", e.stepHeight);
            e.stepHeight = std::clamp(e.stepHeight, 0.0, 64.0);
            e.bounce = std::clamp(e.bounce, 0.0, 2.0);
        }
        r.path("script", e.script);
        if (r.object("emitter"))
        {
            e.emitter = j["emitter"];
            Json merged = e.emitter;
            // Zasób może zawierać wartości domyślne; tu sprawdzamy tylko pola podane w scenie
            EmitterConfig probe;
            std::string error;
            if (!e.emitter.has("asset") && !particleConfigFromJson(merged, probe, error)) r.fail("pole 'emitter': " + error);
            else if (e.emitter["asset"].isString() && !isSafeRelativePath(e.emitter["asset"].asString()))
                r.fail("pole 'emitter.asset': niedozwolona ścieżka");
        }
        if (r.object("ui"))
        {
            e.ui = std::make_shared<UiData>();
            parseUi(Reader{ j["ui"], r.where, problems }, *e.ui);
            if (e.body != BodyType::None)
                r.fail("element interfejsu nie ma fizyki: pole 'body' jest pomijane", false);
            e.body = BodyType::None;
        }
        if (r.object("props"))
            for (const auto& member : j["props"].members()) (*e.props)[member.first] = jsonToValue(member.second);
        e.lastX = e.x;
        e.lastY = e.y;
    }

    bool slopeShapeFromJson(const Json& j, double& left, double& right)
    {
        if (j.isString())
        {
            const std::string& s = j.asString();
            if (s == "ramp-right") { left = 0; right = 1; }
            else if (s == "ramp-left") { left = 1; right = 0; }
            else if (s == "ramp-right-low") { left = 0; right = 0.5; }
            else if (s == "ramp-right-high") { left = 0.5; right = 1; }
            else if (s == "ramp-left-high") { left = 1; right = 0.5; }
            else if (s == "ramp-left-low") { left = 0.5; right = 0; }
            else return false;
            return true;
        }
        if (j.isArray() && j.size() == 2 && j.at(0).isNumber() && j.at(1).isNumber())
        {
            left = std::clamp(j.at(0).asNumber(), 0.0, 1.0);
            right = std::clamp(j.at(1).asNumber(), 0.0, 1.0);
            return true;
        }
        return false;
    }

    constexpr int MaxTilemapCells = 1 << 20;

    // Mapa kafelków: "rows" (napisy + "legend": znak -> identyfikator) albo "data" (lista liczb) z "cols"
    bool parseTilemap(const Json& j, Tilemap& map, std::vector<Problem>& problems)
    {
        if (!j.isObject())
        {
            problems.push_back({ "mapa kafelków musi być obiektem JSON", true });
            return false;
        }
        map.name = j["name"].asString("mapa");
        const Reader r{ j, "mapa kafelków '" + map.name + "': ", problems };
        r.known({ "name", "x", "y", "tileWidth", "tileHeight", "layer", "visible", "image", "rows", "legend", "data", "cols",
                  "solid", "oneWay", "colors", "slopes" }, "");
        r.number("x", map.x);
        r.number("y", map.y);
        r.number("tileWidth", map.tileW);
        r.number("tileHeight", map.tileH);
        r.integer("layer", map.layer);
        r.boolean("visible", map.visible);
        r.path("image", map.image);
        if (map.tileW < 1 || map.tileH < 1 || map.tileW > 1024 || map.tileH > 1024)
        {
            r.fail("rozmiar kafelka ('tileWidth', 'tileHeight') musi być od 1 do 1024");
            return false;
        }
        if (j.has("rows"))
        {
            if (!j["rows"].isArray())
            {
                r.fail("pole 'rows' musi być listą napisów");
                return false;
            }
            std::map<std::string, int> legend;
            for (const auto& m : j["legend"].members())
                if (m.second.isNumber()) legend[m.first] = int(m.second.asNumber());
            map.rows = int(j["rows"].size());
            for (const Json& row : j["rows"].items())
            {
                if (!row.isString())
                {
                    r.fail("każdy wiersz w 'rows' musi być napisem");
                    return false;
                }
                size_t pos = 0;
                int count = 0;
                const std::string& text = row.asString();
                while (pos < text.size()) { utf8Next(text, pos); count++; }
                map.cols = std::max(map.cols, count);
            }
            if (int64_t(map.cols) * map.rows > MaxTilemapCells || map.cols > 4096 || map.rows > 4096)
            {
                r.fail("mapa jest za duża (najwyżej " + std::to_string(MaxTilemapCells) + " kafelków)");
                return false;
            }
            map.data.assign(size_t(map.cols) * size_t(map.rows), 0);
            for (int y = 0; y < map.rows; y++)
            {
                const std::string& text = j["rows"].at(size_t(y)).asString();
                size_t pos = 0;
                for (int x = 0; pos < text.size(); x++)
                {
                    const size_t start = pos;
                    utf8Next(text, pos);
                    const std::string ch = text.substr(start, pos - start);
                    const auto found = legend.find(ch);
                    if (found == legend.end())
                    {
                        if (ch != " " && ch != ".") r.fail("znak '" + ch + "' w 'rows' nie ma wpisu w 'legend' (traktuję jako pusty)", false);
                        continue;
                    }
                    map.data[size_t(y) * size_t(map.cols) + size_t(x)] = found->second;
                }
            }
        }
        else if (j.has("data"))
        {
            r.integer("cols", map.cols);
            if (!j["data"].isArray() || map.cols < 1)
            {
                r.fail("'data' musi być listą liczb, a 'cols' liczbą kolumn (co najmniej 1)");
                return false;
            }
            const size_t n = j["data"].size();
            map.rows = int((n + size_t(map.cols) - 1) / size_t(map.cols));
            if (n > size_t(MaxTilemapCells) || map.cols > 4096)
            {
                r.fail("mapa jest za duża (najwyżej " + std::to_string(MaxTilemapCells) + " kafelków)");
                return false;
            }
            map.data.assign(size_t(map.cols) * size_t(map.rows), 0);
            for (size_t i = 0; i < n; i++)
                if (j["data"].at(i).isNumber()) map.data[i] = int(std::clamp(j["data"].at(i).asNumber(), 0.0, 65535.0));
        }
        else
        {
            r.fail("brak danych mapy: podaj 'rows' z 'legend' albo 'data' z 'cols'");
            return false;
        }
        auto ids = [&](const char* key, std::set<int>& out) {
            if (!j.has(key)) return;
            if (!j[key].isArray()) { r.fail(std::string("pole '") + key + "' musi być listą identyfikatorów kafelków"); return; }
            for (const Json& v : j[key].items())
                if (v.isNumber()) out.insert(int(v.asNumber()));
        };
        ids("solid", map.solid);
        ids("oneWay", map.oneWay);
        if (j.has("slopes"))
        {
            if (!j["slopes"].isObject()) r.fail("pole 'slopes' musi być obiektem {id kafelka: kształt}");
            else
                for (const auto& m : j["slopes"].members())
                {
                    double l = 0, rr = 1;
                    if (!slopeShapeFromJson(m.second, l, rr))
                        r.fail("pochylnia kafelka '" + m.first + "': kształt to [lewa, prawa] (0-1) albo ramp-right, ramp-left, ramp-right-low, ramp-right-high, ramp-left-high, ramp-left-low");
                    else map.slopes[std::atoi(m.first.c_str())] = { l, rr };
                }
        }
        for (const auto& m : j["colors"].members())
        {
            Color c;
            if (parseColor(m.second.asString(), c)) map.colors[std::atoi(m.first.c_str())] = c;
            else r.fail("kolor kafelka '" + m.first + "': nieznany kolor '" + m.second.asString() + "'");
        }
        return true;
    }

    Json tilemapToJson(const Tilemap& map)
    {
        Json j = Json::object();
        j.set("name", map.name).set("x", map.x).set("y", map.y).set("tileWidth", map.tileW).set("tileHeight", map.tileH);
        j.set("layer", map.layer).set("visible", map.visible);
        if (!map.image.empty()) j.set("image", map.image);
        Json data = Json::array();
        for (int id : map.data) data.push(id);
        j.set("cols", map.cols).set("data", data);
        Json solid = Json::array(), oneWay = Json::array(), colors = Json::object();
        for (int id : map.solid) solid.push(id);
        for (int id : map.oneWay) oneWay.push(id);
        for (const auto& c : map.colors) colors.set(std::to_string(c.first), colorToString(c.second));
        j.set("solid", solid).set("oneWay", oneWay).set("colors", colors);
        if (!map.slopes.empty())
        {
            Json slopes = Json::object();
            for (const auto& s : map.slopes) slopes.set(std::to_string(s.first), Json(Json::Array{ Json(s.second.first), Json(s.second.second) }));
            j.set("slopes", slopes);
        }
        return j;
    }

    bool parseScene(const Json& j, const ProjectConfig& config, SceneData& scene, std::vector<EntityPtr>& entities,
                    std::vector<Problem>& problems)
    {
        if (!j.isObject())
        {
            problems.push_back({ "scena musi być obiektem JSON", true });
            return false;
        }
        scene.cameraX = config.width / 2.0;
        scene.cameraY = config.height / 2.0;
        const Reader r{ j, "", problems };
        r.known({ "background", "gravity", "camera", "script", "entities", "uiTheme", "tilemaps", "darkness", "darknessColor" }, "");
        if (j.has("uiTheme"))
        {
            std::string theme;
            r.string("uiTheme", theme);
            if (!theme.empty() && !oneOf(uiThemeNames(), theme))
                r.fail("pole 'uiTheme': nieznany motyw '" + theme + "' (dostępne: " + joined(uiThemeNames()) + ")");
            else scene.uiTheme = theme;
        }
        r.color("background", scene.backgroundText, scene.background);
        auto pair = [&](const char* key, double& a, double& b) {
            if (!j.has(key)) return;
            const Json& v = j[key];
            if (!v.isArray() || v.size() != 2 || !v.at(0).isNumber() || !v.at(1).isNumber())
                r.fail(std::string("pole '") + key + "' musi być listą dwóch liczb");
            else { a = v.at(0).asNumber(); b = v.at(1).asNumber(); }
        };
        pair("gravity", scene.gravityX, scene.gravityY);
        pair("camera", scene.cameraX, scene.cameraY);
        r.path("script", scene.script);
        r.number("darkness", scene.darkness);
        scene.darkness = std::clamp(scene.darkness, 0.0, 1.0);
        r.string("darknessColor", scene.darknessColor);
        if (j.has("tilemaps"))
        {
            if (!j["tilemaps"].isArray()) r.fail("pole 'tilemaps' musi być listą");
            else
                for (const Json& item : j["tilemaps"].items())
                {
                    if (scene.tilemaps.size() >= 16) { r.fail("zbyt wiele map kafelków (limit 16)"); break; }
                    Tilemap map;
                    if (parseTilemap(item, map, problems)) scene.tilemaps.push_back(std::move(map));
                }
        }
        if (j.has("entities"))
        {
            if (!j["entities"].isArray())
            {
                r.fail("pole 'entities' musi być listą");
                return false;
            }
            for (const Json& item : j["entities"].items())
            {
                if (entities.size() >= MaxEntities)
                {
                    r.fail("zbyt wiele obiektów w scenie");
                    break;
                }
                if (!item.isObject())
                {
                    r.fail("element listy 'entities' musi być obiektem");
                    continue;
                }
                auto e = std::make_shared<Entity>();
                parseEntity(item, *e, problems);
                entities.push_back(std::move(e));
            }
        }
        return true;
    }

    namespace
    {
        Json convert(const Value& v, int depth, int& budget, size_t& bytes);
    }

    Json entityToJson(const Entity& e, size_t* propsBudget)
    {
        Json j = Json::object();
        j.set("name", e.name);
        if (!e.tags.empty())
        {
            Json tags = Json::array();
            for (const auto& t : e.tags) tags.push(t);
            j.set("tags", tags);
        }
        j.set("x", e.x).set("y", e.y).set("w", e.w).set("h", e.h);
        j.set("rotation", e.rotation).set("visible", e.visible).set("layer", e.layer);
        if (e.vx != 0) j.set("vx", e.vx);
        if (e.vy != 0) j.set("vy", e.vy);
        if (e.flipX) j.set("flipX", true);
        if (e.hasSprite)
        {
            Json s = Json::object();
            s.set("shape", e.shape == Shape::Circle ? "circle" : "rect").set("color", e.colorText).set("image", e.image);
            s.set("frameWidth", e.frameWidth).set("frameHeight", e.frameHeight).set("frame", e.frame);
            if (!e.clips.empty())
            {
                Json clips = Json::object();
                for (const auto& c : e.clips)
                {
                    Json clip = Json::object(), frames = Json::array();
                    for (int f : c.second.frames) frames.push(f);
                    clip.set("frames", frames).set("fps", c.second.fps).set("loop", c.second.loop);
                    clips.set(c.first, clip);
                }
                s.set("clips", clips);
                if (!e.animName.empty()) s.set("anim", e.animName);
            }
            j.set("sprite", s);
        }
        if (!e.text.empty() || !e.font.empty() || (e.ui && (e.textColorSet || e.textSize != 1)))
        {
            Json t = Json::object();
            t.set("value", e.text);
            if (!e.ui || e.textColorSet) t.set("color", e.textColorText);
            t.set("size", e.textSize);
            if (!e.font.empty()) t.set("font", e.font);
            j.set("text", t);
        }
        if (e.ui)
        {
            const UiData& u = *e.ui;
            Json o = Json::object();
            o.set("type", uiTypeNames()[size_t(u.type)]).set("anchor", u.anchor);
            const std::pair<const char*, const std::string*> strings[] = {
                { "theme", &u.theme }, { "background", &u.background }, { "hover", &u.hover }, { "pressed", &u.pressed },
                { "border", &u.border }, { "align", &u.align }, { "image", &u.image },
                { "placeholder", &u.placeholder }, { "parent", &u.parent } };
            for (const auto& s : strings)
                if (!s.second->empty()) o.set(s.first, *s.second);
            if (u.borderWidth != 0) o.set("borderWidth", u.borderWidth);
            if (u.radius >= 0) o.set("radius", u.radius);
            if (!u.enabled) o.set("enabled", false);
            if (u.type == UiType::Slider || u.type == UiType::Progress)
                o.set("value", u.value).set("min", u.min).set("max", u.max).set("step", u.step);
            if (u.type == UiType::Checkbox || u.type == UiType::Toggle) o.set("checked", u.checked);
            if (u.type == UiType::Dropdown || u.type == UiType::List)
            {
                Json items = Json::array();
                for (const auto& item : u.items) items.push(item);
                o.set("items", items).set("selected", u.selected);
            }
            j.set("ui", o);
        }
        if (e.body != BodyType::None)
        {
            Json b = Json::object();
            b.set("type", e.body == BodyType::Static ? "static" : e.body == BodyType::Kinematic ? "kinematic" : "dynamic");
            b.set("gravity", e.gravity).set("bounce", e.bounce).set("solid", e.solid);
            if (e.hard) b.set("hard", true);
            if (e.oneWay) b.set("oneWay", true);
            if (e.ladder) b.set("ladder", true);
            if (e.spring > 0) b.set("spring", e.spring);
            if (e.hasSlope) b.set("slope", Json(Json::Array{ Json(e.slopeL), Json(e.slopeR) }));
            if (e.stepHeight > 0) b.set("step", e.stepHeight);
            j.set("body", b);
        }
        if (!e.script.empty()) j.set("script", e.script);
        if (e.emitter.isObject()) j.set("emitter", e.emitter);
        if (e.props && !e.props->empty())
        {
            Json props = Json::object();
            for (const auto& kv : *e.props)
            {
                // Funkcji i odwołań do obiektów nie da się zapisać w scenie
                try
                {
                    int items = 100000;
                    size_t own = MaxDataBytes;
                    props.set(kv.first, convert(kv.second, 0, items, propsBudget ? *propsBudget : own));
                }
                catch (const script::ScriptError&) {}
            }
            j.set("props", props);
        }
        return j;
    }

    namespace
    {
        constexpr const char* TooBig = "dane są zbyt głęboko zagnieżdżone albo zbyt duże (lub zawierają same siebie)";

        void take(size_t& bytes, size_t size)
        {
            if (size > bytes) throw script::ScriptError(TooBig);
            bytes -= size;
        }

        Json convert(const Value& v, int depth, int& budget, size_t& bytes)
        {
            if (depth > 32 || --budget < 0) throw script::ScriptError(TooBig);
            switch (v.type())
            {
            case script::Type::Nil: return Json();
            case script::Type::Bool: return Json(v.asBool());
            case script::Type::Number:
                if (!std::isfinite(v.asNumber())) throw script::ScriptError("nie można zapisać liczby nieskończonej");
                return Json(v.asNumber());
            case script::Type::String:
                take(bytes, v.asString().size());
                return Json(v.asString());
            case script::Type::List:
            {
                Json a = Json::array();
                for (const Value& item : *v.asList()) a.push(convert(item, depth + 1, budget, bytes));
                return a;
            }
            case script::Type::Map:
            {
                Json o = Json::object();
                for (const auto& kv : *v.asMap())
                {
                    take(bytes, kv.first.size());
                    o.set(kv.first, convert(kv.second, depth + 1, budget, bytes));
                }
                return o;
            }
            default:
                throw script::ScriptError(std::string("nie można zapisać wartości typu ") + v.typeName());
            }
        }
    }

    Json valueToJson(const Value& v, int depth)
    {
        int budget = 100000;
        size_t bytes = MaxDataBytes;
        return convert(v, depth, budget, bytes);
    }

    Value jsonToValue(const Json& j)
    {
        switch (j.type())
        {
        case Json::Type::Bool: return Value(j.asBool());
        case Json::Type::Number: return Value(j.asNumber());
        case Json::Type::String: return Value(j.asString());
        case Json::Type::Array:
        {
            script::List list;
            for (const Json& item : j.items()) list.push_back(jsonToValue(item));
            return Value::list(std::move(list));
        }
        case Json::Type::Object:
        {
            script::Map map;
            for (const auto& member : j.members()) map[member.first] = jsonToValue(member.second);
            return Value::map(std::move(map));
        }
        default: return Value();
        }
    }
}
