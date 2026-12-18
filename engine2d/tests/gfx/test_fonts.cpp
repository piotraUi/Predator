#include "wn/canvas.h"
#include "wn/font.h"
#include "wn/test.h"
#include "wn/util.h"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <set>

using namespace wn;

namespace
{
    const char* Polish = "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ";
    const Color Ink{ 255, 255, 255, 255 };

    int inked(const Image& im)
    {
        int n = 0;
        for (uint32_t p : im.pixels) n += (p & 0xFFFFFF) != 0;
        return n;
    }

    Image draw(const Font& f, const std::string& s, float px, int w = 128, int h = 96, float x = 16, float y = 16)
    {
        Image im(w, h, { 0, 0, 0, 255 });
        Canvas c(im);
        c.text(x, y, s, Ink, f, px);
        return im;
    }

    std::string assetPath(const std::string& id)
    {
        std::string here = __FILE__;
        for (char& c : here)
            if (c == '\\') c = '/';
        const size_t at = here.rfind("tests/gfx/");
        return here.substr(0, at == std::string::npos ? 0 : at) + "assets/fonts/" + id + "/font.ttf";
    }
}

WN_TEST(fonts_registry)
{
    const auto& list = builtinFonts();
    CHECK(list.size() >= 21);
    CHECK(list[0].id == "pixel");
    std::set<std::string> ids, categories;
    for (const FontInfo& info : list)
    {
        ids.insert(info.id);
        categories.insert(info.category);
        const FontPtr f = builtinFont(info.id);
        CHECK(f != nullptr);
        if (!f) continue;
        CHECK(f->id() == info.id);
        CHECK(f == builtinFont(info.id));
    }
    CHECK(ids.size() == list.size());
    CHECK(ids.count("inter") && ids.count("jetbrains-mono"));
    CHECK(categories.size() == 6);
    CHECK(builtinFont("nie-ma-takiej") == nullptr);
    CHECK(fontLicenses().find("SIL OPEN FONT LICENSE") != std::string::npos);
}

WN_TEST(fonts_polish_in_every_font)
{
    for (const FontInfo& info : builtinFonts())
    {
        const FontPtr f = builtinFont(info.id);
        if (!f) continue;
        const std::string letters = Polish;
        for (size_t pos = 0; pos < letters.size();)
        {
            const size_t start = pos;
            const uint32_t cp = utf8Next(letters, pos);
            const std::string one = letters.substr(start, pos - start);
            const bool ok = f->hasGlyph(cp) && inked(draw(*f, one, 32)) > 0 && f->width(one, 32) > 0;
            if (!ok) std::printf("  %s: brak %s\n", info.id.c_str(), one.c_str());
            CHECK(ok);
        }
        // ogonek, kropka i kreska muszą zmieniać wygląd litery
        CHECK(draw(*f, "ą", 48).pixels != draw(*f, "a", 48).pixels);
        CHECK(draw(*f, "Ż", 48).pixels != draw(*f, "Z", 48).pixels);
        CHECK(draw(*f, "ł", 48).pixels != draw(*f, "l", 48).pixels);
    }
}

WN_TEST(fonts_metrics)
{
    const FontPtr inter = builtinFont("inter"), mono = builtinFont("jetbrains-mono"), pixel = builtinFont("pixel");
    CHECK(inter->lineHeight(16) >= 16 && inter->lineHeight(16) <= 24);
    CHECK(inter->ascent(16) > 10 && inter->ascent(16) < inter->lineHeight(16));
    CHECK(inter->width("", 16) == 0);
    CHECK(inter->width("ab\nabcd\n", 16) == inter->width("abcd", 16));
    CHECK(inter->height("a\nb\nc", 16) == 3 * inter->lineHeight(16));
    CHECK(inter->width("AV", 64) < inter->width("A", 64) + inter->width("V", 64) - 1); // kerning
    CHECK(mono->width("iiii", 20) == mono->width("WWWW", 20));
    CHECK(inter->width("i", 20) < inter->width("W", 20));
    CHECK(inter->width("x", 1) == inter->width("x", 4));
    CHECK(inter->width("x", 9999) == inter->width("x", 256));
    CHECK(inter->width("x", std::numeric_limits<float>::quiet_NaN()) == inter->width("x", 16));
    CHECK(pixel->width("abc", 16) == 24);
    CHECK(pixel->width("abc", 30) == 48);
    CHECK(pixel->lineHeight(20) == 16);
    CHECK(inter->hasGlyph('A'));
    CHECK(!inter->hasGlyph(0x4E00));
}

WN_TEST(fonts_drawing_and_clipping)
{
    const FontPtr inter = builtinFont("inter"), pixel = builtinFont("pixel");
    // pixel przez nowe przeciążenie = dotychczasowe rysowanie
    Image a(64, 40, { 0, 0, 0, 255 }), b = a;
    Canvas(a).text(3.0f, 4.0f, "Żó", Ink, *pixel, 32.0f);
    Canvas(b).text(3.0f, 4.0f, "Żó", Ink, 2);
    CHECK(a.pixels == b.pixels);

    // wygładzanie: występują odcienie pośrednie
    const Image smooth = draw(*inter, "O", 40);
    int partial = 0;
    for (uint32_t p : smooth.pixels) partial += (p & 255) > 20 && (p & 255) < 235;
    CHECK(partial > 10);

    Image clipped(128, 96, { 0, 0, 0, 255 });
    Canvas c(clipped);
    c.pushClip({ 20, 20, 10, 10 });
    c.text(0, 0, "MMMM\nMMMM\nMMMM", Ink, *inter, 30.0f);
    int outside = 0;
    for (int y = 0; y < 96; y++)
        for (int x = 0; x < 128; x++)
            if (x < 20 || x >= 30 || y < 20 || y >= 30) outside += (clipped.pixels[size_t(y) * 128 + x] & 0xFFFFFF) != 0;
    CHECK(outside == 0);
    CHECK(inked(clipped) > 0);

    const float inf = std::numeric_limits<float>::infinity(), nan = std::numeric_limits<float>::quiet_NaN();
    for (float v : { -1e8f, 1e8f, 1e30f, -50.0f, 127.5f, nan, inf, -inf })
    {
        draw(*inter, "abc\nxyz", 20, 128, 96, v, 0);
        draw(*inter, "abc\nxyz", 20, 128, 96, 0, v);
    }
    CHECK(inked(draw(*inter, "abc", 20, 128, 96, -1000, 0)) == 0);
    CHECK(inked(draw(*inter, std::string(100, '\n') + "a", 20, 128, 96, 0, -100 * inter->lineHeight(20))) > 0);
    draw(*inter, "\x01\r\t \xff\xc3", 20);
    // zapasowy glif z "inter"
    CHECK(inked(draw(*builtinFont("bangers"), "\xe2\x96\xb6", 32)) > 0);
    Image empty;
    Canvas(empty).text(0, 0, "a", Ink, *inter, 16.0f);
}

WN_TEST(fonts_load_and_malformed)
{
    std::string error;
    CHECK(Font::loadTtf({}, "x", error) == nullptr);
    CHECK(!error.empty());
    CHECK(Font::loadTtf(Bytes(4096, 0xFF), "x", error) == nullptr);
    CHECK(Font::loadTtf(Bytes{ 'O', 'T', 'T', 'O', 0, 0, 0, 0, 0, 0, 0, 0 }, "x", error) == nullptr);
    CHECK(error.find("CFF") != std::string::npos);

    for (const char* id : { "inter", "itim", "press-start", "dancing-script" })
    {
        Bytes data;
        if (!readFile(assetPath(id), data)) { std::printf("  brak %s, pomijam\n", id); continue; }
        // oryginał z repozytorium (także odmiana zmienna) wczytuje się i rysuje
        const FontPtr whole = Font::loadTtf(data, "assets/x.ttf", error);
        CHECK(whole != nullptr);
        if (!whole) continue;
        CHECK(whole->id() == "assets/x.ttf");
        CHECK(inked(draw(*whole, "Zażółć AV", 24, 200, 64)) > 50);

        uint32_t seed = 12345;
        auto rnd = [&](size_t n) { seed = seed * 1103515245u + 12345u; return size_t(seed >> 8) % n; };
        for (int i = 0; i < 40; i++)
        {
            const Bytes cut(data.begin(), data.begin() + std::ptrdiff_t(rnd(data.size())));
            Font::loadTtf(cut, "x", error);
        }
        const size_t tables = size_t(data[4]) << 8 | data[5];
        auto be = [&](size_t at) { return size_t(data[at]) << 24 | size_t(data[at + 1]) << 16 | size_t(data[at + 2]) << 8 | data[at + 3]; };
        for (int i = 0; i < 400; i++)
        {
            Bytes bad = data;
            // uszkodzenia wewnątrz losowej tabeli (często na początku, gdzie są liczniki i przesunięcia)
            const size_t record = 12 + rnd(tables) * 16;
            const size_t offset = be(record + 8), length = be(record + 12);
            if (!length) continue;
            const size_t changes = 1 + rnd(40);
            for (size_t k = 0; k < changes; k++)
            {
                const size_t span = rnd(2) ? length : std::min<size_t>(length, 200);
                bad[offset + rnd(span)] = uint8_t(rnd(3) == 0 ? 0xFF : rnd(256));
            }
            const FontPtr f = Font::loadTtf(bad, "x", error);
            if (!f) continue;
            f->width("AVToążź.,0123 \xe2\x80\x9e", 20);
            draw(*f, "AVToążźĄŻ.,0123@&%", float(8 + i % 60), 200, 80);
        }
    }
}

WN_TEST(fonts_speed_and_sheet)
{
    const FontPtr mono = builtinFont("jetbrains-mono"), inter = builtinFont("inter");
    Image screen(1280, 720, { 30, 30, 36, 255 });
    Canvas c(screen);
    const std::string line = "if (zmienna > 10) { wypisz(\"Zażółć gęślą jaźń\"); } // The quick brown fox jumps over the lazy dog 0123456789 AVATAR To.";
    const std::string wide = line + " " + line.substr(0, 80);
    auto frame = [&] {
        c.clear({ 30, 30, 36, 255 });
        for (int i = 0; i < 48; i++) c.text(4, float(i * 15), wide, { 230, 230, 235, 255 }, i % 2 ? *mono : *inter, 13.0f);
    };
    frame();
    const auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < 60; i++) frame();
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count() / 60;
    std::printf("  ekran 1280x720 pelen tekstu: %.2f ms/klatke\n", ms);
    CHECK(ms < 16);

    // arkusz próbek do obejrzenia: WN_FONT_SHEET=plik.png
    const char* path = std::getenv("WN_FONT_SHEET");
    if (!path) return;
    const auto& list = builtinFonts();
    const int rows = int(list.size() + 1) / 2;
    Image sheet(1600, rows * 84 + 150, { 250, 249, 246, 255 });
    Canvas s(sheet);
    for (size_t i = 0; i < list.size(); i++)
    {
        const float x = float(int(i) / rows * 800 + 14), y = float(int(i) % rows * 84 + 6);
        const FontPtr f = builtinFont(list[i].id);
        s.text(x, y, list[i].id + " [" + list[i].category + "]", { 170, 60, 40, 255 }, *inter, 12.0f);
        s.pushClip({ x - 4, y + 12, 790, 72 });
        s.text(x, y + 16, "Zażółć gęślą jaźń, AVATAR To. 123", { 20, 20, 24, 255 }, *f, list[i].id == "pixel" ? 32.0f : 30.0f);
        s.text(x, y + 58, "ĄĆĘŁŃÓŚŹŻ ąćęłńóśźż - „Pchnąć w tę łódź jeża”", { 20, 20, 24, 255 }, *f, 16.0f);
        s.popClip();
    }
    float y = float(rows * 84 + 10);
    s.fillRect({ 0, y - 4, 1600, 150 }, { 28, 30, 38, 255 });
    for (float px : { 10.0f, 11.0f, 12.0f, 13.0f, 14.0f, 16.0f })
    {
        s.text(14, y, std::to_string(int(px)) + " Zapisz projekt · Otwórz scenę → Właściwości ▶ ✓", { 225, 228, 235, 255 }, *inter, px);
        s.text(800, y, line, { 160, 220, 170, 255 }, *mono, px);
        y += inter->lineHeight(px) + 3;
    }
    CHECK(writeFile(path, encodePng(sheet)));
}
