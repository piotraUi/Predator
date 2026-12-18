// Sterowanie ekranowe: joystick + przyciski (patrz wn/touch.h).
#include "wn/touch.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    namespace
    {
        constexpr int MaxButtons = 8;
    }

    void TouchControls::configure(const Json& touch)
    {
        m_mode = "auto";
        m_stick = true;
        m_sx = m_sy = m_sr = -1;
        const char* defaults[4] = { "left", "right", "up", "down" };
        for (int i = 0; i < 4; i++) m_stickKeys[i] = int(keyFromName(defaults[i]));
        m_buttons.clear();
        m_owners.clear();
        std::fill(std::begin(m_keyState), std::end(m_keyState), false);
        std::fill(std::begin(m_buttonDown), std::end(m_buttonDown), false);

        bool customButtons = false;
        m_aim = m_aimHeld = false;
        m_aimX = m_aimY = 0;
        if (touch.isObject() && touch["aim"].isObject())
        {
            const Json& aim = touch["aim"];
            m_aim = true;
            m_aimLabel = aim["label"].asString();
            m_ax = float(aim["x"].asNumber(0.86));
            m_ay = float(aim["y"].asNumber(0.7));
            m_ar = float(aim["radius"].asNumber(0.18));
        }
        if (touch.isObject())
        {
            const std::string mode = touch["mode"].asString("auto");
            m_mode = mode == "on" || mode == "off" ? mode : "auto";
            const Json& stick = touch["stick"];
            if (stick.isBool() && !stick.asBool(true)) m_stick = false;
            else if (stick.isObject())
            {
                m_sx = float(stick["x"].asNumber(-1));
                m_sy = float(stick["y"].asNumber(-1));
                m_sr = float(stick["radius"].asNumber(-1));
                const Json& keys = stick["keys"];
                for (size_t i = 0; i < 4 && i < keys.size(); i++)
                {
                    const Key k = keyFromName(keys.at(i).asString());
                    if (k != Key::Unknown) m_stickKeys[i] = int(k);
                }
            }
            if (touch["buttons"].isArray())
            {
                customButtons = true;
                for (const Json& b : touch["buttons"].items())
                {
                    if (int(m_buttons.size()) >= MaxButtons) break;
                    Button button;
                    button.label = b["label"].asString();
                    button.key = b["key"].asString("space");
                    const Key k = keyFromName(button.key);
                    if (k == Key::Unknown) continue;
                    button.keyIndex = int(k);
                    button.x = float(b["x"].asNumber(-1));
                    button.y = float(b["y"].asNumber(-1));
                    button.radius = float(b["radius"].asNumber(-1));
                    m_buttons.push_back(button);
                }
            }
        }
        if (!customButtons)
        {
            m_buttons.push_back({ "Skok", "space", -1, -1, -1, int(Key::Space) });
            m_buttons.push_back({ "Akcja", "enter", -1, -1, -1, int(Key::Enter) });
        }
    }

    bool TouchControls::visible(const InputState& in) const
    {
        return m_mode == "on" || (m_mode == "auto" && in.touchDevice);
    }

    bool TouchControls::holding() const { return !m_owners.empty(); }

    TouchControls::Layout TouchControls::stickLayout(int w, int h) const
    {
        const float base = float(std::min(w, h));
        Layout l;
        l.r = std::clamp((m_sr > 0 ? m_sr : 0.2f) * base, 24.0f, 120.0f);
        const float margin = l.r * 0.35f;
        l.cx = m_sx >= 0 ? m_sx * w : margin + l.r;
        l.cy = m_sy >= 0 ? m_sy * h : h - margin - l.r;
        return l;
    }

    TouchControls::Layout TouchControls::aimLayout(int w, int h) const
    {
        Layout l;
        l.r = std::clamp(m_ar * float(std::min(w, h)), 24.0f, 120.0f);
        l.cx = m_ax * w;
        l.cy = m_ay * h;
        return l;
    }

    TouchControls::Layout TouchControls::buttonLayout(size_t index, int w, int h) const
    {
        const Button& b = m_buttons[index];
        const float base = float(std::min(w, h));
        Layout l;
        l.r = std::clamp((b.radius > 0 ? b.radius : 0.13f) * base, 16.0f, 70.0f);
        if (b.x >= 0 && b.y >= 0)
        {
            l.cx = b.x * w;
            l.cy = b.y * h;
            return l;
        }
        const float gap = l.r * 0.3f, margin = l.r * 0.5f;
        const int col = int(index) / 2, row = int(index) % 2;
        l.cx = w - margin - l.r - float(col) * (2 * l.r + gap);
        l.cy = h - margin - l.r - float(row) * (2 * l.r + gap);
        return l;
    }

    InputState TouchControls::process(const InputState& in, int width, int height)
    {
        InputState out = in;
        if (!visible(in))
        {
            // schowane: zwolnij wszystko, co trzymały palce
            for (int i = 0; i < int(Key::Count); i++)
                if (m_keyState[i]) { out.down[i] = false; m_keyState[i] = false; }
            m_owners.clear();
            m_stickX = m_stickY = 0;
            m_stickHeld = false;
            m_aimHeld = false;
            return out;
        }

        const Layout stick = stickLayout(width, height);
        // zakończone palce
        for (size_t i = 0; i < m_owners.size();)
        {
            bool alive = false;
            for (int t = 0; t < in.touchCount; t++)
                if (in.touches[t].id == m_owners[i].touch && in.touches[t].down) alive = true;
            if (!alive) m_owners.erase(m_owners.begin() + long(i));
            else i++;
        }
        // nowe palce trafiające w kontrolkę
        bool claimedMouse = false;
        for (int t = 0; t < in.touchCount; t++)
        {
            const TouchPoint& p = in.touches[t];
            if (!p.pressed && !p.down) continue;
            bool owned = false;
            for (const Owner& o : m_owners) if (o.touch == p.id) owned = true;
            if (owned || !p.pressed) continue;
            int control = -1;
            if (m_stick)
            {
                const float dx = p.x - stick.cx, dy = p.y - stick.cy;
                // strefa chwytu większa niż rysunek: łatwiej trafić kciukiem
                if (std::sqrt(dx * dx + dy * dy) <= stick.r * 1.6f) control = 0;
            }
            for (size_t i = 0; i < m_buttons.size() && control < 0; i++)
            {
                const Layout l = buttonLayout(i, width, height);
                const float dx = p.x - l.cx, dy = p.y - l.cy;
                if (std::sqrt(dx * dx + dy * dy) <= l.r * 1.25f) control = 1 + int(i);
            }
            if (control < 0 && m_aim)
            {
                const Layout l = aimLayout(width, height);
                const float dx = p.x - l.cx, dy = p.y - l.cy;
                if (std::sqrt(dx * dx + dy * dy) <= l.r * 1.4f) control = -2;
            }
            if (control != -1)
            {
                m_owners.push_back({ p.id, control, 0, 0 });
                if (in.touchCount == 1) claimedMouse = true;
            }
        }

        // stan kontrolek
        bool want[int(Key::Count)] = {};
        m_stickHeld = false;
        m_stickX = m_stickY = 0;
        bool buttons[16] = {};
        m_aimHeld = false;
        m_aimX = m_aimY = 0;
        for (const Owner& o : m_owners)
        {
            const TouchPoint* p = nullptr;
            for (int t = 0; t < in.touchCount; t++) if (in.touches[t].id == o.touch) p = &in.touches[t];
            if (!p) continue;
            if (o.control == -2)
            {
                const Layout l = aimLayout(width, height);
                float dx = (p->x - l.cx) / l.r, dy = (p->y - l.cy) / l.r;
                const float len = std::sqrt(dx * dx + dy * dy);
                if (len > 1) { dx /= len; dy /= len; }
                m_aimX = dx;
                m_aimY = dy;
                m_aimHeld = true;
            }
            else if (o.control == 0)
            {
                float dx = p->x - stick.cx, dy = p->y - stick.cy;
                const float len = std::sqrt(dx * dx + dy * dy);
                const float max = stick.r;
                if (len > max) { dx *= max / len; dy *= max / len; }
                m_stickX = dx / max;
                m_stickY = dy / max;
                m_stickHeld = true;
                const float dead = 0.32f;
                if (m_stickX < -dead) want[m_stickKeys[0]] = true;
                if (m_stickX > dead) want[m_stickKeys[1]] = true;
                if (m_stickY < -dead) want[m_stickKeys[2]] = true;
                if (m_stickY > dead) want[m_stickKeys[3]] = true;
            }
            else if (o.control - 1 < int(m_buttons.size()))
            {
                buttons[o.control - 1] = true;
                want[m_buttons[size_t(o.control - 1)].keyIndex] = true;
            }
        }
        for (int i = 0; i < 16; i++) m_buttonDown[i] = buttons[i];
        out.aimActive = m_aimHeld;
        out.aimX = m_aimX;
        out.aimY = m_aimY;

        for (int i = 1; i < int(Key::Count); i++)
        {
            const bool was = m_keyState[i], is = want[i];
            if (is && !was) { out.pressed[i] = true; out.repeated[i] = true; }
            if (!is && was) out.released[i] = true;
            if (is) out.down[i] = true;
            else if (was) out.down[i] = in.down[i];
            m_keyState[i] = is;
        }

        // Palec na kontrolce nie klika myszą (inaczej strzelałby w interfejs pod spodem)
        if (claimedMouse && (in.mouseDown[0] || in.mousePressed[0])) m_mouseBlocked = true;
        if (m_mouseBlocked)
        {
            for (int b = 0; b < 3; b++) out.mouseDown[b] = out.mousePressed[b] = out.mouseReleased[b] = false;
            out.mouseX = out.mouseY = -10000;
            if (!in.mouseDown[0]) m_mouseBlocked = false;
        }
        return out;
    }

    void TouchControls::draw(Canvas& c, int width, int height) const
    {
        if (width <= 0 || height <= 0) return;
        if (m_stick)
        {
            const Layout l = stickLayout(width, height);
            c.fillCircle(l.cx, l.cy, l.r, { 255, 255, 255, 40 });
            c.strokeCircle(l.cx, l.cy, l.r, { 255, 255, 255, 110 }, 2);
            const float knob = l.r * 0.45f;
            c.fillCircle(l.cx + m_stickX * (l.r - knob * 0.4f), l.cy + m_stickY * (l.r - knob * 0.4f), knob,
                         m_stickHeld ? Color{ 255, 255, 255, 190 } : Color{ 255, 255, 255, 100 });
        }
        if (m_aim)
        {
            const Layout l = aimLayout(width, height);
            c.fillCircle(l.cx, l.cy, l.r, { 255, 160, 60, 45 });
            c.strokeCircle(l.cx, l.cy, l.r, { 255, 200, 120, 150 }, 2);
            const float knob = l.r * 0.45f;
            c.fillCircle(l.cx + m_aimX * (l.r - knob * 0.4f), l.cy + m_aimY * (l.r - knob * 0.4f), knob,
                         m_aimHeld ? Color{ 255, 190, 110, 210 } : Color{ 255, 190, 110, 120 });
            if (!m_aimLabel.empty() && !m_aimHeld)
            {
                const float tw = float(Canvas::textWidth(m_aimLabel));
                c.text(std::floor(l.cx - tw / 2), std::floor(l.cy - Canvas::GlyphHeight / 2.0f), m_aimLabel, { 30, 20, 10, 255 }, 1);
            }
        }
        for (size_t i = 0; i < m_buttons.size(); i++)
        {
            const Layout l = buttonLayout(i, width, height);
            const bool down = m_buttonDown[i];
            c.fillCircle(l.cx, l.cy, l.r, down ? Color{ 255, 255, 255, 120 } : Color{ 255, 255, 255, 45 });
            c.strokeCircle(l.cx, l.cy, l.r, { 255, 255, 255, 130 }, 2);
            const std::string& label = m_buttons[i].label;
            if (!label.empty())
            {
                const float tw = float(Canvas::textWidth(label));
                const int scale = tw * 2 <= l.r * 1.7f ? 2 : 1;
                c.text(std::floor(l.cx - tw * scale / 2), std::floor(l.cy - Canvas::GlyphHeight * scale / 2.0f), label, { 255, 255, 255, 230 }, scale);
            }
        }
    }
}
