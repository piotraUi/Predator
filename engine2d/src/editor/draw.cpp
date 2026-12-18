#include "draw.h"
#include "brand.h"
#include "wn/ui.h"
#include <algorithm>
#include <cmath>

namespace wn::editor
{
    Color mix(Color a, Color b, float t)
    {
        t = std::clamp(t, 0.0f, 1.0f);
        auto m = [t](int x, int y) { return uint8_t(std::lround(x + (y - x) * t)); };
        return { m(a.r, b.r), m(a.g, b.g), m(a.b, b.b), m(a.a, b.a) };
    }

    Color withAlpha(Color c, int alpha)
    {
        c.a = uint8_t(std::clamp(alpha, 0, 255));
        return c;
    }

    void drawLogo(Canvas& canvas, float x, float y, float size)
    {
        drawBrandIcon(canvas, x, y, size);
    }

    void drawBackdrop(Canvas& canvas, float time)
    {
        const int w = canvas.width(), h = canvas.height();
        const Color top{ 33, 33, 36 }, bottom{ 19, 19, 21 };
        for (int y = 0; y < h; y += 2)
            canvas.fillRect({ 0, float(y), float(w), 2 }, mix(top, bottom, float(y) / std::max(1, h - 1)));
        // delikatna czerwona poświata u dołu (kolor marki) i punktowa siatka, jak w Studiu
        const int glow = std::max(1, h / 3);
        for (int i = 0; i < glow; i += 2)
        {
            const float t = 1.0f - float(i) / glow;
            canvas.fillRect({ 0, float(h - i - 2), float(w), 2 }, { 184, 54, 60, uint8_t(26 * t * t) });
        }
        for (int gy = 12; gy < h; gy += 24)
            for (int gx = 12; gx < w; gx += 24) canvas.fillRect({ float(gx), float(gy), 1, 1 }, { 255, 255, 255, 14 });
        // pływające kwadraty (klocki)
        for (int i = 0; i < 10; i++)
        {
            const float px = std::fmod(131.0f * i + 53.0f, float(std::max(1, w)));
            const float speed = 5.0f + (i % 4) * 3.0f;
            const float py = h - std::fmod(time * speed + i * 97.0f, float(h + 60));
            const float s2 = 6.0f + (i % 3) * 4.0f;
            canvas.strokeRect({ std::floor(px), std::floor(py), s2, s2 }, { 255, 255, 255, 22 }, 1);
        }
    }

    void drawIcon(Canvas& c, Icon icon, float cx, float cy, Color k)
    {
        const float x = std::floor(cx) - 7, y = std::floor(cy) - 7;
        auto box = [&](float a, float b, float w, float h) { c.fillRect({ x + a, y + b, w, h }, k); };
        auto frame = [&](float a, float b, float w, float h) { c.strokeRect({ x + a, y + b, w, h }, k, 1); };
        auto tri = [&](float ax, float ay, float bx, float by, float dx, float dy) {
            c.fillTriangle({ x + ax, y + ay }, { x + bx, y + by }, { x + dx, y + dy }, k);
        };
        auto line = [&](float ax, float ay, float bx, float by, int t = 2) {
            c.line(x + ax, y + ay, x + bx, y + by, k, t);
        };
        switch (icon)
        {
        case Icon::Play: tri(3, 1, 13, 7, 3, 13); break;
        case Icon::Stop: box(2, 2, 10, 10); break;
        case Icon::Restart:
            for (int a = 40; a <= 320; a += 8)
            {
                const float t = a * 3.14159265f / 180.0f;
                box(std::floor(6.5f + 5 * std::cos(t)), std::floor(6.5f + 5 * std::sin(t)), 2, 2);
            }
            tri(8, 1, 14, 0, 13, 7);
            break;
        case Icon::Save:
            frame(1, 1, 12, 12);
            box(4, 1, 6, 4);
            box(3, 8, 8, 5);
            break;
        case Icon::Undo:
            tri(0, 5, 6, 0, 6, 10);
            box(5, 4, 7, 2);
            box(11, 5, 2, 7);
            box(6, 11, 6, 2);
            break;
        case Icon::Redo:
            tri(14, 5, 8, 0, 8, 10);
            box(2, 4, 7, 2);
            box(1, 5, 2, 7);
            box(2, 11, 6, 2);
            break;
        case Icon::Plus: box(6, 2, 2, 10); box(2, 6, 10, 2); break;
        case Icon::Trash:
            box(2, 3, 10, 2);
            box(5, 1, 4, 2);
            frame(3, 5, 8, 8);
            box(5, 7, 1, 4);
            box(8, 7, 1, 4);
            break;
        case Icon::Copy: frame(1, 1, 9, 9); box(4, 4, 9, 9); break;
        case Icon::Up: tri(7, 2, 13, 10, 1, 10); break;
        case Icon::Down: tri(1, 4, 13, 4, 7, 12); break;
        case Icon::Export:
            frame(1, 6, 12, 7);
            box(6, 3, 2, 7);
            tri(7, 0, 11, 4, 3, 4);
            break;
        case Icon::Download:
            box(1, 12, 12, 2);
            box(6, 0, 2, 7);
            tri(2, 5, 12, 5, 7, 11);
            break;
        case Icon::Upload:
            box(1, 12, 12, 2);
            box(6, 4, 2, 7);
            tri(2, 6, 12, 6, 7, 0);
            break;
        case Icon::Help: ui::drawText(c, x + 3, y - 1, "?", k, 15.0f); break;
        case Icon::Window:
            box(1, 1, 5, 5);
            box(8, 1, 5, 5);
            box(1, 8, 5, 5);
            box(8, 8, 5, 5);
            break;
        case Icon::Folder: box(1, 2, 5, 2); box(1, 4, 12, 8); break;
        case Icon::Scene:
            frame(1, 2, 12, 10);
            tri(3, 11, 6, 6, 9, 11);
            box(9, 4, 2, 2);
            break;
        case Icon::Script:
            line(4, 3, 1, 7, 1);
            line(1, 7, 4, 11, 1);
            line(9, 3, 12, 7, 1);
            line(12, 7, 9, 11, 1);
            line(8, 2, 5, 12, 1);
            break;
        case Icon::Image:
            frame(1, 1, 12, 12);
            c.fillCircle(x + 5, y + 5, 1.5f, k);
            tri(3, 11, 8, 6, 12, 11);
            break;
        case Icon::File: frame(2, 1, 10, 12); box(4, 4, 6, 1); box(4, 7, 6, 1); box(4, 10, 4, 1); break;
        case Icon::Home: tri(7, 0, 14, 7, 0, 7); box(3, 7, 8, 6); break;
        case Icon::Star: tri(7, 0, 11, 10, 3, 10); tri(1, 4, 13, 4, 7, 12); break;
        case Icon::Eye:
            c.strokeCircle(x + 7, y + 7, 5, k, 1);
            c.fillCircle(x + 7, y + 7, 2, k);
            break;
        }
    }
}
