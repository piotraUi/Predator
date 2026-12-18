// Odczyt i zapis PNG
#include "wn/util.h"
#include "deflate.h"

#include <cstdlib>
#include <cstring>
#include <new>

namespace wn
{
    namespace
    {
        const uint8_t kSignature[8] = { 137, 80, 78, 71, 13, 10, 26, 10 };
        constexpr uint32_t kMaxSide = 32768;
        constexpr uint64_t kMaxPixels = uint64_t(1) << 26; // 64 Mpx = 256 MB

        uint32_t readU32(const uint8_t* p)
        {
            return uint32_t(p[0]) << 24 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 8 | p[3];
        }

        void appendU32(Bytes& out, uint32_t v)
        {
            for (int shift = 24; shift >= 0; shift -= 8)
                out.push_back(uint8_t(v >> shift));
        }

        uint8_t paeth(int a, int b, int c)
        {
            const int p = a + b - c;
            const int pa = std::abs(p - a), pb = std::abs(p - b), pc = std::abs(p - c);
            return uint8_t(pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        }

        // Przewidywana wartość bajtu dla filtra 0..4
        int predict(int filter, int left, int up, int upLeft)
        {
            switch (filter)
            {
            case 1: return left;
            case 2: return up;
            case 3: return (left + up) / 2;
            case 4: return paeth(left, up, upLeft);
            default: return 0;
            }
        }

        struct Header
        {
            uint32_t width = 0, height = 0;
            int depth = 0, colorType = 0, channels = 0;
        };

        bool decode(const Bytes& data, Image& out, std::string& error)
        {
            auto fail = [&error](const std::string& message) {
                error = "PNG: " + message;
                return false;
            };
            if (data.size() < 8 || std::memcmp(data.data(), kSignature, 8) != 0)
                return fail("to nie jest plik PNG");

            Header header;
            Bytes idat, palette, transparency;
            bool haveHeader = false, haveEnd = false;
            size_t pos = 8;
            while (!haveEnd)
            {
                if (data.size() - pos < 12)
                    return fail("plik jest ucięty");
                const uint32_t length = readU32(&data[pos]);
                if (length > data.size() - pos - 12)
                    return fail("plik jest ucięty");
                const uint8_t* type = &data[pos + 4];
                const uint8_t* body = type + 4;
                auto is = [type](const char* name) { return std::memcmp(type, name, 4) == 0; };
                const bool known = is("IHDR") || is("PLTE") || is("IDAT") || is("IEND") || is("tRNS");
                if (!haveHeader && !is("IHDR"))
                    return fail("brak nagłówka IHDR");
                if (known && detail::crc32(type, size_t(length) + 4) != readU32(body + length))
                    return fail("błędna suma kontrolna CRC");

                if (is("IHDR"))
                {
                    if (haveHeader || length != 13)
                        return fail("niepoprawny nagłówek IHDR");
                    haveHeader = true;
                    header.width = readU32(body);
                    header.height = readU32(body + 4);
                    header.depth = body[8];
                    header.colorType = body[9];
                    if (!header.width || !header.height)
                        return fail("zerowy rozmiar obrazu");
                    if (header.width > kMaxSide || header.height > kMaxSide
                        || uint64_t(header.width) * header.height > kMaxPixels)
                        return fail("obraz jest zbyt duży");
                    switch (header.colorType)
                    {
                    case 0: header.channels = 1; break;
                    case 2: header.channels = 3; break;
                    case 3: header.channels = 1; break;
                    case 4: header.channels = 2; break;
                    case 6: header.channels = 4; break;
                    default: return fail("nieznany typ koloru");
                    }
                    const bool lowDepth = header.depth == 1 || header.depth == 2 || header.depth == 4;
                    if (header.depth != 8 && !(lowDepth && (header.colorType == 0 || header.colorType == 3)))
                        return fail("nieobsługiwana głębia bitowa (obsługiwane jest 8 bitów na kanał)");
                    if (body[10] != 0 || body[11] != 0)
                        return fail("nieznana metoda kompresji lub filtrowania");
                    if (body[12] != 0)
                        return fail("obrazy z przeplotem (interlace) nie są obsługiwane");
                }
                else if (is("PLTE"))
                {
                    if (!palette.empty() || !idat.empty() || length == 0 || length > 768 || length % 3)
                        return fail("niepoprawna paleta");
                    palette.assign(body, body + length);
                }
                else if (is("tRNS"))
                    transparency.assign(body, body + length);
                else if (is("IDAT"))
                    idat.insert(idat.end(), body, body + length);
                else if (is("IEND"))
                    haveEnd = true;
                else if (!(type[0] & 0x20))
                    return fail("nieznany wymagany fragment pliku");
                pos += size_t(length) + 12;
            }
            if (idat.empty())
                return fail("brak danych obrazu");

            const size_t paletteSize = palette.size() / 3;
            if (header.colorType == 3 && !paletteSize)
                return fail("brak palety");
            if (!transparency.empty())
            {
                const bool bad = (header.colorType == 0 && transparency.size() != 2)
                    || (header.colorType == 2 && transparency.size() != 6)
                    || (header.colorType == 3 && transparency.size() > paletteSize);
                if (bad)
                    return fail("niepoprawna przezroczystość (tRNS)");
            }

            const size_t width = header.width, height = header.height;
            const size_t bitsPerPixel = size_t(header.channels) * size_t(header.depth);
            const size_t stride = (width * bitsPerPixel + 7) / 8;
            const size_t step = bitsPerPixel >= 8 ? bitsPerPixel / 8 : 1;
            const size_t expected = (stride + 1) * height;
            // DEFLATE nie rozpakowuje się bardziej niż ok. 1032:1; nie rezerwujemy pamięci na próżno
            if (expected / 1032 > idat.size())
                return fail("za mało danych obrazu");
            Bytes raw;
            std::string zlibError;
            if (!detail::zlibDecompress(idat.data(), idat.size(), expected, raw, zlibError))
                return fail(zlibError);

            // Odwrócenie filtrów w miejscu
            for (size_t y = 0; y < height; ++y)
            {
                uint8_t* row = &raw[y * (stride + 1)];
                const int filter = row[0];
                if (filter > 4)
                    return fail("nieznany filtr wiersza");
                ++row;
                const uint8_t* previous = y ? row - (stride + 1) : nullptr;
                for (size_t i = 0; i < stride; ++i)
                {
                    const int left = i >= step ? row[i - step] : 0;
                    const int up = previous ? previous[i] : 0;
                    const int upLeft = (previous && i >= step) ? previous[i - step] : 0;
                    row[i] = uint8_t(row[i] + predict(filter, left, up, upLeft));
                }
            }

            Image image;
            image.width = int(width);
            image.height = int(height);
            image.pixels.resize(width * height);

            // Kolor-klucz przezroczystości dla szarości i RGB (16-bitowe wartości w pliku)
            const bool hasKey = !transparency.empty() && (header.colorType == 0 || header.colorType == 2);
            auto key = [&transparency](size_t i) { return int(transparency[i * 2]) << 8 | transparency[i * 2 + 1]; };
            const int maxSample = (1 << header.depth) - 1;

            for (size_t y = 0; y < height; ++y)
            {
                const uint8_t* row = &raw[y * (stride + 1) + 1];
                for (size_t x = 0; x < width; ++x)
                {
                    int s[4] = { 0, 0, 0, 0 };
                    if (header.depth == 8)
                        for (int c = 0; c < header.channels; ++c)
                            s[c] = row[x * size_t(header.channels) + size_t(c)];
                    else
                    {
                        const size_t bit = x * size_t(header.depth);
                        s[0] = (row[bit / 8] >> (8 - header.depth - int(bit % 8))) & maxSample;
                    }
                    Color color;
                    switch (header.colorType)
                    {
                    case 0:
                    {
                        const uint8_t v = uint8_t(s[0] * 255 / maxSample);
                        color = { v, v, v, uint8_t(hasKey && s[0] == key(0) ? 0 : 255) };
                        break;
                    }
                    case 2:
                        color = { uint8_t(s[0]), uint8_t(s[1]), uint8_t(s[2]),
                                  uint8_t(hasKey && s[0] == key(0) && s[1] == key(1) && s[2] == key(2) ? 0 : 255) };
                        break;
                    case 3:
                    {
                        const size_t index = size_t(s[0]);
                        if (index >= paletteSize)
                            return fail("indeks koloru spoza palety");
                        color = { palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2],
                                  index < transparency.size() ? transparency[index] : uint8_t(255) };
                        break;
                    }
                    case 4:
                        color = { uint8_t(s[0]), uint8_t(s[0]), uint8_t(s[0]), uint8_t(s[1]) };
                        break;
                    default:
                        color = { uint8_t(s[0]), uint8_t(s[1]), uint8_t(s[2]), uint8_t(s[3]) };
                        break;
                    }
                    image.pixels[y * width + x] = color.pack();
                }
            }
            out = std::move(image);
            return true;
        }

        void appendChunk(Bytes& out, const char* type, const Bytes& body)
        {
            appendU32(out, uint32_t(body.size()));
            const size_t start = out.size();
            out.insert(out.end(), type, type + 4);
            out.insert(out.end(), body.begin(), body.end());
            appendU32(out, detail::crc32(out.data() + start, out.size() - start));
        }
    }

    bool decodePng(const Bytes& data, Image& out, std::string& error)
    {
        out = Image();
        error.clear();
        try
        {
            return decode(data, out, error);
        }
        catch (const std::bad_alloc&)
        {
            error = "PNG: brak pamięci";
            return false;
        }
    }

    // Pusty lub niespójny obraz daje pusty wynik
    Bytes encodePng(const Image& image)
    {
        if (image.width <= 0 || image.height <= 0)
            return {};
        const size_t width = size_t(image.width), height = size_t(image.height);
        if (image.pixels.size() / width < height)
            return {};
        const size_t stride = width * 4;

        Bytes filtered;
        filtered.reserve((stride + 1) * height);
        Bytes row(stride), previous(stride, 0), candidate(stride), best(stride);
        for (size_t y = 0; y < height; ++y)
        {
            for (size_t x = 0; x < width; ++x)
            {
                const Color c = Color::unpack(image.pixels[y * width + x]);
                row[x * 4] = c.r;
                row[x * 4 + 1] = c.g;
                row[x * 4 + 2] = c.b;
                row[x * 4 + 3] = c.a;
            }
            // Wybór filtra o najmniejszej sumie |różnic| (typowa heurystyka)
            size_t bestScore = ~size_t(0);
            int bestFilter = 0;
            for (int filter = 0; filter <= 4; ++filter)
            {
                size_t score = 0;
                for (size_t i = 0; i < stride; ++i)
                {
                    const int left = i >= 4 ? row[i - 4] : 0;
                    const int upLeft = i >= 4 ? previous[i - 4] : 0;
                    candidate[i] = uint8_t(row[i] - predict(filter, left, previous[i], upLeft));
                    score += candidate[i] < 128 ? candidate[i] : 256 - candidate[i];
                }
                if (score < bestScore)
                {
                    bestScore = score;
                    bestFilter = filter;
                    best.swap(candidate);
                }
            }
            filtered.push_back(uint8_t(bestFilter));
            filtered.insert(filtered.end(), best.begin(), best.end());
            previous.swap(row);
        }

        Bytes out(kSignature, kSignature + 8);
        Bytes header;
        appendU32(header, uint32_t(width));
        appendU32(header, uint32_t(height));
        header.insert(header.end(), { 8, 6, 0, 0, 0 });
        appendChunk(out, "IHDR", header);
        appendChunk(out, "IDAT", detail::zlibCompress(filtered));
        appendChunk(out, "IEND", {});
        return out;
    }
}
