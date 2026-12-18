#define WN_TEST_MAIN
#include "wn/canvas.h"
#include "wn/test.h"

#include <cmath>
#include <limits>

using namespace wn;

namespace
{
    const Color Black{ 0, 0, 0, 255 };
    const Color White{ 255, 255, 255, 255 };
    const Color Red{ 255, 0, 0, 255 };
    const float Nan = std::numeric_limits<float>::quiet_NaN();
    const float Inf = std::numeric_limits<float>::infinity();

    uint32_t at(const Image& im, int x, int y) { return im.pixels[size_t(y) * im.width + x]; }
    Color col(const Image& im, int x, int y) { return Color::unpack(at(im, x, y)); }

    int count(const Image& im, Color c)
    {
        int n = 0;
        for (uint32_t p : im.pixels) n += p == c.pack();
        return n;
    }

    bool same(const Image& a, const Image& b) { return a.pixels == b.pixels; }

    // Obraz 2x2: czerwony, zielony / niebieski, biały
    Image quad()
    {
        Image q(2, 2);
        q.pixels = { Red.pack(), Color{ 0, 255, 0, 255 }.pack(), Color{ 0, 0, 255, 255 }.pack(), White.pack() };
        return q;
    }
}

WN_TEST(clearIgnoresClipAndAlpha)
{
    Image im(4, 4, Black);
    Canvas c(im);
    c.pushClip({ 0, 0, 1, 1 });
    c.clear({ 10, 20, 30, 40 });
    CHECK(count(im, { 10, 20, 30, 40 }) == 16);
}

WN_TEST(fillRectCoversPixelCenters)
{
    Image im(10, 10, Black);
    Canvas c(im);
    c.fillRect({ 2, 3, 4, 2 }, Red);
    CHECK(count(im, Red) == 8);
    CHECK(at(im, 2, 3) == Red.pack());
    CHECK(at(im, 5, 4) == Red.pack());
    CHECK(at(im, 6, 4) == Black.pack());
    // sąsiednie prostokąty o ułamkowych krawędziach stykają się bez szczelin i nakładek
    c.clear(Black);
    c.fillRect({ 0, 0, 3.3f, 10 }, { 255, 0, 0, 128 });
    c.fillRect({ 3.3f, 0, 6.7f, 10 }, { 255, 0, 0, 128 });
    for (int x = 0; x < 10; x++) CHECK(col(im, x, 5).r == 128);
}

WN_TEST(alphaBlendIsExact)
{
    for (int sa = 0; sa <= 255; sa += 5)
        for (int d = 0; d <= 255; d += 17)
        {
            Image im(3, 1, { uint8_t(d), uint8_t(255 - d), uint8_t(d), 255 });
            Canvas c(im);
            const Color src{ 200, 100, 7, uint8_t(sa) };
            c.fillRect({ 0, 0, 2, 1 }, src);
            c.pixel(2, 0, src);
            auto mix = [&](int s, int b) { return (s * sa + b * (255 - sa) + 127) / 255; };
            const Color got = col(im, 1, 0);
            CHECK(got.r == mix(200, d));
            CHECK(got.g == mix(100, 255 - d));
            CHECK(got.b == mix(7, d));
            CHECK(got.a == 255);
            CHECK(at(im, 0, 0) == at(im, 2, 0));
        }
}

WN_TEST(alphaBlendOnTransparentTarget)
{
    Image im(1, 1);
    Canvas c(im);
    c.pixel(0, 0, { 100, 150, 200, 128 });
    CHECK(at(im, 0, 0) == (Color{ 100, 150, 200, 128 }.pack()));
    c.pixel(0, 0, { 100, 150, 200, 128 });
    const Color got = col(im, 0, 0);
    CHECK(got.r == 100 && got.g == 150 && got.b == 200);
    CHECK(got.a >= 191 && got.a <= 193);
}

WN_TEST(clipStack)
{
    Image im(10, 10, Black);
    Canvas c(im);
    c.pushClip({ 2, 2, 5, 5 });
    c.pushClip({ 4, 0, 10, 4 });
    c.fillRect({ -100, -100, 1000, 1000 }, Red);
    CHECK(count(im, Red) == 3 * 2);
    c.popClip();
    c.fillRect({ -100, -100, 1000, 1000 }, Red);
    CHECK(count(im, Red) == 25);
    c.popClip();
    c.popClip(); // nadmiarowe jest ignorowane
    c.pushClip({ 20, 20, 5, 5 });
    c.clear(Black);
    c.fillRect({ 0, 0, 10, 10 }, Red);
    c.text(0, 0, "abc", Red);
    c.fillCircle(5, 5, 20, Red);
    c.pixel(5, 5, Red);
    CHECK(count(im, Red) == 0);
}

WN_TEST(strokeRectGrowsInwardWithoutOverlap)
{
    Image im(10, 10, Black);
    Canvas c(im);
    c.strokeRect({ 1, 1, 6, 5 }, { 255, 0, 0, 128 });
    CHECK(count(im, { 128, 0, 0, 255 }) == 18);
    c.clear(Black);
    c.strokeRect({ 1, 1, 6, 5 }, Red, 10);
    CHECK(count(im, Red) == 30);
}

WN_TEST(axisLinesAreCrisp)
{
    Image im(10, 10, Black);
    Canvas c(im);
    c.line(1, 2, 7, 2, Red);
    CHECK(count(im, Red) == 7);
    c.clear(Black);
    c.line(3, 8, 3, 1, Red, 2);
    CHECK(count(im, Red) == 16);
    c.clear(Black);
    c.line(0, 0, 9, 9, Red);
    for (int i = 1; i < 9; i++) CHECK(at(im, i, i) == Red.pack());
}

WN_TEST(circlesAreSymmetricAndSmooth)
{
    Image im(21, 21, Black);
    Canvas c(im);
    c.fillCircle(10.5f, 10.5f, 8, White);
    int partial = 0;
    double area = 0;
    for (int y = 0; y < 21; y++)
        for (int x = 0; x < 21; x++)
        {
            CHECK(at(im, x, y) == at(im, 20 - x, y));
            CHECK(at(im, x, y) == at(im, y, x));
            const int v = col(im, x, y).r;
            partial += v > 0 && v < 255;
            area += v / 255.0;
        }
    CHECK(partial > 8);
    CHECK(std::fabs(area - 3.14159265 * 64) < 4);
    c.clear(Black);
    c.strokeCircle(10.5f, 10.5f, 8, White, 2);
    CHECK(at(im, 10, 10) == Black.pack());
    CHECK(col(im, 10, 3).r == 255);
    area = 0;
    for (uint32_t p : im.pixels) area += (p & 255) / 255.0;
    CHECK(std::fabs(area - 3.14159265 * (64 - 36)) < 5);
}

WN_TEST(translucentShapesHaveNoDoubleBlending)
{
    Image im(40, 40, Black);
    Canvas c(im);
    const Color half{ 255, 255, 255, 128 };
    auto check = [&] {
        int best = 0;
        for (uint32_t p : im.pixels) best = std::max(best, int(p & 255));
        CHECK(best == 128);
        c.clear(Black);
    };
    c.fillCircle(20, 20, 15, half);
    check();
    c.fillRoundRect({ 3, 3, 30, 20 }, 7, half);
    check();
    c.fillTriangle({ 1, 1 }, { 38, 5 }, { 10, 36 }, half);
    check();
    c.fillRectRotated({ 8, 8, 20, 12 }, 33, half);
    check();
    c.line(1, 3, 35, 30, half, 6);
    check();
    c.strokeCircle(20, 20, 15, half, 4);
    check();
}

WN_TEST(roundRectAndTriangleArea)
{
    Image im(60, 60, Black);
    Canvas c(im);
    auto area = [&] {
        double a = 0;
        for (uint32_t p : im.pixels) a += (p & 255) / 255.0;
        c.clear(Black);
        return a;
    };
    c.fillRoundRect({ 5, 5, 40, 30 }, 8, White);
    CHECK(std::fabs(area() - (1200 - (4 - 3.14159265) * 64)) < 4);
    c.fillRoundRect({ 5, 5, 40, 30 }, 0, White);
    CHECK(area() == 1200);
    c.fillRoundRect({ 5, 5, 40, 30 }, 1000, White);
    CHECK(std::fabs(area() - (10 * 30 + 3.14159265 * 225)) < 5);
    c.fillTriangle({ 2, 2 }, { 50, 8 }, { 20, 45 }, White);
    CHECK(std::fabs(area() - 0.5 * std::fabs(48.0 * 43 - 18.0 * 6)) < 6);
    c.fillTriangle({ 20, 45 }, { 50, 8 }, { 2, 2 }, White); // odwrotna kolejność
    CHECK(std::fabs(area() - 0.5 * std::fabs(48.0 * 43 - 18.0 * 6)) < 6);
    c.fillTriangle({ 2, 2 }, { 10, 10 }, { 20, 20 }, White);
    CHECK(area() == 0);
    c.fillRectRotated({ 10, 20, 30, 10 }, 45, White);
    CHECK(std::fabs(area() - 300) < 4);
}

WN_TEST(rotatedRectQuarterTurnsAreExact)
{
    Image a(30, 30, Black), b(30, 30, Black);
    Canvas ca(a), cb(b);
    ca.fillRectRotated({ 5, 10, 20, 10 }, 90, Red);
    cb.fillRect({ 10, 5, 10, 20 }, Red);
    CHECK(same(a, b));
}

WN_TEST(blitCopiesScalesAndFlips)
{
    const Image q = quad();
    Image im(4, 4, Black);
    Canvas c(im);
    c.blit(q, { 0, 0, 2, 2 }, { 1, 1, 2, 2 });
    CHECK(at(im, 1, 1) == q.pixels[0] && at(im, 2, 1) == q.pixels[1]);
    CHECK(at(im, 1, 2) == q.pixels[2] && at(im, 2, 2) == q.pixels[3]);
    CHECK(count(im, Black) == 12);

    c.blit(q, { 0, 0, 2, 2 }, { 0, 0, 4, 4 });
    for (int y = 0; y < 4; y++)
        for (int x = 0; x < 4; x++) CHECK(at(im, x, y) == q.pixels[size_t(y / 2 * 2 + x / 2)]);

    BlitOptions o;
    o.flipX = true;
    c.blit(q, { 0, 0, 2, 2 }, { 0, 0, 2, 2 }, o);
    CHECK(at(im, 0, 0) == q.pixels[1] && at(im, 1, 0) == q.pixels[0]);
    o.flipY = true;
    c.blit(q, { 0, 0, 2, 2 }, { 0, 0, 4, 4 }, o);
    for (int y = 0; y < 4; y++)
        for (int x = 0; x < 4; x++) CHECK(at(im, x, y) == q.pixels[size_t((1 - y / 2) * 2 + (1 - x / 2))]);
}

WN_TEST(blitFlipMatchesMirrorAtOddScales)
{
    Image src(7, 5);
    for (size_t i = 0; i < src.pixels.size(); i++) src.pixels[i] = Color{ uint8_t(i * 7), uint8_t(i), 3, 255 }.pack();
    for (int w : { 7, 11, 14, 3, 21 })
    {
        Image a(w, 9, Black), b(w, 9, Black);
        BlitOptions o;
        o.flipX = true;
        Canvas(a).blit(src, { 0, 0, 7, 5 }, { 0, 0, float(w), 9 });
        Canvas(b).blit(src, { 0, 0, 7, 5 }, { 0, 0, float(w), 9 }, o);
        for (int y = 0; y < 9; y++)
            for (int x = 0; x < w; x++) CHECK(at(a, x, y) == at(b, w - 1 - x, y));
    }
}

WN_TEST(blitTintAlphaAndSourceBounds)
{
    Image q = quad();
    q.pixels[1] = Color{ 0, 255, 0, 0 }.pack();
    Image im(4, 4, Black);
    Canvas c(im);
    BlitOptions o;
    o.tint = { 255, 255, 255, 128 };
    c.blit(q, { 0, 0, 2, 2 }, { 0, 0, 2, 2 }, o);
    CHECK(col(im, 0, 0).r == 128);
    CHECK(at(im, 1, 0) == Black.pack());
    o.tint = { 0, 255, 255, 255 };
    c.blit(q, { 1, 1, 1, 1 }, { 3, 3, 1, 1 }, o);
    CHECK(at(im, 3, 3) == (Color{ 0, 255, 255, 255 }.pack()));

    // fragment wystający poza źródło: poza nim przezroczystość
    c.clear(Black);
    c.blit(quad(), { -1, -1, 4, 4 }, { 0, 0, 4, 4 });
    CHECK(count(im, Black) == 12);
    CHECK(at(im, 1, 1) == quad().pixels[0] && at(im, 2, 2) == quad().pixels[3]);

    // klatka atlasu nie przecieka na sąsiednią przy ułamkowym dst
    Image atlas(4, 1);
    atlas.pixels = { Red.pack(), White.pack(), White.pack(), Red.pack() };
    for (float x : { 0.0f, 0.3f, 0.5f, 0.7f, -2.5f })
    {
        Image out(32, 1, Black);
        Canvas(out).blit(atlas, { 1, 0, 2, 1 }, { x, 0, 23.4f, 1 });
        CHECK(count(out, Red) == 0);
    }
}

WN_TEST(blitClipsLikeFullImage)
{
    Image src(8, 8);
    for (size_t i = 0; i < src.pixels.size(); i++) src.pixels[i] = Color{ uint8_t(i * 3), uint8_t(i), 9, 255 }.pack();
    for (float scale : { 1.0f, 2.0f, 1.7f })
        for (bool flip : { false, true })
            for (float angle : { 0.0f, 30.0f })
            {
                BlitOptions o;
                o.flipX = flip;
                o.rotation = angle;
                Image full(40, 40, Black), clipped(40, 40, Black);
                Canvas cf(full), cc(clipped);
                const Rect dst{ 7, 9, 8 * scale, 8 * scale };
                cf.blit(src, { 0, 0, 8, 8 }, dst, o);
                cc.pushClip({ 11, 12, 5, 6 });
                cc.blit(src, { 0, 0, 8, 8 }, dst, o);
                for (int y = 0; y < 40; y++)
                    for (int x = 0; x < 40; x++)
                    {
                        const bool inside = x >= 11 && x < 16 && y >= 12 && y < 18;
                        CHECK(at(clipped, x, y) == (inside ? at(full, x, y) : Black.pack()));
                    }
            }
}

WN_TEST(blitRotation)
{
    const Image q = quad();
    Image im(4, 4, Black);
    Canvas c(im);
    BlitOptions o;
    o.rotation = 90; // zgodnie z zegarem: lewy górny trafia na prawy górny
    c.blit(q, { 0, 0, 2, 2 }, { 1, 1, 2, 2 }, o);
    CHECK(at(im, 2, 1) == q.pixels[0] && at(im, 2, 2) == q.pixels[1]);
    CHECK(at(im, 1, 1) == q.pixels[2] && at(im, 1, 2) == q.pixels[3]);
    CHECK(count(im, Black) == 12);
    o.rotation = -270;
    Image im2(4, 4, Black);
    Canvas(im2).blit(q, { 0, 0, 2, 2 }, { 1, 1, 2, 2 }, o);
    CHECK(same(im, im2));
    o.rotation = 180;
    c.blit(q, { 0, 0, 2, 2 }, { 1, 1, 2, 2 }, o);
    CHECK(at(im, 1, 1) == q.pixels[3] && at(im, 2, 2) == q.pixels[0]);
}

WN_TEST(blitOntoItself)
{
    Image im(4, 1, Black);
    im.pixels[0] = Red.pack();
    Canvas c(im);
    c.blit(im, { 0, 0, 3, 1 }, { 1, 0, 3, 1 });
    CHECK(count(im, Red) == 2);
}

WN_TEST(textMetrics)
{
    CHECK(Canvas::textWidth("") == 0);
    CHECK(Canvas::textHeight("") == 16);
    CHECK(Canvas::textWidth("abc") == 24);
    CHECK(Canvas::textWidth("zażółć\ngęślą jaźń", 2) == 10 * 8 * 2);
    CHECK(Canvas::textHeight("a\nb\n") == 48);
    CHECK(Canvas::textWidth("a\r\nbb") == 16);
    CHECK(Canvas::textWidth("▶■●×▼▲✓") == 56);
    CHECK(Canvas::textWidth("\xff\xfe") == 16);
    CHECK(Canvas::textWidth("\xc4") == 8);
}

WN_TEST(everyDocumentedGlyphExistsAndIsDistinct)
{
    std::string all;
    for (char ch = 33; ch < 127; ch++) all += ch;
    all += "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ▶◀▲▼▸▾■□●○✓×⏸←↑→↓•·…–—‘’‚“”„«»°";
    auto render = [](const std::string& s) {
        Image im(8, 16, Black);
        Canvas(im).text(0, 0, s, White);
        return im.pixels;
    };
    const auto box = render("\xe4\xb8\xad"); // znak spoza czcionki
    std::vector<std::vector<uint32_t>> seen;
    for (size_t i = 0; i < all.size();)
    {
        size_t n = 1;
        while (i + n < all.size() && (uint8_t(all[i + n]) & 0xC0) == 0x80) n++;
        const std::string ch = all.substr(i, n);
        i += n;
        const auto pixels = render(ch);
        if (pixels == box) std::printf("  brak glifu: %s\n", ch.c_str());
        CHECK(pixels != box);
        for (const auto& other : seen)
        {
            if (pixels == other && ch != "‚") std::printf("  duplikat glifu: %s\n", ch.c_str());
            // dolny cudzysłów drukarski ma kształt przecinka
            CHECK(pixels != other || ch == "‚");
        }
        seen.push_back(pixels);
    }
    CHECK(render(" ") == std::vector<uint32_t>(128, Black.pack()));
    CHECK(render("\x01") == box);
}

WN_TEST(textFastPathMatchesClippedAndScaled)
{
    const std::string s = "Ąg|@#Ż";
    Image full(80, 20, Black);
    Canvas(full).text(3, 2, s, Red);
    CHECK(count(full, Red) > 50);
    // przycięcie piksel po pikselu daje to samo
    Image pieces(80, 20, Black);
    Canvas c(pieces);
    for (int y = 0; y < 20; y += 3)
        for (int x = 0; x < 80; x += 5)
        {
            c.pushClip({ float(x), float(y), 5, 3 });
            c.text(3, 2, s, Red);
            c.popClip();
        }
    CHECK(same(full, pieces));
    Image big(240, 60, Black);
    Canvas(big).text(9, 6, s, Red, 3);
    for (int y = 0; y < 60; y++)
        for (int x = 0; x < 240; x++) CHECK(at(big, x, y) == at(full, x / 3, y / 3));
    // nowa linia i linie poza obrazem
    Image lines(80, 20, Black);
    Canvas(lines).text(3, 2 - 32, "x\nx\n" + s, Red);
    CHECK(same(full, lines));
}

WN_TEST(hostileInputIsSafe)
{
    Image im(32, 24, Black);
    Canvas c(im);
    const Image q = quad();
    const float values[] = { Nan, Inf, -Inf, 3.4e38f, -3.4e38f, 2e9f, -2e9f, 1e7f, -1e7f, 0, 1, -1, 12.5f, 31, 100 };
    for (float a : values)
        for (float b : values)
        {
            for (float d : values)
            {
                c.fillRect({ a, b, d, d }, Red);
                c.strokeRect({ a, d, b, d }, Red, 3);
                c.fillRoundRect({ a, b, d, d }, a, Red);
                c.fillRectRotated({ a, b, d, d }, a, Red);
                c.fillRectRotated({ 4, 4, d, b }, 17, Red);
                c.line(a, b, d, a, Red, 1);
                c.line(a, b, d, d, Red, 5);
                c.line(3, b, d, 7, Red, 100000);
                c.fillCircle(a, b, d, Red);
                c.strokeCircle(a, b, d, Red, 2);
                c.fillTriangle({ a, b }, { d, a }, { b, d }, Red);
                c.fillTriangle({ 1, 1 }, { d, 2 }, { 3, b }, Red);
                c.blit(q, { 0, 0, 2, 2 }, { a, b, d, d });
                c.blit(q, { a, b, d, d }, { 1, 1, 20, 20 });
                c.blit(q, { 0, 0, 2, 2 }, { 1, d, 20, b }, { true, true, { 9, 9, 9, 99 }, a });
                c.blit(q, { 0, 0, d, 2 }, { a, 1, 20, 20 }, { false, true, White, 45 });
                c.text(a, b, "Test\nąę", Red, int(std::isfinite(d) ? std::fmod(d, 1000.f) : 1));
                c.pushClip({ a, b, d, d });
                c.fillRect({ 0, 0, 32, 24 }, Red);
                c.popClip();
            }
        }
    c.pixel(std::numeric_limits<int>::min(), 0, Red);
    c.pixel(0, std::numeric_limits<int>::max(), Red);
    c.strokeRect({ 0, 0, 10, 10 }, Red, std::numeric_limits<int>::max());
    c.line(0, 0, 5, 9, Red, std::numeric_limits<int>::max());
    c.strokeCircle(5, 5, 5, Red, std::numeric_limits<int>::max());
    c.text(0, 0, "x", Red, std::numeric_limits<int>::max());
    c.text(0, 0, "x", Red, std::numeric_limits<int>::min());
    CHECK(im.pixels.size() == 32u * 24u);

    c.clear(Black);
    c.fillRect({ Nan, 0, 5, 5 }, Red);
    c.fillCircle(5, 5, Nan, Red);
    c.line(Nan, 0, 5, 5, Red);
    CHECK(count(im, Red) == 0);
    c.fillRect({ -1e30f, -1e30f, 3e30f, 3e30f }, Red);
    CHECK(count(im, Red) == 32 * 24);
    c.clear(Black);
    c.fillCircle(5, 5, 1e30f, Red);
    CHECK(count(im, Red) == 32 * 24);
    c.clear(Black);
    c.line(-1e9f, 5, 1e9f, 5, Red);
    CHECK(count(im, Red) == 32);

    Image empty;
    Canvas e(empty);
    e.clear(Red);
    e.fillRect({ 0, 0, 10, 10 }, Red);
    e.fillCircle(0, 0, 10, Red);
    e.line(0, 0, 10, 10, Red);
    e.text(0, 0, "x", Red);
    e.blit(q, { 0, 0, 2, 2 }, { 0, 0, 10, 10 });
    e.blit(empty, { 0, 0, 2, 2 }, { 0, 0, 10, 10 });
    c.blit(empty, { 0, 0, 2, 2 }, { 0, 0, 10, 10 });
}

WN_TEST(colors)
{
    Color c;
    CHECK(parseColor("#f80", c) && c.pack() == (Color{ 255, 136, 0, 255 }.pack()));
    CHECK(parseColor("#38BDF8", c) && c.pack() == (Color{ 56, 189, 248, 255 }.pack()));
    CHECK(parseColor("#01020304", c) && c.pack() == (Color{ 1, 2, 3, 4 }.pack()));
    CHECK(parseColor("transparent", c) && c.a == 0);
    CHECK(parseColor("White", c) && c.pack() == White.pack());
    for (const char* name : { "white", "black", "red", "green", "blue", "yellow", "orange", "purple", "pink", "cyan", "gray", "brown" })
        CHECK(parseColor(name, c));
    const Color before = c;
    for (const char* bad : { "", "#", "#12", "#1234", "#12345g", "#1234567", "fff", "magenta", "#ff ff00" })
        CHECK(!parseColor(bad, c));
    CHECK(c.pack() == before.pack());
    CHECK(colorToString({ 56, 189, 248, 255 }) == "#38bdf8");
    CHECK(colorToString({ 1, 2, 3, 4 }) == "#01020304");
}

WN_TEST(scaled_canvas_draws_in_full_resolution)
{
    Image im(300, 150, { 0, 0, 0, 255 });
    Canvas c(im, 3);
    CHECK(c.width() == 100 && c.height() == 50);
    c.fillRect({ 1, 1, 2, 2 }, { 255, 255, 255, 255 });
    auto lit = [&](int x, int y) { return (im.pixels[size_t(y) * 300 + size_t(x)] & 0xFFFFFF) != 0; };
    CHECK(lit(3, 3) && lit(8, 8) && !lit(2, 3) && !lit(9, 8));
    // obraz pikselowy zostaje ostry: każdy piksel źródła to równy blok 3x3
    Image sprite(2, 1, { 255, 0, 0, 255 });
    sprite.pixels[1] = Color{ 0, 255, 0, 255 }.pack();
    c.blit(sprite, { 0, 0, 2, 1 }, { 10, 10, 2, 1 });
    CHECK(im.pixels[size_t(30) * 300 + 32] == (Color{ 255, 0, 0, 255 }.pack()));
    CHECK(im.pixels[size_t(30) * 300 + 33] == (Color{ 0, 255, 0, 255 }.pack()));
    // koło jest wygładzone w pikselach ekranu, nie powiększone z małego
    Image round(90, 90, { 0, 0, 0, 255 });
    Canvas(round, 3).fillCircle(15, 15, 10, { 255, 255, 255, 255 });
    bool blocks = true;
    for (int y = 0; y < 90; y += 3)
        for (int x = 0; x < 90; x += 3)
            for (int k = 1; k < 3; k++)
                if (round.pixels[size_t(y) * 90 + size_t(x)] != round.pixels[size_t(y + k) * 90 + size_t(x + k)]) blocks = false;
    CHECK(!blocks);
    // tekst pikselowy przy całkowitej skali to ten sam tekst w większym rozmiarze
    Image a(96, 48, { 0, 0, 0, 255 }), b = a;
    Canvas(a, 3).text(0, 0, "Żó", { 255, 255, 255, 255 }, 1);
    Canvas(b).text(0, 0, "Żó", { 255, 255, 255, 255 }, 3);
    CHECK(a.pixels == b.pixels);
}
