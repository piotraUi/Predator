#include "wn/test.h"
#include "wn/util.h"
#include "png_fixtures.h"

#include <random>

using namespace wn;

namespace
{
    constexpr int W = 40, H = 24;

    // Ten sam wzór co w generatorze plików testowych
    Color pattern(int x, int y)
    {
        return { uint8_t(x * 7 + y), uint8_t(y * 11), uint8_t((x / 4) * (y / 3) * 13), uint8_t(255 - ((x + y) % 5) * 20) };
    }

    Bytes fixture(const char* base64)
    {
        Bytes data;
        CHECK(base64Decode(base64, data));
        return data;
    }

    template <class F>
    void checkImage(const char* base64, int w, int h, F expected)
    {
        Image image;
        std::string error;
        const bool ok = decodePng(fixture(base64), image, error);
        if (!ok)
            std::printf("  %s\n", error.c_str());
        CHECK(ok);
        CHECK(image.width == w && image.height == h);
        if (!ok || image.width != w || image.height != h)
            return;
        int wrong = 0;
        for (int y = 0; y < h; ++y)
            for (int x = 0; x < w; ++x)
                if (image.pixels[size_t(y) * size_t(w) + size_t(x)] != Color(expected(x, y)).pack())
                    ++wrong;
        CHECK(wrong == 0);
    }

    uint32_t crc(const uint8_t* p, size_t n)
    {
        uint32_t c = 0xFFFFFFFFu;
        for (size_t i = 0; i < n; ++i)
        {
            c ^= p[i];
            for (int k = 0; k < 8; ++k)
                c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
        }
        return ~c;
    }

    // Poprawia sumy CRC, żeby uszkodzenia docierały do dekompresji i filtrów
    void fixCrcs(Bytes& d)
    {
        size_t pos = 8;
        while (pos + 12 <= d.size())
        {
            const size_t n = size_t(d[pos]) << 24 | size_t(d[pos + 1]) << 16 | size_t(d[pos + 2]) << 8 | d[pos + 3];
            if (n > d.size() - pos - 12)
                break;
            const uint32_t c = crc(&d[pos + 4], n + 4);
            for (int i = 0; i < 4; ++i)
                d[pos + 8 + n + size_t(i)] = uint8_t(c >> (24 - 8 * i));
            pos += n + 12;
        }
    }

    bool roundtrip(const Image& image)
    {
        Image back;
        std::string error;
        const bool ok = decodePng(encodePng(image), back, error);
        if (!ok)
            std::printf("  %s\n", error.c_str());
        return ok && back.width == image.width && back.height == image.height && back.pixels == image.pixels;
    }
}

WN_TEST(png_external_python)
{
    checkImage(kPng_gray_stored, W, H, [](int x, int y) {
        const uint8_t v = pattern(x, y).r;
        return Color{ v, v, v, 255 };
    });
    checkImage(kPng_rgb_fixed, W, H, [](int x, int y) {
        Color c = pattern(x, y);
        c.a = 255;
        return c;
    });
    checkImage(kPng_pal_dynamic, W, H, [](int x, int y) {
        const int i = (x / 3 + y) % 7;
        const int alpha[] = { 0, 64, 128, 255, 255, 255, 255 };
        return Color{ uint8_t(i * 36), uint8_t(255 - i * 36), uint8_t(i * 10), uint8_t(alpha[i]) };
    });
    checkImage(kPng_graya_dynamic, W, H, [](int x, int y) {
        const Color c = pattern(x, y);
        return Color{ c.r, c.r, c.r, c.a };
    });
    checkImage(kPng_rgba_dynamic_split, W, H, pattern);
    checkImage(kPng_rgb_key, W, H, [](int x, int y) {
        Color c = pattern(x, y);
        const Color k = pattern(0, 0);
        c.a = (c.r == k.r && c.g == k.g && c.b == k.b) ? 0 : 255;
        return c;
    });
}

WN_TEST(png_external_pillow_low_depth)
{
    checkImage(kPng_pal4, 13, 5, [](int x, int y) {
        const int i = (x + y) % 3;
        return Color{ uint8_t(i == 0 ? 255 : 0), uint8_t(i == 1 ? 255 : 0), uint8_t(i == 2 ? 255 : 0), 255 };
    });
    checkImage(kPng_gray1, 11, 3, [](int x, int y) {
        const uint8_t v = (x + y) % 2 ? 255 : 0;
        return Color{ v, v, v, 255 };
    });
}

WN_TEST(png_external_system_drawing)
{
    checkImage(kPng_systemDrawing, 20, 12, [](int x, int y) {
        return Color{ uint8_t(x * 12), uint8_t(y * 20), uint8_t((x + y) * 5), uint8_t(255 - y * 10) };
    });
}

WN_TEST(png_roundtrip)
{
    std::mt19937 rng(99);
    for (const auto& size : { std::pair<int, int>{ 1, 1 }, { 1, 300 }, { 300, 1 }, { 17, 13 }, { 256, 200 } })
    {
        Image noise(size.first, size.second), smooth(size.first, size.second), flat(size.first, size.second, { 1, 2, 3, 4 });
        for (uint32_t& p : noise.pixels)
            p = uint32_t(rng());
        for (int y = 0; y < smooth.height; ++y)
            for (int x = 0; x < smooth.width; ++x)
                smooth.pixels[size_t(y) * size_t(smooth.width) + size_t(x)] = pattern(x, y).pack();
        CHECK(roundtrip(noise));
        CHECK(roundtrip(smooth));
        CHECK(roundtrip(flat));
    }
    // Rzeczywista kompresja
    const Image big(640, 360, { 10, 20, 30, 255 });
    CHECK(encodePng(big).size() < 8000);
    CHECK(roundtrip(big));
    // Dane losowe nie puchną ponad bloki "stored"
    Image noise(400, 400);
    for (uint32_t& p : noise.pixels)
        p = uint32_t(rng());
    CHECK(encodePng(noise).size() < 400 * 400 * 4 + 400 + 200);
    CHECK(roundtrip(noise));
}

WN_TEST(png_invalid)
{
    Image image;
    std::string error;
    CHECK(!decodePng({}, image, error));
    CHECK(!error.empty());
    CHECK(!decodePng(Bytes(100, 7), image, error));
    CHECK(encodePng(Image()).empty());
    Image broken(4, 4);
    broken.pixels.resize(3);
    CHECK(encodePng(broken).empty());

    const Bytes good = fixture(kPng_rgba_dynamic_split);
    for (size_t n = 0; n < good.size(); ++n)
    {
        CHECK(!decodePng(Bytes(good.begin(), good.begin() + std::ptrdiff_t(n)), image, error));
        CHECK(image.empty());
    }
    Bytes badCrc = good;
    badCrc[29] ^= 1; // CRC nagłówka
    CHECK(!decodePng(badCrc, image, error));

    auto header = [&](size_t offset, uint8_t value) {
        Bytes d = good;
        d[offset] = value;
        fixCrcs(d);
        return decodePng(d, image, error);
    };
    CHECK(!header(16, 0xFF)); // ogromna szerokość
    CHECK(!header(19, 0));    // zerowa szerokość
    CHECK(!header(18, 0x40)); // duży obraz bez danych
    CHECK(!header(23, 25));   // za mało danych
    CHECK(!header(23, 23));   // za dużo danych
    CHECK(!header(24, 16));   // 16 bitów
    CHECK(!header(25, 5));    // typ koloru
    CHECK(!header(26, 1));
    CHECK(!header(28, 1));    // przeplot
}

WN_TEST(png_fuzz)
{
    const char* seeds[] = { kPng_gray_stored, kPng_rgb_fixed, kPng_pal_dynamic, kPng_graya_dynamic,
                            kPng_rgba_dynamic_split, kPng_rgb_key, kPng_pal4, kPng_gray1 };
    std::mt19937 rng(4321);
    for (const char* seed : seeds)
    {
        const Bytes good = fixture(seed);
        for (int i = 0; i < 6000; ++i)
        {
            Bytes d = good;
            const int edits = 1 + int(rng() % 5);
            for (int e = 0; e < edits; ++e)
            {
                const size_t at = 8 + rng() % (d.size() - 8);
                if (rng() % 3 == 0)
                    d[at] = uint8_t(rng());
                else
                    d[at] ^= uint8_t(1 << (rng() % 8));
            }
            if (rng() % 8 == 0)
                d.resize(8 + rng() % (d.size() - 8));
            fixCrcs(d);
            Image image;
            std::string error;
            if (decodePng(d, image, error))
                CHECK(image.pixels.size() == size_t(image.width) * size_t(image.height));
            else
                CHECK(!error.empty() && image.empty());
        }
    }
}
