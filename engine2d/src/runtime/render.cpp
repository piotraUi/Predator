// Rysowanie sceny: warstwy, kamera, wstrząsy, HUD.
#include "world.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    namespace
    {
        void fillEllipse(Canvas& canvas, float cx, float cy, float rx, float ry, Color color)
        {
            if (rx <= 0 || ry <= 0) return;
            const int from = std::max(0, int(std::floor(cy - ry)));
            const int to = std::min(canvas.height(), int(std::ceil(cy + ry)));
            for (int y = from; y < to; y++)
            {
                const float dy = (float(y) + 0.5f - cy) / ry;
                if (dy * dy >= 1) continue;
                const float half = rx * std::sqrt(1 - dy * dy);
                const float x0 = std::floor(cx - half + 0.5f), x1 = std::floor(cx + half + 0.5f);
                canvas.fillRect({ x0, float(y), x1 - x0, 1 }, color);
            }
        }

        // Mierzenie tekstu TTF kosztuje, więc teksty na pewno poza ekranem pomijamy
        bool textMayShow(const Entity& e, const Canvas& canvas, float cx, float cy)
        {
            const double lines = 1 + double(std::count(e.text.begin(), e.text.end(), '\n'));
            const float reachX = float(std::min(1e6, 32 * e.textSize * double(e.text.size()) + 64));
            const float reachY = float(std::min(1e6, 32 * e.textSize * lines + 64));
            return cx + reachX >= 0 && cx - reachX <= float(canvas.width())
                && cy + reachY >= 0 && cy - reachY <= float(canvas.height());
        }

        void drawEntity(World& world, Canvas& canvas, const Entity& e, double ox, double oy)
        {
            // Ogromne wartości (np. błąd w skrypcie) nie mogą trafić do rasteryzacji
            if (!(std::abs(e.x - ox) < 1e6 && std::abs(e.y - oy) < 1e6)) return;
            const float w = float(std::min(e.w, 1e5)), h = float(std::min(e.h, 1e5));
            const float cx = float(e.x - ox), cy = float(e.y - oy);
            // Zaokrąglenie lewego górnego rogu, żeby sąsiednie obiekty nie miały szczelin
            const float x0 = std::floor(cx - w / 2 + 0.5f), y0 = std::floor(cy - h / 2 + 0.5f);
            const Rect dst{ x0, y0, std::floor(cx + w / 2 + 0.5f) - x0, std::floor(cy + h / 2 + 0.5f) - y0 };
            // Obiekty daleko poza ekranem pomijamy
            const float reach = (w + h) / 2 + 1;
            const bool onScreen = cx + reach >= 0 && cy + reach >= 0
                && cx - reach <= float(canvas.width()) && cy - reach <= float(canvas.height());

            if (e.hasSprite && onScreen)
            {
                const Image* image = e.image.empty() ? nullptr : world.loadImage(e.image);
                if (image)
                {
                    Rect src{ 0, 0, float(image->width), float(image->height) };
                    if (e.frameWidth > 0 && e.frameHeight > 0)
                    {
                        const int columns = std::max(1, image->width / e.frameWidth);
                        const int rows = std::max(1, image->height / e.frameHeight);
                        const int count = columns * rows;
                        const int frame = ((e.frame % count) + count) % count;
                        src = { float(frame % columns * e.frameWidth), float(frame / columns * e.frameHeight),
                                float(e.frameWidth), float(e.frameHeight) };
                    }
                    BlitOptions options;
                    options.flipX = e.flipX;
                    options.rotation = float(e.rotation);
                    canvas.blit(*image, src, dst, options);
                }
                else if (!e.image.empty())
                    canvas.fillRect(dst, { 255, 0, 255, 255 }); // brak obrazu
                else if (e.shape == Shape::Circle)
                {
                    if (std::abs(w - h) < 0.5f) canvas.fillCircle(cx, cy, w / 2, e.color);
                    else fillEllipse(canvas, cx, cy, w / 2, h / 2, e.color);
                }
                else if (std::abs(std::fmod(e.rotation, 360.0)) > 0.01)
                    canvas.fillRectRotated({ cx - w / 2, cy - h / 2, w, h }, float(e.rotation), e.color);
                else
                    canvas.fillRect(dst, e.color);
            }
            if (!e.text.empty() && textMayShow(e, canvas, cx, cy))
            {
                const std::string& id = e.font.empty() ? world.config.font : e.font;
                const float tw = world.textWidth(e.text, e.textSize, id), th = world.textHeight(e.text, e.textSize, id);
                world.drawText(canvas, std::floor(cx - tw / 2.0f + 0.5f), std::floor(cy - th / 2.0f + 0.5f), e.text,
                               e.textColor, e.textSize, id);
            }
        }
    }

    void World::render(Canvas& target)
    {
        if (!loaded)
        {
            target.clear({ 0, 0, 0, 255 });
            return;
        }
        startBudget();
        Color background = scene.background;
        background.a = 255;

        // Przybliżenie: świat rysujemy na pomocniczym obrazie o rozmiarze widoku, a potem skalujemy na ekran
        Image zoomed;
        std::unique_ptr<Canvas> zoomCanvas;
        Canvas* world = &target;
        if (std::abs(zoom - 1.0) > 1e-6)
        {
            zoomed.resize(std::max(1, int(std::ceil(viewWidth()))), std::max(1, int(std::ceil(viewHeight()))));
            zoomCanvas = std::make_unique<Canvas>(zoomed);
            world = zoomCanvas.get();
        }
        world->clear(background);
        const double ox = std::floor(cameraX - viewWidth() / 2.0 + shakeX + 0.5);
        const double oy = std::floor(cameraY - viewHeight() / 2.0 + shakeY + 0.5);

        std::vector<EntityPtr> order = entities;
        std::stable_sort(order.begin(), order.end(),
            [](const EntityPtr& a, const EntityPtr& b) { return a->layer < b->layer; });
        std::stable_sort(scene.tilemaps.begin(), scene.tilemaps.end(),
            [](const Tilemap& a, const Tilemap& b) { return a.layer < b.layer; });

        hud.clear();
        int nextMap = 0;
        // Wstrząs przesuwa też własne rysowanie w świecie
        const double savedX = cameraX, savedY = cameraY;
        for (const auto& e : order)
        {
            if (e->ui || !e->alive || !e->visible) continue;
            if (skipOverBudget()) break;
            drawTilemaps(*world, ox, oy, e->layer, nextMap); // mapy leżą pod obiektami o wyższej warstwie
            drawEntity(*this, *world, *e, ox, oy);
            if (e->instance && engine->has(*e->instance, "draw"))
            {
                canvas = world;
                invoke(e, "draw", {});
                canvas = nullptr;
            }
        }
        drawTilemaps(*world, ox, oy, INT32_MAX, nextMap);
        drawParticles(*world, ox, oy);
        canvas = world;
        invokeScene("draw", {});
        canvas = nullptr;
        cameraX = savedX; // draw() nie powinno przesuwać kamery w połowie klatki
        cameraY = savedY;
        applyLights(*world, ox, oy);
        if (zoomCanvas)
            target.blit(zoomed, { 0, 0, float(zoomed.width), float(zoomed.height) }, { 0, 0, float(target.width()), float(target.height()) });
        for (const auto& command : hud)
        {
            if (skipOverBudget()) break;
            command(target);
        }
        hud.clear();
        drawUi(target);
    }
}
