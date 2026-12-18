// Malowanie map kafelków: karta "Kafelki" (pędzel, wypełnienie, prostokąt, gumka), warstwy (mapy sceny),
// paleta z arkusza kafelków, flagi kolizji kafelka. Rysowanie map w widoku sceny też jest stąd.
#include "app.h"
#include "tilemap_edit.h"
#include <algorithm>
#include <climits>
#include <cmath>
#include <cstdlib>

using namespace wn;
using namespace wn::editor;

namespace
{
    Json* tilemapList(Document& doc)
    {
        Json* maps = doc.scene().data.find("tilemaps");
        return maps && maps->isArray() ? maps : nullptr;
    }

    // Mapa gotowa do odczytu: zapisana jako rows/legend dostaje kopię w postaci data/cols
    const Json& readable(const Json& map, Json& scratch)
    {
        if (map["data"].isArray() && map["cols"].asInt(0) >= 1) return map;
        scratch = map;
        std::string error;
        if (!tilemapNormalize(scratch, error)) scratch = Json::object();
        return scratch;
    }

    Color colorOf(const Json& map, int id)
    {
        Color c{ 128, 128, 128, 255 };
        const Json& v = map["colors"][std::to_string(id)];
        if (v.isString()) parseColor(v.asString(), c);
        return c;
    }

    void line(int c0, int r0, int c1, int r1, const std::function<void(int, int)>& put)
    {
        const int dx = std::abs(c1 - c0), dy = -std::abs(r1 - r0), sx = c0 < c1 ? 1 : -1, sy = r0 < r1 ? 1 : -1;
        int err = dx + dy;
        for (int guard = 0; guard < 20000; guard++)
        {
            put(c0, r0);
            if (c0 == c1 && r0 == r1) break;
            const int e2 = 2 * err;
            if (e2 >= dy) { err += dy; c0 += sx; }
            if (e2 <= dx) { err += dx; r0 += sy; }
        }
    }
}

std::vector<int> EditorApp::Impl::sortedMapOrder()
{
    std::vector<int> order;
    if (!doc) return order;
    Json* maps = tilemapList(*doc);
    if (!maps) return order;
    for (size_t i = 0; i < maps->size(); i++) order.push_back(int(i));
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return maps->at(size_t(a))["layer"].asInt(0) < maps->at(size_t(b))["layer"].asInt(0); });
    return order;
}

// Rysuje mapy o warstwie <= maxLayer, których jeszcze nie narysowano (kolejność jak w grze)
void EditorApp::Impl::drawMaps(Rect r, int maxLayer, std::vector<int>& order, size_t& next)
{
    Json* maps = tilemapList(*doc);
    if (!maps) return;
    Canvas& c = *canvas;
    const SceneView& v = view();
    while (next < order.size() && maps->at(size_t(order[next]))["layer"].asInt(0) <= maxLayer)
    {
        const Json& raw = maps->at(size_t(order[next++]));
        Json scratch;
        const Json& map = readable(raw, scratch);
        const TileInfo info = tilemapInfo(map);
        if (info.cols < 1 || info.rows < 1) continue;
        const bool shown = raw["visible"].asBool(true);
        const Image* sheet = map["image"].asString().empty() ? nullptr : image(map["image"].asString());
        const int sheetCols = sheet ? std::max(1, int(sheet->width / info.tileW)) : 1;
        const Vec2 tl = toWorld(r, r.x, r.y), br = toWorld(r, r.x + r.w, r.y + r.h);
        const int c0 = std::max(0, int(std::floor((tl.x - info.x) / info.tileW))), c1 = std::min(info.cols - 1, int(std::floor((br.x - info.x) / info.tileW)));
        const int r0 = std::max(0, int(std::floor((tl.y - info.y) / info.tileH))), r1 = std::min(info.rows - 1, int(std::floor((br.y - info.y) / info.tileH)));
        for (int row = r0; row <= r1; row++)
            for (int col = c0; col <= c1; col++)
            {
                const int id = map["data"].at(size_t(row) * size_t(info.cols) + size_t(col)).asInt(0);
                if (id <= 0) continue;
                const Vec2 a = toScreen(r, float(info.x + col * info.tileW), float(info.y + row * info.tileH));
                const Vec2 b = toScreen(r, float(info.x + (col + 1) * info.tileW), float(info.y + (row + 1) * info.tileH));
                const Rect dst{ std::floor(a.x), std::floor(a.y), std::max(1.0f, std::floor(b.x) - std::floor(a.x)), std::max(1.0f, std::floor(b.y) - std::floor(a.y)) };
                if (sheet)
                {
                    const int t = id - 1;
                    const Rect src{ float(t % sheetCols * info.tileW), float(t / sheetCols * info.tileH), float(info.tileW), float(info.tileH) };
                    if (src.x + src.w <= sheet->width && src.y + src.h <= sheet->height)
                    {
                        BlitOptions o;
                        if (!shown) o.tint.a = 70;
                        c.blit(*sheet, src, dst, o);
                    }
                    else c.fillRect(dst, { 255, 0, 255, 255 });
                }
                else
                {
                    Color k = colorOf(map, id);
                    if (!shown) k.a = 70;
                    double sl = 0, sr = 0;
                    if (tileSlopeShape(map, id, sl, sr))
                    {
                        // pochylnia bez obrazu: wielokąt pod linią powierzchni
                        const float yl = dst.y + dst.h * float(1 - sl), yr = dst.y + dst.h * float(1 - sr), yb = dst.y + dst.h;
                        c.fillTriangle({ dst.x, yl }, { dst.x + dst.w, yr }, { dst.x, yb }, k);
                        c.fillTriangle({ dst.x + dst.w, yr }, { dst.x + dst.w, yb }, { dst.x, yb }, k);
                    }
                    else c.fillRect(dst, k);
                }
            }
    }
    (void)v;
}

void EditorApp::Impl::drawTilesTab(Rect r)
{
    Canvas& c = *canvas;
    JsonDoc& scene = doc->scene();
    if (!scene.editable())
    {
        c.fillRect(r, ui.theme.background);
        ui::drawText(c, r.x + 16, r.y + 16, "Tej sceny nie można edytować.", ui.theme.error);
        return;
    }
    Json* maps = tilemapList(*doc);
    const int mapCount = maps ? int(maps->size()) : 0;
    tiles.map = std::clamp(tiles.map, 0, std::max(0, mapCount - 1));
    Json* current = mapCount > 0 ? &maps->mutableItems()[size_t(tiles.map)] : nullptr;
    std::string normalizeError;
    if (current && !(*current)["data"].isArray())
    {
        // Mapa zapisana jako rows/legend dostaje postać data/cols (to samo znaczenie), żeby dało się ją malować
        if (!tilemapNormalize(*current, normalizeError))
        {
            status("Mapa kafelków: " + normalizeError, LogKind::Error);
            current = nullptr;
        }
        else scene.touch();
    }

    // ---- układ: szeroki ekran = panel po prawej, wąski (telefon) = panel pod widokiem
    const bool sideways = r.w >= 700;
    const float barH = 34;
    const float panelW = sideways ? std::floor(std::clamp(r.w * 0.38f, 270.0f, 380.0f)) : r.w;
    const float panelH = sideways ? r.h - barH : std::floor(std::clamp(r.h * 0.46f, 200.0f, 340.0f));
    const Rect bar{ r.x, r.y, r.w, barH };
    const Rect panel = sideways ? Rect{ r.x + r.w - panelW, r.y + barH, panelW, panelH } : Rect{ r.x, r.y + r.h - panelH, r.w, panelH };
    const Rect viewRect = sideways ? Rect{ r.x, r.y + barH, r.w - panelW, r.h - barH } : Rect{ r.x, r.y + barH, r.w, r.h - barH - panelH };

    // ---- pasek narzędzi
    c.fillRect(bar, ui.theme.panelHeader);
    c.fillRect({ bar.x, bar.y + bar.h - 1, bar.w, 1 }, ui.theme.border);
    {
        const bool narrow = r.w < 520;
        static const char* names[6] = { "Pędzel", "Wypełnij", "Prostokąt", "Gumka", "Ręka", "Kolizje" };
        static const char* shortNames[6] = { "Pędzel", "Wiadro", "Prost.", "Gumka", "Ręka", "Kol." };
        static const char* tips[6] = { "Maluj wybranym kafelkiem (pociągnij palcem albo myszą)", "Wypełnij zamknięty obszar tego samego kafelka",
            "Przeciągnij prostokąt i wypełnij go kafelkiem", "Usuwaj kafelki", "Przesuwaj widok (dwa palce przybliżają)", "Pokaż, które kafelki blokują gracza" };
        const float gap = 3;
        const float w = std::floor((bar.w - 8 - gap * 5) / 6);
        for (int i = 0; i < 6; i++)
        {
            const Rect b{ bar.x + 4 + i * (w + gap), bar.y + 4, w, bar.h - 9 };
            const std::string id = "tiles.tool." + std::to_string(i);
            const bool active = i < 5 ? tiles.tool == i : tiles.showCollision;
            if (toggle(ui, id, b, narrow ? shortNames[i] : names[i], active))
            {
                if (i < 5) tiles.tool = i;
                else tiles.showCollision = !tiles.showCollision;
                tiles.stroke = false;
            }
            ui.tooltip(b, tips[i]);
        }
    }

    // ---- widok sceny z malowaniem
    c.pushClip(viewRect);
    viewportRect = viewRect;
    hooks::record("view", viewRect);
    SceneView& v = view();
    if (!v.initialized) fitView(viewRect);
    const InputState& in = ui.input();
    const bool over = ui.hovered(viewRect);
    navigate(viewRect);
    const Vec2 mouse = toWorld(viewRect, in.mouseX, in.mouseY);
    int cellCol = 0, cellRow = 0;
    if (current) tileCellAt(*current, mouse.x, mouse.y, cellCol, cellRow);
    const int paintId = tiles.tool == 3 ? 0 : tiles.tile;
    auto paint = [&](int col, int row) { if (current && tilePut(*current, col, row, paintId, tiles.tool != 3)) scene.touch(); };

    if (drag.mode == DragMode::None && over && !pinching)
    {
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
            if (button != 0 || in.isDown(Key::Space) || tiles.tool == 4 || !current) drag.mode = DragMode::Pan;
            else
            {
                drag.mode = DragMode::Move; // używane jako "trwa malowanie"
                tiles.stroke = true;
                tiles.startCol = tiles.lastCol = cellCol;
                tiles.startRow = tiles.lastRow = cellRow;
                if (tiles.tool == 0 || tiles.tool == 3) paint(cellCol, cellRow);
                else if (tiles.tool == 1 && tileFill(*current, cellCol, cellRow, tiles.tile) > 0) scene.touch();
            }
        }
    }
    if (pinching) { tiles.stroke = false; if (drag.mode == DragMode::Move) drag = ViewDrag{}; }
    if (drag.mode == DragMode::Pan && in.mouseDown[drag.button])
    {
        v.center = { drag.start.x - (in.mouseX - drag.startX) / v.zoom, drag.start.y - (in.mouseY - drag.startY) / v.zoom };
    }
    else if (drag.mode == DragMode::Move && tiles.stroke && current)
    {
        if (in.mouseDown[0])
        {
            if ((tiles.tool == 0 || tiles.tool == 3) && (cellCol != tiles.lastCol || cellRow != tiles.lastRow))
            {
                line(tiles.lastCol, tiles.lastRow, cellCol, cellRow, paint);
                tiles.lastCol = cellCol;
                tiles.lastRow = cellRow;
            }
        }
        else
        {
            if (tiles.tool == 2 && tileRect(*current, tiles.startCol, tiles.startRow, cellCol, cellRow, tiles.tile, true) > 0) scene.touch();
            tiles.stroke = false;
        }
    }
    if (drag.mode != DragMode::None && !in.mouseDown[drag.button])
    {
        tiles.stroke = false;
        drag = ViewDrag{};
    }

    drawScene(viewRect);
    if (current)
    {
        const TileInfo info = tilemapInfo(*current);
        auto cellRect = [&](int col, int row) {
            const Vec2 a = toScreen(viewRect, float(info.x + col * info.tileW), float(info.y + row * info.tileH));
            const Vec2 b = toScreen(viewRect, float(info.x + (col + 1) * info.tileW), float(info.y + (row + 1) * info.tileH));
            return Rect{ std::floor(a.x), std::floor(a.y), std::max(1.0f, std::floor(b.x) - std::floor(a.x)), std::max(1.0f, std::floor(b.y) - std::floor(a.y)) };
        };
        // obrys mapy
        const Rect whole{ cellRect(0, 0).x, cellRect(0, 0).y, cellRect(info.cols - 1, info.rows - 1).x + cellRect(info.cols - 1, info.rows - 1).w - cellRect(0, 0).x,
            cellRect(info.cols - 1, info.rows - 1).y + cellRect(info.cols - 1, info.rows - 1).h - cellRect(0, 0).y };
        c.strokeRect(whole, { 56, 189, 248, 200 }, 1);
        // siatka kafelków
        if (v.zoom * info.tileW >= 6)
            for (int col = 0; col <= info.cols; col++)
            {
                const float x = std::floor(toScreen(viewRect, float(info.x + col * info.tileW), 0).x);
                if (x >= viewRect.x && x <= viewRect.x + viewRect.w) c.fillRect({ x, whole.y, 1, whole.h }, { 255, 255, 255, 26 });
            }
        if (v.zoom * info.tileH >= 6)
            for (int row = 0; row <= info.rows; row++)
            {
                const float y = std::floor(toScreen(viewRect, 0, float(info.y + row * info.tileH)).y);
                if (y >= viewRect.y && y <= viewRect.y + viewRect.h) c.fillRect({ whole.x, y, whole.w, 1 }, { 255, 255, 255, 26 });
            }
        // kolizje
        if (tiles.showCollision)
        {
            const Vec2 tl = toWorld(viewRect, viewRect.x, viewRect.y), br = toWorld(viewRect, viewRect.x + viewRect.w, viewRect.y + viewRect.h);
            const int c0 = std::max(0, int(std::floor((tl.x - info.x) / info.tileW))), c1 = std::min(info.cols - 1, int(std::floor((br.x - info.x) / info.tileW)));
            const int r0 = std::max(0, int(std::floor((tl.y - info.y) / info.tileH))), r1 = std::min(info.rows - 1, int(std::floor((br.y - info.y) / info.tileH)));
            for (int row = r0; row <= r1; row++)
                for (int col = c0; col <= c1; col++)
                {
                    const int id = (*current)["data"].at(size_t(row) * size_t(info.cols) + size_t(col)).asInt(0);
                    if (id <= 0) continue;
                    const Rect q = cellRect(col, row);
                    double sl = 0, sr = 0;
                    if (tileSlopeShape(*current, id, sl, sr))
                    {
                        const float yl = q.y + q.h * float(1 - sl), yr = q.y + q.h * float(1 - sr), yb = q.y + q.h;
                        c.fillTriangle({ q.x, yl }, { q.x + q.w, yr }, { q.x, yb }, { 239, 68, 68, 70 });
                        c.fillTriangle({ q.x + q.w, yr }, { q.x + q.w, yb }, { q.x, yb }, { 239, 68, 68, 70 });
                        c.line(q.x, yl, q.x + q.w, yr, { 239, 68, 68, 230 }, 2);
                    }
                    else if (tileFlag(*current, "solid", id)) { c.fillRect(q, { 239, 68, 68, 70 }); c.strokeRect(q, { 239, 68, 68, 170 }); }
                    else if (tileFlag(*current, "oneWay", id)) c.fillRect({ q.x, q.y, q.w, std::max(2.0f, q.h / 4) }, { 251, 191, 36, 200 });
                }
        }
        // podgląd pędzla i prostokąta
        if (over && drag.mode != DragMode::Pan && tiles.tool != 4)
        {
            if (tiles.stroke && tiles.tool == 2)
            {
                const Rect a = cellRect(std::min(tiles.startCol, cellCol), std::min(tiles.startRow, cellRow));
                const Rect b = cellRect(std::max(tiles.startCol, cellCol), std::max(tiles.startRow, cellRow));
                const Rect q{ a.x, a.y, b.x + b.w - a.x, b.y + b.h - a.y };
                c.fillRect(q, { 56, 189, 248, 50 });
                c.strokeRect(q, { 56, 189, 248, 255 }, 2);
            }
            else c.strokeRect(cellRect(cellCol, cellRow), tiles.tool == 3 ? Color{ 239, 68, 68, 255 } : Color{ 255, 255, 255, 255 }, 2);
        }
        tiles.hoverCol = cellCol;
        tiles.hoverRow = cellRow;
    }
    std::string footerText = std::to_string(int(std::lround(v.zoom * 100))) + "%";
    if (current && over) footerText += "   kolumna " + std::to_string(cellCol) + "  wiersz " + std::to_string(cellRow);
    if (!current) footerText = "Brak warstwy kafelków - dodaj ją w panelu";
    const Rect footer{ viewRect.x + 6, viewRect.y + viewRect.h - 24, ui::textWidth(footerText, ui::SmallSize) + 14, 19 };
    c.fillRoundRect(footer, 4, { 0, 0, 0, 150 });
    ui::drawText(c, footer.x + 7, footer.y + 2, footerText, { 226, 238, 248, 255 }, ui::SmallSize);
    c.popClip();

    // ---- panel: warstwy, arkusz, paleta, kolizja
    ui.panel(panel, "Warstwy i kafelki");
    const Rect body{ panel.x + 1, panel.y + 25, panel.w - 2, panel.h - 26 };
    const float offset = ui.beginScroll("tiles.panel", body, tiles.panelScroll);
    const float x0 = panel.x + 10, w = panel.w - 28;
    float y = body.y + 8 - offset;
    const float startY = y;
    const std::string pre = "tiles." + std::to_string(generation) + "." + std::to_string(tiles.map) + ".";
    auto rec = [&](const std::string& name, Rect field) {
        if (field.y >= body.y && field.y + field.h <= body.y + body.h) hooks::record("tiles." + name, field);
        return field;
    };
    auto label = [&](const std::string& text) { ui.label(x0, y + 4, fitText(text, 110), ui.theme.textDim); };

    // Warstwy = mapy kafelków sceny
    std::vector<std::string> names;
    for (int i = 0; i < mapCount; i++)
        names.push_back(maps->at(size_t(i))["name"].asString("mapa") + "  (rysowana na warstwie " + std::to_string(maps->at(size_t(i))["layer"].asInt(0)) + ")");
    if (mapCount > 0)
    {
        int index = tiles.map;
        if (ui.dropdown(pre + "layer", rec("map", { x0, y, w, 26 }), index, names)) { tiles.map = index; tiles.stroke = false; generation++; }
        y += 32;
    }
    {
        const float half = std::floor((w - 4) / 2);
        if (iconButton(ui, "tiles.add", rec("add", { x0, y, half, 28 }), Icon::Plus, "Nowa warstwa", "Dodaj nową mapę kafelków do sceny"))
        {
            Json* list = tilemapList(*doc);
            if (!list)
            {
                scene.data.set("tilemaps", Json::array());
                list = tilemapList(*doc);
            }
            double tw = 16, th = 16;
            std::string sheet;
            int layer = 0;
            if (current)
            {
                tw = (*current)["tileWidth"].asNumber(16);
                th = (*current)["tileHeight"].asNumber(16);
                sheet = (*current)["image"].asString();
            }
            for (const Json& m : list->items()) layer = std::max(layer, m["layer"].asInt(0) + 1);
            std::string name = "teren";
            for (int n = 2;; n++)
            {
                bool used = false;
                for (const Json& m : list->items()) used |= m["name"].asString() == name;
                if (!used) break;
                name = "teren " + std::to_string(n);
            }
            const int cols = std::clamp(int(std::ceil(doc->viewWidth() / tw)) * 2, 8, 512), rows = std::clamp(int(std::ceil(doc->viewHeight() / th)) * 2, 8, 512);
            list->push(newTilemap(name, 0, 0, tw, th, cols, rows, mapCount == 0 ? -1 : layer, sheet));
            tiles.map = int(list->size()) - 1;
            tiles.tile = 1;
            scene.touch();
            generation++;
            status("Dodano warstwę kafelków: " + name, LogKind::Success);
        }
        if (iconButton(ui, "tiles.del", rec("del", { x0 + half + 4, y, half, 28 }), Icon::Trash, "Usuń warstwę", "Usuń zaznaczoną mapę kafelków (Ctrl+Z cofa)", current != nullptr))
        {
            maps->mutableItems().erase(maps->mutableItems().begin() + tiles.map);
            if (maps->size() == 0) scene.data.erase("tilemaps");
            tiles.map = std::max(0, tiles.map - 1);
            scene.touch();
            generation++;
            current = nullptr;
        }
        y += 36;
    }
    if (!current)
    {
        for (auto& line : wrapText("Ta scena nie ma jeszcze map kafelków. Kliknij \"Nowa warstwa\", wybierz arkusz kafelków (PNG z assets/) i maluj na scenie.", w))
        {
            ui::drawText(c, x0, y, line, ui.theme.textDim, ui::SmallSize);
            y += 17;
        }
        tiles.panelScroll = y - startY + 20;
        ui.endScroll();
        return;
    }
    Json& map = *current;
    {
        // Arkusz kafelków
        std::vector<std::string> sheets{ "(same kolory)" };
        int sheetIndex = 0;
        const std::string current_sheet = map["image"].asString();
        for (const std::string& p : doc->imagePaths())
        {
            sheets.push_back(p);
            if (p == current_sheet) sheetIndex = int(sheets.size()) - 1;
        }
        if (!current_sheet.empty() && sheetIndex == 0)
        {
            sheets.push_back(current_sheet);
            sheetIndex = int(sheets.size()) - 1;
        }
        label("Arkusz");
        if (ui.dropdown(pre + "sheet", rec("sheet", { x0 + 112, y, w - 112, 24 }), sheetIndex, sheets))
        {
            if (sheetIndex == 0) map.erase("image");
            else map.set("image", sheets[size_t(sheetIndex)]);
            scene.touch();
        }
        y += 30;
    }

    // Paleta
    ui::drawText(c, x0, y, "Kafelki - stuknij, by wybrać", ui.theme.accent);
    y += 22;
    const Image* sheet = map["image"].asString().empty() ? nullptr : image(map["image"].asString());
    const TileInfo info = tilemapInfo(map);
    int paletteCount = 0, sheetCols = 1;
    if (sheet)
    {
        sheetCols = std::max(1, int(sheet->width / info.tileW));
        paletteCount = sheetCols * std::max(1, int(sheet->height / info.tileH));
    }
    else
    {
        paletteCount = std::max({ 8, tileMaxId(map), tiles.tile });
        for (const auto& m : map["colors"].members()) paletteCount = std::max(paletteCount, std::atoi(m.first.c_str()));
    }
    paletteCount = std::min(paletteCount, 1024);
    {
        const float cell = 36, gapCell = 3;
        const int perRow = std::max(1, int((w + gapCell) / (cell + gapCell)));
        for (int id = 1; id <= paletteCount; id++)
        {
            const int k = id - 1;
            const Rect q{ x0 + (k % perRow) * (cell + gapCell), y + (k / perRow) * (cell + gapCell), cell, cell };
            const bool inView = q.y + q.h >= body.y && q.y <= body.y + body.h;
            if (inView)
            {
                c.fillRect(q, { 20, 20, 22, 255 });
                if (sheet)
                {
                    const int t = id - 1;
                    const Rect src{ float(t % sheetCols * info.tileW), float(t / sheetCols * info.tileH), float(info.tileW), float(info.tileH) };
                    const float s = std::min((cell - 4) / float(info.tileW), (cell - 4) / float(info.tileH));
                    const Rect dst{ q.x + 2, q.y + 2, float(info.tileW) * s, float(info.tileH) * s };
                    if (src.x + src.w <= sheet->width && src.y + src.h <= sheet->height) c.blit(*sheet, src, dst);
                }
                else
                {
                    c.fillRect({ q.x + 2, q.y + 2, q.w - 4, q.h - 4 }, colorOf(map, id));
                    ui::drawText(c, q.x + 4, q.y + 2, std::to_string(id), { 255, 255, 255, 200 }, ui::SmallSize);
                }
                if (tileFlag(map, "solid", id) || !tileSlopeName(map, id).empty()) c.fillRect({ q.x + q.w - 8, q.y + 2, 6, 6 }, { 239, 68, 68, 255 });
                else if (tileFlag(map, "oneWay", id)) c.fillRect({ q.x + q.w - 8, q.y + 2, 6, 3 }, { 251, 191, 36, 255 });
                if (tiles.tile == id) c.strokeRect(q, ui.theme.accent, 2);
                hooks::record("tiles.pal." + std::to_string(id), q);
                if (ui.hovered(q) && ui.input().mousePressed[0] && ui.hovered(body)) { tiles.tile = id; if (tiles.tool == 3) tiles.tool = 0; }
            }
        }
        y += ((paletteCount - 1) / perRow + 1) * (cell + gapCell) + 6;
    }
    if (!sheet && iconButton(ui, "tiles.newcolor", rec("newcolor", { x0, y, w, 26 }), Icon::Plus, "Nowy kolor", "Dodaj kolejny kafelek z własnym kolorem", paletteCount < 1024))
    {
        Json colors = map["colors"].isObject() ? map["colors"] : Json::object();
        const int id = paletteCount + 1;
        static const char* palette[] = { "#f87171", "#fbbf24", "#a78bfa", "#34d399", "#f472b6", "#60a5fa" };
        colors.set(std::to_string(id), palette[id % 6]);
        map.set("colors", colors);
        tiles.tile = id;
        scene.touch();
    }
    if (!sheet) y += 32;

    // Własności wybranego kafelka
    ui::drawText(c, x0, y, "Kafelek " + std::to_string(tiles.tile), ui.theme.accent);
    y += 24;
    {
        bool solid = tileFlag(map, "solid", tiles.tile);
        if (ui.checkbox(pre + "solid", rec("solid", { x0, y, w, 24 }), "Pełny: blokuje gracza i obiekty", solid))
        {
            tileSetFlag(map, "solid", tiles.tile, solid);
            if (solid) tileSetFlag(map, "oneWay", tiles.tile, false);
            scene.touch();
        }
        y += 28;
        bool oneWay = tileFlag(map, "oneWay", tiles.tile);
        if (ui.checkbox(pre + "oneway", rec("oneway", { x0, y, w, 24 }), "Platforma jednokierunkowa", oneWay))
        {
            tileSetFlag(map, "oneWay", tiles.tile, oneWay);
            if (oneWay) tileSetFlag(map, "solid", tiles.tile, false);
            scene.touch();
        }
        ui.tooltip({ x0, y, w, 24 }, "Da się wskoczyć od dołu, od góry staje się podłogą");
        y += 28;
        {
            std::vector<std::string> shapes{ "Zwykły kafelek" };
            for (const std::string& l : slopeLabels()) shapes.push_back("Pochylnia: " + l);
            int shape = 0;
            const std::string current = tileSlopeName(map, tiles.tile);
            for (size_t i = 0; i < slopeNames().size(); i++)
                if (slopeNames()[i] == current) shape = int(i) + 1;
            label("Kształt");
            if (ui.dropdown(pre + "slope", rec("slope", { x0 + 112, y, w - 112, 24 }), shape, shapes))
            {
                tileSetSlope(map, tiles.tile, shape == 0 ? std::string() : slopeNames()[size_t(shape - 1)]);
                if (shape > 0)
                {
                    tileSetFlag(map, "solid", tiles.tile, false);
                    tileSetFlag(map, "oneWay", tiles.tile, false);
                }
                scene.touch();
            }
            ui.tooltip({ x0, y, w, 24 }, "Pochylnia: gracz i ciała z fizyką wchodzą po niej płynnie. Łagodna rampa to dwa kafelki obok siebie (dolna i górna połowa)");
            y += 30;
        }
        if (!sheet)
        {
            std::string color = map["colors"][std::to_string(tiles.tile)].asString("#808080");
            label("Kolor");
            if (ui.colorField(pre + "color", rec("color", { x0 + 112, y, w - 112, 24 }), color))
            {
                Json colors = map["colors"].isObject() ? map["colors"] : Json::object();
                colors.set(std::to_string(tiles.tile), color);
                map.set("colors", colors);
                scene.touch();
            }
            y += 30;
        }
    }

    // Ustawienia warstwy (rzadziej potrzebne, dlatego na dole)
    ui::drawText(c, x0, y, "Ustawienia warstwy", ui.theme.accent);
    y += 24;
    {
        label("Nazwa");
        std::string name = map["name"].asString("mapa");
        if (ui.textField(pre + "name", rec("name", { x0 + 112, y, w - 112, 24 }), name) && !trim(name).empty())
        {
            map.set("name", trim(name));
            scene.touch();
        }
        y += 30;
        label("Warstwa rysowania");
        double layer = map["layer"].asInt(0);
        if (ui.numberField(pre + "layerno", rec("layerno", { x0 + 112, y, w - 112, 24 }), layer, 1))
        {
            map.set("layer", int(std::clamp(layer, -100.0, 100.0)));
            scene.touch();
        }
        ui.tooltip({ x0, y, w, 24 }, "Mapa z mniejszym numerem jest rysowana pod obiektami o większej warstwie");
        y += 30;
        bool visible = map["visible"].asBool(true);
        if (ui.checkbox(pre + "visible", rec("visible", { x0, y, w, 24 }), "Widoczna w grze", visible))
        {
            map.set("visible", visible);
            scene.touch();
        }
        y += 30;
        double tw = map["tileWidth"].asNumber(16), th = map["tileHeight"].asNumber(16);
        label("Kafelek w px");
        const float half = std::floor((w - 112 - 4) / 2);
        bool changed = ui.numberField(pre + "tw", rec("tw", { x0 + 112, y, half, 24 }), tw, 1);
        changed |= ui.numberField(pre + "th", rec("th", { x0 + 112 + half + 4, y, half, 24 }), th, 1);
        if (changed)
        {
            map.set("tileWidth", std::clamp(std::round(tw), 1.0, 1024.0));
            map.set("tileHeight", std::clamp(std::round(th), 1.0, 1024.0));
            scene.touch();
        }
        y += 30;
        const TileInfo info = tilemapInfo(map);
        double cols = info.cols, rows = info.rows;
        label("Rozmiar mapy");
        bool resized = ui.numberField(pre + "cols", rec("cols", { x0 + 112, y, half, 24 }), cols, 1);
        resized |= ui.numberField(pre + "rows", rec("rows", { x0 + 112 + half + 4, y, half, 24 }), rows, 1);
        if (resized && tilemapResize(map, int(cols), int(rows))) scene.touch();
        ui.tooltip({ x0, y, w, 24 }, "Kolumny i wiersze. Mapa rośnie sama, gdy malujesz poza jej brzegiem");
        y += 36;
    }
    for (auto& line : wrapText("Malowanie poza brzegiem mapy powiększa ją. Pełne kafelki blokują gracza i ciała z fizyką (czerwona kropka), jednokierunkowe są platformami (żółty pasek).", w))
    {
        ui::drawText(c, x0, y, line, ui.theme.textDim, ui::SmallSize);
        y += 17;
    }
    tiles.panelScroll = y - startY + 24;
    ui.endScroll();
}
