#pragma once
// Wewnętrzny parser TrueType (glyf) i rasteryzator glifów. Wszystkie odczyty są sprawdzane,
// uszkodzony plik daje co najwyżej puste glify.
#include "wn/util.h"
#include <string>
#include <vector>

namespace wn::gfx
{
    // Maska pokrycia glifu; (left, top) względem punktu na linii bazowej, oś y w dół.
    struct GlyphBitmap
    {
        int left = 0, top = 0, width = 0, height = 0;
        std::vector<uint8_t> coverage; // width * height
    };

    class Face
    {
    public:
        bool load(Bytes data, std::string& error);

        int unitsPerEm() const { return m_unitsPerEm; }
        int ascender() const { return m_ascender; }
        int descender() const { return m_descender; } // zwykle ujemny
        int lineGap() const { return m_lineGap; }
        int xHeight() const { return m_xHeight; }     // 0 gdy nieznana

        uint32_t glyphIndex(uint32_t codepoint) const; // 0 = brak
        int advance(uint32_t glyph) const;             // jednostki czcionki
        int kerning(uint32_t left, uint32_t right) const;
        // scaleX/scaleY: piksele na jednostkę; shiftX: ułamek piksela w [0, 1)
        GlyphBitmap rasterize(uint32_t glyph, double scaleX, double scaleY, double shiftX) const;

    private:
        struct Table { size_t offset = 0, length = 0; };
        struct Outline;

        uint32_t u8(size_t at) const { return at < m_data.size() ? m_data[at] : 0; }
        uint32_t u16(size_t at) const { return u8(at) << 8 | u8(at + 1); }
        int s16(size_t at) const { return int(int16_t(u16(at))); }
        uint32_t u32(size_t at) const { return u16(at) << 16 | u16(at + 2); }

        bool glyphData(uint32_t glyph, size_t& begin, size_t& end) const;
        void addGlyph(uint32_t glyph, const double* matrix, int depth, Outline& out) const;
        void addSimple(size_t begin, size_t end, int contours, const double* matrix, Outline& out) const;
        void findPairLookups();
        int coverageIndex(size_t table, uint32_t glyph) const;
        uint32_t classOf(size_t table, uint32_t glyph) const;
        bool pairAdjust(size_t subtable, uint32_t left, uint32_t right, int& value) const;

        Bytes m_data;
        Table m_loca, m_glyf, m_hmtx, m_kern, m_gpos;
        size_t m_cmap = 0, m_cmapEnd = 0;
        int m_cmapFormat = 0;
        int m_unitsPerEm = 1000, m_ascender = 800, m_descender = -200, m_lineGap = 0, m_xHeight = 0;
        uint32_t m_numGlyphs = 0, m_numMetrics = 0;
        bool m_longLoca = false;
        std::vector<std::vector<size_t>> m_pairLookups; // podtabele PairPos z funkcji "kern"
    };
}
