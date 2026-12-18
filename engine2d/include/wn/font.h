#pragma once
// Czcionki TrueType rasteryzowane własnym kodem. Implementacja: src/gfx.
#include "wn/util.h"
#include <memory>
#include <string>
#include <vector>

namespace wn
{
    class Font;
    using FontPtr = std::shared_ptr<const Font>;

    struct FontInfo
    {
        std::string id;       // np. "inter", "press-start"; używane w scenach i skryptach
        std::string title;    // nazwa do wyświetlenia
        std::string category; // "ui", "pixel", "tytulowa", "pismo", "mono", "zabawna"
    };

    // Niezmienny dla użytkownika; wewnętrzna pamięć podręczna glifów jest dozwolona.
    // Bezpieczny na błędne dane. 'px' to wysokość firmowa (em) w pikselach; wartości są przycinane do 4..256.
    class Font
    {
    public:
        virtual ~Font() = default;
        virtual const std::string& id() const = 0;
        virtual float lineHeight(float px) const = 0;
        virtual float ascent(float px) const = 0;
        virtual float width(const std::string& utf8, float px) const = 0;  // najdłuższa linia
        virtual float height(const std::string& utf8, float px) const = 0; // liczba linii * lineHeight
        virtual bool hasGlyph(uint32_t codepoint) const = 0;

        // Wczytuje TTF (obrysy glyf). nullptr i opis po polsku przy błędzie.
        static FontPtr loadTtf(const Bytes& data, const std::string& id, std::string& error);
    };

    // Wbudowane czcionki (wkompilowane w program, także w przeglądarce). Pierwsza to "pixel"
    // (dotychczasowa bitmapowa 8x16, ostra przy px = wielokrotność 16).
    const std::vector<FontInfo>& builtinFonts();
    FontPtr builtinFont(const std::string& id); // nullptr gdy brak; wynik buforowany
    // Teksty licencji wbudowanych czcionek (do dołączania do eksportów)
    std::string fontLicenses();
}
