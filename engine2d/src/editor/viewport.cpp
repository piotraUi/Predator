// Widok sceny: przesuwanie i przybliżanie, siatka, zaznaczanie, przeciąganie, uchwyty.
#include "app.h"
#include <algorithm>
#include <climits>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    constexpr float kPi = 3.14159265358979f;
    constexpr float kHandle = 4; // połowa boku uchwytu

    Vec2 rotate(float x, float y, float degrees)
    {
        const float a = degrees * kPi / 180.0f, s = std::sin(a), c = std::cos(a);
        return { x * c - y * s, x * s + y * c };
    }

    void dashedRect(Canvas& c, Rect r, Color color, float dash = 5)
    {
        for (float x = 0; x < r.w; x += dash * 2)
        {
            const float len = std::min(dash, r.w - x);
            c.fillRect({ r.x + x, r.y, len, 1 }, color);
            c.fillRect({ r.x + x, r.y + r.h - 1, len, 1 }, color);
        }
        for (float y = 0; y < r.h; y += dash * 2)
        {
            const float len = std::min(dash, r.h - y);
            c.fillRect({ r.x, r.y + y, 1, len }, color);
            c.fillRect({ r.x + r.w - 1, r.y + y, 1, len }, color);
        }
    }

    Color colorOf(const Json& v, Color fallback)
    {
        Color c = fallback;
        if (v.isString() && !parseColor(v.asString(), c)) c = fallback;
        return c;
    }
}

Vec2 EditorApp::Impl::toScreen(Rect r, float x, float y)
{
    const SceneView& v = view();
    return { std::floor(r.x + r.w / 2) + (x - v.center.x) * v.zoom, std::floor(r.y + r.h / 2) + (y - v.center.y) * v.zoom };
}

Vec2 EditorApp::Impl::toWorld(Rect r, float x, float y)
{
    const SceneView& v = view();
    return { (x - std::floor(r.x + r.w / 2)) / v.zoom + v.center.x, (y - std::floor(r.y + r.h / 2)) / v.zoom + v.center.y };
}

static Vec2 sceneCamera(Document& doc)
{
    const Json& camera = doc.scene().data["camera"];
    if (camera.isArray() && camera.size() == 2)
        return { float(camera.at(0).asNumber()), float(camera.at(1).asNumber()) };
    return { doc.viewWidth() / 2.0f, doc.viewHeight() / 2.0f };
}

void EditorApp::Impl::fitView(Rect r)
{
    SceneView& v = view();
    v.center = sceneCamera(*doc);
    v.zoom = std::clamp(std::min((r.w - 32) / doc->viewWidth(), (r.h - 56) / doc->viewHeight()), 0.1f, 8.0f);
    v.initialized = true;
}

void EditorApp::Impl::focusSelection()
{
    if (!doc || selected < 0) return;
    const EntityBox b = boxOf(doc->entityAt(selected));
    view().center = { b.x, b.y };
    const std::vector<UiBox> boxes = uiLayout(*doc);
    if (const UiBox* u = findBox(boxes, selected))
    {
        const Vec2 camera = sceneCamera(*doc);
        view().center = { camera.x - doc->viewWidth() / 2.0f + u->rect.x + u->rect.w / 2,
            camera.y - doc->viewHeight() / 2.0f + u->rect.y + u->rect.h / 2 };
    }
}

Rect EditorApp::Impl::cameraFrame(Rect r)
{
    const Vec2 camera = sceneCamera(*doc);
    const Vec2 tl = toScreen(r, camera.x - doc->viewWidth() / 2.0f, camera.y - doc->viewHeight() / 2.0f);
    const Vec2 br = toScreen(r, camera.x + doc->viewWidth() / 2.0f, camera.y + doc->viewHeight() / 2.0f);
    const float x = std::floor(tl.x), y = std::floor(tl.y);
    return { x, y, std::floor(br.x - tl.x + 0.5f), std::floor(br.y - tl.y + 0.5f) };
}

void EditorApp::Impl::screenBox(Rect r, int index, const std::vector<UiBox>& boxes, Vec2& center, float& w, float& h, float& rotation)
{
    const float zoom = view().zoom;
    if (const UiBox* u = findBox(boxes, index))
    {
        const Rect frame = cameraFrame(r);
        center = { frame.x + (u->rect.x + u->rect.w / 2) * zoom, frame.y + (u->rect.y + u->rect.h / 2) * zoom };
        w = u->rect.w * zoom;
        h = u->rect.h * zoom;
        rotation = 0;
        return;
    }
    const EntityBox b = boxOf(doc->entityAt(index));
    center = toScreen(r, b.x, b.y);
    w = b.w * zoom;
    h = b.h * zoom;
    rotation = b.rotation;
}

int EditorApp::Impl::uiUnder(Rect r, const std::vector<UiBox>& boxes, float mx, float my)
{
    if (!showUi) return -1;
    const Rect frame = cameraFrame(r);
    const float zoom = view().zoom;
    const float x = (mx - frame.x) / zoom, y = (my - frame.y) / zoom;
    // Ukryte elementy można chwycić tylko, gdy są pokazane dzięki zaznaczeniu
    std::set<int> shown;
    if (selected >= 0)
    {
        shown.insert(selected);
        for (int i : uiDescendants(*doc, selected)) shown.insert(i);
        for (const UiBox* u = findBox(boxes, selected); u && u->parent >= 0 && shown.insert(u->parent).second;)
        {
            const int parent = u->parent;
            for (int i : uiDescendants(*doc, parent)) shown.insert(i);
            u = findBox(boxes, parent);
        }
    }
    for (auto it = boxes.rbegin(); it != boxes.rend(); ++it)
        if ((!it->hidden || shown.count(it->index)) && it->rect.contains(x, y)) return it->index;
    return -1;
}

void EditorApp::Impl::drawUiLayer(Rect r, const std::vector<UiBox>& boxes)
{
    Canvas& c = *canvas;
    const Rect frame = cameraFrame(r);
    const float zoom = view().zoom;
    auto onScreen = [&](Rect u) {
        return Rect{ std::floor(frame.x + u.x * zoom), std::floor(frame.y + u.y * zoom), std::floor(u.w * zoom + 0.5f),
            std::floor(u.h * zoom + 0.5f) };
    };
    // Zaznaczony element (z panelami wokół i zawartością) widać, nawet gdy w grze jest ukryty
    std::set<int> shown;
    if (const UiBox* u = findBox(boxes, selected))
    {
        shown.insert(selected);
        for (int i : uiDescendants(*doc, selected)) shown.insert(i);
        for (int parent = u->parent; parent >= 0 && shown.insert(parent).second;)
        {
            for (int i : uiDescendants(*doc, parent)) shown.insert(i);
            const UiBox* up = findBox(boxes, parent);
            parent = up ? up->parent : -1;
        }
    }
    const float dense = canvas->scaleX();
    const Image* layer = uiPreview.render(*doc, shown, time, dense);
    if (layer && screen)
    {
        drawLayer(*screen, *layer, { frame.x * dense, frame.y * dense, frame.w * dense, frame.h * dense },
                  { r.x * dense, r.y * dense, r.w * dense, r.h * dense });
    }
    for (const UiBox& u : boxes)
    {
        const Rect q = onScreen(u.rect);
        hooks::record("view.ui." + std::to_string(u.index), q);
        if (!layer)
        {
            c.fillRect(q, { 40, 60, 90, 160 });
            ui::drawText(c, q.x + 4, q.y + (q.h - 16) / 2, fitText(doc->entityAt(u.index)["name"].asString(), q.w - 8), ui.theme.text);
        }
        // Ukryte w grze: obrys tylko najwyższego ukrytego elementu, żeby nie zasłaniać sceny
        const UiBox* above = u.parent >= 0 ? findBox(boxes, u.parent) : nullptr;
        if (u.hidden && !shown.count(u.index) && !(above && above->hidden)) dashedRect(c, q, { 251, 191, 36, 90 }, 4);
        else if (u.index == uiHover && u.index != selected) c.strokeRect(q, { 251, 191, 36, 170 });
        else if (!layer) c.strokeRect(q, { 148, 170, 196, 150 });
    }
    if (!layer && !uiPreview.error().empty())
        ui::drawText(c, r.x + 8, r.y + 8, fitText("Podgląd interfejsu: " + uiPreview.error(), r.w - 16), ui.theme.error);

    // Kotwica zaznaczonego elementu i prostokąt, względem którego działa
    if (const UiBox* u = findBox(boxes, selected))
    {
        const Color amber{ 251, 191, 36, 255 };
        const Rect base = onScreen(u->base), q = onScreen(u->rect);
        dashedRect(c, base, { 251, 191, 36, 200 }, 6);
        const Vec2 a{ std::floor(frame.x + u->anchor.x * zoom), std::floor(frame.y + u->anchor.y * zoom) };
        const Vec2 m{ q.x + q.w / 2, q.y + q.h / 2 };
        const float length = (m - a).length();
        for (float t = 0; t < length; t += 8)
        {
            const Vec2 p0 = a + (m - a) * (t / length), p1 = a + (m - a) * (std::min(t + 4, length) / length);
            c.line(p0.x, p0.y, p1.x, p1.y, amber);
        }
        c.fillCircle(a.x, a.y, 7, { 20, 29, 43, 230 });
        c.strokeCircle(a.x, a.y, 7, amber, 2);
        c.fillCircle(a.x, a.y, 2, amber);
        const EntityBox b = boxOf(doc->entityAt(selected));
        const std::string label = (u->parent >= 0 ? doc->entityAt(u->parent)["name"].asString() : std::string("ekran")) + ": " +
            doc->entityAt(selected)["ui"]["anchor"].asString("top-left") + "  " + formatNumber(b.x) + ", " + formatNumber(b.y);
        const float tw = ui::textWidth(label, 12.0f) + 12;
        float lx = std::clamp(q.x, r.x + 4, std::max(r.x + 4, r.x + r.w - tw - 4));
        const float ly = q.y - 28 >= r.y + 2 ? q.y - 28 : q.y + q.h + 10;
        // nie pod napisem "Kamera" nad lewym rogiem kadru
        if (ly + 19 > frame.y - 19 && ly < frame.y && lx < frame.x + 72) lx = frame.x + 72;
        c.fillRoundRect({ lx, ly, tw, 19 }, 4, { 20, 29, 43, 230 });
        ui::drawText(c, lx + 6, ly + 2, label, amber, 12.0f);
    }
}

void EditorApp::Impl::drawEntityText(const Json& e, Vec2 center, float zoom, int alpha)
{
    const Json& text = e["text"];
    const std::string value = text.isObject() ? text["value"].asString() : std::string();
    if (value.empty()) return;
    Canvas& c = *canvas;
    std::string id = text["font"].asString();
    if (id.empty()) id = doc->project().data["font"].asString();
    const double size = std::clamp(text["size"].asNumber(1), 0.25, 32.0);
    Color color = colorOf(text["color"], { 255, 255, 255, 255 });
    const FontPtr f = id.empty() || id == "pixel" ? nullptr : font(id);
    const float px = float(16 * size);
    const int scale = std::max(1, int(std::lround(size)));
    const float tw = f ? f->width(value, px) : float(Canvas::textWidth(value, scale));
    const float th = f ? f->height(value, px) : float(Canvas::textHeight(value, scale));
    if (tw <= 0 || th <= 0) return;
    // Położenie jak w grze: zaokrąglone w pikselach gry
    const float left = center.x - std::floor(tw / 2 + 0.5f) * zoom, top = center.y - std::floor(th / 2 + 0.5f) * zoom;
    if (f && px * zoom >= 6 && px * zoom <= 256)
    {
        color.a = uint8_t(color.a * alpha / 255);
        c.text(std::floor(left + 0.5f), std::floor(top + 0.5f), value, color, *f, px * zoom);
        return;
    }
    if (tw > 4096 || th > 2048) return;
    // Bitmapę rysujemy w skali 1:1 i skalujemy razem z widokiem
    Image buffer(int(std::ceil(tw)), int(std::ceil(th)));
    Canvas bc(buffer);
    if (f) bc.text(0, 0, value, color, *f, px);
    else bc.text(0, 0, value, color, scale);
    BlitOptions options;
    options.tint.a = uint8_t(alpha);
    c.blit(buffer, { 0, 0, float(buffer.width), float(buffer.height) },
        { std::floor(left + 0.5f), std::floor(top + 0.5f), buffer.width * zoom, buffer.height * zoom }, options);
}

int EditorApp::Impl::entityUnder(float wx, float wy)
{
    int best = -1, bestLayer = 0;
    const float slack = 3.0f / view().zoom;
    for (int i = 0; i < doc->entityCount(); i++)
    {
        if (isUi(doc->entityAt(i))) continue; // interfejs leży na ekranie, nie w świecie
        const EntityBox b = boxOf(doc->entityAt(i));
        const Vec2 local = rotate(wx - b.x, wy - b.y, -b.rotation);
        // Bardzo małe obiekty mają trochę większy obszar trafienia
        const float hw = std::max(b.w / 2, slack), hh = std::max(b.h / 2, slack);
        if (std::fabs(local.x) <= hw && std::fabs(local.y) <= hh && (best < 0 || b.layer >= bestLayer))
        {
            best = i;
            bestLayer = b.layer;
        }
    }
    return best;
}

void EditorApp::Impl::drawEntity(const Json& e, Rect r, bool selectedEntity)
{
    Canvas& c = *canvas;
    const SceneView& v = view();
    const EntityBox b = boxOf(e);
    const Vec2 center = toScreen(r, b.x, b.y);
    const float w = b.w * v.zoom, h = b.h * v.zoom;
    const float reach = (w + h) / 2 + 200;
    if (center.x + reach < r.x || center.x - reach > r.x + r.w || center.y + reach < r.y || center.y - reach > r.y + r.h) return;
    const float x0 = std::floor(center.x - w / 2 + 0.5f), y0 = std::floor(center.y - h / 2 + 0.5f);
    const Rect dst{ x0, y0, std::floor(center.x + w / 2 + 0.5f) - x0, std::floor(center.y + h / 2 + 0.5f) - y0 };
    const int alpha = b.visible ? 255 : 70;
    auto faded = [&](Color k) {
        k.a = uint8_t(k.a * alpha / 255);
        return k;
    };

    const Json& sprite = e["sprite"];
    const bool hasSprite = sprite.isObject();
    if (hasSprite)
    {
        const Color color = faded(colorOf(sprite["color"], { 255, 255, 255, 255 }));
        const std::string path = sprite["image"].asString();
        Image* img = path.empty() ? nullptr : image(path);
        if (img)
        {
            Rect src{ 0, 0, float(img->width), float(img->height) };
            const int fw = sprite["frameWidth"].asInt(0), fh = sprite["frameHeight"].asInt(0);
            if (fw > 0 && fh > 0)
            {
                const int columns = std::max(1, img->width / fw), rows = std::max(1, img->height / fh);
                const int frames = columns * rows;
                const int frame = ((sprite["frame"].asInt(0) % frames) + frames) % frames;
                src = { float(frame % columns * fw), float(frame / columns * fh), float(fw), float(fh) };
            }
            BlitOptions options;
            options.rotation = b.rotation;
            options.flipX = e["flipX"].asBool(false);
            options.tint.a = uint8_t(alpha);
            c.blit(*img, src, dst, options);
        }
        else if (!path.empty())
        {
            c.fillRect(dst, faded({ 255, 0, 255, 255 }));
        }
        else if (sprite["shape"].asString() == "circle")
        {
            if (std::fabs(w - h) < 0.5f) c.fillCircle(center.x, center.y, w / 2, color);
            else c.fillEllipse(center.x, center.y, w / 2, h / 2, color);
        }
        else if (std::fabs(std::fmod(b.rotation, 360.0f)) > 0.01f)
            c.fillRectRotated({ center.x - w / 2, center.y - h / 2, w, h }, b.rotation, color);
        else
            c.fillRect(dst, color);
    }

    const Json& text = e["text"];
    const std::string value = text.isObject() ? text["value"].asString() : std::string();
    drawEntityText(e, center, v.zoom, alpha);

    if (!hasSprite && value.empty())
    {
        dashedRect(c, dst, { 148, 170, 196, 170 }, 4);
        const std::string name = fitText(e["name"].asString(), std::max(0.0f, dst.w - 4));
        if (dst.h >= 18 && name.size() > 3)
            ui::drawText(c, std::floor(center.x - ui::textWidth(name) / 2.0f), std::floor(center.y - 8), name, { 148, 170, 196, 170 });
    }
    else if (!b.visible && !selectedEntity)
        dashedRect(c, dst, { 148, 170, 196, 90 }, 3);
}

void EditorApp::Impl::drawScene(Rect r)
{
    Canvas& c = *canvas;
    const SceneView& v = view();
    Color background = colorOf(doc->scene().data["background"], { 0, 0, 0, 255 });
    background.a = 255;
    c.fillRect(r, background);

    // Siatka (rzadsza przy oddaleniu)
    if (showGrid)
    {
        float step = gridSize();
        while (step * v.zoom < 8) step *= 2;
        const float lum = background.r * 0.3f + background.g * 0.6f + background.b * 0.1f;
        const Color minor = lum > 140 ? Color{ 0, 0, 0, 22 } : Color{ 255, 255, 255, 16 };
        const Color major = lum > 140 ? Color{ 0, 0, 0, 48 } : Color{ 255, 255, 255, 34 };
        const Vec2 a = toWorld(r, r.x, r.y), b = toWorld(r, r.x + r.w, r.y + r.h);
        for (float i = std::floor(a.x / step); i <= std::ceil(b.x / step); i++)
        {
            const float x = std::floor(toScreen(r, i * step, 0).x);
            c.fillRect({ x, r.y, 1, r.h }, std::fmod(std::fabs(i), 4.0f) == 0 ? major : minor);
        }
        for (float i = std::floor(a.y / step); i <= std::ceil(b.y / step); i++)
        {
            const float y = std::floor(toScreen(r, 0, i * step).y);
            c.fillRect({ r.x, y, r.w, 1 }, std::fmod(std::fabs(i), 4.0f) == 0 ? major : minor);
        }
    }

    std::vector<int> order(size_t(doc->entityCount()));
    for (size_t i = 0; i < order.size(); i++) order[i] = int(i);
    std::stable_sort(order.begin(), order.end(),
        [&](int a, int b) { return doc->entityAt(a)["layer"].asInt(0) < doc->entityAt(b)["layer"].asInt(0); });
    // Mapy kafelków leżą pod obiektami o wyższej warstwie (tak jak w grze)
    std::vector<int> mapOrder = sortedMapOrder();
    size_t nextMap = 0;
    for (int i : order)
        if (!isUi(doc->entityAt(i)))
        {
            drawMaps(r, doc->entityAt(i)["layer"].asInt(0), mapOrder, nextMap);
            drawEntity(doc->entityAt(i), r, i == selected);
        }
    drawMaps(r, INT_MAX, mapOrder, nextMap);
    const std::vector<UiBox> boxes = uiLayout(*doc);

    // Kadr kamery: to, co zobaczy gracz na starcie
    const Vec2 camera = sceneCamera(*doc);
    const Vec2 tl = toScreen(r, camera.x - doc->viewWidth() / 2.0f, camera.y - doc->viewHeight() / 2.0f);
    const Vec2 br = toScreen(r, camera.x + doc->viewWidth() / 2.0f, camera.y + doc->viewHeight() / 2.0f);
    const Rect frame{ std::floor(tl.x), std::floor(tl.y), std::floor(br.x - tl.x), std::floor(br.y - tl.y) };
    const Color shade{ 0, 0, 0, 80 };
    const float top = std::clamp(frame.y, r.y, r.y + r.h), bottom = std::clamp(frame.y + frame.h, r.y, r.y + r.h);
    const float left = std::clamp(frame.x, r.x, r.x + r.w), right = std::clamp(frame.x + frame.w, r.x, r.x + r.w);
    c.fillRect({ r.x, r.y, r.w, top - r.y }, shade);
    c.fillRect({ r.x, bottom, r.w, r.y + r.h - bottom }, shade);
    c.fillRect({ r.x, top, left - r.x, bottom - top }, shade);
    c.fillRect({ right, top, r.x + r.w - right, bottom - top }, shade);
    // Interfejs gry leży na ekranie, czyli w kadrze kamery, nad światem i przyciemnieniem
    if (showUi && !boxes.empty()) drawUiLayer(r, boxes);
    c.strokeRect({ frame.x - 1, frame.y - 1, frame.w + 2, frame.h + 2 }, { 255, 255, 255, 150 });
    const Rect tag{ frame.x - 1, frame.y - 19, 68, 18 };
    c.fillRect(tag, { 255, 255, 255, 190 });
    ui::drawText(c, tag.x + 9, tag.y + 1, "Kamera", { 20, 34, 52, 255 });
    hooks::record("view.camera", tag);

    // Zaznaczone razem: obrys każdego obiektu i wspólna ramka
    if (selection().size() > 1)
    {
        float gl = 1e30f, gt = 1e30f, gr = -1e30f, gb = -1e30f;
        for (int i : selection())
        {
            if (isUi(doc->entityAt(i))) continue;
            const EntityBox b = boxOf(doc->entityAt(i));
            const Vec2 p = toScreen(r, b.x, b.y);
            const Rect q{ std::floor(p.x - b.w * v.zoom / 2), std::floor(p.y - b.h * v.zoom / 2), std::floor(b.w * v.zoom), std::floor(b.h * v.zoom) };
            c.strokeRect(q, i == selected ? ui.theme.accent : Color{ 251, 191, 36, 220 }, 2);
            gl = std::min(gl, q.x);
            gt = std::min(gt, q.y);
            gr = std::max(gr, q.x + q.w);
            gb = std::max(gb, q.y + q.h);
        }
        if (gl < gr) dashedRect(c, { gl - 3, gt - 3, gr - gl + 6, gb - gt + 6 }, { 255, 255, 255, 190 }, 5);
    }
    if (drag.mode == DragMode::Box)
    {
        const Vec2 a = toScreen(r, boxStart.x, boxStart.y), b = toScreen(r, boxEnd.x, boxEnd.y);
        const Rect q{ std::min(a.x, b.x), std::min(a.y, b.y), std::fabs(b.x - a.x), std::fabs(b.y - a.y) };
        c.fillRect(q, { 56, 189, 248, 40 });
        c.strokeRect(q, { 56, 189, 248, 230 });
    }
    // Zaznaczenie i uchwyty
    if (selected >= 0 && selected < doc->entityCount() && selection().size() <= 1 && (showUi || !isUi(doc->entityAt(selected))))
    {
        Vec2 center;
        float sw = 0, sh = 0, angle = 0;
        screenBox(r, selected, boxes, center, sw, sh, angle);
        auto corner = [&](float sx, float sy) {
            const Vec2 o = rotate(sx * sw / 2, sy * sh / 2, angle);
            return Vec2{ center.x + o.x, center.y + o.y };
        };
        const Vec2 p[4] = { corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1) };
        for (int i = 0; i < 4; i++)
            c.line(p[i].x, p[i].y, p[(i + 1) % 4].x, p[(i + 1) % 4].y, ui.theme.accent, 2);
        if (doc->scene().editable())
            for (int hy = -1; hy <= 1; hy++)
                for (int hx = -1; hx <= 1; hx++)
                {
                    if (!hx && !hy) continue;
                    // Przy małych obiektach środkowe uchwyty zasłaniałyby wszystko
                    if ((!hx && sw < 24) || (!hy && sh < 24)) continue;
                    Vec2 q = corner(float(hx), float(hy));
                    const Vec2 out = rotate(hx * 3.0f, hy * 3.0f, angle);
                    q = { q.x + out.x, q.y + out.y };
                    const Rect box{ std::floor(q.x) - kHandle, std::floor(q.y) - kHandle, kHandle * 2, kHandle * 2 };
                    c.fillRect(box, { 255, 255, 255, 255 });
                    c.strokeRect(box, { 8, 90, 140, 255 });
                    hooks::record("view.handle." + std::to_string(hx) + "." + std::to_string(hy), box);
                }
    }
}

// Szczypanie dwoma palcami (przybliżenie i przesuwanie) oraz kółko myszy. Wspólne dla widoku sceny i edytora kafelków.
void EditorApp::Impl::navigate(Rect r)
{
    SceneView& v = view();
    const InputState& in = ui.input();
    {
        const TouchPoint* t[2] = { nullptr, nullptr };
        int n = 0;
        for (int i = 0; i < in.touchCount; i++)
            if (in.touches[i].down && n < 2) t[n++] = &in.touches[i];
        if (n == 2)
        {
            const float cx = (t[0]->x + t[1]->x) / 2, cy = (t[0]->y + t[1]->y) / 2;
            const float dist = std::max(1.0f, std::hypot(t[0]->x - t[1]->x, t[0]->y - t[1]->y));
            if (pinching || r.contains(cx, cy))
            {
                if (pinching)
                {
                    const Vec2 anchor = toWorld(r, pinchX, pinchY);
                    v.zoom = std::clamp(v.zoom * dist / pinchDist, 0.1f, 24.0f);
                    const Vec2 now = toWorld(r, cx, cy);
                    v.center = { v.center.x + anchor.x - now.x, v.center.y + anchor.y - now.y };
                }
                pinching = true;
                drag = ViewDrag{};
                pinchDist = dist;
                pinchX = cx;
                pinchY = cy;
            }
        }
        else if (n < 2) pinching = false;
    }
    if (ui.hovered(r) && in.wheel != 0)
    {
        const Vec2 before = toWorld(r, in.mouseX, in.mouseY);
        v.zoom = std::clamp(v.zoom * std::pow(1.2f, in.wheel), 0.1f, 24.0f);
        const Vec2 after = toWorld(r, in.mouseX, in.mouseY);
        v.center = { v.center.x + before.x - after.x, v.center.y + before.y - after.y };
    }
}

void EditorApp::Impl::drawViewport(Rect r)
{
    viewportRect = r;
    hooks::record("view", r);
    Canvas& c = *canvas;
    c.pushClip(r);
    if (playing())
    {
        if (modal == Modal::None) updateGame();
        if (!playing()) { c.popClip(); return; } // gra wywołała quit()
        drawGame(r);
        c.popClip();
        return;
    }
    if (!doc->scene().editable())
    {
        c.fillRect(r, ui.theme.background);
        float y = r.y + 16;
        for (auto& line : wrapText("Nie można otworzyć tej sceny, bo plik zawiera błąd. Popraw go w edytorze tekstu - edytor "
                                   "wczyta go ponownie.\n\n" + doc->scene().loadError, r.w - 32))
        {
            ui::drawText(c, r.x + 16, y, line, ui.theme.error);
            y += 18;
        }
        c.popClip();
        return;
    }
    SceneView& v = view();
    if (!v.initialized) fitView(r);
    const InputState& in = ui.input();
    const bool over = ui.hovered(r);
    navigate(r);

    const Vec2 mouse = toWorld(r, in.mouseX, in.mouseY);
    const std::vector<UiBox> boxes = uiLayout(*doc);
    uiHover = over && drag.mode == DragMode::None ? uiUnder(r, boxes, in.mouseX, in.mouseY) : -1;
    if (drag.mode == DragMode::None && over && !pinching)
    {
        const bool space = in.isDown(Key::Space);
        int button = -1;
        for (int b = 2; b >= 0; b--)
            if (in.mousePressed[b]) button = b;
        if (button >= 0)
        {
            drag = ViewDrag{};
            drag.button = button;
            drag.startX = in.mouseX;
            drag.startY = in.mouseY;
            drag.start = v.center;
            if (button != 0 || space) drag.mode = DragMode::Pan;
            else
            {
                // 1. uchwyt zaznaczonego obiektu (wnętrze małego obiektu służy do przesuwania)
                bool insideSmall = false;
                const bool grabbable = selected >= 0 && selection().size() <= 1 && (showUi || !isUi(doc->entityAt(selected)));
                Vec2 center;
                float sw = 0, sh = 0, angle = 0;
                if (grabbable)
                {
                    screenBox(r, selected, boxes, center, sw, sh, angle);
                    const Vec2 local = rotate(in.mouseX - center.x, in.mouseY - center.y, -angle);
                    insideSmall = std::min(sw, sh) < 28 && std::fabs(local.x) <= sw / 2 && std::fabs(local.y) <= sh / 2;
                }
                for (int hy = -1; hy <= 1 && drag.mode == DragMode::None; hy++)
                    for (int hx = -1; hx <= 1; hx++)
                    {
                        Rect handle;
                        if (!grabbable || insideSmall || (!hx && !hy)) continue;
                        const EntityBox b = boxOf(doc->entityAt(selected));
                        if ((!hx && sw < 24) || (!hy && sh < 24)) continue;
                        const Vec2 o = rotate(hx * (sw / 2 + 3), hy * (sh / 2 + 3), angle);
                        handle = { center.x + o.x - kHandle - 2, center.y + o.y - kHandle - 2, kHandle * 2 + 4, kHandle * 2 + 4 };
                        if (handle.contains(in.mouseX, in.mouseY))
                        {
                            drag.mode = DragMode::Resize;
                            drag.handleX = hx;
                            drag.handleY = hy;
                            drag.box = b;
                            if (isUi(doc->entityAt(selected))) drag.box.rotation = 0;
                            break;
                        }
                    }
                // 2. kadr kamery
                const Vec2 camera = sceneCamera(*doc);
                const Vec2 tl = toScreen(r, camera.x - doc->viewWidth() / 2.0f, camera.y - doc->viewHeight() / 2.0f);
                if (drag.mode == DragMode::None && Rect{ tl.x - 1, tl.y - 19, 68, 18 }.contains(in.mouseX, in.mouseY))
                {
                    drag.mode = DragMode::Camera;
                    drag.start = camera;
                }
                // 3. obiekt albo puste miejsce
                if (drag.mode == DragMode::None)
                {
                    int hit = uiUnder(r, boxes, in.mouseX, in.mouseY);
                    if (hit < 0) hit = entityUnder(mouse.x, mouse.y);
                    const bool additive = in.isDown(Key::Shift) || in.isDown(Key::Ctrl) || multiMode;
                    boxBase.clear();
                    if (additive && hit >= 0) toggleSelected(hit);
                    else if (hit >= 0 && isSelected(hit) && selection().size() > 1)
                    {
                        selected = hit; // przeciąganie jednego z zaznaczonych przesuwa wszystkie
                        hierarchyReveal = hit;
                    }
                    else if (!additive || hit >= 0)
                    {
                        selected = -1;
                        select(hit);
                    }
                    if (hit >= 0 && isSelected(hit))
                    {
                        drag.mode = DragMode::Move;
                        drag.box = boxOf(doc->entityAt(hit));
                        dragGroup.clear();
                        for (int i : selection()) dragGroup.push_back({ i, boxOf(doc->entityAt(i)) });
                    }
                    else if (hit >= 0) drag.mode = DragMode::None;
                    else if (additive)
                    {
                        drag.mode = DragMode::Box;
                        boxBase = selection();
                        boxStart = boxEnd = mouse;
                    }
                    else drag.mode = DragMode::Pan;
                }
            }
        }
    }

    if (drag.mode != DragMode::None)
    {
        const float dxs = in.mouseX - drag.startX, dys = in.mouseY - drag.startY;
        if (std::fabs(dxs) > 2 || std::fabs(dys) > 2) drag.moved = true;
        const float dx = dxs / v.zoom, dy = dys / v.zoom;
        const bool snapping = snap && !in.isDown(Key::Alt);
        const bool screenSpace = selected >= 0 && isUi(doc->entityAt(selected)) && drag.mode != DragMode::Camera &&
            drag.mode != DragMode::Pan;
        const float g = screenSpace ? std::min(gridSize(), 4.0f) : gridSize();
        auto snapped = [&](float value) { return snapping ? std::round(value / g) * g : std::round(value); };
        if (drag.moved && in.mouseDown[drag.button])
        {
            if (drag.mode == DragMode::Pan) v.center = { drag.start.x - dx, drag.start.y - dy };
            else if (drag.mode == DragMode::Camera)
            {
                const float hw = doc->viewWidth() / 2.0f, hh = doc->viewHeight() / 2.0f;
                const double x = snapped(drag.start.x + dx - hw) + hw, y = snapped(drag.start.y + dy - hh) + hh;
                doc->scene().data.set("camera", Json(Json::Array{ Json(x), Json(y) }));
                doc->scene().touch();
            }
            else if (drag.mode == DragMode::Box)
            {
                boxEnd = mouse;
            }
            else if (drag.mode == DragMode::Move && !dragGroup.empty())
            {
                // Wszystkie zaznaczone ruszają się o tyle samo co główny obiekt (przyciągany do siatki)
                const EntityBox& b = drag.box;
                const bool ui = isUi(doc->entityAt(selected));
                const double nx = ui ? snapped(b.x + dx) : snapped(b.x - b.w / 2 + dx) + b.w / 2;
                const double ny = ui ? snapped(b.y + dy) : snapped(b.y - b.h / 2 + dy) + b.h / 2;
                const double mx = nx - b.x, my = ny - b.y;
                for (const auto& item : dragGroup)
                    if (Json* g = doc->entity(item.first))
                    {
                        g->set("x", double(item.second.x + mx));
                        g->set("y", double(item.second.y + my));
                    }
                doc->scene().touch();
            }
            else if (Json* e = doc->entity(selected))
            {
                const EntityBox& b = drag.box;
                if (drag.mode == DragMode::Move && screenSpace)
                {
                    e->set("x", double(snapped(b.x + dx)));
                    e->set("y", double(snapped(b.y + dy)));
                }
                else
                {
                    const bool turned = std::fabs(std::fmod(b.rotation, 360.0f)) > 0.01f;
                    const Vec2 d = rotate(dx, dy, -b.rotation);
                    const float minSize = snapping ? g : 1.0f;
                    auto edge = [&](float original, float delta) {
                        return turned ? std::round(original + delta) : snapped(original + delta);
                    };
                    // Układ lokalny obiektu; przy braku obrotu krawędzie w układzie świata
                    const float ox = turned ? 0 : b.x, oy = turned ? 0 : b.y;
                    float left = ox - b.w / 2, right = ox + b.w / 2, top = oy - b.h / 2, bottom = oy + b.h / 2;
                    if (drag.handleX < 0) left = std::min(edge(left, d.x), right - std::min(minSize, b.w));
                    if (drag.handleX > 0) right = std::max(edge(right, d.x), left + std::min(minSize, b.w));
                    if (drag.handleY < 0) top = std::min(edge(top, d.y), bottom - std::min(minSize, b.h));
                    if (drag.handleY > 0) bottom = std::max(edge(bottom, d.y), top + std::min(minSize, b.h));
                    Vec2 center{ (left + right) / 2, (top + bottom) / 2 };
                    if (turned)
                    {
                        const Vec2 o = rotate(center.x, center.y, b.rotation);
                        center = { std::round((b.x + o.x) * 2) / 2, std::round((b.y + o.y) * 2) / 2 };
                    }
                    e->set("x", double(center.x));
                    e->set("y", double(center.y));
                    e->set("w", double(right - left));
                    e->set("h", double(bottom - top));
                }
                doc->scene().touch();
            }
        }
        if (!in.mouseDown[drag.button])
        {
            if (drag.mode == DragMode::Box)
            {
                // Obiekty dotknięte ramką (świat, bez interfejsu) dołączają do wcześniejszego zaznaczenia
                const Rect box{ std::min(boxStart.x, boxEnd.x), std::min(boxStart.y, boxEnd.y), std::fabs(boxEnd.x - boxStart.x),
                    std::fabs(boxEnd.y - boxStart.y) };
                std::set<int> picked(boxBase.begin(), boxBase.end());
                for (int i = 0; i < doc->entityCount(); i++)
                {
                    if (isUi(doc->entityAt(i))) continue;
                    const EntityBox e = boxOf(doc->entityAt(i));
                    const Rect er{ e.x - e.w / 2, e.y - e.h / 2, e.w, e.h };
                    if (box.overlaps(er) || (box.w < 1 && box.h < 1 && er.contains(boxStart.x, boxStart.y))) picked.insert(i);
                }
                selectMany(std::vector<int>(picked.begin(), picked.end()));
            }
            drag = ViewDrag{};
            dragGroup.clear();
        }
    }

    drawScene(r);

    // Pasek informacji
    std::string info = std::to_string(int(std::lround(v.zoom * 100))) + "%";
    if (over) info += "   x " + std::to_string(int(std::floor(mouse.x))) + "  y " + std::to_string(int(std::floor(mouse.y)));
    if ((drag.mode == DragMode::Resize || drag.mode == DragMode::Move) && selected >= 0)
    {
        const EntityBox b = boxOf(doc->entityAt(selected));
        info += "   |  " + formatNumber(b.x) + ", " + formatNumber(b.y) + "   " + formatNumber(b.w) + " x " + formatNumber(b.h);
    }
    if (selection().size() > 1) info += "   |  zaznaczono " + std::to_string(selection().size());
    const Rect footer{ r.x + 6, r.y + r.h - 24, ui::textWidth(info, ui::SmallSize) + 14, 19 };
    c.fillRoundRect(footer, 4, { 0, 0, 0, 150 });
    ui::drawText(c, footer.x + 7, footer.y + 2, info, { 226, 238, 248, 255 }, ui::SmallSize);
    if (doc->entityCount() == 0)
    {
        const std::string hint = "Pusta scena - kliknij \"Dodaj\" po lewej";
        const float tw = ui::textWidth(hint);
        if (tw + 20 < r.w)
        {
            const Rect box{ std::floor(r.x + (r.w - tw) / 2) - 10, r.y + 12, tw + 20, 26 };
            c.fillRoundRect(box, 6, { 0, 0, 0, 170 });
            ui::drawText(c, box.x + 10, box.y + 5, hint, { 226, 238, 248, 255 });
        }
    }
    c.popClip();
}
