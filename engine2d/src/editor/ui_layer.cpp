#include "ui_layer.h"
#include "common.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <map>

namespace wn::editor
{
    bool isUi(const Json& entity) { return entity["ui"].isObject(); }

    const std::vector<std::string>& uiTypes()
    {
        static const std::vector<std::string> list{ "button", "label", "panel", "image", "slider", "checkbox", "progress",
            "input", "toggle", "dropdown", "list" };
        return list;
    }

    const std::vector<std::string>& uiAnchors()
    {
        static const std::vector<std::string> list{ "top-left", "top", "top-right", "left", "center", "right",
            "bottom-left", "bottom", "bottom-right" };
        return list;
    }

    const std::vector<std::string>& uiThemes()
    {
        static const std::vector<std::string> list{ "dark", "light", "neon", "wood", "candy", "retro", "glass" };
        return list;
    }

    Vec2 anchorPoint(Rect base, const std::string& anchor)
    {
        const auto& names = uiAnchors();
        const auto found = std::find(names.begin(), names.end(), anchor);
        const int a = found == names.end() ? 0 : int(found - names.begin());
        return { base.x + base.w * float(a % 3) / 2, base.y + base.h * float(a / 3) / 2 };
    }

    std::vector<UiBox> uiLayout(const Document& doc)
    {
        const int count = doc.entityCount();
        std::vector<int> elements;
        std::map<std::string, int> panels;
        for (int i = 0; i < count; i++)
        {
            const Json& e = doc.entityAt(i);
            if (!isUi(e)) continue;
            elements.push_back(i);
            if (e["ui"]["type"].asString("button") == "panel") panels.emplace(e["name"].asString(), i);
        }
        std::stable_sort(elements.begin(), elements.end(),
            [&](int a, int b) { return doc.entityAt(a)["layer"].asInt(0) < doc.entityAt(b)["layer"].asInt(0); });
        std::map<int, std::vector<int>> children;
        std::vector<int> roots;
        for (int i : elements)
        {
            const auto found = panels.find(doc.entityAt(i)["ui"]["parent"].asString());
            if (found != panels.end() && found->second != i) children[found->second].push_back(i);
            else roots.push_back(i);
        }

        std::vector<UiBox> out;
        std::vector<char> done(size_t(count), 0);
        struct Pending { int index, parent, depth; Rect base; bool hidden; };
        std::vector<Pending> stack;
        const Rect screen{ 0, 0, float(doc.viewWidth()), float(doc.viewHeight()) };
        auto walk = [&] {
            while (!stack.empty())
            {
                const Pending p = stack.back();
                stack.pop_back();
                if (done[size_t(p.index)]) continue;
                done[size_t(p.index)] = 1;
                const Json& e = doc.entityAt(p.index);
                UiBox box;
                box.index = p.index;
                box.parent = p.parent;
                box.depth = p.depth;
                box.base = p.base;
                box.anchor = anchorPoint(p.base, e["ui"]["anchor"].asString("top-left"));
                const EntityBox b = boxOf(e);
                box.rect = { std::floor(box.anchor.x + b.x - b.w / 2 + 0.5f), std::floor(box.anchor.y + b.y - b.h / 2 + 0.5f),
                    std::floor(b.w + 0.5f), std::floor(b.h + 0.5f) };
                box.hidden = p.hidden || !b.visible;
                out.push_back(box);
                const auto found = children.find(p.index);
                if (found != children.end())
                    for (auto it = found->second.rbegin(); it != found->second.rend(); ++it)
                        stack.push_back({ *it, p.index, p.depth + 1, box.rect, box.hidden });
            }
        };
        for (auto it = roots.rbegin(); it != roots.rend(); ++it) stack.push_back({ *it, -1, 0, screen, false });
        walk();
        // Panele wskazujące na siebie nawzajem: pokazujemy je względem ekranu, żeby dało się je naprawić
        for (int i : elements)
            if (!done[size_t(i)])
            {
                stack.push_back({ i, -1, 0, screen, false });
                walk();
            }
        return out;
    }

    const UiBox* findBox(const std::vector<UiBox>& boxes, int index)
    {
        for (const UiBox& b : boxes)
            if (b.index == index) return &b;
        return nullptr;
    }

    std::vector<int> uiDescendants(const Document& doc, int index)
    {
        std::vector<int> out;
        const Json& root = doc.entityAt(index);
        if (!isUi(root) || root["ui"]["type"].asString() != "panel") return out;
        std::vector<int> queue{ index };
        std::set<int> seen{ index };
        for (size_t at = 0; at < queue.size(); at++)
        {
            const std::string name = doc.entityAt(queue[at])["name"].asString();
            if (name.empty()) continue;
            for (int i = 0; i < doc.entityCount(); i++)
                if (!seen.count(i) && isUi(doc.entityAt(i)) && doc.entityAt(i)["ui"]["parent"].asString() == name)
                {
                    seen.insert(i);
                    queue.push_back(i);
                    out.push_back(i);
                }
        }
        return out;
    }

    UiPreview::~UiPreview() { removeDirectoryTree(m_dir); }

    const Image* UiPreview::render(const Document& doc, const std::set<int>& shown, double time, float scale)
    {
        Json entities = Json::array();
        std::set<std::string> assets;
        Json& project = const_cast<Document&>(doc).project().data;
        const std::string projectFont = project["font"].asString();
        if (startsWith(projectFont, "assets/")) assets.insert(projectFont);
        for (int i = 0; i < doc.entityCount(); i++)
        {
            Json e = doc.entityAt(i);
            if (!isUi(e)) continue;
            e.erase("script");
            e.erase("props");
            e.erase("body");
            if (shown.count(i)) e.set("visible", true);
            const std::string font = e["text"]["font"].asString(), image = e["ui"]["image"].asString();
            if (startsWith(font, "assets/")) assets.insert(font);
            if (!image.empty()) assets.insert(image);
            entities.push(std::move(e));
        }
        Json config = Json::object();
        config.set("name", "podglad").set("width", doc.viewWidth()).set("height", doc.viewHeight())
            .set("mainScene", "scenes/ui.scene.json").set("font", projectFont);
        Json scene = Json::object();
        const std::string theme = const_cast<Document&>(doc).scene().data["uiTheme"].asString();
        if (!theme.empty()) scene.set("uiTheme", theme);
        scene.set("entities", std::move(entities));

        // Zawartość plików sprawdzamy co jakiś czas
        std::string names = doc.directory();
        for (const std::string& a : assets) names += "|" + a;
        if (time - m_assetsAt > 1.5 || m_assetStamp.compare(0, names.size(), names) != 0)
        {
            m_assetsAt = time;
            m_assetStamp = names;
            for (const std::string& a : assets)
            {
                Bytes data;
                size_t hash = 0;
                if (isSafeRelativePath(a) && readFile(joinPath(doc.directory(), a), data))
                    hash = std::hash<std::string>()(std::string(data.begin(), data.end()));
                m_assetStamp += "#" + std::to_string(hash);
            }
        }
        const std::string key = config.dump() + scene.dump() + m_assetStamp + "@" + std::to_string(scale);
        if (key == m_key) return m_ok ? &m_layer : nullptr;
        m_key = key;
        m_ok = false;
        m_error.clear();
        if (m_dir.empty()) m_dir = joinPath(tempDirectory(), "waternelo-ui-" + uniqueSuffix());
        for (const std::string& a : assets)
        {
            Bytes data;
            if (isSafeRelativePath(a) && readFile(joinPath(doc.directory(), a), data)) writeFile(joinPath(m_dir, a), data);
        }
        if (!writeText(joinPath(m_dir, "project.json"), config.dump()))
        {
            m_error = "Nie można zapisać plików podglądu interfejsu.";
            return nullptr;
        }
        // Dwa rysunki, na czarnym i białym tle, pozwalają odzyskać przezroczystość warstwy
        Image passes[2];
        for (int pass = 0; pass < 2; pass++)
        {
            scene.set("background", pass == 0 ? "#000000" : "#ffffff");
            runtime::Game game;
            std::string error;
            if (!writeText(joinPath(m_dir, "scenes/ui.scene.json"), scene.dump()) || !game.load(m_dir, error))
            {
                m_error = error.empty() ? "Nie można zapisać plików podglądu interfejsu." : error;
                return nullptr;
            }
            passes[pass] = Image(std::max(1, int(std::lround(game.config().width * scale))),
                std::max(1, int(std::lround(game.config().height * scale))), { 0, 0, 0, 255 });
            Canvas canvas(passes[pass], scale);
            game.render(canvas);
        }
        m_layer = Image(passes[0].width, passes[0].height, { 0, 0, 0, 0 });
        for (size_t i = 0; i < m_layer.pixels.size(); i++)
        {
            const Color b = Color::unpack(passes[0].pixels[i]), w = Color::unpack(passes[1].pixels[i]);
            const int difference = (int(w.r) - b.r + int(w.g) - b.g + int(w.b) - b.b) / 3;
            const int a = std::clamp(255 - difference, 0, 255);
            if (a == 0) continue;
            auto straight = [a](int c) { return uint8_t(std::min(255, (c * 255 + a / 2) / a)); };
            m_layer.pixels[i] = Color{ straight(b.r), straight(b.g), straight(b.b), uint8_t(a) }.pack();
        }
        m_ok = true;
        return &m_layer;
    }

    void drawLayer(Image& screen, const Image& layer, Rect dst, Rect clip)
    {
        if (layer.width <= 0 || layer.height <= 0 || dst.w < 1 || dst.h < 1) return;
        const int x0 = std::max({ 0, int(std::floor(dst.x)), int(clip.x) });
        const int y0 = std::max({ 0, int(std::floor(dst.y)), int(clip.y) });
        const int x1 = std::min({ screen.width, int(std::ceil(dst.x + dst.w)), int(clip.x + clip.w) });
        const int y1 = std::min({ screen.height, int(std::ceil(dst.y + dst.h)), int(clip.y + clip.h) });
        if (x1 <= x0 || y1 <= y0) return;
        const float sx = layer.width / dst.w, sy = layer.height / dst.h;
        // Przy dużym powiększeniu zostają ostre piksele, jak w oknie gry
        const bool sharp = sx < 0.51f;
        struct Sample { int a, b, t; };
        auto sample = [sharp](float p, int size) {
            if (sharp)
            {
                const int i = std::clamp(int(p), 0, size - 1);
                return Sample{ i, i, 0 };
            }
            const float q = p - 0.5f;
            const int i = int(std::floor(q));
            return Sample{ std::clamp(i, 0, size - 1), std::clamp(i + 1, 0, size - 1), int((q - i) * 256) };
        };
        std::vector<Sample> columns;
        columns.reserve(size_t(x1 - x0));
        for (int x = x0; x < x1; x++) columns.push_back(sample((x + 0.5f - dst.x) * sx, layer.width));
        for (int y = y0; y < y1; y++)
        {
            const Sample row = sample((y + 0.5f - dst.y) * sy, layer.height);
            const uint32_t* top = layer.pixels.data() + size_t(row.a) * layer.width;
            const uint32_t* bottom = layer.pixels.data() + size_t(row.b) * layer.width;
            uint32_t* out = screen.pixels.data() + size_t(y) * screen.width;
            for (int x = x0; x < x1; x++)
            {
                const Sample& c = columns[size_t(x - x0)];
                const uint32_t p[4] = { top[c.a], top[c.b], bottom[c.a], bottom[c.b] };
                if (!(p[0] | p[1] | p[2] | p[3])) continue;
                const int weight[4] = { (256 - c.t) * (256 - row.t), c.t * (256 - row.t), (256 - c.t) * row.t, c.t * row.t };
                int64_t a = 0, r = 0, g = 0, b = 0; // kolory ważone przezroczystością
                for (int k = 0; k < 4; k++)
                {
                    const Color s = Color::unpack(p[k]);
                    const int64_t wa = int64_t(weight[k]) * s.a;
                    a += wa;
                    r += wa * s.r;
                    g += wa * s.g;
                    b += wa * s.b;
                }
                const int alpha = int(a >> 16);
                if (alpha <= 0) continue;
                const Color under = Color::unpack(out[x]);
                auto blend = [&](int64_t sum, int d) { return uint8_t((int(sum / a) * alpha + d * (255 - alpha) + 127) / 255); };
                out[x] = Color{ blend(r, under.r), blend(g, under.g), blend(b, under.b), 255 }.pack();
            }
        }
    }
}
