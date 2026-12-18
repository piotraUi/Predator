#pragma once
// Marka Predatora w edytorze: ikona "P" i napis w kilku gotowych rozmiarach (ostre piksele, bez skalowania).
#include "wn/canvas.h"
#include <cstddef>
#include <vector>

namespace wn::editor
{
    struct BrandImage
    {
        int width, height;
        const unsigned char* png;
        size_t size;
    };
    const std::vector<BrandImage>& brandIcons();     // kwadratowe, rosnące
    const std::vector<BrandImage>& brandWordmarks(); // napis "Predator", rosnąca wysokość

    // Rysuje ikonę o boku jak najbliższym 'size' (nie większym, chyba że nie ma mniejszej), wyśrodkowaną w kwadracie size x size
    void drawBrandIcon(Canvas& canvas, float x, float y, float size);
    // Rysuje napis tak, by zmieścił się w prostokącie o wysokości 'height' i szerokości najwyżej 'maxWidth'; zwraca szerokość
    float measureBrandWordmark(float height, float maxWidth);
    float drawBrandWordmark(Canvas& canvas, float x, float y, float height, float maxWidth);
}
