// Czcionki: wbudowana "pixel", czcionki TrueType z pamięcią podręczną glifów i rejestr wbudowanych.
#include "wn/canvas.h"
#include "font.h"
#include "fontdata.h"
#include "textdraw.h"
#include "ttf.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <mutex>
#include <unordered_map>

namespace wn
{
    namespace gfx
    {
        int pixelScale(float px)
        {
            if (!(px > 0)) return 1;
            return std::max(1, int(std::min(px, 256.0f) / 16.0f + 0.5f));
        }
    }

    namespace
    {
        constexpr size_t MaxCacheBytes = 8 * 1024 * 1024; // na czcionkę
        constexpr int SubSteps = 4;                       // pozycje podpikselowe w poziomie

        class PixelFont : public Font
        {
            std::string m_id = "pixel";

        public:
            const std::string& id() const override { return m_id; }
            float lineHeight(float px) const override { return float(Canvas::GlyphHeight * gfx::pixelScale(px)); }
            float ascent(float px) const override { return float(13 * gfx::pixelScale(px)); }
            float width(const std::string& s, float px) const override { return float(Canvas::textWidth(s, gfx::pixelScale(px))); }
            float height(const std::string& s, float px) const override { return float(Canvas::textHeight(s, gfx::pixelScale(px))); }
            bool hasGlyph(uint32_t cp) const override { return gfx::glyphRows(cp) != gfx::missingGlyph(); }
        };

        // Rozmiar przycięty do 4..256 i zaokrąglony do ćwierci piksela
        float cleanSize(float px, float limit = 256.0f)
        {
            if (!(px == px)) return 16;
            return std::floor(std::max(4.0f, std::min(px, limit)) * 4 + 0.5f) / 4;
        }

        class TrueTypeFont;
        const TrueTypeFont* fallbackFont();

        class TrueTypeFont : public gfx::OutlineFont
        {
        public:
            gfx::Face face;
            bool crisp = false; // czcionka pikselowa: pełne piksele, bez wyrównywania x-height

            explicit TrueTypeFont(std::string id) : m_id(std::move(id)) {}

            // po wczytaniu face: indeksy glifów dla najczęstszych znaków
            void prepare()
            {
                for (uint32_t cp = 0; cp < m_common.size(); cp++) m_common[cp] = uint16_t(face.glyphIndex(cp));
            }

            const std::string& id() const override { return m_id; }

            float lineHeight(float px) const override
            {
                const double s = double(cleanSize(px)) / face.unitsPerEm();
                return float(std::max(1.0, std::floor((face.ascender() - face.descender() + face.lineGap()) * s + 0.5)));
            }

            float ascent(float px) const override
            {
                return float(std::floor(face.ascender() * double(cleanSize(px)) / face.unitsPerEm() + 0.5));
            }

            float width(const std::string& utf8, float px) const override
            {
                const std::lock_guard<std::mutex> lock(m_mutex);
                const float size = cleanSize(px);
                double longest = 0, pen = 0;
                Previous previous;
                for (size_t pos = 0; pos < utf8.size();)
                {
                    const uint32_t cp = utf8Next(utf8, pos);
                    if (cp == '\n') { pen = 0; previous = {}; continue; }
                    Placed placed;
                    if (place(cp, size, pen, previous, placed)) longest = std::max(longest, pen);
                }
                return float(longest);
            }

            float height(const std::string& utf8, float px) const override
            {
                return float(double(1 + std::count(utf8.begin(), utf8.end(), '\n')) * lineHeight(px));
            }

            bool hasGlyph(uint32_t cp) const override { return face.glyphIndex(cp) != 0; }

            void draw(const gfx::TextTarget& t, double x, double y, const std::string& utf8, uint32_t color, float px) const override
            {
                const std::lock_guard<std::mutex> lock(m_mutex);
                // Rysowanie dopuszcza większe glify niż mierzenie: ekrany o dużej gęstości mnożą rozmiar
                const float size = cleanSize(px, 1024.0f);
                const double unit = double(size) / face.unitsPerEm();
                const double line = std::max(1.0, std::floor((face.ascender() - face.descender() + face.lineGap()) * unit + 0.5));
                const double margin = 2.0 * size;
                double baseline = std::floor(y + 0.5) + std::floor(face.ascender() * unit + 0.5);
                double pen = 0;
                Previous previous;
                for (size_t pos = 0; pos < utf8.size();)
                {
                    if (baseline - line - margin >= t.y1) return;
                    // linia powyżej obszaru albo jej reszta na prawo od niego: skok do następnej
                    if (baseline + line + margin <= t.y0 || x + pen - margin >= t.x1)
                    {
                        const size_t newline = utf8.find('\n', pos);
                        if (newline == std::string::npos) return;
                        pos = newline + 1;
                        pen = 0;
                        previous = {};
                        baseline += line;
                        continue;
                    }
                    const uint32_t cp = utf8Next(utf8, pos);
                    if (cp == '\n') { pen = 0; previous = {}; baseline += line; continue; }
                    Placed placed;
                    if (!place(cp, size, pen, previous, placed)) continue;
                    if (cp == ' ' || cp == '\t' || cp == 0xA0) continue;
                    const double gx = x + placed.x;
                    if (gx + margin <= t.x0 || gx - margin >= t.x1) continue;
                    const double steps = crisp ? std::floor(gx + 0.5) * SubSteps : std::floor(gx * SubSteps + 0.5);
                    const double whole = std::floor(steps / SubSteps);
                    const gfx::GlyphBitmap& g = bitmap(*placed.font, placed.glyph, size, int(steps - whole * SubSteps));
                    if (g.coverage.empty()) continue;
                    gfx::blendMask(t, g.coverage.data(), g.width, g.height, int(whole) + g.left, int(baseline) + g.top, color);
                }
            }

        private:
            struct Previous { const TrueTypeFont* font = nullptr; uint32_t glyph = 0; };
            struct Placed { const TrueTypeFont* font = nullptr; uint32_t glyph = 0; double x = 0; };

            uint32_t lookup(uint32_t cp) const { return cp < m_common.size() ? m_common[cp] : face.glyphIndex(cp); }

            // Wybiera glif (w razie braku z czcionki zapasowej), dodaje kerning i przesuwa pióro.
            // false dla znaków sterujących.
            bool place(uint32_t cp, float size, double& pen, Previous& previous, Placed& out) const
            {
                int repeat = 1;
                if (cp == '\t') { cp = ' '; repeat = 4; }
                else if (cp < 32 || (cp >= 0x7F && cp < 0xA0) || cp == 0xFEFF) return false;
                const TrueTypeFont* font = this;
                uint32_t glyph = lookup(cp);
                if (!glyph && cp == 0xA0) glyph = lookup(' ');
                if (!glyph)
                {
                    const TrueTypeFont* other = fallbackFont();
                    if (other && other != this)
                    {
                        const uint32_t g = other->lookup(cp);
                        if (g) { font = other; glyph = g; }
                    }
                }
                const double scale = double(size) / font->face.unitsPerEm();
                if (previous.font == font) pen += kern(*font, previous.glyph, glyph) * scale;
                out = { font, glyph, pen };
                pen += font->face.advance(glyph) * scale * repeat;
                previous = { font, glyph };
                return true;
            }

            int kern(const TrueTypeFont& font, uint32_t a, uint32_t b) const
            {
                const uint64_t key = uint64_t(&font != this) << 32 | uint64_t(a) << 16 | b;
                const auto it = m_kerning.find(key);
                if (it != m_kerning.end()) return it->second;
                if (m_kerning.size() > 20000) m_kerning.clear();
                const int value = font.face.kerning(a, b);
                m_kerning.emplace(key, value);
                return value;
            }

            // Glif czcionki 'source' (tej lub zapasowej) z pamięci podręcznej; wołać pod blokadą
            const gfx::GlyphBitmap& bitmap(const TrueTypeFont& source, uint32_t glyph, float size, int sub) const
            {
                const uint64_t key = uint64_t(&source != this) << 40 | uint64_t(glyph) << 16 |
                                     uint64_t(int(size * 4)) << 2 | uint64_t(sub);
                const auto it = m_glyphs.find(key);
                if (it != m_glyphs.end()) return it->second;

                const gfx::Face& f = source.face;
                const double scale = double(size) / f.unitsPerEm();
                double scaleY = scale;
                // małe rozmiary: wysokość małych liter wyrównana do pełnych pikseli daje ostrzejszy tekst
                if (!crisp && size <= 32 && f.xHeight() > 0)
                {
                    const double x = f.xHeight() * scale, rounded = std::floor(x + 0.6);
                    if (rounded >= 3) scaleY = scale * rounded / x;
                }
                gfx::GlyphBitmap made = f.rasterize(glyph, scale, scaleY, double(sub) / SubSteps);
                if (m_cacheBytes > MaxCacheBytes)
                {
                    m_glyphs.clear();
                    m_cacheBytes = 0;
                }
                m_cacheBytes += made.coverage.size() + 96;
                return m_glyphs.emplace(key, std::move(made)).first->second;
            }

            std::string m_id;
            std::array<uint16_t, 0x180> m_common{};
            mutable std::mutex m_mutex;
            mutable std::unordered_map<uint64_t, gfx::GlyphBitmap> m_glyphs;
            mutable std::unordered_map<uint64_t, int> m_kerning;
            mutable size_t m_cacheBytes = 0;
        };

        std::shared_ptr<TrueTypeFont> makeTtf(Bytes data, const std::string& id, std::string& error)
        {
            auto font = std::make_shared<TrueTypeFont>(id);
            if (!font->face.load(std::move(data), error)) return nullptr;
            font->prepare();
            return font;
        }

        // Znaki, których brakuje w czcionce, pochodzą z "inter"
        const TrueTypeFont* fallbackFont()
        {
            static const FontPtr font = builtinFont("inter");
            return static_cast<const TrueTypeFont*>(font.get());
        }
    }

    FontPtr Font::loadTtf(const Bytes& data, const std::string& id, std::string& error)
    {
        error.clear();
        if (data.size() > 64u * 1024 * 1024) { error = "Plik czcionki jest za duży (ponad 64 MB)"; return nullptr; }
        return makeTtf(data, id, error);
    }

    const std::vector<FontInfo>& builtinFonts()
    {
        static const std::vector<FontInfo> list = [] {
            std::vector<FontInfo> v{ { "pixel", "Pixel", "pixel" } };
            unsigned count = 0;
            const gfx::EmbeddedFont* fonts = gfx::embeddedFonts(count);
            for (unsigned i = 0; i < count; i++) v.push_back({ fonts[i].id, fonts[i].title, fonts[i].category });
            return v;
        }();
        return list;
    }

    FontPtr builtinFont(const std::string& id)
    {
        static std::mutex mutex;
        static std::map<std::string, FontPtr> cache;
        const std::lock_guard<std::mutex> lock(mutex);
        const auto it = cache.find(id);
        if (it != cache.end()) return it->second;
        FontPtr font;
        if (id == "pixel") font = std::make_shared<PixelFont>();
        else
        {
            unsigned count = 0;
            const gfx::EmbeddedFont* fonts = gfx::embeddedFonts(count);
            for (unsigned i = 0; i < count && !font; i++)
            {
                if (id != fonts[i].id) continue;
                std::string error;
                auto made = makeTtf(Bytes(fonts[i].data, fonts[i].data + fonts[i].size), id, error);
                if (made) made->crisp = std::string(fonts[i].category) == "pixel";
                font = made;
            }
        }
        if (font) cache.emplace(id, font);
        return font;
    }

    std::string fontLicenses()
    {
        std::string text;
        for (const char* const* part = gfx::kFontLicenseParts; *part; part++) text += *part;
        return text;
    }
}
