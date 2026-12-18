// Programowy renderer 2D.
//
// Konwencje:
//   - piksel (px, py) należy do kształtu, gdy należy do niego jego środek (px+0.5, py+0.5);
//     prostokąty, obrazy i clip mają więc ostre krawędzie i stykają się bez szczelin;
//   - koła, zaokrąglenia, trójkąty, obrócone prostokąty i skośne linie są wygładzane;
//   - współrzędne linii to indeksy pikseli (oba końce włącznie);
//   - obrys (strokeRect, strokeCircle) rośnie do wewnątrz;
//   - NaN i puste rozmiary nic nie rysują, ogromne wartości są przycinane przed pętlami.
#include "wn/canvas.h"
#include "wn/util.h"
#include "font.h"
#include "textdraw.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <limits>

namespace wn
{
    namespace
    {
        // Granica współrzędnych: dalej i tak nic nie widać, a rachunki w double pozostają dokładne
        constexpr double Far = 1e9;
        constexpr double Pi = 3.14159265358979323846;
        constexpr int MaxTextScale = 256;

        bool finite(double v) { return std::isfinite(v); }

        // double -> int ograniczone do [lo, hi]; NaN daje lo
        int clampInt(double v, int lo, int hi)
        {
            if (!(v > lo)) return lo;
            if (v >= hi) return hi;
            return int(v);
        }

        // Pierwszy piksel, którego środek leży na prawo od krawędzi v (lub na niej)
        int snap(double v, int lo, int hi) { return clampInt(std::floor(v + 0.5), lo, hi); }

        // Obszar pikseli [x0, x1) x [y0, y1)
        struct Box
        {
            int x0, y0, x1, y1;
            bool empty() const { return x0 >= x1 || y0 >= y1; }
        };

        Box intersectRect(const Box& b, double x0, double y0, double x1, double y1)
        {
            return { snap(x0, b.x0, b.x1), snap(y0, b.y0, b.y1), snap(x1, b.x0, b.x1), snap(y1, b.y0, b.y1) };
        }

        // Pokrycie [0,1] -> [0,256]
        int coverage(double c)
        {
            if (!(c > 0)) return 0;
            if (c >= 1) return 256;
            return int(c * 256 + 0.5);
        }

        // x / 255 z zaokrągleniem, dla x <= 255*255
        inline uint32_t div255(uint32_t x)
        {
            x += 128;
            return (x + (x >> 8)) >> 8;
        }

        // Source-over na pikselu o dowolnej alfie; sa w (0, 255)
        uint32_t blendGeneral(uint32_t d, uint32_t s, uint32_t sa)
        {
            const uint32_t da = d >> 24;
            const uint32_t dw = div255(da * (255 - sa));
            const uint32_t oa = sa + dw;
            if (oa == 0) return 0;
            uint32_t out = oa << 24;
            for (int shift = 0; shift < 24; shift += 8)
            {
                const uint32_t c = (((s >> shift) & 255) * sa + ((d >> shift) & 255) * dw + oa / 2) / oa;
                out |= std::min(c, 255u) << shift;
            }
            return out;
        }

        // Stały kolor o alfie 1..254 przygotowany do wielokrotnego mieszania
        struct Blender
        {
            uint32_t src, sa, inv, rb, g;

            Blender(uint32_t color, uint32_t alpha)
                : src(color), sa(alpha), inv(255 - alpha),
                  rb((color & 0x00FF00FFu) * alpha + 0x00800080u),
                  g(((color >> 8) & 255) * alpha + 128) {}

            uint32_t operator()(uint32_t d) const
            {
                if (d < 0xFF000000u) return blendGeneral(d, src, sa);
                // cel nieprzezroczysty: R i B liczone razem w jednym słowie
                uint32_t t = rb + (d & 0x00FF00FFu) * inv;
                t = ((t + ((t >> 8) & 0x00FF00FFu)) >> 8) & 0x00FF00FFu;
                uint32_t u = g + ((d >> 8) & 255) * inv;
                u = (u + (u >> 8)) >> 8;
                return 0xFF000000u | t | (u << 8);
            }
        };

        // Pojedynczy piksel o dowolnej alfie źródła
        inline void blendPixel(uint32_t& d, uint32_t s)
        {
            const uint32_t a = s >> 24;
            if (a == 255) d = s;
            else if (a != 0) d = Blender(s, a)(d);
        }

        void fillSpan(uint32_t* p, int count, uint32_t color)
        {
            if (count <= 0) return;
            const uint32_t a = color >> 24;
            if (a == 255) std::fill_n(p, count, color);
            else if (a != 0)
            {
                const Blender blend(color, a);
                // powtarzające się tło (typowe w GUI) liczymy tylko raz
                uint32_t last = p[0], result = blend(last);
                for (int i = 0; i < count; i++)
                {
                    if (p[i] != last) { last = p[i]; result = blend(last); }
                    p[i] = result;
                }
            }
        }

        // Kolor z dodatkowym pokryciem krawędzi (0..256)
        inline void coverPixel(uint32_t& d, uint32_t color, int cov)
        {
            const uint32_t a = ((color >> 24) * uint32_t(cov) + 128) >> 8;
            blendPixel(d, (color & 0x00FFFFFFu) | (a << 24));
        }

        // Cel rysowania: obraz oraz przycięcie bieżącego clip do jego rozmiaru
        struct Surface
        {
            uint32_t* data;
            int stride;
            Box box;
            uint32_t* row(int y) const { return data + std::ptrdiff_t(y) * stride; }
        };

        Surface surfaceOf(Image& img, const std::vector<Rect>& clip)
        {
            Surface s{ img.pixels.data(), img.width, { 0, 0, 0, 0 } };
            if (img.width <= 0 || img.height <= 0 || img.pixels.size() < size_t(img.width) * size_t(img.height))
                return s;
            s.box = { 0, 0, img.width, img.height };
            if (!clip.empty())
            {
                const Rect& c = clip.back();
                s.box = intersectRect(s.box, c.x, c.y, double(c.x) + c.w, double(c.y) + c.h);
            }
            return s;
        }

        void fillBox(const Surface& s, const Box& b, uint32_t color)
        {
            if (b.empty()) return;
            for (int y = b.y0; y < b.y1; y++) fillSpan(s.row(y) + b.x0, b.x1 - b.x0, color);
        }

        // Krawędzie prostokąta w double; false gdy pusty lub nieliczbowy
        struct Edges { double x0, y0, x1, y1; };

        bool edgesOf(const Rect& r, Edges& e)
        {
            e = { r.x, r.y, double(r.x) + r.w, double(r.y) + r.h };
            return r.w > 0 && r.h > 0 && !std::isnan(e.x0) && !std::isnan(e.y0) && !std::isnan(e.x1) && !std::isnan(e.y1);
        }

        struct Point { double x, y; };

        // Wygładzone wypełnienie wielokąta wypukłego (3 lub 4 wierzchołki):
        // 4 linie próbkowania na wiersz, pokrycie w poziomie liczone dokładnie.
        void fillConvex(const Surface& s, const Point* pts, int n, uint32_t color)
        {
            constexpr int Samples = 4;
            double minY = pts[0].y, maxY = pts[0].y;
            for (int i = 0; i < n; i++)
            {
                if (!(std::fabs(pts[i].x) <= 1e30) || !(std::fabs(pts[i].y) <= 1e30)) return;
                minY = std::min(minY, pts[i].y);
                maxY = std::max(maxY, pts[i].y);
            }
            const int y0 = clampInt(std::floor(minY), s.box.y0, s.box.y1);
            const int y1 = clampInt(std::ceil(maxY), s.box.y0, s.box.y1);
            const double left = s.box.x0, right = s.box.x1;

            for (int y = y0; y < y1; y++)
            {
                double lo[Samples], hi[Samples];
                double outerLo = right, outerHi = left, innerLo = left, innerHi = right;
                int valid = 0;
                for (int k = 0; k < Samples; k++)
                {
                    const double sy = y + (k + 0.5) / Samples;
                    double a = std::numeric_limits<double>::infinity(), b = -a;
                    for (int i = 0; i < n; i++)
                    {
                        const Point& p = pts[i];
                        const Point& q = pts[(i + 1) % n];
                        if ((p.y <= sy) == (q.y <= sy)) continue;
                        const double x = p.x + (q.x - p.x) * ((sy - p.y) / (q.y - p.y));
                        a = std::min(a, x);
                        b = std::max(b, x);
                    }
                    a = std::max(a, left);
                    b = std::min(b, right);
                    if (!(a < b)) { lo[k] = hi[k] = left; continue; }
                    lo[k] = a;
                    hi[k] = b;
                    outerLo = std::min(outerLo, a);
                    outerHi = std::max(outerHi, b);
                    innerLo = std::max(innerLo, a);
                    innerHi = std::min(innerHi, b);
                    valid++;
                }
                if (valid == 0) continue;

                const int from = clampInt(std::floor(outerLo), s.box.x0, s.box.x1);
                const int to = clampInt(std::ceil(outerHi), s.box.x0, s.box.x1);
                // środek wiersza pokryty we wszystkich próbkach
                int solid0 = to, solid1 = to;
                if (valid == Samples)
                {
                    const int a = clampInt(std::ceil(innerLo), from, to);
                    const int b = clampInt(std::floor(innerHi), from, to);
                    if (a < b) { solid0 = a; solid1 = b; }
                }
                uint32_t* row = s.row(y);
                auto edge = [&](int begin, int end) {
                    for (int x = begin; x < end; x++)
                    {
                        double sum = 0;
                        for (int k = 0; k < Samples; k++)
                            sum += std::max(0.0, std::min(hi[k], x + 1.0) - std::max(lo[k], double(x)));
                        coverPixel(row[x], color, coverage(sum / Samples));
                    }
                };
                edge(from, solid0);
                fillSpan(row + solid0, solid1 - solid0, color);
                edge(solid1, to);
            }
        }

        // Pierścień (inner > 0) lub koło (inner <= 0) z wygładzaniem
        void drawDisc(const Surface& s, double cx, double cy, double outer, double inner, uint32_t color)
        {
            const double reach = outer + 0.5;
            const int y0 = clampInt(std::floor(cy - reach), s.box.y0, s.box.y1);
            const int y1 = clampInt(std::ceil(cy + reach), s.box.y0, s.box.y1);
            // bardzo małe koła blakną zamiast migotać
            const double fade = std::min(1.0, 2 * outer);
            const double full = outer - 0.5, hole = inner - 0.5;
            const bool ring = inner > 0;

            for (int y = y0; y < y1; y++)
            {
                const double dy = y + 0.5 - cy;
                const double reach2 = reach * reach - dy * dy;
                if (!(reach2 > 0)) continue;
                const double ext = std::sqrt(reach2);
                const int from = clampInt(std::floor(cx - ext - 0.5), s.box.x0, s.box.x1);
                const int to = clampInt(std::ceil(cx + ext + 0.5), s.box.x0, s.box.x1);
                uint32_t* row = s.row(y);

                // przedział środków o pełnym pokryciu zewnętrznym
                int solid0 = to, solid1 = to;
                const double full2 = full > 0 ? full * full - dy * dy : -1;
                if (full2 > 0)
                {
                    const double f = std::sqrt(full2);
                    const int a = clampInt(std::ceil(cx - f - 0.5), from, to);
                    const int b = clampInt(std::floor(cx + f - 0.5) + 1, from, to);
                    if (a < b) { solid0 = a; solid1 = b; }
                }
                // przedział w całości wewnątrz otworu pierścienia
                int hole0 = to, hole1 = to;
                const double hole2 = ring && hole > 0 ? hole * hole - dy * dy : -1;
                if (hole2 > 0)
                {
                    const double h = std::sqrt(hole2);
                    const int a = clampInt(std::ceil(cx - h - 0.5), from, to);
                    const int b = clampInt(std::floor(cx + h - 0.5) + 1, from, to);
                    if (a < b) { hole0 = a; hole1 = b; }
                }

                auto edge = [&](int begin, int end) {
                    for (int x = begin; x < end; x++)
                    {
                        if (x >= hole0 && x < hole1) { x = hole1 - 1; continue; }
                        const double dx = x + 0.5 - cx;
                        const double d = std::sqrt(dx * dx + dy * dy);
                        double c = std::min(1.0, outer + 0.5 - d) * fade;
                        if (ring) c -= std::max(0.0, std::min(1.0, inner + 0.5 - d));
                        coverPixel(row[x], color, coverage(c));
                    }
                };
                edge(from, solid0);
                if (!ring) fillSpan(row + solid0, solid1 - solid0, color);
                else edge(solid0, solid1);
                edge(solid1, to);
            }
        }

        // Przycięcie odcinka do prostokąta (Liang-Barsky); false gdy leży całkiem poza nim
        bool clipSegment(Point& a, Point& b, double x0, double y0, double x1, double y1)
        {
            const double dx = b.x - a.x, dy = b.y - a.y;
            const double p[4] = { -dx, dx, -dy, dy };
            const double q[4] = { a.x - x0, x1 - a.x, a.y - y0, y1 - a.y };
            double t0 = 0, t1 = 1;
            for (int i = 0; i < 4; i++)
            {
                if (p[i] == 0)
                {
                    if (q[i] < 0) return false;
                    continue;
                }
                const double t = q[i] / p[i];
                if (p[i] < 0) t0 = std::max(t0, t);
                else t1 = std::min(t1, t);
            }
            if (!(t0 <= t1)) return false;
            const Point start = a;
            if (t0 > 0) a = { start.x + dx * t0, start.y + dy * t0 };
            if (t1 < 1) b = { start.x + dx * t1, start.y + dy * t1 };
            return true;
        }

        // Zawęża [lo, hi] do t spełniających min <= base + step * t < max
        void narrow(double base, double step, double min, double max, double& lo, double& hi)
        {
            if (std::fabs(step) < 1e-12)
            {
                if (base < min || base >= max) hi = lo - 1;
                return;
            }
            double a = (min - base) / step, b = (max - base) / step;
            if (a > b) std::swap(a, b);
            lo = std::max(lo, a);
            hi = std::min(hi, b);
        }

        // cos i sin kąta w stopniach, dokładne dla wielokrotności 90
        void rotation(double degrees, double& c, double& s)
        {
            double d = std::fmod(degrees, 360.0);
            if (d < 0) d += 360;
            if (d == 0) { c = 1; s = 0; }
            else if (d == 90) { c = 0; s = 1; }
            else if (d == 180) { c = -1; s = 0; }
            else if (d == 270) { c = 0; s = -1; }
            else { c = std::cos(d * Pi / 180); s = std::sin(d * Pi / 180); }
        }

        // Mnożenie piksela przez kolor (wszystkie cztery kanały)
        inline uint32_t modulate(uint32_t p, uint32_t tint)
        {
            return div255((p & 255) * (tint & 255))
                 | div255(((p >> 8) & 255) * ((tint >> 8) & 255)) << 8
                 | div255(((p >> 16) & 255) * ((tint >> 16) & 255)) << 16
                 | div255((p >> 24) * (tint >> 24)) << 24;
        }

        // Odwzorowanie jednej osi: współrzędna t w [0, 1) -> indeks piksela źródła
        struct Axis
        {
            double start, size; // fragment źródła
            int min, max;       // dozwolone indeksy [min, max]: we fragmencie i w obrazie
            double outer0, outer1; // indeksy brzegowe fragmentu (mogą wychodzić poza obraz)

            // false gdy fragment nie ma części wspólnej z obrazem
            bool init(double from, double length, int imageSize)
            {
                start = from;
                size = length;
                if (!(length > 0) || !(std::fabs(from) < Far) || !(length < Far)) return false;
                outer0 = std::floor(from);
                outer1 = std::max(outer0, std::ceil(from + length) - 1);
                if (outer1 < 0 || outer0 >= imageSize) return false;
                min = clampInt(outer0, 0, imageSize - 1);
                max = clampInt(outer1, 0, imageSize - 1);
                return true;
            }

            // -1 gdy próbka wypada poza obraz źródłowy (piksel przezroczysty)
            int index(double position) const
            {
                double i = std::floor(position);
                i = std::max(outer0, std::min(outer1, i)); // bez wycieków z sąsiednich klatek atlasu
                if (i < min || i > max) return -1;
                return int(i);
            }
        };

        void drawText(const Surface& s, double left, double top, const std::string& utf8, uint32_t color, int scale)
        {
            const int cellW = Canvas::GlyphWidth * scale, cellH = Canvas::GlyphHeight * scale;
            const bool opaque = (color >> 24) == 255;
            double x = left, y = top;
            size_t pos = 0;
            while (pos < utf8.size())
            {
                if (y >= s.box.y1) return;
                // wiersz powyżej clip albo reszta linii na prawo od niego: skok do następnej linii
                if (y + cellH <= s.box.y0 || x >= s.box.x1)
                {
                    const size_t newline = utf8.find('\n', pos);
                    if (newline == std::string::npos) return;
                    pos = newline + 1;
                    x = left;
                    y += cellH;
                    continue;
                }
                const uint32_t cp = utf8Next(utf8, pos);
                if (cp == '\n') { x = left; y += cellH; continue; }
                if (cp == '\r') continue;
                const double gx = x;
                x += cellW;
                if (cp == ' ' || cp == '\t' || gx + cellW <= s.box.x0) continue;

                // tutaj komórka przecina clip, więc współrzędne mieszczą się w int
                const int ix = int(gx), iy = int(y);
                const uint8_t* rows = gfx::glyphRows(cp);

                if (scale == 1 && opaque && ix >= s.box.x0 && iy >= s.box.y0 && ix + 8 <= s.box.x1 && iy + 16 <= s.box.y1)
                {
                    uint32_t* p = s.row(iy) + ix;
                    for (int r = 0; r < 16; r++, p += s.stride)
                    {
                        const unsigned bits = rows[r];
                        if (!bits) continue;
                        if (bits & 0x80) p[0] = color;
                        if (bits & 0x40) p[1] = color;
                        if (bits & 0x20) p[2] = color;
                        if (bits & 0x10) p[3] = color;
                        if (bits & 0x08) p[4] = color;
                        if (bits & 0x04) p[5] = color;
                        if (bits & 0x02) p[6] = color;
                        if (bits & 0x01) p[7] = color;
                    }
                    continue;
                }

                for (int r = 0; r < 16; r++)
                {
                    const unsigned bits = rows[r];
                    if (!bits) continue;
                    const int y0 = std::max(iy + r * scale, s.box.y0);
                    const int y1 = std::min(iy + (r + 1) * scale, s.box.y1);
                    if (y0 >= y1) continue;
                    // ciągi zapalonych bitów rysowane jako odcinki
                    for (int col = 0; col < 8;)
                    {
                        if (!(bits & (0x80u >> col))) { col++; continue; }
                        int end = col + 1;
                        while (end < 8 && (bits & (0x80u >> end))) end++;
                        const int x0 = std::max(ix + col * scale, s.box.x0);
                        const int x1 = std::min(ix + end * scale, s.box.x1);
                        for (int py = y0; py < y1; py++) fillSpan(s.row(py) + x0, x1 - x0, color);
                        col = end;
                    }
                }
            }
        }

        // Czcionka 8x16 przy niecałkowitym powiększeniu: piksel obrazu dostaje tyle koloru, jaka jego część
        // leży w zapalonych polach glifu (krawędzie zostają ostre, kreski nie wychodzą nierówne).
        void drawTextScaled(const Surface& s, double left, double top, const std::string& utf8, uint32_t color,
                            double kx, double ky)
        {
            const double cellW = Canvas::GlyphWidth * kx, cellH = Canvas::GlyphHeight * ky;
            const gfx::TextTarget target{ s.data, s.stride, s.box.x0, s.box.y0, s.box.x1, s.box.y1 };
            std::vector<uint8_t> mask;
            double x = left, y = top;
            size_t pos = 0;
            while (pos < utf8.size())
            {
                if (y >= s.box.y1) return;
                const uint32_t cp = utf8Next(utf8, pos);
                if (cp == '\n') { x = left; y += cellH; continue; }
                if (cp == '\r') continue;
                const double gx = x;
                x += cellW;
                if (cp == ' ' || cp == '\t' || gx >= s.box.x1 || gx + cellW <= s.box.x0 || y + cellH <= s.box.y0) continue;
                const uint8_t* rows = gfx::glyphRows(cp);
                const int x0 = int(std::floor(gx)), y0 = int(std::floor(y));
                const int w = int(std::ceil(gx + cellW)) - x0, h = int(std::ceil(y + cellH)) - y0;
                if (w <= 0 || h <= 0 || w > 4096 || h > 8192) continue;
                mask.assign(size_t(w) * size_t(h), 0);
                for (int py = 0; py < h; py++)
                {
                    const double a = (y0 + py - y) / ky, b = (y0 + py + 1 - y) / ky;
                    for (int px = 0; px < w; px++)
                    {
                        const double c = (x0 + px - gx) / kx, d = (x0 + px + 1 - gx) / kx;
                        double sum = 0;
                        for (int r = std::max(0, int(std::floor(a))); r < std::min(16, int(std::ceil(b))); r++)
                        {
                            const double tall = std::min(b, r + 1.0) - std::max(a, double(r));
                            for (int col = std::max(0, int(std::floor(c))); col < std::min(8, int(std::ceil(d))); col++)
                                if (rows[r] & (0x80u >> col)) sum += tall * (std::min(d, col + 1.0) - std::max(c, double(col)));
                        }
                        const double part = sum * kx * ky;
                        mask[size_t(py) * size_t(w) + size_t(px)] = uint8_t(std::min(1.0, std::max(0.0, part)) * 255 + 0.5);
                    }
                }
                gfx::blendMask(target, mask.data(), w, h, x0, y0, color);
            }
        }

        int hexDigit(char c)
        {
            if (c >= '0' && c <= '9') return c - '0';
            if (c >= 'a' && c <= 'f') return c - 'a' + 10;
            if (c >= 'A' && c <= 'F') return c - 'A' + 10;
            return -1;
        }
    }

    Canvas::Canvas(Image& target, float scaleX, float scaleY) : m_target(target)
    {
        if (scaleY == 0) scaleY = scaleX;
        m_sx = scaleX > 0 && std::isfinite(scaleX) ? std::min(scaleX, 64.0f) : 1;
        m_sy = scaleY > 0 && std::isfinite(scaleY) ? std::min(scaleY, 64.0f) : 1;
    }

    int Canvas::width() const { return m_sx == 1 ? m_target.width : int(std::lround(m_target.width / m_sx)); }
    int Canvas::height() const { return m_sy == 1 ? m_target.height : int(std::lround(m_target.height / m_sy)); }

    Rect Canvas::snapped(Rect r) const
    {
        if (m_sx == 1 && m_sy == 1) return r;
        if (!(r.w > 0 && r.h > 0)) return { 0, 0, 0, 0 };
        const double x0 = std::floor(double(r.x) * m_sx + 0.5), x1 = std::floor((double(r.x) + r.w) * m_sx + 0.5);
        const double y0 = std::floor(double(r.y) * m_sy + 0.5), y1 = std::floor((double(r.y) + r.h) * m_sy + 0.5);
        return { float(x0), float(y0), float(x1 - x0), float(y1 - y0) };
    }

    void Canvas::fillEllipse(float cx, float cy, float rx, float ry, Color c)
    {
        if (c.a == 0 || !(rx > 0) || !(ry > 0) || !finite(rx) || !finite(ry) || !finite(cx) || !finite(cy)) return;
        constexpr int Sides = 96;
        Point pts[Sides];
        const double x = double(cx) * m_sx, y = double(cy) * m_sy, a = double(rx) * m_sx, b = double(ry) * m_sy;
        for (int i = 0; i < Sides; i++)
            pts[i] = { x + a * std::cos(i * 2 * Pi / Sides), y + b * std::sin(i * 2 * Pi / Sides) };
        fillConvex(surfaceOf(m_target, m_clip), pts, Sides, c.pack());
    }

    int Canvas::scaledThickness(int t) const
    {
        if (t <= 0) return t;
        return std::max(1, int(std::lround(std::min(double(t) * (m_sx + m_sy) * 0.5, 1e6))));
    }

    void Canvas::clear(Color c)
    {
        std::fill(m_target.pixels.begin(), m_target.pixels.end(), c.pack());
    }

    void Canvas::pixel(int x, int y, Color c)
    {
        if (m_sx != 1 || m_sy != 1) { fillRect({ float(x), float(y), 1, 1 }, c); return; }
        const Surface s = surfaceOf(m_target, m_clip);
        if (x >= s.box.x0 && x < s.box.x1 && y >= s.box.y0 && y < s.box.y1) blendPixel(s.row(y)[x], c.pack());
    }

    void Canvas::fillRect(Rect r, Color c)
    {
        Edges e;
        if (c.a == 0 || !edgesOf(snapped(r), e)) return;
        const Surface s = surfaceOf(m_target, m_clip);
        fillBox(s, intersectRect(s.box, e.x0, e.y0, e.x1, e.y1), c.pack());
    }

    void Canvas::strokeRect(Rect r, Color c, int thickness)
    {
        Edges e;
        if (c.a == 0 || thickness <= 0 || !edgesOf(snapped(r), e)) return;
        const Surface s = surfaceOf(m_target, m_clip);
        // zaokrąglenie przed odjęciem grubości, żeby wszystkie boki miały równą szerokość
        const double x0 = std::floor(e.x0 + 0.5), y0 = std::floor(e.y0 + 0.5);
        const double x1 = std::floor(e.x1 + 0.5), y1 = std::floor(e.y1 + 0.5);
        const double t = scaledThickness(thickness);
        const uint32_t color = c.pack();
        if (!(x1 - x0 > 2 * t) || !(y1 - y0 > 2 * t))
        {
            fillBox(s, intersectRect(s.box, x0, y0, x1, y1), color);
            return;
        }
        // cztery rozłączne pasy: przy przezroczystości rogi nie ciemnieją
        fillBox(s, intersectRect(s.box, x0, y0, x1, y0 + t), color);
        fillBox(s, intersectRect(s.box, x0, y1 - t, x1, y1), color);
        fillBox(s, intersectRect(s.box, x0, y0 + t, x0 + t, y1 - t), color);
        fillBox(s, intersectRect(s.box, x1 - t, y0 + t, x1, y1 - t), color);
    }

    void Canvas::fillRoundRect(Rect r, float radius, Color c)
    {
        Edges e;
        if (c.a == 0 || !edgesOf(snapped(r), e)) return;
        radius = scaledSize(radius);
        const Surface s = surfaceOf(m_target, m_clip);
        const double x0 = std::floor(e.x0 + 0.5), y0 = std::floor(e.y0 + 0.5);
        const double x1 = std::floor(e.x1 + 0.5), y1 = std::floor(e.y1 + 0.5);
        double rad = std::min({ double(radius), (x1 - x0) / 2, (y1 - y0) / 2, Far });
        const Box b = intersectRect(s.box, x0, y0, x1, y1);
        if (b.empty()) return;
        const uint32_t color = c.pack();
        if (!(rad > 0.5))
        {
            fillBox(s, b, color);
            return;
        }
        const double leftCenter = x0 + rad, rightCenter = x1 - rad;
        const double topCenter = y0 + rad, bottomCenter = y1 - rad;
        const int leftEnd = clampInt(std::ceil(leftCenter - 0.5), b.x0, b.x1);
        const int rightStart = clampInt(std::floor(rightCenter - 0.5) + 1, leftEnd, b.x1);

        for (int y = b.y0; y < b.y1; y++)
        {
            uint32_t* row = s.row(y);
            const double py = y + 0.5;
            const double dy = py < topCenter ? topCenter - py : (py > bottomCenter ? py - bottomCenter : 0);
            if (dy <= 0)
            {
                fillSpan(row + b.x0, b.x1 - b.x0, color);
                continue;
            }
            auto corner = [&](int begin, int end, double center) {
                for (int x = begin; x < end; x++)
                {
                    const double dx = x + 0.5 - center;
                    coverPixel(row[x], color, coverage(rad + 0.5 - std::sqrt(dx * dx + dy * dy)));
                }
            };
            corner(b.x0, leftEnd, leftCenter);
            // prosty odcinek krawędzi między narożnikami
            const int middle = coverage(rad + 0.5 - dy);
            if (middle >= 256) fillSpan(row + leftEnd, rightStart - leftEnd, color);
            else
                for (int x = leftEnd; x < rightStart; x++) coverPixel(row[x], color, middle);
            corner(rightStart, b.x1, rightCenter);
        }
    }

    void Canvas::fillRectRotated(Rect r, float degrees, Color c)
    {
        Edges e;
        if (c.a == 0 || !edgesOf(scaled(r), e) || !finite(degrees)) return;
        if (!(std::fabs(e.x0) < Far && std::fabs(e.y0) < Far && std::fabs(e.x1) < Far && std::fabs(e.y1) < Far))
        {
            // prostokąt o nieskończonym lub olbrzymim boku: obrót nie ma praktycznego znaczenia
            fillBox(surfaceOf(m_target, m_clip), intersectRect(surfaceOf(m_target, m_clip).box, e.x0, e.y0, e.x1, e.y1), c.pack());
            return;
        }
        double cs, sn;
        rotation(degrees, cs, sn);
        const double cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2;
        const double hw = (e.x1 - e.x0) / 2, hh = (e.y1 - e.y0) / 2;
        const double local[4][2] = { { -hw, -hh }, { hw, -hh }, { hw, hh }, { -hw, hh } };
        Point pts[4];
        for (int i = 0; i < 4; i++)
            pts[i] = { cx + local[i][0] * cs - local[i][1] * sn, cy + local[i][0] * sn + local[i][1] * cs };
        fillConvex(surfaceOf(m_target, m_clip), pts, 4, c.pack());
    }

    void Canvas::line(float x0, float y0, float x1, float y1, Color c, int thickness)
    {
        if (c.a == 0 || thickness <= 0 || !finite(x0) || !finite(y0) || !finite(x1) || !finite(y1)) return;
        const Surface s = surfaceOf(m_target, m_clip);
        if (s.box.empty()) return;
        const int t = std::min(thickness, 4096);
        const uint32_t color = c.pack();
        const double sx = m_sx, sy = m_sy;

        // linie osiowe: ostry prostokąt
        const double ax = std::floor(double(x0) + 0.5), ay = std::floor(double(y0) + 0.5);
        const double bx = std::floor(double(x1) + 0.5), by = std::floor(double(y1) + 0.5);
        const int before = (t - 1) / 2;
        if (ay == by)
        {
            fillBox(s, intersectRect(s.box, std::min(ax, bx) * sx, (ay - before) * sy, (std::max(ax, bx) + 1) * sx, (ay - before + t) * sy), color);
            return;
        }
        if (ax == bx)
        {
            fillBox(s, intersectRect(s.box, (ax - before) * sx, std::min(ay, by) * sy, (ax - before + t) * sx, (std::max(ay, by) + 1) * sy), color);
            return;
        }

        // skośne: odległość od odcinka (zaokrąglone końce)
        const double half = t * (sx + sy) * 0.25;
        const double reach = half + 0.5;
        Point a{ (x0 + 0.5) * sx, (y0 + 0.5) * sy }, b{ (x1 + 0.5) * sx, (y1 + 0.5) * sy };
        const double margin = reach + 2;
        if (!clipSegment(a, b, s.box.x0 - margin, s.box.y0 - margin, s.box.x1 + margin, s.box.y1 + margin)) return;
        const double dx = b.x - a.x, dy = b.y - a.y;
        const double len2 = dx * dx + dy * dy;
        const double len = std::sqrt(len2);
        const double nx = len > 0 ? -dy / len : 0, ny = len > 0 ? dx / len : 0;

        const int top = clampInt(std::floor(std::min(a.y, b.y) - reach), s.box.y0, s.box.y1);
        const int bottom = clampInt(std::ceil(std::max(a.y, b.y) + reach), s.box.y0, s.box.y1);
        for (int y = top; y < bottom; y++)
        {
            const double py = y + 0.5;
            double lo = std::min(a.x, b.x) - reach, hi = std::max(a.x, b.x) + reach;
            // pas odległości od prostej: -reach <= n . (p - a) <= reach
            if (std::fabs(nx) > 1e-9) narrow((py - a.y) * ny - a.x * nx, nx, -reach, reach, lo, hi);
            if (!(lo <= hi)) continue;
            const int from = clampInt(std::floor(lo - 0.5), s.box.x0, s.box.x1);
            const int to = clampInt(std::ceil(hi + 0.5), s.box.x0, s.box.x1);
            uint32_t* row = s.row(y);
            for (int x = from; x < to; x++)
            {
                const double rx = x + 0.5 - a.x, ry = py - a.y;
                double u = len2 > 0 ? (rx * dx + ry * dy) / len2 : 0;
                u = std::max(0.0, std::min(1.0, u));
                const double ex = rx - dx * u, ey = ry - dy * u;
                const int cov = coverage(reach - std::sqrt(ex * ex + ey * ey));
                if (cov > 0) coverPixel(row[x], color, cov);
            }
        }
    }

    void Canvas::fillCircle(float cx, float cy, float radius, Color c)
    {
        if (c.a == 0 || !(radius > 0) || !finite(radius) || !finite(cx) || !finite(cy)) return;
        drawDisc(surfaceOf(m_target, m_clip), cx * m_sx, cy * m_sy, scaledSize(radius), 0, c.pack());
    }

    void Canvas::strokeCircle(float cx, float cy, float radius, Color c, int thickness)
    {
        if (c.a == 0 || thickness <= 0 || !(radius > 0) || !finite(radius) || !finite(cx) || !finite(cy)) return;
        const double outer = scaledSize(radius), inner = outer - scaledThickness(thickness);
        drawDisc(surfaceOf(m_target, m_clip), cx * m_sx, cy * m_sy, outer, std::max(0.0, inner), c.pack());
    }

    void Canvas::fillTriangle(Vec2 a, Vec2 b, Vec2 c, Color color)
    {
        if (color.a == 0) return;
        const Point pts[3] = { { a.x * m_sx, a.y * m_sy }, { b.x * m_sx, b.y * m_sy }, { c.x * m_sx, c.y * m_sy } };
        fillConvex(surfaceOf(m_target, m_clip), pts, 3, color.pack());
    }

    void Canvas::blit(const Image& src, Rect srcRect, Rect dst, const BlitOptions& options)
    {
        if (&src == &m_target)
        {
            const Image copy = src;
            blit(copy, srcRect, dst, options);
            return;
        }
        if (options.tint.a == 0 || src.width <= 0 || src.height <= 0
            || src.pixels.size() < size_t(src.width) * size_t(src.height))
            return;
        Edges e;
        if (!edgesOf(scaled(dst), e) || !(std::fabs(e.x0) < Far && std::fabs(e.y0) < Far && std::fabs(e.x1) < Far && std::fabs(e.y1) < Far))
            return;
        Axis u, v;
        if (!u.init(srcRect.x, srcRect.w, src.width) || !v.init(srcRect.y, srcRect.h, src.height)) return;
        const Surface s = surfaceOf(m_target, m_clip);
        if (s.box.empty()) return;

        const uint32_t tint = options.tint.pack();
        const bool tinted = tint != 0xFFFFFFFFu;
        const double w = e.x1 - e.x0, h = e.y1 - e.y0;
        // kroki w źródle na jeden piksel dst, ze znakiem zależnym od odbicia
        const double stepU = (options.flipX ? -u.size : u.size) / w;
        const double stepV = (options.flipY ? -v.size : v.size) / h;
        const double originU = options.flipX ? u.start + u.size : u.start;
        const double originV = options.flipY ? v.start + v.size : v.start;
        // przy odbiciu próbka na granicy pikseli należy do niższego indeksu
        const double biasU = options.flipX ? -1e-6 : 1e-6;
        const double biasV = options.flipY ? -1e-6 : 1e-6;

        const float degrees = std::isfinite(options.rotation) ? std::fmod(options.rotation, 360.0f) : 0.0f;
        if (degrees == 0)
        {
            const Box b = intersectRect(s.box, e.x0, e.y0, e.x1, e.y1);
            if (b.empty()) return;
            const int count = b.x1 - b.x0;
            const double firstU = originU + (b.x0 + 0.5 - e.x0) * stepU + biasU;

            // bez skalowania i odbicia w poziomie: piksele źródła idą kolejno
            const bool direct = !options.flipX && u.size == w && std::floor(firstU) >= u.min
                             && std::floor(firstU) + count - 1 <= u.max;
            // w pozostałych przypadkach stałoprzecinkowy krok po źródle (32.32)
            constexpr double One = 4294967296.0;
            const bool fixedPoint = std::fabs(stepU) < 1e6 && std::fabs(firstU) < 1e9;
            const int64_t fixedStep = fixedPoint ? int64_t(stepU * One) : 0;
            const int64_t fixedFirst = fixedPoint ? int64_t(firstU * One) : 0;
            const int64_t lo = int64_t(u.outer0), hi = int64_t(u.outer1);

            for (int y = b.y0; y < b.y1; y++)
            {
                const int sy = v.index(originV + (y + 0.5 - e.y0) * stepV + biasV);
                if (sy < 0) continue;
                const uint32_t* in = src.pixels.data() + std::ptrdiff_t(sy) * src.width;
                uint32_t* out = s.row(y) + b.x0;
                if (direct)
                {
                    const uint32_t* p = in + int(std::floor(firstU));
                    if (!tinted)
                        for (int i = 0; i < count; i++) blendPixel(out[i], p[i]);
                    else
                        for (int i = 0; i < count; i++) blendPixel(out[i], modulate(p[i], tint));
                }
                else if (fixedPoint)
                {
                    int64_t pos = fixedFirst;
                    for (int i = 0; i < count; i++, pos += fixedStep)
                    {
                        const int64_t sx = std::max(lo, std::min(hi, pos >> 32));
                        if (sx < u.min || sx > u.max) continue;
                        const uint32_t p = in[sx];
                        blendPixel(out[i], tinted ? modulate(p, tint) : p);
                    }
                }
                else
                {
                    for (int i = 0; i < count; i++)
                    {
                        const int sx = u.index(firstU + i * stepU);
                        if (sx < 0) continue;
                        blendPixel(out[i], tinted ? modulate(in[sx], tint) : in[sx]);
                    }
                }
            }
            return;
        }

        // obrót: dla każdego piksela w obróconym prostokącie wracamy do układu dst
        double cs, sn;
        rotation(degrees, cs, sn);
        const double cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2;
        const double hw = w / 2, hh = h / 2;
        const double extentY = std::fabs(sn) * hw + std::fabs(cs) * hh;
        const int top = clampInt(std::floor(cy - extentY), s.box.y0, s.box.y1);
        const int bottom = clampInt(std::ceil(cy + extentY), s.box.y0, s.box.y1);
        for (int y = top; y < bottom; y++)
        {
            const double ry = y + 0.5 - cy;
            // lokalne współrzędne jako funkcje rx = x + 0.5 - cx
            const double baseX = ry * sn + hw, baseY = ry * cs + hh;
            double from = s.box.x0 + 0.5 - cx, to = s.box.x1 - 0.5 - cx;
            narrow(baseX, cs, 0, w, from, to);
            narrow(baseY, -sn, 0, h, from, to);
            if (!(from <= to)) continue;
            const int x0 = clampInt(std::floor(from + cx - 0.5), s.box.x0, s.box.x1);
            const int x1 = clampInt(std::ceil(to + cx - 0.5) + 1, s.box.x0, s.box.x1);
            uint32_t* row = s.row(y);
            for (int x = x0; x < x1; x++)
            {
                const double rx = x + 0.5 - cx;
                const double lx = baseX + rx * cs, ly = baseY - rx * sn;
                if (lx < -1e-7 || ly < -1e-7 || lx >= w - 1e-7 || ly >= h - 1e-7) continue;
                const int sx = u.index(originU + lx * stepU + biasU);
                const int sy = v.index(originV + ly * stepV + biasV);
                if (sx < 0 || sy < 0) continue;
                const uint32_t p = src.pixels[size_t(sy) * size_t(src.width) + size_t(sx)];
                blendPixel(row[x], tinted ? modulate(p, tint) : p);
            }
        }
    }

    void Canvas::text(float x, float y, const std::string& utf8, Color c, int scale)
    {
        if (c.a == 0 || !(std::fabs(x) < Far) || !(std::fabs(y) < Far)) return;
        const Surface s = surfaceOf(m_target, m_clip);
        if (s.box.empty()) return;
        scale = std::max(1, std::min(scale, MaxTextScale));
        const double kx = double(scale) * m_sx, ky = double(scale) * m_sy;
        const double k = std::floor(kx + 0.5);
        const double px = std::floor(double(x) + 0.5) * m_sx, py = std::floor(double(y) + 0.5) * m_sy;
        if (k >= 1 && k <= MaxTextScale && std::fabs(kx - k) < 0.02 && std::fabs(ky - k) < 0.02)
            drawText(s, std::floor(px + 0.5), std::floor(py + 0.5), utf8, c.pack(), int(k));
        else
            drawTextScaled(s, px, py, utf8, c.pack(), kx, ky);
    }

    namespace gfx
    {
        void blendMask(const TextTarget& t, const uint8_t* coverage, int width, int height, int x, int y, uint32_t color)
        {
            const int x0 = std::max(x, t.x0), y0 = std::max(y, t.y0);
            const int x1 = std::min(x + width, t.x1), y1 = std::min(y + height, t.y1);
            if (x0 >= x1) return;
            const uint32_t alpha = color >> 24, rgb = color & 0x00FFFFFFu;
            // Korekta grubości: mieszanie w sRGB robi jasny tekst na ciemnym tle cienkim i poszarpanym,
            // a ciemny na jasnym za ciężkim
            struct Curve
            {
                uint8_t v[256];
                explicit Curve(double power)
                {
                    for (int i = 0; i < 256; i++) v[i] = uint8_t(std::pow(i / 255.0, power) * 255 + 0.5);
                }
            };
            static const Curve light(0.82), dark(1.08);
            const uint32_t luma = ((color & 255) * 3 + ((color >> 8) & 255) * 6 + ((color >> 16) & 255)) / 10;
            const uint8_t* curve = luma >= 128 ? light.v : dark.v;
            for (int py = y0; py < y1; py++)
            {
                const uint8_t* in = coverage + std::ptrdiff_t(py - y) * width + (x0 - x);
                uint32_t* out = t.data + std::ptrdiff_t(py) * t.stride + x0;
                for (int i = 0; i < x1 - x0; i++)
                    if (in[i]) blendPixel(out[i], rgb | (div255(alpha * curve[in[i]]) << 24));
            }
        }
    }

    void Canvas::text(float x, float y, const std::string& utf8, Color c, const Font& font, float px)
    {
        if (c.a == 0 || !(std::fabs(x) < Far) || !(std::fabs(y) < Far)) return;
        const auto* outline = dynamic_cast<const gfx::OutlineFont*>(&font);
        if (!outline) { text(x, y, utf8, c, gfx::pixelScale(px)); return; }
        const Surface s = surfaceOf(m_target, m_clip);
        if (s.box.empty()) return;
        // glify rasteryzujemy w rozmiarze docelowym (rozmiar w jednostkach przycięty tak samo jak przy mierzeniu)
        const float size = m_sy == 1 ? px : std::max(4.0f, std::min(px == px ? px : 16.0f, 256.0f)) * m_sy;
        outline->draw({ s.data, s.stride, s.box.x0, s.box.y0, s.box.x1, s.box.y1 }, double(x) * m_sx, double(y) * m_sy,
                      utf8, c.pack(), size);
    }

    int Canvas::textWidth(const std::string& utf8, int scale)
    {
        int64_t longest = 0, current = 0;
        for (size_t pos = 0; pos < utf8.size();)
        {
            const uint32_t cp = utf8Next(utf8, pos);
            if (cp == '\n') current = 0;
            else if (cp != '\r') longest = std::max(longest, ++current);
        }
        const int64_t width = longest * GlyphWidth * std::max(1, std::min(scale, MaxTextScale));
        return int(std::min<int64_t>(width, std::numeric_limits<int>::max()));
    }

    int Canvas::textHeight(const std::string& utf8, int scale)
    {
        const int64_t lines = 1 + std::count(utf8.begin(), utf8.end(), '\n');
        const int64_t height = lines * GlyphHeight * std::max(1, std::min(scale, MaxTextScale));
        return int(std::min<int64_t>(height, std::numeric_limits<int>::max()));
    }

    void Canvas::pushClip(Rect r)
    {
        // clip przechowywany w całych pikselach, niezależnie od chwilowego rozmiaru obrazu
        constexpr int Limit = 1 << 24;
        Box current{ -Limit, -Limit, Limit, Limit };
        if (!m_clip.empty())
        {
            const Rect& c = m_clip.back();
            current = intersectRect(current, c.x, c.y, double(c.x) + c.w, double(c.y) + c.h);
        }
        Edges e;
        Rect result{ 0, 0, 0, 0 };
        if (edgesOf(snapped(r), e))
        {
            const Box b = intersectRect(current, e.x0, e.y0, e.x1, e.y1);
            if (!b.empty()) result = { float(b.x0), float(b.y0), float(b.x1 - b.x0), float(b.y1 - b.y0) };
        }
        m_clip.push_back(result);
    }

    void Canvas::popClip()
    {
        if (!m_clip.empty()) m_clip.pop_back();
    }

    bool parseColor(const std::string& text, Color& out)
    {
        if (!text.empty() && text[0] == '#')
        {
            const size_t n = text.size() - 1;
            if (n != 3 && n != 6 && n != 8) return false;
            int digits[8] = {};
            for (size_t i = 0; i < n; i++)
            {
                digits[i] = hexDigit(text[i + 1]);
                if (digits[i] < 0) return false;
            }
            Color c;
            if (n == 3)
                c = { uint8_t(digits[0] * 17), uint8_t(digits[1] * 17), uint8_t(digits[2] * 17), 255 };
            else
            {
                const auto pair = [&](int i) { return uint8_t(digits[i] * 16 + digits[i + 1]); };
                c = { pair(0), pair(2), pair(4), n == 8 ? pair(6) : uint8_t(255) };
            }
            out = c;
            return true;
        }

        static const struct { const char* name; Color color; } names[] = {
            { "white", { 255, 255, 255, 255 } }, { "black", { 0, 0, 0, 255 } },
            { "red", { 255, 0, 0, 255 } },       { "green", { 0, 255, 0, 255 } },
            { "blue", { 0, 0, 255, 255 } },      { "yellow", { 255, 255, 0, 255 } },
            { "orange", { 255, 165, 0, 255 } },  { "purple", { 128, 0, 128, 255 } },
            { "pink", { 255, 192, 203, 255 } },  { "cyan", { 0, 255, 255, 255 } },
            { "gray", { 128, 128, 128, 255 } },  { "brown", { 139, 69, 19, 255 } },
            { "transparent", { 0, 0, 0, 0 } },
        };
        std::string lower = text;
        for (char& ch : lower)
            if (ch >= 'A' && ch <= 'Z') ch = char(ch - 'A' + 'a');
        for (const auto& entry : names)
            if (lower == entry.name)
            {
                out = entry.color;
                return true;
            }
        return false;
    }

    std::string colorToString(Color c)
    {
        static const char hex[] = "0123456789abcdef";
        std::string s = "#";
        const uint8_t channels[4] = { c.r, c.g, c.b, c.a };
        const int n = c.a < 255 ? 4 : 3;
        for (int i = 0; i < n; i++)
        {
            s += hex[channels[i] >> 4];
            s += hex[channels[i] & 15];
        }
        return s;
    }
}
