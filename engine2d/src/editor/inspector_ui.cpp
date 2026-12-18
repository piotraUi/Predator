// Inspektor elementu interfejsu gry (pole "ui"): kotwica, motyw, kolory, wartości, pozycje list.
#include "app.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    constexpr float kRow = 30, kField = 24;
    const char* const kTypeNames[] = { "Przycisk", "Etykieta", "Panel", "Obrazek", "Suwak", "Pole wyboru", "Pasek postępu",
        "Pole tekstowe", "Przełącznik", "Lista rozwijana", "Lista" };

    void recordVisible(const std::string& name, Rect field, Rect view)
    {
        if (field.y >= view.y && field.y + field.h <= view.y + view.h) hooks::record("insp." + name, field);
    }

    void eraseNested(Json& object, const std::string& group, const std::string& key)
    {
        if (Json* g = object.find(group)) g->erase(key);
    }
}

// Kolor, który może być pusty (wtedy bierze się z motywu)
void EditorApp::Impl::optionalColor(Json& e, const std::string& group, const std::string& key, const std::string& id,
    const std::string& hook, Rect field, Rect view_, const std::string& initial)
{
    JsonDoc& scene = doc->scene();
    std::string value = e[group][key].asString();
    if (value.empty())
    {
        recordVisible(hook, field, view_);
        hooks::record(id + ".theme", field);
        if (ui.button(id + ".theme", field, "z motywu"))
        {
            setNested(e, group, key, initial);
            scene.touch();
        }
        ui.tooltip(field, "Kliknij, aby ustawić własny kolor");
        return;
    }
    const Rect colorRect{ field.x, field.y, field.w - 28, field.h };
    recordVisible(hook, colorRect, view_);
    if (ui.colorField(id, colorRect, value))
    {
        setNested(e, group, key, value);
        scene.touch();
    }
    const Rect clear{ field.x + field.w - 24, field.y, 24, field.h };
    recordVisible(hook + ".clear", clear, view_);
    if (ui.button(id + ".clear", clear, "×"))
    {
        eraseNested(e, group, key);
        scene.touch();
    }
    ui.tooltip(clear, "Wróć do koloru z motywu");
}

void EditorApp::Impl::renameEntity(int index, const std::string& name)
{
    Json* e = doc->entity(index);
    if (!e) return;
    const std::string old = (*e)["name"].asString();
    const std::vector<int> children = uiDescendants(*doc, index);
    // Odwołania po nazwie przenosimy tylko, gdy nazwa jest jednoznaczna
    bool unique = !old.empty() && old != name;
    for (int i = 0; i < doc->entityCount(); i++)
        if (i != index && doc->entityAt(i)["name"].asString() == old) unique = false;
    const bool element = isUi(*e);
    e->set("name", name);
    doc->scene().touch();
    if (!unique || !element) return;
    for (int i = 0; i < doc->entityCount(); i++)
    {
        Json* other = doc->entity(i);
        if (!other || !isUi(*other)) continue;
        if ((*other)["ui"]["parent"].asString() == old) setNested(*other, "ui", "parent", name);
        const Json props = (*other)["props"];
        for (const auto& member : props.members())
            if (member.second.isString() && member.second.asString() == old) setNested(*other, "props", member.first, name);
    }
}

void EditorApp::Impl::drawUiFields(Json& e, const std::string& prefix, float x, float& y, float w, float labelWidth, Rect view_)
{
    Canvas& c = *canvas;
    JsonDoc& scene = doc->scene();
    const std::string type = e["ui"]["type"].asString("button");

    auto row = [&](const std::string& label) {
        ui::drawText(c, x, y + 4, fitText(label, labelWidth - 4), ui.theme.textDim);
        const Rect f{ x + labelWidth, y, w - labelWidth, kField };
        y += kRow;
        return f;
    };
    auto id = [&](const std::string& key) { return prefix + "ui." + key; };
    auto rec = [&](const std::string& key, Rect f) {
        recordVisible("ui." + key, f, view_);
        return f;
    };
    // Lista wyboru: 'values' w pliku, 'labels' na ekranie
    auto choice = [&](const std::string& key, const std::string& label, std::vector<std::string> values,
                      std::vector<std::string> labels, const std::string& fallback, bool eraseFallback) {
        const std::string current = e["ui"][key].asString(fallback);
        int index = -1;
        for (size_t i = 0; i < values.size(); i++)
            if (values[i] == current) index = int(i);
        if (index < 0)
        {
            values.push_back(current);
            labels.push_back(current + " (?)");
            index = int(values.size()) - 1;
        }
        if (!ui.dropdown(id(key), rec(key, row(label)), index, labels) || index < 0) return false;
        if (eraseFallback && values[size_t(index)] == fallback) eraseNested(e, "ui", key);
        else setNested(e, "ui", key, values[size_t(index)]);
        scene.touch();
        return true;
    };
    auto check = [&](const std::string& key, const std::string& label, bool def) {
        bool value = e["ui"][key].asBool(def);
        const Rect f = row("");
        if (ui.checkbox(id(key), rec(key, { f.x, f.y + 2, f.w, 20 }), label, value))
        {
            setNested(e, "ui", key, value);
            scene.touch();
        }
    };
    auto number = [&](const std::string& key, const std::string& label, double def, double step, double low, double high) {
        double value = e["ui"][key].asNumber(def);
        if (ui.numberField(id(key), rec(key, row(label)), value, step))
        {
            setNested(e, "ui", key, std::clamp(value, low, high));
            scene.touch();
        }
    };
    auto textValue = [&](const std::string& key, const std::string& label) {
        std::string value = e["ui"][key].asString();
        if (ui.textField(id(key), rec(key, row(label)), value))
        {
            setNested(e, "ui", key, value);
            scene.touch();
        }
    };

    std::vector<std::string> typeLabels(std::begin(kTypeNames), std::end(kTypeNames));
    choice("type", "Rodzaj", uiTypes(), typeLabels, "button", false);

    // Element zostaje w miejscu przy zmianie kotwicy albo rodzica
    const std::vector<UiBox> boxes = uiLayout(*doc);
    const UiBox* box = findBox(boxes, selected);
    auto keepPosition = [&](Rect base, const std::string& anchor) {
        if (!box) return;
        const EntityBox b = boxOf(e);
        const Vec2 center{ box->anchor.x + b.x, box->anchor.y + b.y };
        const Vec2 point = anchorPoint(base, anchor);
        e.set("x", double(std::round(center.x - point.x)));
        e.set("y", double(std::round(center.y - point.y)));
    };

    {
        const std::string anchor = e["ui"]["anchor"].asString("top-left");
        ui::drawText(c, x, y + 4, "Kotwica", ui.theme.textDim);
        const float cell = 26;
        for (int i = 0; i < 9; i++)
        {
            const std::string& name = uiAnchors()[size_t(i)];
            const Rect r{ x + labelWidth + (i % 3) * (cell + 2), y + (i / 3) * (cell + 2), cell, cell };
            rec("anchor." + name, r);
            const bool active = anchor == name;
            if (ui.toggleButton(id("anchor." + name), r, "", active) && !active)
            {
                if (box) keepPosition(box->base, name);
                setNested(e, "ui", "anchor", name);
                scene.touch();
            }
            // kropka pokazuje, w którą część prostokąta celuje kotwica
            c.fillCircle(r.x + 6 + (i % 3) * 7.0f, r.y + 6 + (i / 3) * 7.0f, 3,
                active ? Color{ 255, 255, 255, 255 } : ui.theme.textDim);
            ui.tooltip(r, name);
        }
        const float bx = x + labelWidth + 3 * (cell + 2) + 6, bw = x + w - bx;
        if (bw >= 40)
        {
            const Rect snapRect{ bx, y + cell + 2, bw, cell };
            rec("anchor.reset", snapRect);
            if (ui.button(id("anchor.reset"), snapRect, "0, 0"))
            {
                e.set("x", 0);
                e.set("y", 0);
                scene.touch();
            }
            ui.tooltip(snapRect, "Ustaw środek elementu dokładnie w punkcie kotwicy");
        }
        y += 3 * (cell + 2) + 6;
    }

    {
        std::vector<std::string> values{ "" }, labels{ "(ekran)" };
        const std::vector<int> descendants = uiDescendants(*doc, selected);
        for (int i = 0; i < doc->entityCount(); i++)
        {
            const Json& other = doc->entityAt(i);
            if (i == selected || !isUi(other) || other["ui"]["type"].asString() != "panel") continue;
            if (std::find(descendants.begin(), descendants.end(), i) != descendants.end()) continue;
            const std::string name = other["name"].asString();
            if (name.empty() || std::find(values.begin(), values.end(), name) != values.end()) continue;
            values.push_back(name);
            labels.push_back(name);
        }
        const std::string current = e["ui"]["parent"].asString();
        int index = 0;
        for (size_t i = 0; i < values.size(); i++)
            if (values[i] == current) index = int(i);
        if (!current.empty() && index == 0)
        {
            values.push_back(current);
            labels.push_back(current + " (brak)");
            index = int(values.size()) - 1;
        }
        const Rect f = rec("parent", row("Panel"));
        if (ui.dropdown(id("parent"), f, index, labels) && index >= 0)
        {
            Rect base{ 0, 0, float(doc->viewWidth()), float(doc->viewHeight()) };
            for (const UiBox& other : boxes)
                if (!values[size_t(index)].empty() && doc->entityAt(other.index)["name"].asString() == values[size_t(index)])
                {
                    base = other.rect;
                    // Dziecko rysuje się nad panelem
                    const int layer = doc->entityAt(other.index)["layer"].asInt(0);
                    if (e["layer"].asInt(0) < layer) e.set("layer", layer);
                }
            keepPosition(base, e["ui"]["anchor"].asString("top-left"));
            if (index == 0) eraseNested(e, "ui", "parent");
            else setNested(e, "ui", "parent", values[size_t(index)]);
            scene.touch();
        }
        ui.tooltip(f, "Element w panelu przesuwa się i znika razem z nim");
    }

    {
        std::vector<std::string> values{ "" }, labels{ "(jak scena)" };
        for (const std::string& t : uiThemes())
        {
            values.push_back(t);
            labels.push_back(t);
        }
        choice("theme", "Motyw", values, labels, "", true);
    }
    check("enabled", "Aktywny", true);

    if (type == "button" || type == "label" || type == "panel" || type == "input")
        choice("align", "Wyrównanie", { "left", "center", "right" }, { "Do lewej", "Na środku", "Do prawej" },
            type == "input" ? "left" : "center", false);
    if (type == "slider" || type == "progress")
    {
        const double low = e["ui"]["min"].asNumber(0), high = std::max(low, e["ui"]["max"].asNumber(1));
        number("value", "Wartość", low, 0.01, low, high);
        number("min", "Minimum", 0, 0.1, -1e9, high);
        number("max", "Maksimum", 1, 0.1, low, 1e9);
        if (type == "slider") number("step", "Krok", 0, 0.01, 0, 1e9);
    }
    if (type == "checkbox" || type == "toggle") check("checked", "Zaznaczony (checked)", false);
    if (type == "input") textValue("placeholder", "Podpowiedź");
    if (type == "image" || type == "button" || type == "panel")
    {
        const std::string current = e["ui"]["image"].asString();
        std::vector<std::string> values{ "" }, labels{ "(brak)" };
        std::vector<std::string> images_ = doc->imagePaths();
        if (!current.empty() && std::find(images_.begin(), images_.end(), current) == images_.end()) images_.push_back(current);
        for (const std::string& p : images_)
        {
            values.push_back(p);
            labels.push_back(p);
        }
        choice("image", "Obraz", values, labels, "", true);
    }
    if (type == "dropdown" || type == "list")
    {
        std::vector<std::string> items;
        for (const Json& item : e["ui"]["items"].items()) items.push_back(item.asString());
        bool changed = false;
        int remove = -1;
        ui::drawText(c, x, y + 2, "Pozycje listy", ui.theme.textDim);
        y += 22;
        for (size_t i = 0; i < items.size() && i < 64; i++)
        {
            const std::string key = "item." + std::to_string(i);
            changed |= ui.textField(id(key), rec(key, { x, y, w - 30, kField }), items[i]);
            const Rect trash{ x + w - 26, y, 26, kField };
            rec(key + ".remove", trash);
            if (iconButton(ui, id(key + ".remove"), trash, Icon::Trash, "", "Usuń pozycję")) remove = int(i);
            y += kRow;
        }
        const Rect add{ x, y, w, kField };
        rec("item.add", add);
        if (iconButton(ui, id("item.add"), add, Icon::Plus, "Dodaj pozycję", ""))
        {
            items.push_back("Pozycja " + std::to_string(items.size() + 1));
            changed = true;
        }
        y += kRow;
        if (remove >= 0)
        {
            items.erase(items.begin() + remove);
            changed = true;
            generation++; // pola poniżej przesunęły się
        }
        if (changed)
        {
            Json list = Json::array();
            for (const std::string& item : items) list.push(item);
            setNested(e, "ui", "items", std::move(list));
            const int chosen = e["ui"]["selected"].asInt(0);
            if (chosen >= int(items.size())) setNested(e, "ui", "selected", int(items.size()) - 1);
            scene.touch();
        }
        std::vector<std::string> labels{ "(nic)" };
        labels.insert(labels.end(), items.begin(), items.end());
        int index = std::clamp(e["ui"]["selected"].asInt(0), -1, int(items.size()) - 1) + 1;
        if (ui.dropdown(id("selected"), rec("selected", row("Wybrana")), index, labels) && index >= 0)
        {
            setNested(e, "ui", "selected", index - 1);
            scene.touch();
        }
    }

    y += 4;
    ui::drawText(c, x, y + 2, "Kolory i ramka", ui.theme.accent, ui::SmallSize);
    y += 22;
    const std::pair<const char*, const char*> colors[] = { { "background", "Tło" }, { "hover", "Pod myszą" },
        { "pressed", "Wciśnięty" }, { "border", "Ramka" } };
    const char* const initial[] = { "#1e3a5f", "#2b5486", "#14283f", "#ffffff" };
    for (int i = 0; i < 4; i++)
        optionalColor(e, "ui", colors[i].first, id(colors[i].first), std::string("ui.") + colors[i].first,
            row(colors[i].second), view_, initial[i]);
    number("borderWidth", "Grubość ramki", 0, 0.1, 0, 64);
    {
        const Rect f = row("Zaokrąglenie");
        if (!e["ui"].has("radius"))
        {
            rec("radius", f);
            if (ui.button(id("radius.theme"), f, "z motywu"))
            {
                setNested(e, "ui", "radius", 8);
                scene.touch();
            }
        }
        else
        {
            double value = e["ui"]["radius"].asNumber(8);
            if (ui.numberField(id("radius"), rec("radius", { f.x, f.y, f.w - 28, f.h }), value, 0.2))
            {
                setNested(e, "ui", "radius", std::clamp(value, 0.0, 512.0));
                scene.touch();
            }
            if (ui.button(id("radius.clear"), rec("radius.clear", { f.x + f.w - 24, f.y, 24, f.h }), "×"))
            {
                eraseNested(e, "ui", "radius");
                scene.touch();
            }
        }
    }
}
