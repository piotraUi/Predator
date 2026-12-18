#pragma once
// Wewnętrzny interfejs wbudowanej czcionki 8x16 (glify w font.cpp).
#include <cstdint>

namespace wn::gfx
{
    // 16 wierszy glifu od góry; w każdym bajcie bit 7 to lewa kolumna.
    // Nigdy nullptr: nieznany znak daje glif ramki (missingGlyph()).
    const uint8_t* glyphRows(uint32_t codepoint);
    const uint8_t* missingGlyph();
}
