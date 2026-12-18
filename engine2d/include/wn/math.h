#pragma once
// Podstawowe typy matematyczne (header-only).
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace wn
{
    struct Vec2
    {
        float x = 0, y = 0;
        Vec2 operator+(Vec2 o) const { return { x + o.x, y + o.y }; }
        Vec2 operator-(Vec2 o) const { return { x - o.x, y - o.y }; }
        Vec2 operator*(float s) const { return { x * s, y * s }; }
        float length() const { return std::sqrt(x * x + y * y); }
    };

    struct Rect
    {
        float x = 0, y = 0, w = 0, h = 0; // x,y = lewy górny róg
        bool contains(float px, float py) const { return px >= x && py >= y && px < x + w && py < y + h; }
        bool overlaps(const Rect& o) const { return x < o.x + o.w && o.x < x + w && y < o.y + o.h && o.y < y + h; }
    };

    struct Color
    {
        uint8_t r = 255, g = 255, b = 255, a = 255;
        // Piksel w pamięci: bajty R,G,B,A
        uint32_t pack() const { return uint32_t(r) | uint32_t(g) << 8 | uint32_t(b) << 16 | uint32_t(a) << 24; }
        static Color unpack(uint32_t p) { return { uint8_t(p), uint8_t(p >> 8), uint8_t(p >> 16), uint8_t(p >> 24) }; }
    };
}
