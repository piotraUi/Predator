// Interfejs gry: układ, mysz, klawiatura, zdarzenia i animacje.
#include "gui.h"
#include <algorithm>
#include <cmath>
#include <unordered_map>

namespace wn::runtime
{
    using script::Value;

    const std::vector<std::string>& uiTypeNames()
    {
        static const std::vector<std::string> names = { "button", "label", "panel", "image", "slider", "checkbox",
            "progress", "input", "toggle", "dropdown", "list" };
        return names;
    }

    const std::vector<std::string>& uiAnchorNames()
    {
        // kolejność: wierszami po trzy (używana przy wyliczaniu położenia)
        static const std::vector<std::string> names = { "top-left", "top", "top-right", "left", "center", "right",
            "bottom-left", "bottom", "bottom-right" };
        return names;
    }

    void UiData::clampValue()
    {
        const double top = std::max(min, max);
        if (step > 0 && value < top) value = min + std::floor((value - min) / step + 0.5) * step;
        value = std::clamp(value, min, top);
        selected = std::clamp(selected, -1, int(items.size()) - 1);
    }

    namespace
    {
        constexpr size_t MaxInputBytes = 1000;

        bool interactive(UiType t)
        {
            return t == UiType::Button || t == UiType::Slider || t == UiType::Checkbox || t == UiType::Input
                || t == UiType::Toggle || t == UiType::Dropdown || t == UiType::List;
        }

        size_t previousChar(const std::string& s, size_t at)
        {
            if (at == 0) return 0;
            do { --at; } while (at > 0 && (static_cast<unsigned char>(s[at]) & 0xC0) == 0x80);
            return at;
        }

        size_t nextChar(const std::string& s, size_t at)
        {
            if (at >= s.size()) return s.size();
            utf8Next(s, at);
            return std::min(at, s.size());
        }

        // Kursor zawsze na granicy znaku, także po zmianie tekstu przez skrypt
        size_t caretOf(const Entity& e)
        {
            size_t c = std::min(e.ui->caret, e.text.size());
            while (c > 0 && c < e.text.size() && (static_cast<unsigned char>(e.text[c]) & 0xC0) == 0x80) --c;
            return c;
        }

        // Przewija listę tak, żeby pozycja 'index' była widoczna
        void reveal(UiData& u, int index, int rows)
        {
            if (index >= 0)
            {
                if (index < u.scroll) u.scroll = index;
                if (index >= u.scroll + rows) u.scroll = index - rows + 1;
            }
            u.scroll = std::clamp(u.scroll, 0, std::max(0, int(u.items.size()) - rows));
        }

        double approach(double value, double target, double rate)
        {
            const double next = value + (target - value) * std::min(1.0, Step * rate);
            return std::abs(next - target) < 0.004 ? target : next;
        }
    }

    namespace gui
    {
        double fraction(const UiData& u)
        {
            return u.max > u.min ? std::clamp((u.value - u.min) / (u.max - u.min), 0.0, 1.0) : 0.0;
        }

        Track sliderTrack(World& world, const UiItem& item)
        {
            const Entity& e = *item.e;
            Track t;
            t.knob = std::clamp(item.r.h * 0.32f, 6.0f, 14.0f);
            if (!e.text.empty())
                t.labelWidth = std::min(item.r.w * 0.55f, world.textWidth(e.text, e.textSize, fontOf(world, e)) + 14);
            t.x0 = item.r.x + t.labelWidth + t.knob + 2;
            t.x1 = std::max(t.x0 + 1, item.r.x + item.r.w - t.knob - 2);
            return t;
        }

        float rowHeight(const Entity& e)
        {
            return std::floor(float(std::max(24.0, std::min(e.textSize, 8.0) * 16 * 1.75)));
        }

        int listRows(const UiItem& item)
        {
            return std::max(1, int((item.r.h - 2 * ListPad) / rowHeight(*item.e)));
        }

        Popup popupOf(World& world, const UiItem& item)
        {
            Popup p;
            p.row = rowHeight(*item.e);
            const float screen = float(world.config.height);
            const int fit = std::max(1, int((screen - 2 * ListPad - 8) / p.row));
            p.rows = std::max(1, std::min({ int(item.e->ui->items.size()), fit, 8 }));
            const float h = p.rows * p.row + 2 * ListPad;
            float y = item.r.y + item.r.h + 4;
            if (y + h > screen) y = item.r.y - h - 4;
            if (y < 0) y = std::max(0.0f, screen - h);
            p.r = { item.r.x, std::floor(y), item.r.w, h };
            return p;
        }

        float inputScroll(World& world, const UiItem& item, size_t caret)
        {
            const Entity& e = *item.e;
            const float before = world.textWidth(e.text.substr(0, caret), e.textSize, fontOf(world, e));
            return std::max(0.0f, before - (item.r.w - 2 * InputPad - 2));
        }
    }

    EntityPtr World::uiParent(Entity& e)
    {
        UiData& u = *e.ui;
        if (u.parent.empty()) return nullptr;
        if (u.parentId) return findById(u.parentId);
        for (const auto& p : entities)
            if (p.get() != &e && p->ui && p->ui->type == UiType::Panel && p->name == u.parent && !p->removed)
            {
                u.parentId = p->id;
                return p;
            }
        if (!u.parentWarned)
        {
            u.parentWarned = true;
            warnOnce("ostrzeżenie: obiekt '" + e.name + "': nie ma panelu nadrzędnego '" + u.parent + "'");
        }
        return nullptr;
    }

    std::vector<UiItem> World::uiLayout()
    {
        std::vector<UiItem> out;
        std::unordered_map<uint64_t, EntityPtr> panels;
        std::unordered_map<std::string, uint64_t> byName;
        std::vector<EntityPtr> elements;
        for (const auto& e : entities)
        {
            if (!e->ui || !e->alive) continue;
            elements.push_back(e);
            if (e->ui->type == UiType::Panel)
            {
                panels[e->id] = e;
                byName.emplace(e->name, e->id);
            }
        }
        if (elements.empty()) return out;
        std::stable_sort(elements.begin(), elements.end(),
            [](const EntityPtr& a, const EntityPtr& b) { return a->layer < b->layer; });

        std::unordered_map<uint64_t, std::vector<EntityPtr>> children;
        std::vector<EntityPtr> roots;
        for (const auto& e : elements)
        {
            UiData& u = *e->ui;
            if (!u.parent.empty() && !u.parentId)
            {
                const auto found = byName.find(u.parent);
                if (found != byName.end() && found->second != e->id) u.parentId = found->second;
                else uiParent(*e); // ostrzeżenie
            }
            if (u.parentId && panels.count(u.parentId)) children[u.parentId].push_back(e);
            else roots.push_back(e);
        }

        // Przejście w głąb bez rekurencji: dzieci zawsze nad swoim panelem
        struct Pending { EntityPtr e; Rect base; bool enabled; };
        std::vector<Pending> stack;
        const Rect screen{ 0, 0, float(config.width), float(config.height) };
        for (auto it = roots.rbegin(); it != roots.rend(); ++it) stack.push_back({ *it, screen, true });
        while (!stack.empty())
        {
            const Pending p = stack.back();
            stack.pop_back();
            const Entity& e = *p.e;
            if (!e.visible) continue;
            const auto& names = uiAnchorNames();
            const int a = int(std::find(names.begin(), names.end(), e.ui->anchor) - names.begin()) % 9;
            const double cx = p.base.x + p.base.w * (a % 3) / 2.0 + std::clamp(e.x, -1e5, 1e5);
            const double cy = p.base.y + p.base.h * (a / 3) / 2.0 + std::clamp(e.y, -1e5, 1e5);
            const float w = float(std::min(e.w, 1e5)), h = float(std::min(e.h, 1e5));
            const Rect r{ float(std::floor(cx - w / 2 + 0.5)), float(std::floor(cy - h / 2 + 0.5)), std::floor(w + 0.5f),
                          std::floor(h + 0.5f) };
            const bool enabled = p.enabled && e.ui->enabled;
            out.push_back({ p.e, r, enabled });
            const auto found = children.find(e.id);
            if (found != children.end())
                for (auto it = found->second.rbegin(); it != found->second.rend(); ++it)
                    stack.push_back({ *it, r, enabled });
        }
        return out;
    }

    void World::uiFocus(const EntityPtr& e, bool keyboard)
    {
        if (!e || !e->ui)
        {
            uiFocused = 0;
            uiRing = typing = false;
            return;
        }
        if (uiFocused != e->id && e->ui->type == UiType::Input) e->ui->caret = e->text.size();
        uiFocused = e->id;
        uiRing = keyboard;
        typing = e->ui->type == UiType::Input;
    }

    void World::uiStep()
    {
        for (bool& b : consumedMouse) b = false;
        for (bool& b : consumedKeys) b = false;
        overUi = false;
        const std::vector<UiItem> items = uiLayout();
        if (items.empty())
        {
            uiFocused = uiHovered = uiActive = uiOpen = 0;
            uiRing = typing = capturedMouse = false;
            return;
        }

        auto indexOf = [&items](uint64_t id) {
            if (id)
                for (int i = 0; i < int(items.size()); i++)
                    if (items[i].e->id == id) return i;
            return -1;
        };
        auto scripted = [this](const Entity& e, const char* function) {
            return e.instance && engine->has(*e.instance, function);
        };
        auto emit = [this](const EntityPtr& e, const char* name, Value value = Value()) {
            if (uiEvents.size() < 256) uiEvents.push_back({ e, name, std::move(value) });
        };
        auto blocks = [&scripted](const Entity& e) {
            const UiType t = e.ui->type;
            if (t == UiType::Label || t == UiType::Progress)
                return !e.ui->background.empty() || scripted(e, "on_click");
            return true;
        };
        auto focusable = [&scripted](const UiItem& item) {
            return item.enabled && (interactive(item.e->ui->type) || scripted(*item.e, "on_click"));
        };
        auto select = [&emit](const EntityPtr& e, int index) {
            UiData& u = *e->ui;
            if (index < 0 || index >= int(u.items.size()) || index == u.selected) return;
            u.selected = index;
            emit(e, "change", Value(index));
        };
        auto activate = [&](const UiItem& item) {
            const EntityPtr& e = item.e;
            UiData& u = *e->ui;
            u.pressT = std::max(u.pressT, 0.8);
            switch (u.type)
            {
            case UiType::Checkbox:
            case UiType::Toggle:
                u.checked = !u.checked;
                emit(e, "click");
                emit(e, "change", Value(u.checked));
                break;
            case UiType::Dropdown:
                emit(e, "click");
                if (!u.items.empty())
                {
                    uiOpen = e->id;
                    u.highlight = std::max(0, u.selected);
                    reveal(u, u.highlight, gui::popupOf(*this, item).rows);
                }
                break;
            case UiType::Slider:
            case UiType::Input:
                break;
            default:
                emit(e, "click");
                break;
            }
        };
        auto setSlider = [&](const UiItem& item, double value) {
            UiData& u = *item.e->ui;
            const double before = u.value;
            u.value = value;
            u.clampValue();
            if (u.value != before) emit(item.e, "change", Value(u.value));
        };
        auto dragSlider = [&](const UiItem& item) {
            const gui::Track t = gui::sliderTrack(*this, item);
            const UiData& u = *item.e->ui;
            const double f = std::clamp(double(input.mouseX - t.x0) / (t.x1 - t.x0), 0.0, 1.0);
            setSlider(item, u.min + f * (u.max - u.min));
        };

        // Tryb menu: nie ma świata, którym steruje się klawiaturą
        bool menu = gamePaused;
        if (!menu)
            menu = std::none_of(entities.begin(), entities.end(),
                [](const EntityPtr& e) { return e->alive && !e->ui && e->body != BodyType::None; });

        // ---- mysz ----
        const float mx = input.mouseX, my = input.mouseY;
        const bool moved = mx != uiMouseX || my != uiMouseY;
        uiMouseX = mx;
        uiMouseY = my;

        int open = indexOf(uiOpen);
        if (open >= 0 && (!items[open].enabled || items[open].e->ui->items.empty())) open = -1;
        if (open < 0) uiOpen = 0;
        gui::Popup popup;
        if (open >= 0) popup = gui::popupOf(*this, items[open]);
        const bool onPopup = open >= 0 && popup.r.contains(mx, my);

        int hit = -1;
        if (onPopup) hit = open;
        else
            for (int i = int(items.size()) - 1; i >= 0; i--)
                if (items[i].r.contains(mx, my) && blocks(*items[i].e)) { hit = i; break; }
        overUi = hit >= 0;
        const bool anyPress = input.mousePressed[0] || input.mousePressed[1] || input.mousePressed[2];
        for (int b = 0; b < 3; b++)
            if (input.mousePressed[b] && (overUi || open >= 0)) consumedMouse[b] = true;
        if (anyPress) uiMouseLast = true;
        for (Key k : { Key::Up, Key::Down, Key::Left, Key::Right, Key::Tab, Key::Enter, Key::Space })
            if (input.pressed[int(k)]) uiMouseLast = false;

        const uint64_t hovered = hit >= 0 && items[hit].enabled ? items[hit].e->id : 0;
        if (hovered != uiHovered)
        {
            uiHovered = hovered;
            if (hovered && (interactive(items[hit].e->ui->type) || scripted(*items[hit].e, "on_hover")))
                emit(items[hit].e, "hover");
        }

        if (open >= 0)
        {
            UiData& u = *items[open].e->ui;
            if (input.wheel != 0 && onPopup) u.scroll -= int(input.wheel > 0 ? std::ceil(input.wheel) : std::floor(input.wheel));
            u.scroll = std::clamp(u.scroll, 0, std::max(0, int(u.items.size()) - popup.rows));
            int row = -1;
            if (onPopup)
            {
                const float offset = my - popup.r.y - gui::ListPad;
                if (offset >= 0 && offset < popup.rows * popup.row) row = u.scroll + int(offset / popup.row);
                if (row >= int(u.items.size())) row = -1;
            }
            if (row >= 0 && (moved || anyPress || input.wheel != 0)) u.highlight = row;
            if (anyPress)
            {
                if (input.mousePressed[0] && row >= 0) { select(items[open].e, row); uiOpen = 0; }
                else if (!onPopup) uiOpen = 0;
                uiActive = 0;
                capturedMouse = true;
            }
        }
        else if (input.mousePressed[0])
        {
            capturedMouse = overUi;
            uiActive = 0;
            uiRing = false;
            if (hit >= 0 && items[hit].enabled)
            {
                const UiItem& item = items[hit];
                UiData& u = *item.e->ui;
                uiActive = item.e->id;
                if (u.type == UiType::Input || (menu && interactive(u.type))) uiFocus(item.e, false);
                else uiFocus(nullptr, false);
                if (u.type == UiType::Input)
                {
                    // Kursor przy znaku najbliższym kliknięciu
                    const std::string& text = item.e->text;
                    const std::string fontId = gui::fontOf(*this, *item.e);
                    const float target = mx - item.r.x - gui::InputPad + gui::inputScroll(*this, item, caretOf(*item.e));
                    size_t best = 0;
                    float bestDistance = std::abs(target);
                    for (size_t at = 0; at < text.size() && at < MaxInputBytes;)
                    {
                        at = nextChar(text, at);
                        const float d = std::abs(textWidth(text.substr(0, at), item.e->textSize, fontId) - target);
                        if (d < bestDistance) { bestDistance = d; best = at; }
                    }
                    u.caret = best;
                }
                else if (u.type == UiType::Slider) dragSlider(item);
                else if (u.type == UiType::List)
                {
                    const float offset = my - item.r.y - gui::ListPad;
                    const int row = offset >= 0 ? u.scroll + int(offset / gui::rowHeight(*item.e)) : -1;
                    if (row >= u.scroll && row < u.scroll + gui::listRows(item)) select(item.e, row);
                }
            }
            else uiFocus(nullptr, false);
        }
        if (open < 0 && input.wheel != 0 && hit >= 0 && items[hit].e->ui->type == UiType::List && items[hit].enabled)
        {
            UiData& u = *items[hit].e->ui;
            u.scroll -= int(input.wheel > 0 ? std::ceil(input.wheel) : std::floor(input.wheel));
            reveal(u, -1, gui::listRows(items[hit]));
        }

        const int active = indexOf(uiActive);
        if (active >= 0 && items[active].enabled)
        {
            if (input.mouseDown[0] && items[active].e->ui->type == UiType::Slider) dragSlider(items[active]);
            if (input.mouseReleased[0] && hit == active) activate(items[active]);
        }
        if (!input.mouseDown[0])
        {
            uiActive = 0;
            // W klatce puszczenia przycisk nadal należy do interfejsu
            if (!input.mousePressed[0]) capturedMouse = false;
        }

        // ---- klawiatura ----
        auto down = [this](Key k) { return input.pressed[int(k)]; };
        auto repeat = [this](Key k) { return input.pressed[int(k)] || input.repeated[int(k)]; };
        auto consume = [this](Key k) { consumedKeys[int(k)] = true; };

        // Pełnoekranowy panel zasłania to, co pod nim (okna dialogowe, menu pauzy)
        int first = 0;
        for (int i = 0; i < int(items.size()); i++)
            if (items[i].e->ui->type == UiType::Panel && items[i].r.x <= 0 && items[i].r.y <= 0
                && items[i].r.x + items[i].r.w >= config.width && items[i].r.y + items[i].r.h >= config.height)
                first = i;
        std::vector<int> order;
        for (int i = first; i < int(items.size()); i++)
            if (focusable(items[i])) order.push_back(i);

        int focus = indexOf(uiFocused);
        if (focus >= 0 && (std::find(order.begin(), order.end(), focus) == order.end()
                           || (!menu && !uiRing && items[focus].e->ui->type != UiType::Input)))
            focus = -1;
        if (focus < 0 && uiFocused) uiFocus(nullptr, false);

        open = indexOf(uiOpen);
        if (open >= 0)
        {
            const UiItem& item = items[open];
            UiData& u = *item.e->ui;
            const int count = int(u.items.size());
            if (repeat(Key::Up) || repeat(Key::Down))
            {
                u.highlight = std::clamp(u.highlight + (repeat(Key::Down) ? 1 : -1), 0, count - 1);
                reveal(u, u.highlight, gui::popupOf(*this, item).rows);
            }
            if (down(Key::Enter) || down(Key::Space)) { select(item.e, u.highlight); uiOpen = 0; }
            if (down(Key::Escape) || down(Key::Tab)) uiOpen = 0;
            for (Key k : { Key::Up, Key::Down, Key::Left, Key::Right, Key::Enter, Key::Space, Key::Escape, Key::Tab })
                consume(k);
        }
        else
        {
            // Najbliższy element w danym kierunku; gdy brak, poprzedni albo następny w kolejności
            auto move = [&](int dx, int dy) {
                const Rect& from = items[focus].r;
                int best = -1;
                float bestScore = 1e30f;
                for (int i : order)
                {
                    if (i == focus) continue;
                    const Rect& to = items[i].r;
                    const float vx = to.x + to.w / 2 - from.x - from.w / 2, vy = to.y + to.h / 2 - from.y - from.h / 2;
                    const float along = vx * dx + vy * dy;
                    if (along < 1) continue;
                    // Odstęp w poprzek kierunku ruchu: zero, gdy elementy leżą w jednej kolumnie lub wierszu
                    const float gap = dx ? std::max({ 0.0f, to.y - from.y - from.h, from.y - to.y - to.h })
                                         : std::max({ 0.0f, to.x - from.x - from.w, from.x - to.x - to.w });
                    const float score = along + gap * 3 + std::abs(dx ? vy : vx) * 0.3f;
                    if (score < bestScore) { bestScore = score; best = i; }
                }
                if (best < 0)
                {
                    const int at = int(std::find(order.begin(), order.end(), focus) - order.begin());
                    const int n = int(order.size());
                    best = order[size_t((at + (dx + dy > 0 ? 1 : n - 1)) % n)];
                }
                focus = best;
                uiFocus(items[best].e, true);
            };

            bool isInput = focus >= 0 && items[focus].e->ui->type == UiType::Input;
            if (isInput)
            {
                const EntityPtr e = items[focus].e;
                std::string& text = e->text;
                size_t caret = caretOf(*e);
                const std::string before = text;
                for (size_t at = 0; at < input.text.size();)
                {
                    const uint32_t c = utf8Next(input.text, at);
                    if (c < 32 || c == 127) continue;
                    std::string piece;
                    utf8Append(piece, c);
                    if (text.size() + piece.size() > MaxInputBytes) break;
                    text.insert(caret, piece);
                    caret += piece.size();
                }
                if (repeat(Key::Backspace) && caret > 0)
                {
                    const size_t from = previousChar(text, caret);
                    text.erase(from, caret - from);
                    caret = from;
                }
                if (repeat(Key::Delete) && caret < text.size()) text.erase(caret, nextChar(text, caret) - caret);
                if (repeat(Key::Left)) caret = previousChar(text, caret);
                if (repeat(Key::Right)) caret = nextChar(text, caret);
                if (down(Key::Home)) caret = 0;
                if (down(Key::End)) caret = text.size();
                e->ui->caret = caret;
                if (text != before) emit(e, "change", Value(text));
                if (down(Key::Enter)) { emit(e, "submit", Value(text)); consume(Key::Enter); }
                if (down(Key::Escape)) { consume(Key::Escape); focus = -1; uiFocus(nullptr, false); isInput = false; }
            }

            if (down(Key::Tab) && !order.empty())
            {
                const bool back = input.down[int(Key::Shift)];
                const int n = int(order.size());
                int at = int(std::find(order.begin(), order.end(), focus) - order.begin());
                if (focus < 0) at = back ? n - 1 : 0;
                else at = (at + (back ? n - 1 : 1)) % n;
                focus = order[size_t(at)];
                uiFocus(items[focus].e, true);
                consume(Key::Tab);
                isInput = items[focus].e->ui->type == UiType::Input;
            }

            const std::pair<Key, std::pair<int, int>> arrows[] = {
                { Key::Up, { 0, -1 } }, { Key::Down, { 0, 1 } }, { Key::Left, { -1, 0 } }, { Key::Right, { 1, 0 } } };
            for (const auto& arrow : arrows)
            {
                const Key k = arrow.first;
                const int dx = arrow.second.first, dy = arrow.second.second;
                if (!repeat(k) || order.empty()) continue;
                if (focus < 0)
                {
                    if (!menu) continue;
                    const int under = indexOf(uiHovered);
                    focus = std::find(order.begin(), order.end(), under) != order.end() ? under
                        : (dx + dy > 0 ? order.front() : order.back());
                    uiFocus(items[focus].e, true);
                    consume(k);
                    continue;
                }
                consume(k);
                const UiItem& item = items[focus];
                UiData& u = *item.e->ui;
                if (u.type == UiType::Input && dx != 0) continue; // ruch kursora obsłużony wyżej
                uiRing = true;
                if (u.type == UiType::Slider && dx != 0)
                {
                    const double amount = u.step > 0 ? u.step : (u.max - u.min) / 20;
                    setSlider(item, u.value + dx * amount);
                }
                else if (u.type == UiType::List && dy != 0 && u.selected + dy >= 0 && u.selected + dy < int(u.items.size()))
                {
                    select(item.e, u.selected + dy);
                    reveal(u, u.selected, gui::listRows(item));
                }
                else move(dx, dy);
            }

            isInput = focus >= 0 && items[focus].e->ui->type == UiType::Input;
            if (focus >= 0 && !isInput && (down(Key::Enter) || down(Key::Space)) && !consumedKeys[int(Key::Enter)])
            {
                uiRing = true;
                activate(items[focus]);
                consume(Key::Enter);
                consume(Key::Space);
            }
            if (focus >= 0 && !menu && down(Key::Escape))
            {
                uiFocus(nullptr, false);
                consume(Key::Escape);
            }
        }
        focus = indexOf(uiFocused);
        typing = focus >= 0 && items[focus].e->ui->type == UiType::Input;

        // ---- animacje ----
        std::set<uint64_t> shown;
        for (const UiItem& item : items)
        {
            UiData& u = *item.e->ui;
            const uint64_t id = item.e->id;
            shown.insert(id);
            const bool ring = uiRing && !uiMouseLast;
            const bool focused = uiFocused == id && (ring || u.type == UiType::Input);
            const double hover = item.enabled && (uiHovered == id || (focused && ring)) ? 1 : 0;
            const double press = item.enabled && uiActive == id && input.mouseDown[0]
                && (uiHovered == id || u.type == UiType::Slider) ? 1 : 0;
            const double on = u.checked ? 1 : 0, opened = uiOpen == id ? 1 : 0, value = gui::fraction(u);
            if (!u.animated)
            {
                u.onT = on;
                u.shown = value;
                u.animated = true;
            }
            u.hoverT = approach(u.hoverT, hover, 14);
            u.pressT = approach(u.pressT, press, press > u.pressT ? 30 : 12);
            u.focusT = approach(u.focusT, focused ? 1 : 0, 18);
            u.onT = approach(u.onT, on, 16);
            u.openT = approach(u.openT, opened, 22);
            u.shown = approach(u.shown, value, 10);
        }
        for (const auto& e : entities)
            if (e->ui && !shown.count(e->id)) e->ui->hoverT = e->ui->pressT = e->ui->focusT = e->ui->openT = 0;
    }

    void World::uiDispatch()
    {
        std::vector<UiEvent> events;
        events.swap(uiEvents);
        for (const UiEvent& event : events)
        {
            if (interrupted()) break;
            const EntityPtr e = event.element.lock();
            if (!e || e->removed) continue;
            const std::string name = event.name;
            std::vector<Value> args;
            if (name == "change" || name == "submit") args.push_back(event.value);
            if (!e->started) { attachScript(e); startEntity(e); }
            invoke(e, ("on_" + name).c_str(), std::move(args));
            if (name != "hover" && !interrupted())
                invokeScene("on_ui", { hostValue(e), Value(name), event.value });
        }
    }
}
