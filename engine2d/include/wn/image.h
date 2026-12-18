#pragma once
#include "wn/math.h"
#include <vector>

namespace wn
{
    // Obraz RGBA, wiersze od góry, bez odstępów.
    struct Image
    {
        int width = 0, height = 0;
        std::vector<uint32_t> pixels; // Color::pack()

        Image() = default;
        Image(int w, int h, Color fill = { 0, 0, 0, 0 }) : width(w), height(h), pixels(size_t(w) * h, fill.pack()) {}
        bool empty() const { return pixels.empty(); }
        void resize(int w, int h) { width = w; height = h; pixels.assign(size_t(w) * h, 0xFF000000u); }
    };
}
