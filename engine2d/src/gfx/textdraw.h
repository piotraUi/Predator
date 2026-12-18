#pragma once
// Wewnętrzne połączenie czcionek z Canvas.
#include "wn/font.h"

namespace wn::gfx
{
    // Piksele obrazu i dozwolony obszar [x0, x1) x [y0, y1)
    struct TextTarget
    {
        uint32_t* data;
        int stride;
        int x0, y0, x1, y1;
    };

    // Czcionka rysowana własną drogą; pozostałe (pixel) Canvas rysuje bitmapowo.
    class OutlineFont : public Font
    {
    public:
        virtual void draw(const TextTarget& target, double x, double y, const std::string& utf8, uint32_t color, float px) const = 0;
    };

    // Miesza kolor przez maskę pokrycia (implementacja: canvas.cpp)
    void blendMask(const TextTarget& target, const uint8_t* coverage, int width, int height, int x, int y, uint32_t color);

    // Całkowita skala czcionki "pixel" dla rozmiaru w pikselach
    int pixelScale(float px);
}
