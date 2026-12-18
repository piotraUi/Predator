#include "ui_internal.h"
#include "text_util.h"
#include <cstdio>
#include <cstdlib>

namespace wn::ui
{
    using namespace detail;

    namespace detail
    {
        void box(Canvas& canvas, Rect r, float radius, Color fill, Color border)
        {
            canvas.fillRoundRect(r, radius, border);
            canvas.fillRoundRect(inset(r, 1), radius - 1, fill);
        }


    }

    namespace
    {
        constexpr float ItemHeight = 26;
        constexpr int MaxItems = 12;
        constexpr int PaletteColumns = 8;
        constexpr float SwatchStep = 24;
        constexpr float ScrollBarWidth = 10;
        constexpr float WheelStep = 48;
        constexpr float DragThreshold = 3;
        constexpr double TooltipDelay = 0.5;

        const uint32_t palette[] = {
            0xffffff, 0xd1d5db, 0x9ca3af, 0x6b7280, 0x4b5563, 0x374151, 0x1f2937, 0x000000,
            0xfca5a5, 0xfdba74, 0xfde047, 0x86efac, 0x67e8f9, 0x93c5fd, 0xc4b5fd, 0xf9a8d4,
            0xef4444, 0xf97316, 0xeab308, 0x22c55e, 0x06b6d4, 0x3b82f6, 0x8b5cf6, 0xec4899,
            0xb91c1c, 0xc2410c, 0xa16207, 0x15803d, 0x0e7490, 0x1d4ed8, 0x6d28d9, 0xbe185d,
            0x7f1d1d, 0x7c2d12, 0x78350f, 0x14532d, 0x164e63, 0x1e3a8a, 0x4c1d95, 0x831843 };
        constexpr int PaletteSize = int(sizeof(palette) / sizeof(palette[0]));

        Color paletteColor(int i)
        {
            const uint32_t v = palette[i];
            return { uint8_t(v >> 16), uint8_t(v >> 8), uint8_t(v), 255 };
        }

        Rect paletteCell(Rect popup, int i)
        {
            return { popup.x + 8 + float(i % PaletteColumns) * SwatchStep, popup.y + 8 + float(i / PaletteColumns) * SwatchStep, 20, 20 };
        }

        float textY(Rect r) { return std::floor(r.y + (r.h - RowH) / 2); }

        void centeredText(Canvas& canvas, Rect r, const std::string& text, Color c)
        {
            const std::string shown = ellipsize(text, r.w - 8);
            const float w = textWidth(shown);
            drawText(canvas, std::floor(r.x + (r.w - w) / 2), textY(r), shown, c);
        }

        // Prostokąt popupu pod kotwicą, a gdy brak miejsca - nad nią
        Rect placePopup(Rect anchor, float w, float h, float screenW, float screenH)
        {
            float x = std::max(2.0f, std::min(anchor.x, screenW - w - 2));
            float y = anchor.y + anchor.h + 3;
            if (y + h > screenH - 2)
                y = anchor.y - h - 3 >= 2 ? anchor.y - h - 3 : std::max(2.0f, screenH - h - 2);
            return { std::floor(x), std::floor(y), w, h };
        }

        std::string formatNumber(double v)
        {
            if (v == 0) return "0";
            char buffer[40];
            std::snprintf(buffer, sizeof buffer, "%.10g", v);
            return buffer;
        }

        bool parseNumber(std::string text, double& out)
        {
            for (char& c : text)
                if (c == ',') c = '.'; // polski separator dziesiętny
            const char* begin = text.c_str();
            char* end = nullptr;
            const double v = std::strtod(begin, &end);
            if (end == begin) return false;
            while (*end == ' ') end++;
            if (*end != '\0' || !std::isfinite(v)) return false;
            out = v;
            return true;
        }

        // Granica znaków w jednoliniowym tekście najbliższa współrzędnej x
        size_t fieldPosition(const std::string& s, float x)
        {
            const Font& font = interfaceFont();
            size_t pos = 0;
            float before = 0;
            while (pos < s.size())
            {
                const size_t next = nextChar(s, pos);
                const float after = font.width(s.substr(0, next), TextSize);
                if (x < (before + after) / 2) break;
                before = after;
                pos = next;
            }
            return pos;
        }
    }

    // ---------------------------------------------------------------- stan wspólny

    bool Context::Impl::hovered(Rect r) const
    {
        if (popup.kind != Popup::Kind::None) return false;
        return mouseIn(r) && (clips.empty() || mouseIn(clips.back()));
    }

    int Context::Impl::countClick(const std::string& id)
    {
        const bool again = id == lastClickId && time - lastClickTime < 0.4
            && std::fabs(in.mouseX - lastClickX) < 5 && std::fabs(in.mouseY - lastClickY) < 5;
        clickCount = again ? clickCount + 1 : 1;
        lastClickId = id;
        lastClickTime = time;
        lastClickX = in.mouseX;
        lastClickY = in.mouseY;
        return clickCount;
    }

    Context::Impl::Interaction Context::Impl::interact(const std::string& id, Rect r, bool enabled)
    {
        Interaction result;
        if (!enabled)
        {
            if (active == id) active.clear();
            return result;
        }
        result.hover = hovered(r) && (active.empty() || active == id);
        if (result.hover && in.mousePressed[0])
        {
            active = id;
            result.pressed = true;
        }
        if (active == id)
        {
            activeSeen = true;
            result.held = in.mouseDown[0] || result.pressed;
            if (in.mouseReleased[0])
            {
                result.clicked = result.hover;
                result.held = false;
                active.clear();
            }
            else if (!result.held) active.clear(); // zgubione zwolnienie przycisku
        }
        return result;
    }

    void Context::Impl::blur()
    {
        if (focus.empty()) return;
        if (!codes.count(focus)) pending[focus] = { edit.buffer, edit.original, frame };
        focus.clear();
    }

    void Context::Impl::takeFocus(const std::string& id)
    {
        if (focus != id) blur();
        focus = id;
        focusSeen = true;
    }

    void Context::Impl::consumeMouse()
    {
        for (int i = 0; i < 3; i++) in.mousePressed[i] = in.mouseReleased[i] = in.mouseDown[i] = false;
    }

    void Context::Impl::consumeKey(Key k) { in.pressed[int(k)] = in.repeated[int(k)] = false; }

    // ---------------------------------------------------------------- pole tekstowe

    void Context::Impl::fieldInput(const std::string& id, Rect inner, bool& commit, bool& cancel)
    {
        LineEdit& e = edit;
        std::string& s = e.buffer;
        auto selBegin = [&] { return std::min(e.cursor, e.anchor); };
        auto selEnd = [&] { return std::max(e.cursor, e.anchor); };
        auto move = [&](size_t pos, bool extend)
        {
            e.cursor = pos;
            if (!extend) e.anchor = pos;
            e.activity = time;
        };
        auto replace = [&](size_t begin, size_t end, const std::string& with)
        {
            s.replace(begin, end - begin, with);
            move(begin + with.size(), false);
        };

        if (active == id && e.dragMode != 0)
        {
            const size_t pos = fieldPosition(s, in.mouseX - inner.x + e.scroll);
            if (e.dragMode == 1)
            {
                if (pos != e.dragBegin) { e.anchor = e.dragBegin; e.cursor = pos; }
                else if (e.dragEnd == 0) e.cursor = e.anchor = pos;
            }
            else if (e.dragMode == 2)
            {
                size_t begin, end;
                wordAt(s, pos, begin, end);
                if (begin < e.dragBegin) { e.anchor = e.dragEnd; e.cursor = begin; }
                else { e.anchor = e.dragBegin; e.cursor = std::max(end, e.dragEnd); }
            }
        }

        const bool ctrl = shortcutDown(in);
        const bool shift = in.isDown(Key::Shift);
        if (!ctrl && !in.text.empty())
        {
            const std::string typed = sanitize(in.text, false);
            if (!typed.empty()) replace(selBegin(), selEnd(), typed);
        }

        if (keyHit(in, Key::Left))
        {
            if (!shift && e.cursor != e.anchor) move(selBegin(), false);
            else move(ctrl ? wordLeft(s, e.cursor) : prevChar(s, e.cursor), shift);
        }
        if (keyHit(in, Key::Right))
        {
            if (!shift && e.cursor != e.anchor) move(selEnd(), false);
            else move(ctrl ? wordRight(s, e.cursor) : nextChar(s, e.cursor), shift);
        }
        if (keyHit(in, Key::Home)) move(0, shift);
        if (keyHit(in, Key::End)) move(s.size(), shift);
        if (keyHit(in, Key::Backspace))
        {
            if (e.cursor != e.anchor) replace(selBegin(), selEnd(), "");
            else if (e.cursor > 0) replace(ctrl ? wordLeft(s, e.cursor) : prevChar(s, e.cursor), e.cursor, "");
        }
        if (keyHit(in, Key::Delete))
        {
            if (e.cursor != e.anchor) replace(selBegin(), selEnd(), "");
            else if (e.cursor < s.size()) replace(e.cursor, ctrl ? wordRight(s, e.cursor) : nextChar(s, e.cursor), "");
        }
        if (ctrl)
        {
            if (keyHit(in, Key::A)) { e.anchor = 0; e.cursor = s.size(); }
            if ((keyHit(in, Key::C) || keyHit(in, Key::X)) && e.cursor != e.anchor)
            {
                clipboardSet(s.substr(selBegin(), selEnd() - selBegin()));
                if (keyHit(in, Key::X)) replace(selBegin(), selEnd(), "");
            }
            if (keyHit(in, Key::V))
            {
                std::string pasted = clipboardGet();
                while (!pasted.empty() && (pasted.back() == '\n' || pasted.back() == '\r')) pasted.pop_back();
                pasted = sanitize(pasted, false);
                if (!pasted.empty()) replace(selBegin(), selEnd(), pasted);
            }
        }

        if (keyHit(in, Key::Escape)) { cancel = true; consumeKey(Key::Escape); }
        else
        {
            if (keyHit(in, Key::Enter)) { commit = true; consumeKey(Key::Enter); }
            if (keyHit(in, Key::Tab)) { commit = true; consumeKey(Key::Tab); }
        }
    }

    bool Context::Impl::field(const Theme& theme, const std::string& id, Rect r, const std::string& current, std::string& result, bool invalid)
    {
        bool committed = false;
        const auto waiting = pending.find(id);
        if (waiting != pending.end())
        {
            // Zmiana wartości z zewnątrz ma pierwszeństwo przed porzuconą edycją
            if (waiting->second.buffer != waiting->second.original && current == waiting->second.original)
            {
                result = waiting->second.buffer;
                committed = true;
            }
            pending.erase(waiting);
        }
        std::string shown = committed ? result : current;
        const Rect inner{ r.x + 6, r.y, std::max(1.0f, r.w - 12), r.h };
        const bool hover = hovered(r) && (active.empty() || active == id);

        if (hover && in.mousePressed[0])
        {
            const bool fresh = focus != id;
            if (fresh)
            {
                takeFocus(id);
                edit = LineEdit();
                edit.buffer = edit.original = shown;
            }
            const size_t pos = fieldPosition(edit.buffer, in.mouseX - inner.x + edit.scroll);
            const int clicks = countClick(id);
            edit.dragMode = 1;
            edit.dragBegin = pos;
            edit.dragEnd = fresh ? 1 : 0; // 1: kliknięcie bez ruchu zostawia zaznaczone wszystko
            if (fresh)
            {
                edit.anchor = 0;
                edit.cursor = edit.buffer.size();
            }
            else if (clicks == 2)
            {
                wordAt(edit.buffer, pos, edit.dragBegin, edit.dragEnd);
                edit.dragMode = 2;
                edit.anchor = edit.dragBegin;
                edit.cursor = edit.dragEnd;
            }
            else if (clicks >= 3)
            {
                edit.dragMode = 3;
                edit.anchor = 0;
                edit.cursor = edit.buffer.size();
            }
            else
            {
                edit.cursor = pos;
                if (in.isDown(Key::Shift)) edit.dragBegin = edit.anchor;
                else edit.anchor = pos;
            }
            edit.activity = time;
            active = id;
        }
        if (active == id) activeSeen = true;

        const bool focused = focus == id;
        if (focused)
        {
            focusSeen = true;
            focusRect = visible(r);
            if (edit.buffer == edit.original && shown != edit.original)
            {
                edit.buffer = edit.original = shown;
                edit.cursor = edit.anchor = edit.buffer.size();
            }
            bool commit = false, cancel = false;
            fieldInput(id, inner, commit, cancel);
            if (commit || cancel)
            {
                if (commit && edit.buffer != edit.original)
                {
                    result = edit.buffer;
                    committed = true;
                }
                shown = committed ? result : edit.original;
                focus.clear();
            }
        }
        if (active == id && !in.mouseDown[0]) active.clear();

        const bool editing = focus == id;
        Color border = editing ? theme.accent : hover ? theme.widgetHover : theme.border;
        if (invalid && !editing) border = theme.error;
        box(*canvas, r, Radius, mix(theme.background, theme.panel, 0.25f), border);
        canvas->pushClip({ inner.x - 1, inner.y + 1, inner.w + 2, inner.h - 2 });
        if (editing)
        {
            const std::string& s = edit.buffer;
            auto xOf = [&](size_t pos) { return interfaceFont().width(s.substr(0, pos), TextSize); };
            const float caret = xOf(edit.cursor), total = xOf(s.size());
            if (caret - edit.scroll > inner.w - 2) edit.scroll = caret - inner.w + 2;
            if (caret < edit.scroll) edit.scroll = caret;
            edit.scroll = std::max(0.0f, std::min(edit.scroll, total - inner.w + 2));
            const float x = std::floor(inner.x - edit.scroll);
            if (edit.cursor != edit.anchor)
            {
                const float a = xOf(std::min(edit.cursor, edit.anchor)), b = xOf(std::max(edit.cursor, edit.anchor));
                canvas->fillRect({ std::floor(x + a), textY(r) - 1, std::ceil(b - a), RowH + 2 }, withAlpha(theme.widgetActive, 190));
            }
            drawText(*canvas, x, textY(r), s, theme.text);
            if (std::fmod(time - edit.activity, 1.0) < 0.55)
                canvas->fillRect({ std::floor(x + caret), textY(r) - 1, 2, RowH + 2 }, theme.accent);
        }
        else drawText(*canvas, inner.x, textY(r), ellipsize(shown, inner.w), theme.text);
        canvas->popClip();
        return committed;
    }

    // ---------------------------------------------------------------- warstwy na wierzchu

    void Context::Impl::drawPopup(const Theme& theme)
    {
        Canvas& c = *canvas;
        const Rect r = popup.rect;
        c.fillRoundRect({ r.x + 1, r.y + 4, r.w + 2, r.h + 2 }, Radius + 3, { 0, 0, 0, 60 });
        c.fillRoundRect({ r.x, r.y + 2, r.w, r.h }, Radius + 1, { 0, 0, 0, 70 });
        box(c, r, Radius + 1, theme.panelHeader, mix(theme.border, theme.accent, 0.3f));
        if (popup.kind == Popup::Kind::Dropdown)
        {
            const Rect list = inset(r, 4);
            c.pushClip(list);
            const bool scrolls = float(popup.items.size()) * ItemHeight > list.h + 0.5f;
            for (int i = 0; i < int(popup.items.size()); i++)
            {
                const Rect item{ list.x, list.y + float(i) * ItemHeight - popup.scroll, list.w - (scrolls ? 8 : 0), ItemHeight };
                if (!item.overlaps(list)) continue;
                if (i == popup.highlight) c.fillRoundRect(item, 4, theme.widgetHover);
                if (i == popup.selected) c.fillRoundRect({ item.x + 2, item.y + 5, 3, item.h - 10 }, 1.5f, theme.accent);
                drawText(c, item.x + 10, textY(item), ellipsize(popup.items[size_t(i)], item.w - 16), i == popup.selected ? theme.accent : theme.text);
            }
            if (scrolls)
            {
                const float content = float(popup.items.size()) * ItemHeight;
                const float length = std::max(16.0f, list.h * list.h / content);
                const float y = list.y + popup.scroll / (content - list.h) * (list.h - length);
                c.fillRoundRect({ list.x + list.w - 5, y, 4, length }, 2, theme.textDim);
            }
            c.popClip();
        }
        else if (popup.kind == Popup::Kind::Palette)
        {
            for (int i = 0; i < PaletteSize; i++)
            {
                const Rect cell = paletteCell(r, i);
                const Color color = paletteColor(i);
                const bool current = color.pack() == popup.current.pack();
                if (i == popup.highlight || current)
                    c.fillRoundRect(inset(cell, -2), 6, current ? theme.accent : theme.text);
                box(c, cell, 4, color, { 0, 0, 0, 120 });
            }
        }
    }

    void Context::Impl::drawTooltip(const Theme& theme)
    {
        if (!tipSeen) { tipText.clear(); return; }
        if (tipTime < TooltipDelay || tipText.empty() || popup.kind != Popup::Kind::None) return;
        const std::vector<std::string> lines = wrapLines(tipText, 420, SmallSize);
        float widest = 0;
        for (const auto& line : lines) widest = std::max(widest, textWidth(line, SmallSize));
        const float w = widest + 18, h = float(lines.size()) * 17 + 9;
        float x = in.mouseX + 12, y = in.mouseY + 20;
        x = std::max(2.0f, std::min(x, float(canvas->width()) - w - 2));
        if (y + h > float(canvas->height()) - 2) y = in.mouseY - h - 8;
        const Rect r{ std::floor(x), std::floor(std::max(2.0f, y)), w, h };
        canvas->fillRoundRect({ r.x + 1, r.y + 3, r.w, r.h }, Radius, { 0, 0, 0, 80 });
        box(*canvas, r, Radius, theme.panelHeader, mix(theme.border, theme.accent, 0.4f));
        for (size_t i = 0; i < lines.size(); i++)
            drawText(*canvas, r.x + 9, r.y + 5 + float(i) * 17, lines[i], theme.text, SmallSize);
    }

    bool Context::Impl::scrollbar(const Theme& theme, const std::string& id, Rect bar, bool vertical, float view, float content,
                                  float& offset, float& grab, bool handleInput, bool draw)
    {
        const float range = content - view;
        const float length = vertical ? bar.h : bar.w;
        if (range <= 0 || length <= 0) return false;
        const float thumb = std::min(length, std::max(24.0f, length * view / content));
        const float travel = std::max(1.0f, length - thumb);
        const float mouse = vertical ? in.mouseY - bar.y : in.mouseX - bar.x;
        if (handleInput)
        {
            if (active.empty() && in.mousePressed[0] && hovered(bar))
            {
                active = id;
                const float start = offset / range * travel;
                grab = mouse >= start && mouse < start + thumb ? mouse - start : thumb / 2;
            }
            if (active == id)
            {
                activeSeen = true;
                if (in.mouseDown[0] || in.mousePressed[0]) offset = std::max(0.0f, std::min(range, (mouse - grab) / travel * range));
                if (!in.mouseDown[0]) active.clear();
            }
        }
        if (draw)
        {
            const bool hot = active == id || (active.empty() && hovered(bar));
            const float start = std::floor(std::max(0.0f, std::min(range, offset)) / range * travel);
            canvas->fillRect(bar, withAlpha(theme.background, 110));
            const Rect t = vertical ? Rect{ bar.x + 2, bar.y + start + 1, bar.w - 4, thumb - 2 }
                                    : Rect{ bar.x + start + 1, bar.y + 2, thumb - 2, bar.h - 4 };
            canvas->fillRoundRect(t, 3, hot ? theme.accent : mix(theme.widgetHover, theme.textDim, 0.35f));
        }
        return active == id;
    }

    // ---------------------------------------------------------------- API

    Context::Context() : m_impl(std::make_unique<Impl>()) {}
    Context::~Context() = default;

    void Context::begin(Canvas& canvas, const InputState& input, float dt)
    {
        Impl& m = *m_impl;
        m.canvas = &canvas;
        m.in = input;
        m.dt = dt;
        m.time += dt;
        m.frame++;
        m.activeSeen = m.focusSeen = m.tipSeen = false;
        m.popup.seen = false;
        m.clips.clear();
        m.scrollStack.clear();
        // Kliknięcie poza popupem tylko go zamyka
        if (m.popup.kind != Impl::Popup::Kind::None)
        {
            if (keyHit(m.in, Key::Escape))
            {
                m.closePopup();
                m.consumeKey(Key::Escape);
            }
            else if (anyMousePressed(m.in) && !m.mouseIn(m.popup.rect))
            {
                m.closePopup();
                m.consumeMouse();
            }
        }
        m.popupWheel = 0;
        if (m.popup.kind != Impl::Popup::Kind::None) std::swap(m.popupWheel, m.in.wheel);
        // Utrata fokusu rozstrzygana tu, żeby nie zależała od kolejności widżetów
        if (!m.focus.empty() && anyMousePressed(m.in) && !m.mouseIn(m.focusRect)) m.blur();
    }

    void Context::end()
    {
        Impl& m = *m_impl;
        while (!m.scrollStack.empty()) endScroll();
        if (m.popup.kind != Impl::Popup::Kind::None)
        {
            if (!m.popup.seen) m.closePopup();
            else m.drawPopup(theme);
        }
        m.drawTooltip(theme);
        if (!m.activeSeen) m.active.clear();
        if (!m.focusSeen) m.focus.clear();
        for (auto it = m.pending.begin(); it != m.pending.end();)
        {
            if (it->second.frame < m.frame) it = m.pending.erase(it);
            else ++it;
        }
    }

    Canvas& Context::canvas() { return *m_impl->canvas; }
    const InputState& Context::input() const { return m_impl->in; }
    bool Context::hovered(Rect r) const { return m_impl->hovered(r); }
    bool Context::wantsKeyboard() const { return !m_impl->focus.empty(); }
    void Context::clearFocus() { m_impl->blur(); }
    void Context::cancelPress() { m_impl->active.clear(); }

    void Context::panel(Rect r, const std::string& title)
    {
        Canvas& c = canvas();
        c.fillRect(r, theme.panel);
        if (!title.empty())
        {
            c.fillRect({ r.x, r.y, r.w, 24 }, theme.panelHeader);
            c.fillRect({ r.x, r.y, r.w, 1 }, mix(theme.panelHeader, theme.text, 0.07f));
            c.fillRect({ r.x, r.y + 23, r.w, 1 }, theme.border);
            c.fillRoundRect({ r.x + 8, r.y + 6, 3, 12 }, 1.5f, theme.accent);
            drawText(c, r.x + 17, r.y + 4, ellipsize(title, r.w - 22, 13.5f), theme.text, 13.5f);
        }
        c.strokeRect(r, theme.border);
    }

    void Context::label(float x, float y, const std::string& text, Color c) { drawText(canvas(), x, y, text, c); }
    void Context::label(float x, float y, const std::string& text) { label(x, y, text, theme.text); }

    bool Context::button(const std::string& id, Rect r, const std::string& text, bool enabled)
    {
        const auto it = m_impl->interact(id, r, enabled);
        const bool down = it.held && it.hover;
        Color fill = down ? theme.widgetActive : it.hover ? theme.widgetHover : theme.widget;
        Color border = mix(fill, it.hover ? theme.accent : theme.text, it.hover ? 0.45f : 0.1f);
        Color text_ = theme.text;
        if (!enabled)
        {
            fill = mix(theme.widget, theme.panel, 0.65f);
            border = mix(theme.border, theme.panel, 0.5f);
            text_ = mix(theme.textDim, theme.panel, 0.3f);
        }
        box(canvas(), r, Radius, fill, border);
        if (enabled && !down && r.h > 12)
            canvas().fillRect({ r.x + Radius, r.y + 1, std::max(0.0f, r.w - 2 * Radius), 1 }, mix(fill, Color{ 255, 255, 255, 255 }, 0.09f));
        centeredText(canvas(), { r.x, r.y + (down ? 1.0f : 0.0f), r.w, r.h }, text, text_);
        return it.clicked;
    }

    bool Context::toggleButton(const std::string& id, Rect r, const std::string& text, bool active)
    {
        const auto it = m_impl->interact(id, r);
        Color fill = active ? theme.widgetActive : it.hover ? theme.widgetHover : theme.widget;
        if (active && it.hover) fill = mix(fill, theme.accent, 0.25f);
        if (it.held && it.hover) fill = mix(fill, theme.background, 0.2f);
        const Color border = active ? theme.accent : mix(fill, it.hover ? theme.accent : theme.text, it.hover ? 0.45f : 0.1f);
        box(canvas(), r, Radius, fill, border);
        centeredText(canvas(), r, text, active ? Color{ 255, 255, 255, 255 } : theme.text);
        return it.clicked;
    }

    bool Context::checkbox(const std::string& id, Rect r, const std::string& label, bool& value)
    {
        const auto it = m_impl->interact(id, r);
        if (it.clicked) value = !value;
        Canvas& c = canvas();
        const Rect mark{ r.x, std::floor(r.y + (r.h - 18) / 2), 18, 18 };
        Color fill = value ? theme.widgetActive : mix(theme.background, theme.panel, 0.25f);
        if (it.hover) fill = mix(fill, theme.widgetHover, value ? 0.3f : 0.7f);
        box(c, mark, 4, fill, value || it.hover ? theme.accent : theme.border);
        if (value)
        {
            const Color white{ 255, 255, 255, 255 };
            c.line(mark.x + 4, mark.y + 9, mark.x + 7, mark.y + 12, white, 2);
            c.line(mark.x + 7, mark.y + 12, mark.x + 13, mark.y + 5, white, 2);
        }
        drawText(c, r.x + 26, textY(r), ellipsize(label, r.w - 26), theme.text);
        return it.clicked;
    }

    bool Context::textField(const std::string& id, Rect r, std::string& value)
    {
        std::string result;
        if (!m_impl->field(theme, id, r, value, result)) return false;
        value = result;
        return true;
    }

    bool Context::numberField(const std::string& id, Rect r, double& value, double dragStep)
    {
        Impl& m = *m_impl;
        if (m.focus == id || m.pending.count(id))
        {
            std::string result;
            double parsed = 0;
            if (m.field(theme, id, r, formatNumber(value), result) && parseNumber(result, parsed) && parsed != value)
            {
                value = parsed;
                return true;
            }
            return false;
        }

        bool changed = false;
        const bool wasActive = m.active == id;
        const auto it = m.interact(id, r);
        if (it.pressed)
        {
            m.dragging = false;
            m.dragX = m.in.mouseX;
            m.dragValue = value;
        }
        if (wasActive || it.pressed)
        {
            const float dx = m.in.mouseX - m.dragX;
            if (std::fabs(dx) > DragThreshold) m.dragging = true;
            if (m.dragging)
            {
                const double scale = m.in.isDown(Key::Shift) ? 0.1 : 1.0;
                double next = m.dragValue + std::round(double(dx)) * dragStep * scale;
                if (std::fabs(next) < 1e6) next = std::round(next * 1e9) / 1e9; // bez śmieci typu 0.30000000004
                if (next != value)
                {
                    value = next;
                    changed = true;
                }
            }
        }
        if (it.clicked && !m.dragging)
        {
            m.takeFocus(id);
            m.focusRect = m.visible(r);
            m.edit = Impl::LineEdit();
            m.edit.buffer = m.edit.original = formatNumber(value);
            m.edit.cursor = m.edit.buffer.size();
            m.edit.activity = m.time;
            std::string unused;
            // Rysowanie w trybie edycji, bez ponownego przetwarzania wejścia tej klatki
            const InputState saved = m.in;
            m.in.endFrame();
            m.field(theme, id, r, m.edit.original, unused);
            m.in = saved;
            return changed;
        }

        Canvas& c = canvas();
        const bool dragging = it.held && m.dragging;
        const bool hot = it.hover || dragging;
        box(c, r, Radius, mix(theme.background, theme.panel, hot ? 0.8f : 0.25f), dragging ? theme.accent : hot ? theme.widgetHover : theme.border);
        drawText(c, r.x + 6, textY(r), ellipsize(formatNumber(value), r.w - 12), theme.text);
        if (hot && r.w >= 60)
        {
            // Strzałki podpowiadają, że wartość można przeciągać
            const float cy = std::floor(r.y + r.h / 2), right = r.x + r.w - 6;
            c.fillTriangle({ right - 4, cy - 4 }, { right, cy }, { right - 4, cy + 4 }, theme.accent);
            c.fillTriangle({ right - 8, cy - 4 }, { right - 12, cy }, { right - 8, cy + 4 }, theme.accent);
        }
        return changed;
    }

    bool Context::colorField(const std::string& id, Rect r, std::string& value)
    {
        Impl& m = *m_impl;
        bool changed = false;
        const std::string popupId = id + "#palette";
        const Rect swatch{ r.x, r.y, r.h, r.h };
        const Rect textRect{ r.x + r.h + 4, r.y, std::max(1.0f, r.w - r.h - 4), r.h };
        auto open = [&] { return m.popup.kind == Impl::Popup::Kind::Palette && m.popup.owner == popupId; };
        const float popupW = PaletteColumns * SwatchStep + 12;
        const float popupH = float((PaletteSize + PaletteColumns - 1) / PaletteColumns) * SwatchStep + 12;

        if (open())
        {
            m.popup.seen = true;
            m.popup.anchor = swatch;
            m.popup.rect = placePopup(swatch, popupW, popupH, float(canvas().width()), float(canvas().height()));
            m.popup.highlight = -1;
            for (int i = 0; i < PaletteSize; i++)
                if (m.mouseIn(paletteCell(m.popup.rect, i))) m.popup.highlight = i;
            if (m.in.mousePressed[0] && m.popup.highlight >= 0)
            {
                const std::string picked = colorToString(paletteColor(m.popup.highlight));
                changed = picked != value;
                value = picked;
                m.closePopup();
                m.consumeMouse();
            }
        }

        Color parsed;
        std::string result;
        if (m.field(theme, id, textRect, value, result, !parseColor(value, parsed)))
        {
            // "ff0000" bez krzyżyka też jest przyjmowane
            if (!parseColor(result, parsed) && parseColor("#" + result, parsed)) result = "#" + result;
            if (parseColor(result, parsed) && result != value)
            {
                value = result;
                changed = true;
            }
        }

        const auto it = m.interact(popupId, swatch);
        const bool valid = parseColor(value, parsed);
        if (it.pressed)
        {
            m.blur();
            m.closePopup();
            m.popup.kind = Impl::Popup::Kind::Palette;
            m.popup.owner = popupId;
            m.popup.anchor = swatch;
            m.popup.rect = placePopup(swatch, popupW, popupH, float(canvas().width()), float(canvas().height()));
            m.popup.current = valid ? parsed : Color{ 0, 0, 0, 0 };
            m.active.clear();
            m.consumeMouse();
        }
        else if (open() && valid) m.popup.current = parsed;

        Canvas& c = canvas();
        box(c, swatch, Radius, theme.background, it.hover || open() ? theme.accent : theme.border);
        const Rect fill = inset(swatch, 3);
        if (!valid)
            c.line(fill.x, fill.y + fill.h - 1, fill.x + fill.w - 1, fill.y, theme.error, 2);
        else
        {
            if (parsed.a < 255)
            {
                // Szachownica pod półprzezroczystym kolorem
                c.fillRect(fill, { 200, 200, 200, 255 });
                c.fillRect({ fill.x, fill.y, std::floor(fill.w / 2), std::floor(fill.h / 2) }, { 120, 120, 120, 255 });
                c.fillRect({ fill.x + std::floor(fill.w / 2), fill.y + std::floor(fill.h / 2), std::ceil(fill.w / 2), std::ceil(fill.h / 2) }, { 120, 120, 120, 255 });
            }
            c.fillRoundRect(fill, 3, parsed);
        }
        return changed;
    }

    bool Context::dropdown(const std::string& id, Rect r, int& index, const std::vector<std::string>& items)
    {
        Impl& m = *m_impl;
        bool changed = false;
        const int count = int(items.size());
        auto open = [&] { return m.popup.kind == Impl::Popup::Kind::Dropdown && m.popup.owner == id; };
        auto place = [&]
        {
            const float screenH = float(canvas().height());
            const int rows = std::max(1, std::min({ count, MaxItems, int((screenH - 12) / ItemHeight) }));
            float w = r.w;
            for (const auto& item : items) w = std::max(w, textWidth(item) + 36);
            w = std::min(w, float(canvas().width()) - 4);
            m.popup.anchor = r;
            m.popup.rect = placePopup(r, w, float(rows) * ItemHeight + 8, float(canvas().width()), screenH);
        };
        auto clampScroll = [&](bool follow)
        {
            const float view = m.popup.rect.h - 8;
            if (follow && m.popup.highlight >= 0)
            {
                const float y = float(m.popup.highlight) * ItemHeight;
                m.popup.scroll = std::min(m.popup.scroll, y);
                m.popup.scroll = std::max(m.popup.scroll, y + ItemHeight - view);
            }
            m.popup.scroll = std::max(0.0f, std::min(m.popup.scroll, float(count) * ItemHeight - view));
        };
        auto choose = [&](int i)
        {
            changed = i != index;
            index = i;
            m.closePopup();
        };

        if (open())
        {
            m.popup.seen = true;
            m.popup.items = items;
            m.popup.selected = index;
            place();
            const Rect list = inset(m.popup.rect, 4);
            m.popup.scroll -= m.popupWheel * ItemHeight * 2;
            m.popupWheel = 0;
            bool follow = false;
            if (keyHit(m.in, Key::Down) && count) { m.popup.highlight = std::min(count - 1, m.popup.highlight + 1); follow = true; m.consumeKey(Key::Down); }
            if (keyHit(m.in, Key::Up) && count) { m.popup.highlight = std::max(0, m.popup.highlight - 1); follow = true; m.consumeKey(Key::Up); }
            clampScroll(follow);
            int under = -1;
            if (m.mouseIn(list))
            {
                const int i = int((m.in.mouseY - list.y + m.popup.scroll) / ItemHeight);
                if (i >= 0 && i < count) under = i;
            }
            // Mysz przejmuje podświetlenie tylko po ruchu lub kliknięciu
            const bool moved = m.in.mouseX != m.popup.mouseX || m.in.mouseY != m.popup.mouseY;
            if (under >= 0 && (m.in.mousePressed[0] || moved)) m.popup.highlight = under;
            m.popup.mouseX = m.in.mouseX;
            m.popup.mouseY = m.in.mouseY;
            if (under >= 0 && m.in.mousePressed[0])
            {
                choose(under);
                m.consumeMouse();
            }
            else if (keyHit(m.in, Key::Enter) && m.popup.highlight >= 0 && m.popup.highlight < count)
            {
                choose(m.popup.highlight);
                m.consumeKey(Key::Enter);
            }
        }

        const auto it = m.interact(id, r);
        if (it.pressed)
        {
            m.blur();
            m.closePopup();
            m.popup.kind = Impl::Popup::Kind::Dropdown;
            m.popup.owner = id;
            m.popup.items = items;
            m.popup.selected = m.popup.highlight = index;
            place();
            clampScroll(true);
            m.popup.mouseX = m.in.mouseX;
            m.popup.mouseY = m.in.mouseY;
            m.active.clear();
            m.consumeMouse();
        }

        Canvas& c = canvas();
        const bool hot = it.hover || open();
        const Color fill = hot ? theme.widgetHover : theme.widget;
        box(c, r, Radius, fill, open() ? theme.accent : mix(fill, hot ? theme.accent : theme.text, hot ? 0.45f : 0.1f));
        if (index >= 0 && index < count)
            drawText(c, r.x + 8, textY(r), ellipsize(items[size_t(index)], r.w - 30), theme.text);
        const float cx = std::floor(r.x + r.w - 12), cy = std::floor(r.y + r.h / 2);
        if (open()) c.fillTriangle({ cx - 5, cy + 3 }, { cx, cy - 3 }, { cx + 5, cy + 3 }, theme.accent);
        else c.fillTriangle({ cx - 5, cy - 2 }, { cx + 5, cy - 2 }, { cx, cy + 4 }, hot ? theme.text : theme.textDim);
        return changed;
    }

    bool Context::listItem(const std::string& id, Rect r, const std::string& text, bool selected)
    {
        const auto it = m_impl->interact(id, r);
        Canvas& c = canvas();
        if (selected)
        {
            c.fillRoundRect(r, 4, mix(theme.panel, theme.widgetActive, it.hover ? 0.7f : 0.55f));
            c.fillRoundRect({ r.x + 2, r.y + 4, 3, r.h - 8 }, 1.5f, theme.accent);
        }
        else if (it.hover) c.fillRoundRect(r, 4, mix(theme.panel, theme.widgetHover, it.held ? 0.9f : 0.55f));
        drawText(c, r.x + 10, textY(r), ellipsize(text, r.w - 14), selected ? Color{ 255, 255, 255, 255 } : theme.text);
        return it.clicked;
    }

    float Context::beginScroll(const std::string& id, Rect view, float contentHeight)
    {
        Impl& m = *m_impl;
        Impl::Scroll& s = m.scrolls[id];
        s.view = view;
        s.content = contentHeight;
        s.offset = std::max(0.0f, std::min(s.offset, contentHeight - view.h));
        Rect inner = view;
        if (contentHeight > view.h)
        {
            const Rect bar{ view.x + view.w - ScrollBarWidth, view.y, ScrollBarWidth, view.h };
            m.scrollbar(theme, id + "#bar", bar, true, view.h, contentHeight, s.offset, s.grab, true, false);
            inner.w -= ScrollBarWidth; // pod paskiem widżety nie reagują
        }
        canvas().pushClip(view);
        m.clips.push_back(m.visible(inner));
        m.scrollStack.push_back(id);
        return std::floor(s.offset);
    }

    void Context::endScroll()
    {
        Impl& m = *m_impl;
        if (m.scrollStack.empty()) return;
        const std::string id = m.scrollStack.back();
        m.scrollStack.pop_back();
        m.clips.pop_back();
        Impl::Scroll& s = m.scrolls[id];
        if (s.content > s.view.h)
        {
            // Wewnętrzne obszary kończą się pierwsze, więc one dostają kółko w pierwszej kolejności
            if (m.in.wheel != 0 && m.hovered(s.view))
            {
                const float next = std::max(0.0f, std::min(s.offset - m.in.wheel * WheelStep, s.content - s.view.h));
                if (next != s.offset)
                {
                    s.offset = next;
                    m.in.wheel = 0;
                }
            }
            // Ekran dotykowy: przeciągnięcie palcem po liście przewija ją (zwykłe dotknięcie nadal klika)
            if (m.in.touchDevice)
            {
                if (m.in.mousePressed[0] && m.hovered(s.view)) { s.touchActive = true; s.touchDrag = false; s.pressY = m.in.mouseY; s.pressOffset = s.offset; }
                if (s.touchActive && m.in.mouseDown[0])
                {
                    if (!s.touchDrag && std::fabs(m.in.mouseY - s.pressY) > 8)
                    {
                        s.touchDrag = true;
                        m.active.clear();
                    }
                    if (s.touchDrag) s.offset = std::max(0.0f, std::min(s.pressOffset - (m.in.mouseY - s.pressY), s.content - s.view.h));
                }
                if (!m.in.mouseDown[0]) s.touchActive = s.touchDrag = false;
            }
            const Rect bar{ s.view.x + s.view.w - ScrollBarWidth, s.view.y, ScrollBarWidth, s.view.h };
            m.scrollbar(theme, id + "#bar", bar, true, s.view.h, s.content, s.offset, s.grab, false, true);
        }
        canvas().popClip();
    }

    void Context::tooltip(Rect r, const std::string& text)
    {
        Impl& m = *m_impl;
        if (!m.hovered(r) || m.in.mouseDown[0]) return;
        const bool same = m.tipText == text && m.tipRect.x == r.x && m.tipRect.y == r.y && m.tipRect.w == r.w && m.tipRect.h == r.h;
        if (same) m.tipTime += m.dt;
        else
        {
            m.tipText = text;
            m.tipRect = r;
            m.tipTime = 0;
        }
        m.tipSeen = true;
    }
}
