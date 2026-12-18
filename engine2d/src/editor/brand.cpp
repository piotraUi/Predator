// Marka Predatora: dekodowanie wbudowanych obrazków i rysowanie (patrz brand.h, tools/gen_brand.py).
#include "brand.h"
#include "wn/util.h"
#include <map>
#include <memory>

namespace wn::editor
{
    namespace
    {
        const Image* decoded(const BrandImage& b)
        {
            static std::map<const unsigned char*, std::unique_ptr<Image>> cache;
            auto it = cache.find(b.png);
            if (it == cache.end())
            {
                auto image = std::make_unique<Image>();
                std::string error;
                if (!decodePng(Bytes(b.png, b.png + b.size), *image, error)) image.reset();
                it = cache.emplace(b.png, std::move(image)).first;
            }
            return it->second.get();
        }
    }

    void drawBrandIcon(Canvas& canvas, float x, float y, float size)
    {
        const BrandImage* best = nullptr;
        for (const BrandImage& b : brandIcons())
            if (!best || (b.width <= size && b.width > best->width) || best->width > size) best = &b;
        if (!best) return;
        const Image* image = decoded(*best);
        if (!image || image->empty()) return;
        const float w = float(best->width), h = float(best->height);
        const Rect dst{ std::floor(x + (size - w) / 2), std::floor(y + (size - h) / 2), w, h };
        canvas.blit(*image, { 0, 0, w, h }, dst);
    }

    namespace
    {
        const BrandImage* pickWordmark(float height, float maxWidth)
        {
            const BrandImage* best = nullptr;
            for (const BrandImage& b : brandWordmarks())
                if (b.height <= height + 0.5f && b.width <= maxWidth && (!best || b.height > best->height)) best = &b;
            return best ? best : &brandWordmarks().front();
        }
    }

    float measureBrandWordmark(float height, float maxWidth) { return float(pickWordmark(height, maxWidth)->width); }

    float drawBrandWordmark(Canvas& canvas, float x, float y, float height, float maxWidth)
    {
        const BrandImage* best = pickWordmark(height, maxWidth);
        const Image* image = decoded(*best);
        if (!image || image->empty()) return 0;
        const float w = float(best->width), h = float(best->height);
        canvas.blit(*image, { 0, 0, w, h }, { std::floor(x), std::floor(y + (height - h) / 2), w, h });
        return w;
    }
}
