// Wygląd interfejsu gry: motywy i rysowanie widżetów.
#include "gui.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    namespace
    {
        constexpr Color rgb(uint32_t v, uint8_t a = 255) { return { uint8_t(v >> 16), uint8_t(v >> 8), uint8_t(v), a }; }

        enum class Style { Soft, Neon, Wood, Candy, Retro, Glass };

        struct Theme
        {
            const char* name;
            Style style;
            const char* font;
            Color panelTop, panelBottom, panelBorder;
            Color top, bottom, hoverTop, hoverBottom, down, border, buttonText;
            Color text, muted;
            Color accent, accent2, onAccent;
            Color field, fieldBorder, track, knob;
            float radius, borderWidth;
        };

        const Theme Themes[] = {
            // Motywy Predatora: ciemne płaskie powierzchnie jak w Studiu, czerwień marki na głównych akcjach
            { "predator", Style::Soft, "rubik",
              rgb(0x2a2a2e, 246), rgb(0x1f1f22, 246), rgb(0x45454a),
              rgb(0x3b3b40), rgb(0x313135), rgb(0x4a4a50), rgb(0x3d3d42), rgb(0x28282b), rgb(0x55555c), rgb(0xf0f0f2),
              rgb(0xececee), rgb(0xa2a2a9),
              rgb(0xc9444a), rgb(0xd58b35), rgb(0xffffff),
              rgb(0x161618), rgb(0x45454a), rgb(0x161618), rgb(0xececee), 6, 1 },
            { "predator-light", Style::Soft, "rubik",
              rgb(0xffffff, 250), rgb(0xf3f3f5, 250), rgb(0xd7d7dc),
              rgb(0xffffff), rgb(0xececef), rgb(0xffffff), rgb(0xe4e4e8), rgb(0xd3d3d9), rgb(0xc5c5cc), rgb(0x1f1f23),
              rgb(0x1f1f23), rgb(0x76767e),
              rgb(0xd6353b), rgb(0xd58b35), rgb(0xffffff),
              rgb(0xffffff), rgb(0xc5c5cc), rgb(0xdcdce1), rgb(0xffffff), 6, 1 },
            { "dark", Style::Soft, "inter",
              rgb(0x1e2434, 244), rgb(0x141927, 244), rgb(0x39435c),
              rgb(0x333d57), rgb(0x28304a), rgb(0x44547a), rgb(0x364468), rgb(0x1d2438), rgb(0x4a5675), rgb(0xf1f5ff),
              rgb(0xe8edf8), rgb(0x8b96b0),
              rgb(0x4f9dff), rgb(0x7c6cff), rgb(0xffffff),
              rgb(0x0f131f), rgb(0x39435c), rgb(0x0f131f), rgb(0xf4f7ff), 9, 1 },
            { "light", Style::Soft, "inter",
              rgb(0xffffff, 250), rgb(0xf2f5fa, 250), rgb(0xd3dae6),
              rgb(0xffffff), rgb(0xeef1f7), rgb(0xffffff), rgb(0xdfe9fb), rgb(0xcfdaee), rgb(0xc2cbdc), rgb(0x1d2740),
              rgb(0x1d2740), rgb(0x76819a),
              rgb(0x2f6fed), rgb(0x1fb3d8), rgb(0xffffff),
              rgb(0xffffff), rgb(0xbfc8da), rgb(0xd9dfea), rgb(0xffffff), 9, 1 },
            { "neon", Style::Neon, "russo-one",
              rgb(0x0d0a24, 238), rgb(0x070516, 238), rgb(0x8b3dff),
              rgb(0x17103a), rgb(0x0d0926), rgb(0x2a1666), rgb(0x1a0f48), rgb(0x3b1d8a), rgb(0x22e4ff), rgb(0xe6fcff),
              rgb(0xe6fcff), rgb(0x7f86c4),
              rgb(0x22e4ff), rgb(0xff3df0), rgb(0x08051a),
              rgb(0x080618), rgb(0x5a37b8), rgb(0x1b1442), rgb(0xffffff), 7, 2 },
            { "wood", Style::Wood, "grandstander",
              rgb(0x8a5a34, 250), rgb(0x6b4224, 250), rgb(0x3f2512),
              rgb(0xc68b52), rgb(0x9d6535), rgb(0xdca265), rgb(0xb47840), rgb(0x85532a), rgb(0x4a2c15), rgb(0xfff3dc),
              rgb(0xfff0d4), rgb(0xd9b58a),
              rgb(0xffc94d), rgb(0xf08a24), rgb(0x442508),
              rgb(0x4c2e18), rgb(0x2f1b0c), rgb(0x3d2412), rgb(0xffe2ad), 8, 3 },
            { "candy", Style::Candy, "baloo",
              rgb(0xfff3fb, 250), rgb(0xffe0f3, 250), rgb(0xff9fd2),
              rgb(0xff7cc4), rgb(0xf2469f), rgb(0xff97d1), rgb(0xff5cb1), rgb(0xd62f86), rgb(0xffffff), rgb(0xffffff),
              rgb(0x7a1d5c), rgb(0xc06fa4),
              rgb(0x8a5cff), rgb(0x38d6e8), rgb(0xffffff),
              rgb(0xffffff), rgb(0xf5a6d3), rgb(0xf8c8e4), rgb(0xffffff), 22, 3 },
            { "retro", Style::Retro, "pixel",
              rgb(0x2b2140), rgb(0x2b2140), rgb(0xf4e6c1),
              rgb(0xe0533d), rgb(0xe0533d), rgb(0xf2793a), rgb(0xf2793a), rgb(0xa8332a), rgb(0xf4e6c1), rgb(0xfff6dc),
              rgb(0xf4e6c1), rgb(0xa593b8),
              rgb(0xf6c945), rgb(0x4bc0a8), rgb(0x2b2140),
              rgb(0x17102a), rgb(0xf4e6c1), rgb(0x17102a), rgb(0xfff6dc), 0, 3 },
            { "glass", Style::Glass, "nunito",
              rgb(0xffffff, 52), rgb(0xffffff, 24), rgb(0xffffff, 96),
              rgb(0xffffff, 62), rgb(0xffffff, 30), rgb(0xffffff, 104), rgb(0xffffff, 58), rgb(0xffffff, 28),
              rgb(0xffffff, 110), rgb(0xffffff),
              rgb(0xffffff), rgb(0xd5def0, 190),
              rgb(0x7fe3ff), rgb(0xb79bff), rgb(0x10223a),
              rgb(0x0a1430, 90), rgb(0xffffff, 80), rgb(0x0a1430, 110), rgb(0xffffff), 14, 1 },
        };

        const Theme& themeByName(const std::string& name)
        {
            for (const Theme& t : Themes)
                if (name == t.name) return t;
            for (const Theme& t : Themes)
                if (std::string(t.name) == "dark") return t;
            return Themes[0];
        }

        // ---- kolory ----

        Color mix(Color a, Color b, double t)
        {
            const double k = std::clamp(t, 0.0, 1.0);
            auto f = [k](uint8_t x, uint8_t y) { return uint8_t(std::lround(x + (y - x) * k)); };
            return { f(a.r, b.r), f(a.g, b.g), f(a.b, b.b), f(a.a, b.a) };
        }

        Color fade(Color c, double factor)
        {
            c.a = uint8_t(std::clamp(std::lround(c.a * factor), 0l, 255l));
            return c;
        }

        Color lighten(Color c, double t) { return mix(c, { 255, 255, 255, c.a }, t); }
        Color darken(Color c, double t) { return mix(c, { 0, 0, 0, c.a }, t); }

        Color custom(const std::string& text, Color fallback)
        {
            Color c;
            return !text.empty() && parseColor(text, c) ? c : fallback;
        }

        // ---- kształty ----

        Rect grow(Rect r, float by) { return { r.x - by, r.y - by, r.w + 2 * by, r.h + 2 * by }; }

        void gradient(Canvas& c, Rect r, float radius, Color top, Color bottom)
        {
            if (r.w <= 0 || r.h <= 0) return;
            if (top.pack() == bottom.pack()) { c.fillRoundRect(r, radius, top); return; }
            const int from = std::max(0, int(r.y)), to = std::min(c.height(), int(std::ceil(r.y + r.h)));
            for (int y = from; y < to; y++)
            {
                c.pushClip({ r.x - 1, float(y), r.w + 2, 1 });
                c.fillRoundRect(r, radius, mix(top, bottom, (y + 0.5 - r.y) / r.h));
                c.popClip();
            }
        }

        // Wygładzona ramka zaokrąglonego prostokąta, bez zamalowywania środka
        void ring(Canvas& c, Rect r, float radius, float width, Color color)
        {
            if (color.a == 0 || width <= 0 || r.w <= 0 || r.h <= 0) return;
            const float rad = std::floor(std::min({ radius, r.w / 2, r.h / 2, 256.0f }));
            const float bw = std::min({ width, r.w / 2, r.h / 2 });
            if (rad < 1)
            {
                c.strokeRect(r, color, std::max(1, int(bw + 0.5f)));
                return;
            }
            const float side = std::max(rad, bw);
            c.fillRect({ r.x + rad, r.y, r.w - 2 * rad, bw }, color);
            c.fillRect({ r.x + rad, r.y + r.h - bw, r.w - 2 * rad, bw }, color);
            c.fillRect({ r.x, r.y + side, bw, r.h - 2 * side }, color);
            c.fillRect({ r.x + r.w - bw, r.y + side, bw, r.h - 2 * side }, color);
            const int n = int(side);
            for (int j = 0; j < n; j++)
                for (int i = 0; i < n; i++)
                {
                    const float dx = std::max(0.0f, rad - (i + 0.5f)), dy = std::max(0.0f, rad - (j + 0.5f));
                    const float d = dx > 0 && dy > 0 ? std::sqrt(dx * dx + dy * dy)
                        : rad - std::min(i + 0.5f < rad ? i + 0.5f : rad, j + 0.5f < rad ? j + 0.5f : rad);
                    const float cover = std::clamp(rad - d + 0.5f, 0.0f, 1.0f) - std::clamp(rad - bw - d + 0.5f, 0.0f, 1.0f);
                    if (cover <= 0.01f) continue;
                    const Color k = fade(color, cover);
                    const float left = r.x + i, right = r.x + r.w - 1 - i, up = r.y + j, low = r.y + r.h - 1 - j;
                    c.fillRect({ left, up, 1, 1 }, k);
                    c.fillRect({ right, up, 1, 1 }, k);
                    c.fillRect({ left, low, 1, 1 }, k);
                    c.fillRect({ right, low, 1, 1 }, k);
                }
        }

        void shadow(Canvas& c, Rect r, float radius, int size, int alpha, float drop)
        {
            r.y += drop;
            for (int i = size; i >= 1; i--)
                ring(c, grow(r, float(i)), radius + i, 1.5f, { 0, 0, 0, uint8_t(alpha * (size + 1 - i) / (size + 1)) });
        }

        void glow(Canvas& c, Rect r, float radius, Color color, double strength, int size = 7)
        {
            for (int i = 1; i <= size; i++)
            {
                const double t = 1.0 - double(i - 1) / size;
                ring(c, grow(r, float(i)), radius + i, 1, fade(color, strength * t * t * 0.6));
            }
        }

        struct Look
        {
            Color top, bottom, border;
            float radius = 0, borderWidth = 0;
        };

        // Powierzchnia widżetu w stylu motywu (cień, wypełnienie, ozdoby, ramka)
        void surface(Canvas& c, const Theme& t, Rect r, const Look& look, double hover, bool raised)
        {
            if (raised)
            {
                if (t.style == Style::Retro) c.fillRect({ r.x + 4, r.y + 4, r.w, r.h }, { 0, 0, 0, 150 });
                else if (t.style == Style::Neon) glow(c, r, look.radius, look.border, 0.35 + 0.65 * hover);
                else if (t.style != Style::Glass) shadow(c, r, look.radius, 5, t.style == Style::Soft ? 70 : 85, 2.5f);
                else shadow(c, r, look.radius, 5, 45, 2);
            }
            gradient(c, r, look.radius, look.top, look.bottom);
            if (t.style == Style::Wood && r.w > 16 && r.h > 10)
            {
                // Słoje drewna
                c.pushClip(grow(r, -3));
                unsigned s = 7;
                for (float y = r.y + 6; y < r.y + r.h - 3; y += 7)
                {
                    s = s * 1103515245u + 12345u;
                    const float offset = float((s >> 16) % unsigned(std::max(1.0f, r.w / 2)));
                    c.fillRect({ r.x + offset, y, r.w * 0.55f, 1 }, { 60, 30, 8, 60 });
                    c.fillRect({ r.x + offset - r.w * 0.45f, y + 3, r.w * 0.3f, 1 }, { 255, 220, 170, 38 });
                }
                c.popClip();
            }
            if ((t.style == Style::Candy || t.style == Style::Glass) && r.h > 12)
            {
                const Rect shine{ r.x + 4, r.y + 3, r.w - 8, std::floor(r.h * 0.42f) };
                gradient(c, shine, std::max(0.0f, look.radius - 4),
                         { 255, 255, 255, uint8_t(t.style == Style::Candy ? 105 : 42) }, { 255, 255, 255, 4 });
            }
            if (t.style == Style::Soft && r.h > 8)
                c.fillRect({ r.x + look.radius, r.y + look.borderWidth, r.w - 2 * look.radius, 1 }, { 255, 255, 255, 22 });
            ring(c, r, look.radius, look.borderWidth, look.border);
        }

        // ---- tekst ----

        enum class Align { Left, Center, Right };

        Align alignOf(const UiData& u, Align fallback)
        {
            if (u.align == "left") return Align::Left;
            if (u.align == "center") return Align::Center;
            if (u.align == "right") return Align::Right;
            return fallback;
        }

        struct Painter
        {
            World& world;
            Canvas& canvas;
            const Entity& e;
            const Theme& theme;
            std::string fontId;

            Color textColor(Color fallback) const { return e.textColorSet ? e.textColor : fallback; }

            float width(const std::string& s) const { return world.textWidth(s, e.textSize, fontId); }
            float lineHeight() const { return world.textHeight("Ag", e.textSize, fontId); }

            void line(float x, float y, const std::string& s, Color color) const
            {
                x = std::floor(x + 0.5f);
                y = std::floor(y + 0.5f);
                if (theme.style == Style::Neon)
                {
                    const Color halo = fade(theme.accent, 0.22);
                    for (int d = -1; d <= 1; d += 2)
                    {
                        world.drawText(canvas, x + d, y, s, halo, e.textSize, fontId);
                        world.drawText(canvas, x, y + d, s, halo, e.textSize, fontId);
                    }
                }
                else if ((theme.style == Style::Wood || theme.style == Style::Retro) && color.r + color.g > 300)
                    world.drawText(canvas, x + 1, y + 2, s, { 30, 12, 0, uint8_t(color.a / 2) }, e.textSize, fontId);
                world.drawText(canvas, x, y, s, color, e.textSize, fontId);
            }

            // Tekst wyśrodkowany w pionie; wiele linii wyrównywanych osobno; przycięty do ramki
            void text(Rect box, const std::string& s, Color color, Align align) const
            {
                if (s.empty() || box.w <= 0 || box.h <= 0) return;
                canvas.pushClip(grow(box, 2));
                const float step = lineHeight();
                const float lines = 1 + float(std::count(s.begin(), s.end(), '\n'));
                float y = box.y + (box.h - step * lines) / 2;
                if (lines * step > box.h) y = box.y;
                size_t start = 0;
                while (start <= s.size() && y < box.y + box.h)
                {
                    size_t end = s.find('\n', start);
                    if (end == std::string::npos) end = s.size();
                    const std::string part = s.substr(start, end - start);
                    if (!part.empty() && y + step > box.y)
                    {
                        const float w = align == Align::Left ? 0 : width(part);
                        const float x = align == Align::Left ? box.x
                            : align == Align::Right ? box.x + box.w - w : box.x + (box.w - w) / 2;
                        line(x, y, part, color);
                    }
                    y += step;
                    start = end + 1;
                }
                canvas.popClip();
            }
        };

        // Obraz dopasowany do ramki z zachowaniem proporcji
        void picture(World& world, Canvas& c, const Entity& e, const std::string& path, Rect box, Color tint)
        {
            const Image* image = world.loadImage(path);
            if (!image)
            {
                c.fillRect(box, { 255, 0, 255, 255 });
                return;
            }
            Rect src{ 0, 0, float(image->width), float(image->height) };
            if (path == e.image && e.frameWidth > 0 && e.frameHeight > 0)
            {
                const int columns = std::max(1, image->width / e.frameWidth);
                const int count = columns * std::max(1, image->height / e.frameHeight);
                const int frame = ((e.frame % count) + count) % count;
                src = { float(frame % columns * e.frameWidth), float(frame / columns * e.frameHeight),
                        float(e.frameWidth), float(e.frameHeight) };
            }
            const float k = std::min(box.w / src.w, box.h / src.h);
            const Rect dst{ std::floor(box.x + (box.w - src.w * k) / 2), std::floor(box.y + (box.h - src.h * k) / 2),
                            std::floor(src.w * k + 0.5f), std::floor(src.h * k + 0.5f) };
            BlitOptions options;
            options.tint = tint;
            options.flipX = e.flipX;
            options.rotation = float(e.rotation);
            c.blit(*image, src, dst, options);
        }

        Look buttonLook(const Theme& t, const UiData& u, float radius)
        {
            Look look{ t.top, t.bottom, t.border, radius, t.borderWidth };
            Color hoverTop = t.hoverTop, hoverBottom = t.hoverBottom, down = t.down;
            if (!u.background.empty())
            {
                const Color base = custom(u.background, t.top);
                look.top = lighten(base, 0.10);
                look.bottom = darken(base, 0.08);
                hoverTop = lighten(base, 0.24);
                hoverBottom = lighten(base, 0.06);
                down = darken(base, 0.24);
            }
            if (!u.hover.empty()) hoverTop = hoverBottom = custom(u.hover, hoverTop);
            if (!u.pressed.empty()) down = custom(u.pressed, down);
            look.top = mix(mix(look.top, hoverTop, u.hoverT), down, u.pressT);
            look.bottom = mix(mix(look.bottom, hoverBottom, u.hoverT), down, u.pressT * 0.7);
            if (t.style == Style::Soft || t.style == Style::Glass) look.border = mix(look.border, t.accent, u.hoverT * 0.75);
            if (t.style == Style::Neon) look.border = mix(t.border, t.accent2, u.hoverT);
            return look;
        }

        // Pole (input, checkbox, lista): wklęsłe tło
        Look fieldLook(const Theme& t, const UiData& u, float radius)
        {
            const Color fill = custom(u.background, t.field);
            const Color hover = custom(u.hover, lighten(fill, t.style == Style::Glass ? 0.12 : 0.05));
            Look look{ mix(fill, hover, u.hoverT), mix(fill, hover, u.hoverT), t.fieldBorder, radius,
                       std::max(1.0f, std::min(t.borderWidth, 2.0f)) };
            look.border = mix(mix(look.border, t.accent, u.hoverT * 0.55), t.accent, u.focusT);
            return look;
        }

        void chevron(Canvas& c, float cx, float cy, float size, double open, Color color)
        {
            const float dy = size * 0.5f * float(1 - 2 * open);
            c.line(cx - size, cy - dy, cx, cy + dy, color, 2);
            c.line(cx, cy + dy, cx + size, cy - dy, color, 2);
        }

        // Wiersze listy i rozwijanego menu
        void rows(const Painter& p, Rect area, const UiData& u, int count, float rowHeight, int highlight)
        {
            const Theme& t = p.theme;
            const bool scrollable = int(u.items.size()) > count;
            p.canvas.pushClip(grow(area, -2));
            for (int i = 0; i < count && u.scroll + i < int(u.items.size()); i++)
            {
                const int index = u.scroll + i;
                const Rect row{ area.x + gui::ListPad, area.y + gui::ListPad + i * rowHeight,
                                area.w - 2 * gui::ListPad - (scrollable ? 8 : 0), rowHeight };
                const float radius = std::min(t.radius, 8.0f);
                Color color = t.style == Style::Wood || t.style == Style::Retro ? t.text : p.textColor(t.text);
                if (index == u.selected)
                {
                    gradient(p.canvas, grow(row, -1), radius, t.accent, mix(t.accent, t.accent2, 0.6));
                    color = t.onAccent;
                }
                if (index == highlight && index != u.selected)
                    p.canvas.fillRoundRect(grow(row, -1), radius, fade(t.accent, 0.24));
                else if (index == highlight) ring(p.canvas, grow(row, -1), radius, 2, fade(t.onAccent, 0.55));
                p.text({ row.x + 9, row.y, row.w - 18, row.h }, u.items[size_t(index)], color, alignOf(u, Align::Left));
            }
            if (scrollable)
            {
                const float length = area.h - 2 * gui::ListPad;
                const float bar = std::max(14.0f, length * count / float(u.items.size()));
                const float y = area.y + gui::ListPad + (length - bar) * u.scroll / float(u.items.size() - size_t(count));
                p.canvas.fillRoundRect({ area.x + area.w - 9, area.y + gui::ListPad, 4, length }, 2, fade(t.track, 0.7));
                p.canvas.fillRoundRect({ area.x + area.w - 9, y, 4, bar }, 2, t.accent);
            }
            p.canvas.popClip();
        }

        void drawWidget(World& world, Canvas& c, const UiItem& item, const Theme& t, double time)
        {
            const Entity& e = *item.e;
            const UiData& u = *e.ui;
            const Painter p{ world, c, e, t, gui::fontOf(world, e) };
            Rect r = item.r;
            const float radius = u.radius >= 0 ? float(std::min(u.radius, 512.0)) : t.radius;
            const Color border = custom(u.border, { 0, 0, 0, 0 });
            auto outline = [&](Look& look) {
                if (!u.border.empty())
                {
                    look.border = border;
                    look.borderWidth = u.borderWidth > 0 ? float(u.borderWidth) : std::max(1.0f, t.borderWidth);
                }
                else if (u.borderWidth > 0) look.borderWidth = float(u.borderWidth);
            };
            auto focusRing = [&](Rect around, float rad) {
                if (u.focusT <= 0.01 || !world.uiRing || world.uiMouseLast) return;
                const float out = 3 + float((1 - u.focusT) * 4);
                const Color color = t.style == Style::Neon ? t.accent2 : t.accent;
                ring(c, grow(around, out), rad > 0 ? rad + out : 0, 2, fade(color, u.focusT));
            };

            switch (u.type)
            {
            case UiType::Button:
            {
                // Wciśnięcie zmniejsza przycisk, najechanie lekko go unosi
                const float shrink = float(u.pressT * std::min(3.0f, r.h * 0.08f));
                r = grow(r, -std::floor(shrink + 0.5f));
                r.y += std::floor(float(u.pressT * 2 - u.hoverT * 2 * (1 - u.pressT)) + 0.5f);
                Look look = buttonLook(t, u, std::min(radius, r.h / 2));
                outline(look);
                focusRing(r, look.radius);
                surface(c, t, r, look, u.hoverT, true);
                Rect box = grow(r, -6);
                box.y = r.y;
                box.h = r.h;
                const std::string& icon = u.image.empty() ? e.image : u.image;
                if (!icon.empty())
                {
                    const float side = e.text.empty() ? r.h - 12 : std::min(r.h - 14, r.w / 3);
                    const float total = side + (e.text.empty() ? 0 : 8 + p.width(e.text));
                    const float x = std::max(box.x, r.x + (r.w - total) / 2);
                    picture(world, c, e, icon, { x, r.y + (r.h - side) / 2, side, side }, { 255, 255, 255, 255 });
                    box = { x + side + 8, r.y, r.x + r.w - x - side - 8, r.h };
                }
                p.text(box, e.text, p.textColor(t.buttonText), icon.empty() ? alignOf(u, Align::Center) : Align::Left);
                break;
            }
            case UiType::Label:
            {
                if (!u.background.empty() || !u.border.empty())
                {
                    const Color fill = custom(u.background, { 0, 0, 0, 0 });
                    Look look{ fill, fill, border, radius, u.border.empty() ? 0 : std::max(1.0f, float(u.borderWidth)) };
                    gradient(c, r, look.radius, fill, fill);
                    ring(c, r, look.radius, look.borderWidth, look.border);
                }
                focusRing(r, radius);
                const Align align = alignOf(u, Align::Center);
                const float pad = u.background.empty() && u.border.empty() ? 0.0f : 8.0f;
                const Rect box{ r.x + pad, r.y, r.w - 2 * pad, r.h };
                // Jasne motywy mają ciemny tekst: napis wprost na świecie gry dostaje jasną poświatę
                if (!e.textColorSet && t.text.r < 128 && pad == 0 && u.parent.empty())
                    for (const Vec2 o : { Vec2{ -1, 0 }, Vec2{ 1, 0 }, Vec2{ 0, -1 }, Vec2{ 0, 1 } })
                        p.text({ box.x + o.x, box.y + o.y, box.w, box.h }, e.text, { 255, 255, 255, 110 }, align);
                p.text(box, e.text, p.textColor(t.text), align);
                break;
            }
            case UiType::Panel:
            {
                Look look{ t.panelTop, t.panelBottom, t.panelBorder, radius > 0 ? radius + 4 : 0, t.borderWidth };
                if (!u.background.empty()) look.top = look.bottom = custom(u.background, t.panelTop);
                outline(look);
                const bool full = r.x <= 0 && r.y <= 0 && r.w >= world.config.width && r.h >= world.config.height;
                if (full) c.fillRect(r, look.top.a == 255 && u.background.empty() ? fade(look.bottom, 0.75) : look.top);
                else surface(c, t, r, look, 0, true);
                const std::string& art = u.image.empty() ? e.image : u.image;
                if (!art.empty()) picture(world, c, e, art, grow(r, -look.borderWidth), { 255, 255, 255, 255 });
                if (!e.text.empty())
                {
                    const float head = p.lineHeight() * (1 + float(std::count(e.text.begin(), e.text.end(), '\n'))) + 16;
                    p.text({ r.x + 16, r.y + 2, r.w - 32, head }, e.text, p.textColor(t.text), alignOf(u, Align::Center));
                    if (!full && head < r.h)
                        c.fillRect({ r.x + 20, r.y + head, r.w - 40, 2 }, fade(t.accent, 0.55));
                }
                break;
            }
            case UiType::Image:
            {
                if (!u.background.empty()) c.fillRoundRect(r, radius, custom(u.background, t.field));
                focusRing(r, radius);
                const std::string& art = u.image.empty() ? e.image : u.image;
                Rect box = grow(r, float(u.hoverT * (world.uiHovered == e.id ? 2 : 0) - u.pressT * 3));
                if (!art.empty()) picture(world, c, e, art, box, { 255, 255, 255, 255 });
                else if (e.hasSprite)
                {
                    if (e.shape == Shape::Circle)
                        c.fillCircle(box.x + box.w / 2, box.y + box.h / 2, std::min(box.w, box.h) / 2, e.color);
                    else c.fillRoundRect(box, radius, e.color);
                }
                else surface(c, t, r, fieldLook(t, u, radius), 0, false);
                if (!u.border.empty() || u.borderWidth > 0)
                    ring(c, r, radius, std::max(1.0f, float(u.borderWidth)), custom(u.border, t.border));
                p.text(r, e.text, p.textColor(t.text), alignOf(u, Align::Center));
                break;
            }
            case UiType::Slider:
            {
                const gui::Track track = gui::sliderTrack(world, item);
                p.text({ r.x, r.y, track.labelWidth, r.h }, e.text, p.textColor(t.text), Align::Left);
                const float cy = std::floor(r.y + r.h / 2), height = std::clamp(r.h * 0.2f, 4.0f, 10.0f);
                const Rect bar{ track.x0 - track.knob / 2, cy - std::floor(height / 2), track.x1 - track.x0 + track.knob, height };
                const float rad = t.style == Style::Retro ? 0 : height / 2;
                c.fillRoundRect(bar, rad, custom(u.background, t.track));
                ring(c, bar, rad, 1, fade(t.fieldBorder, 0.8));
                const float x = float(track.x0 + (track.x1 - track.x0) * gui::fraction(u));
                if (t.style == Style::Neon) glow(c, { bar.x, bar.y, x - bar.x, bar.h }, rad, t.accent, 0.6, 5);
                gradient(c, { bar.x, bar.y, x - bar.x, bar.h }, rad, lighten(t.accent, 0.18), t.accent);
                const float size = track.knob * float(1 + 0.18 * u.hoverT - 0.08 * u.pressT);
                const Rect knob{ std::floor(x - size + 0.5f), std::floor(cy - size + 0.5f), std::floor(size * 2 + 0.5f),
                                 std::floor(size * 2 + 0.5f) };
                const float round = t.style == Style::Retro ? 0 : knob.w / 2;
                focusRing(knob, round);
                if (t.style == Style::Neon) glow(c, knob, round, t.accent2, 0.5 + 0.5 * u.hoverT);
                else shadow(c, knob, round, 4, 80, 2);
                c.fillRoundRect(knob, round, mix(t.knob, custom(u.pressed, t.accent), u.pressT * 0.5));
                ring(c, knob, round, 2, mix(t.fieldBorder, t.accent, std::max(0.35, u.hoverT)));
                break;
            }
            case UiType::Checkbox:
            {
                const float side = std::floor(std::min({ r.h - 4, 28.0f, r.w }));
                const bool right = alignOf(u, Align::Left) == Align::Right;
                const Rect box{ right ? r.x + r.w - side : r.x + (e.text.empty() ? std::floor((r.w - side) / 2) : 0),
                                std::floor(r.y + (r.h - side) / 2), side, side };
                Look look = fieldLook(t, u, std::min(radius, side * 0.3f));
                look.top = mix(look.top, t.accent, u.onT);
                look.bottom = mix(look.bottom, mix(t.accent, t.accent2, 0.5), u.onT);
                look.border = mix(look.border, t.accent, u.onT);
                outline(look);
                focusRing(box, look.radius);
                if (t.style == Style::Neon) glow(c, box, look.radius, look.border, 0.25 + 0.5 * std::max(u.onT, u.hoverT));
                surface(c, t, grow(box, -float(u.pressT * 2)), look, u.hoverT, false);
                if (u.onT > 0.02)
                {
                    // Ptaszek rysowany stopniowo
                    const Vec2 a{ box.x + side * 0.23f, box.y + side * 0.52f }, b{ box.x + side * 0.43f, box.y + side * 0.71f },
                        d{ box.x + side * 0.78f, box.y + side * 0.31f };
                    const float first = float(std::min(1.0, u.onT * 2)), second = float(std::max(0.0, u.onT * 2 - 1));
                    const int thick = std::max(2, int(side / 8));
                    const Vec2 m = a + (b - a) * first;
                    c.line(a.x, a.y, m.x, m.y, t.onAccent, thick);
                    if (second > 0)
                    {
                        const Vec2 n = b + (d - b) * second;
                        c.line(b.x, b.y, n.x, n.y, t.onAccent, thick);
                    }
                }
                const Rect label{ right ? r.x : box.x + side + 10, r.y, r.w - side - 10, r.h };
                p.text(label, e.text, p.textColor(t.text), Align::Left);
                break;
            }
            case UiType::Toggle:
            {
                const float h = std::floor(std::min({ r.h - 4, 28.0f })), w = std::floor(std::min(r.w, h * 1.85f));
                const Rect pill{ e.text.empty() ? std::floor(r.x + (r.w - w) / 2) : r.x + r.w - w,
                                 std::floor(r.y + (r.h - h) / 2), w, h };
                const float rad = t.style == Style::Retro ? 0 : h / 2;
                const Color off = mix(custom(u.background, t.track), t.muted, 0.18 * u.hoverT);
                focusRing(pill, rad);
                if (t.style == Style::Neon) glow(c, pill, rad, t.accent, 0.15 + 0.6 * u.onT);
                gradient(c, pill, rad, mix(off, t.accent, u.onT), mix(off, mix(t.accent, t.accent2, 0.6), u.onT));
                ring(c, pill, rad, std::max(1.0f, std::min(t.borderWidth, 2.0f)),
                     mix(mix(t.fieldBorder, t.accent, u.hoverT * 0.6), t.accent, u.onT));
                const float d = h - 8, stretch = float(u.pressT * 5);
                const float x = float(pill.x + 4 + (w - 8 - d - stretch) * u.onT);
                const Rect knob{ std::floor(x + 0.5f), pill.y + 4, std::floor(d + stretch + 0.5f), d };
                const float round = t.style == Style::Retro ? 0 : d / 2;
                shadow(c, knob, round, 3, 70, 1.5f);
                c.fillRoundRect(knob, round, t.knob);
                p.text({ r.x, r.y, r.w - w - 10, r.h }, e.text, p.textColor(t.text), alignOf(u, Align::Left));
                break;
            }
            case UiType::Progress:
            {
                const float rad = std::min(radius, r.h / 2);
                const Color back = custom(u.background, t.track);
                shadow(c, r, rad, 3, 55, 1.5f);
                c.fillRoundRect(r, rad, back);
                const Rect inner = grow(r, -3);
                const float filled = std::floor(inner.w * float(u.shown) + 0.5f);
                if (filled >= 1)
                {
                    const Rect bar{ inner.x, inner.y, filled, inner.h };
                    const float barRad = std::min(std::max(0.0f, rad - 3), filled / 2);
                    const Color from = custom(u.hover, t.accent);
                    if (t.style == Style::Neon) glow(c, bar, barRad, from, 0.6, 5);
                    gradient(c, bar, barRad, lighten(from, 0.28), darken(from, 0.12));
                    c.pushClip(bar);
                    // Ukośne paski dla stylów z fakturą
                    if (t.style == Style::Candy)
                        for (float x = bar.x - bar.h; x < bar.x + bar.w; x += 16)
                            c.line(x, bar.y + bar.h, x + bar.h, bar.y, { 255, 255, 255, 60 }, 5);
                    if (t.style == Style::Retro)
                        for (float x = bar.x + 8; x < bar.x + bar.w; x += 10) c.fillRect({ x, bar.y, 2, bar.h }, back);
                    c.popClip();
                }
                ring(c, r, rad, u.borderWidth > 0 ? float(u.borderWidth) : std::max(1.0f, std::min(t.borderWidth, 2.0f)),
                     custom(u.border, t.fieldBorder));
                if (!e.text.empty())
                {
                    const Color color = p.textColor(t.style == Style::Soft && t.text.r < 128 ? t.text : Color{ 255, 255, 255, 255 });
                    if (color.r + color.g > 300)
                        world.drawText(c, std::floor(r.x + (r.w - p.width(e.text)) / 2 + 1),
                                       std::floor(r.y + (r.h - p.lineHeight()) / 2 + 1), e.text, { 0, 0, 0, 150 }, e.textSize,
                                       p.fontId);
                    p.text(r, e.text, color, alignOf(u, Align::Center));
                }
                break;
            }
            case UiType::Input:
            {
                Look look = fieldLook(t, u, std::min(radius, r.h / 2));
                outline(look);
                if (u.focusT > 0.01) glow(c, r, look.radius, t.accent, 0.55 * u.focusT, 4);
                surface(c, t, r, look, u.hoverT, false);
                if (u.focusT > 0.01) ring(c, r, look.radius, 2, fade(t.accent, u.focusT));
                const Rect box{ r.x + gui::InputPad, r.y, r.w - 2 * gui::InputPad, r.h };
                const bool focused = world.uiFocused == e.id;
                const size_t caret = std::min(u.caret, e.text.size());
                const float scroll = focused ? gui::inputScroll(world, item, caret) : 0;
                const float line = p.lineHeight(), y = std::floor(r.y + (r.h - line) / 2);
                c.pushClip({ box.x - 1, r.y + 2, box.w + 3, r.h - 4 });
                const Color color = t.style == Style::Wood ? t.text : p.textColor(t.text);
                if (e.text.empty() && !u.placeholder.empty())
                    world.drawText(c, box.x + (focused ? 5 : 0), y, u.placeholder, t.muted, e.textSize, p.fontId);
                else p.line(box.x - scroll, y, e.text, color);
                if (focused && std::fmod(time, 1.0) < 0.6)
                {
                    const float x = std::floor(box.x - scroll + p.width(e.text.substr(0, caret)));
                    c.fillRect({ x + 1, y + 2, 2, line - 4 }, t.accent);
                }
                c.popClip();
                break;
            }
            case UiType::Dropdown:
            {
                Look look = buttonLook(t, u, std::min(radius, r.h / 2));
                outline(look);
                focusRing(r, look.radius);
                surface(c, t, r, look, u.hoverT, true);
                const bool chosen = u.selected >= 0 && u.selected < int(u.items.size());
                std::string value = chosen ? u.items[size_t(u.selected)] : u.placeholder;
                float left = r.x + 12;
                if (!e.text.empty())
                {
                    const std::string head = e.text + ": ";
                    p.text({ left, r.y, r.w - 44, r.h }, head, fade(p.textColor(t.buttonText), 0.7), Align::Left);
                    left += p.width(head);
                }
                p.text({ left, r.y, r.x + r.w - 32 - left, r.h }, value,
                       fade(p.textColor(t.buttonText), chosen ? 1.0 : 0.6), Align::Left);
                chevron(c, r.x + r.w - 20, r.y + r.h / 2, 5, u.openT,
                        mix(p.textColor(t.buttonText), t.accent, t.style == Style::Soft ? u.hoverT : 0));
                break;
            }
            case UiType::List:
            {
                Look look = fieldLook(t, u, std::min(radius, 14.0f));
                look.top = look.bottom = custom(u.background, t.field);
                outline(look);
                focusRing(r, look.radius);
                surface(c, t, r, look, 0, false);
                const float height = gui::rowHeight(e);
                int highlight = -1;
                if (world.uiHovered == e.id)
                {
                    const float offset = world.uiMouseY - r.y - gui::ListPad;
                    if (offset >= 0) highlight = u.scroll + int(offset / height);
                }
                rows(p, r, u, gui::listRows(item), height, highlight);
                break;
            }
            }

            if (!item.enabled && u.type != UiType::Panel && u.type != UiType::Label)
                c.fillRoundRect(r, std::min(radius, r.h / 2), { 110, 114, 125, 130 });
        }

        void drawPopup(World& world, Canvas& c, const UiItem& item, const Theme& t)
        {
            const Entity& e = *item.e;
            const UiData& u = *e.ui;
            const gui::Popup popup = gui::popupOf(world, item);
            // Rozwijanie od strony przycisku
            Rect shown = popup.r;
            const float height = std::floor(popup.r.h * float(0.45 + 0.55 * u.openT));
            if (popup.r.y < item.r.y) shown.y = popup.r.y + popup.r.h - height;
            shown.h = height;
            const float radius = std::min(t.radius, 12.0f);
            Color top = t.panelTop, bottom = t.panelBottom;
            if (t.style == Style::Glass) { top = { 44, 54, 92, 245 }; bottom = { 30, 38, 70, 245 }; }
            else top.a = bottom.a = 255;
            shadow(c, shown, radius, 8, 100, 4);
            gradient(c, shown, radius, top, bottom);
            ring(c, shown, radius, std::max(1.0f, std::min(t.borderWidth, 2.0f)),
                 t.style == Style::Neon ? t.accent : t.panelBorder);
            const Painter p{ world, c, e, t, gui::fontOf(world, e) };
            c.pushClip(shown);
            rows(p, popup.r, u, popup.rows, popup.row, u.highlight);
            c.popClip();
        }
    }

    const std::vector<std::string>& uiThemeNames()
    {
        static const std::vector<std::string> names = [] {
            std::vector<std::string> list;
            for (const Theme& t : Themes) list.push_back(t.name);
            return list;
        }();
        return names;
    }

    namespace gui
    {
        std::string fontOf(World& world, const Entity& e)
        {
            if (!e.font.empty()) return e.font;
            if (!world.config.font.empty()) return world.config.font;
            const char* preferred = themeByName(world.uiThemeOf(e)).font;
            if (builtinFont(preferred)) return preferred;
            return builtinFont("inter") ? "inter" : "pixel";
        }
    }

    // Motyw elementu: własny, panelu nadrzędnego, sceny, "dark"
    std::string World::uiThemeOf(const Entity& e) const
    {
        const Entity* current = &e;
        for (int depth = 0; current && depth < 16; depth++)
        {
            if (!current->ui->theme.empty()) return current->ui->theme;
            const uint64_t parent = current->ui->parentId;
            current = nullptr;
            if (parent)
                if (const EntityPtr p = findById(parent)) current = p.get();
        }
        return scene.uiTheme.empty() ? "dark" : scene.uiTheme;
    }

    void World::drawUi(Canvas& target)
    {
        const std::vector<UiItem> items = uiLayout();
        const double time = double(uiClock) * Step;
        const UiItem* open = nullptr;
        for (const UiItem& item : items)
        {
            if (skipOverBudget()) return;
            const Entity& e = *item.e;
            if (item.r.x > target.width() + 64 || item.r.y > target.height() + 64 || item.r.x + item.r.w < -64
                || item.r.y + item.r.h < -64)
                continue;
            drawWidget(*this, target, item, themeByName(uiThemeOf(e)), time);
            if (uiOpen == e.id) open = &item;
            // Własne rysowanie elementu (nad widżetem, pod kolejnymi elementami)
            if (e.instance && engine->has(*e.instance, "draw"))
            {
                hud.clear();
                canvas = &target;
                invoke(item.e, "draw", {});
                canvas = nullptr;
                for (const auto& command : hud) command(target);
                hud.clear();
            }
        }
        if (open) drawPopup(*this, target, *open, themeByName(uiThemeOf(*open->e)));
    }
}
