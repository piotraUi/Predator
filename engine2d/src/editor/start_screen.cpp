// Ekran startowy: nowy projekt z szablonu, otwieranie, ostatnie projekty.
#include "app.h"
#include "brand.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    struct TemplateText
    {
        const char* id;
        const char* name;
        const char* hint;
    };
    const TemplateText kTemplates[] = {
        { "empty", "Pusty", "czysta scena" },
        { "platformer", "Platformówka", "skoki i monety" },
        { "topdown", "Widok z góry", "w cztery strony" },
        { "shooter", "Strzelanka", "pokonaj wrogów" },
        { "menu", "Gra z menu", "menu i ustawienia" },
        { "coop", "Wieloosobowa", "monety z serwerem" },
        { "mine", "Kopalnia", "kop teren, rudy" },
    };

    // Miniaturka szablonu 44x32
    void drawTemplateArt(Canvas& c, const std::string& id, float x, float y)
    {
        c.fillRoundRect({ x, y, 44, 32 }, 4, { 12, 24, 40, 255 });
        if (id == "platformer")
        {
            c.fillRect({ x + 4, y + 25, 36, 4 }, { 74, 222, 128, 255 });
            c.fillRect({ x + 24, y + 15, 14, 3 }, { 74, 222, 128, 255 });
            c.fillRect({ x + 9, y + 16, 6, 9 }, { 56, 189, 248, 255 });
            c.fillCircle(x + 31, y + 9, 3, { 250, 204, 21, 255 });
        }
        else if (id == "topdown")
        {
            for (int i = 0; i < 4; i++)
            {
                c.fillRect({ x + 4 + i * 10.0f, y + 3, 7, 4 }, { 100, 116, 139, 255 });
                c.fillRect({ x + 4 + i * 10.0f, y + 25, 7, 4 }, { 100, 116, 139, 255 });
            }
            c.fillRect({ x + 18, y + 12, 8, 8 }, { 56, 189, 248, 255 });
            c.fillCircle(x + 9, y + 16, 3, { 250, 204, 21, 255 });
            c.fillCircle(x + 35, y + 14, 3, { 248, 113, 113, 255 });
        }
        else if (id == "shooter")
        {
            c.fillTriangle({ x + 16, y + 27 }, { x + 22, y + 17 }, { x + 28, y + 27 }, { 56, 189, 248, 255 });
            c.fillRect({ x + 21, y + 10, 2, 5 }, { 250, 204, 21, 255 });
            c.fillRect({ x + 9, y + 5, 7, 6 }, { 248, 113, 113, 255 });
            c.fillRect({ x + 29, y + 7, 7, 6 }, { 244, 114, 182, 255 });
        }
        else if (id == "mine")
        {
            c.fillRect({ x + 4, y + 14, 36, 14 }, { 139, 90, 43, 255 });
            c.fillRect({ x + 4, y + 21, 36, 7 }, { 85, 96, 112, 255 });
            c.fillCircle(x + 26, y + 24, 2.5f, { 250, 204, 21, 255 });
            c.fillRect({ x + 12, y + 6, 6, 8 }, { 74, 222, 128, 255 });
        }
        else if (id == "coop")
        {
            c.fillCircle(x + 14, y + 20, 5, { 74, 222, 128, 255 });
            c.fillCircle(x + 30, y + 12, 5, { 56, 189, 248, 255 });
            c.fillCircle(x + 22, y + 24, 3, { 250, 204, 21, 255 });
            c.fillCircle(x + 34, y + 25, 3, { 250, 204, 21, 255 });
        }
        else if (id == "menu")
        {
            c.fillRoundRect({ x + 10, y + 5, 24, 5 }, 2, { 250, 204, 21, 255 });
            c.fillRoundRect({ x + 12, y + 14, 20, 6 }, 3, { 56, 189, 248, 255 });
            c.fillRoundRect({ x + 12, y + 23, 20, 5 }, 2.5f, { 100, 116, 139, 255 });
        }
        else
        {
            c.strokeRect({ x + 12, y + 7, 20, 18 }, { 71, 95, 122, 255 });
            c.fillRect({ x + 21, y + 11, 2, 10 }, { 125, 211, 252, 255 });
            c.fillRect({ x + 17, y + 15, 10, 2 }, { 125, 211, 252, 255 });
        }
    }
}

void EditorApp::Impl::drawStart()
{
    refreshLists();
    Canvas& c = *canvas;
    drawBackdrop(c, float(time));
    const float w = float(width), h = float(height);
    if (host && !hostNew)
    {
        // Osadzone w Predatorze: projekt przychodzi od strony, nie ma listy do wyboru
        const std::string text = "Wczytywanie projektu...";
        ui::drawText(c, std::floor((w - ui::textWidth(text, 18.0f)) / 2), std::floor(h / 2 - 10), text, ui.theme.textDim, 18.0f);
        return;
    }
    const bool narrow = w < 700 || host;
    const bool compact = h < 660 || narrow;
    const float wordH = narrow ? 36.0f : compact ? 52.0f : 72.0f;
    const float headerTop = compact ? 10.0f : std::floor(std::max(18.0f, (h - 620) / 2 + 18));
    const float wordW = measureBrandWordmark(wordH, w - 24);
    drawBrandWordmark(c, std::floor((w - wordW) / 2), headerTop, wordH, w - 24);
    {
        const std::string sub = narrow ? "Silnik 2D" : "Silnik 2D  -  twórz gry szybko i przyjemnie";
        const float px = narrow ? 13.0f : 15.0f;
        ui::drawText(c, std::floor((w - ui::textWidth(sub, px)) / 2), headerTop + wordH + 4, sub, ui.theme.textDim, px);
    }
    const float logo = wordH - 6; // wysokość nagłówka (do wyliczenia położenia kart)

    float top = headerTop + logo + 24 + (compact ? 4.0f : 14.0f);
    const float total = std::floor(std::min(1000.0f, w - (narrow ? 16.0f : 32.0f)));
    const float x0 = std::floor((w - total) / 2);
    Rect left, right;
    float cardH;
    if (narrow)
    {
        // telefon: jedna karta naraz, przełączana kartami u góry
        const float tabW = std::floor((total - 8) / 2);
        if (host) startPane = 0;
        else
        {
            if (toggle(ui, "start.pane.new", { x0, top, tabW, 32 }, "Nowy projekt", startPane == 0)) startPane = 0;
            if (toggle(ui, "start.pane.open", { x0 + tabW + 8, top, tabW, 32 }, "Otwórz projekt", startPane == 1)) startPane = 1;
            top += 40;
        }
        cardH = std::floor(h - top - 8);
        left = right = { x0, top, total, cardH };
        ui.panel(left, startPane == 0 ? "Nowy projekt" : "Otwórz projekt");
    }
    else
    {
        cardH = std::floor(std::min(452.0f, h - top - (compact ? 8.0f : 24.0f)));
        const float leftW = std::floor((total - 16) * 0.54f);
        const float rightW = total - 16 - leftW;
        left = { x0, top, leftW, cardH };
        right = { x0 + leftW + 16, top, rightW, cardH };
        ui.panel(left, "Nowy projekt");
        ui.panel(right, "Otwórz projekt");
    }

    // ---------------- nowy projekt
    if (!narrow || startPane == 0)
    {
        const float x = left.x + 16, iw = left.w - 32;
        const bool tight = cardH < 420;
        float y = left.y + (tight ? 28.0f : 34.0f);
        const float labelGap = 18, field = 28, space = tight ? 6.0f : 12.0f;
        ui.label(x, y, "Nazwa gry", ui.theme.textDim);
        y += labelGap;
        hooks::record("start.name", { x, y, iw, field });
        ui.textField("start.name", { x, y, iw, field }, newName);
        y += field + space;
        ui.label(x, y, "Szablon", ui.theme.textDim);
        y += labelGap;
        const float cw = std::floor((iw - 8) / 2), ch = tight ? 40.0f : cardH < 450 ? 48.0f : 56.0f;
        const int count = int(templates.size());
        for (int i = 0; i < count && i < 8; i++)
        {
            const std::string& id = templates[size_t(i)];
            const char* label = id.c_str();
            const char* hint = "";
            for (const TemplateText& t : kTemplates)
                if (id == t.id)
                {
                    label = t.name;
                    hint = t.hint;
                }
            const Rect r{ x + (i % 2) * (cw + 8), y + (i / 2) * (ch + 8), cw, ch };
            if (toggle(ui, "start.template." + id, r, "", templateIndex == i)) templateIndex = i;
            const float artY = r.y + std::floor((ch - 32) / 2);
            drawTemplateArt(c, id, r.x + 8, artY);
            ui::drawText(c, r.x + 60, artY, fitText(label, cw - 66), ui.theme.text);
            ui::drawText(c, r.x + 60, artY + 17, fitText(hint, cw - 66, ui::SmallSize),
                templateIndex == i ? Color{ 255, 255, 255, 255 } : ui.theme.textDim, ui::SmallSize);
        }
        y += ((std::min(count, 8) + 1) / 2) * (ch + 8) - 8 + space;
        if (!host)
        {
            ui.label(x, y, "Folder z projektami", ui.theme.textDim);
            y += labelGap;
            hooks::record("start.location", { x, y, iw, field });
            ui.textField("start.location", { x, y, iw, field }, newLocation);
            y += field + 4;
        }
        const std::string folder = sanitizeFileName(newName);
        if (!host && !folder.empty() && y + 16 < left.y + left.h - 46)
            ui::drawText(c, x, y, "Powstanie: " + fitPath(joinPath(normalizePath(newLocation), folder),
                iw - ui::textWidth("Powstanie: ", ui::SmallSize), ui::SmallSize), ui.theme.textDim, ui::SmallSize);
        const float by = left.y + left.h - 48;
        const Color widget = ui.theme.widget, hover = ui.theme.widgetHover;
        ui.theme.widget = { 184, 54, 60, 255 };   // czerwień Predatora: główna akcja
        ui.theme.widgetHover = { 204, 69, 75, 255 };
        if (iconButton(ui, "start.create", { x, by, iw, 36 }, Icon::Plus, "Utwórz projekt", ""))
            later.push_back({ 2, [this] { createNewProject(); } });
        ui.theme.widget = widget;
        ui.theme.widgetHover = hover;
    }

    // ---------------- otwieranie
    if (!narrow || startPane == 1)
    {
        const float x = right.x + 16, iw = right.w - 32;
        float y = right.y + 34;
#if defined(__EMSCRIPTEN__)
        // W przeglądarce nie ma folderów użytkownika: projekt wczytuje się z pobranej wcześniej paczki
        ui.label(x, y, "Projekt pobrany wcześniej na dysk", ui.theme.textDim);
        y += 18;
        if (iconButton(ui, "start.loadpack", { x, y, iw, 28 }, Icon::Upload, "Wczytaj paczkę (.wnpack)", ""))
            later.push_back({ 1, [this] { loadPackDialog(); } });
#else
        ui.label(x, y, "Ścieżka do folderu projektu", ui.theme.textDim);
        y += 18;
        hooks::record("start.path", { x, y, iw - 92, 28 });
        const bool entered = ui.textField("start.path", { x, y, iw - 92, 28 }, openPath) && input->wasPressed(Key::Enter);
        if (iconButton(ui, "start.open", { x + iw - 84, y, 84, 28 }, Icon::Folder, "Otwórz", "") || entered)
            later.push_back({ 2, [this] {
                std::string p = trim(openPath);
                if (p.size() >= 2 && p.front() == '"' && p.back() == '"') p = p.substr(1, p.size() - 2);
                if (endsWith(p, "project.json")) p = parentPath(normalizePath(p));
                if (p.empty()) startError = "Wpisz ścieżkę do folderu projektu.";
                else openProject(p);
            } });
#endif
        y += 40;
        ui.label(x, y, found.empty() ? "Projekty" : "Ostatnie projekty", ui.theme.textDim);
        y += 20;
        const Rect list{ x - 4, y, iw + 8, std::max(20.0f, right.y + right.h - y - 10) };
        c.fillRoundRect(list, 5, { 14, 24, 38, 255 });
        if (found.empty())
        {
            const std::vector<std::string> lines = wrapText(
                "Nie masz jeszcze projektów. Utwórz pierwszy po lewej stronie - platformówka jest gotowa do grania.",
                list.w - 24);
            float ly = list.y + 12;
            for (auto& line : lines)
            {
                ui.label(list.x + 12, ly, line, ui.theme.textDim);
                ly += 18;
            }
        }
        else
        {
            const float item = 42;
            const float offset = ui.beginScroll("start.list", list, found.size() * item + 8);
            std::string chosen;
            for (size_t i = 0; i < found.size(); i++)
            {
                const Rect r{ list.x + 4, list.y + 4 + i * item - offset, list.w - 16, item - 4 };
                if (r.y + r.h < list.y || r.y > list.y + list.h) continue;
                const std::string& dir = found[i];
                hooks::record("start.project." + std::to_string(i), r);
                if (ui.listItem("start.project." + dir, r, "", false)) chosen = dir;
                drawIcon(c, Icon::Folder, r.x + 16, r.y + r.h / 2, ui.theme.accent);
                ui::drawText(c, r.x + 32, r.y + 3, fitText(fileName(dir), r.w - 38), ui.theme.text);
                ui::drawText(c, r.x + 32, r.y + 20, fitPath(dir, r.w - 38, ui::SmallSize), ui.theme.textDim, ui::SmallSize);
            }
            ui.endScroll();
            if (!chosen.empty()) later.push_back({ 1, [this, chosen] { openProject(chosen); } });
        }
    }

    if (!startError.empty())
    {
        const std::vector<std::string> lines = wrapText(startError, total - 40);
        const float boxH = lines.size() * 18.0f + 14;
        const float by = std::min(h - boxH - 4, top + cardH + 6);
        const Rect box{ x0, by, total, boxH };
        hooks::record("start.error", box);
        c.fillRoundRect(box, 6, { 74, 28, 38, 245 });
        c.strokeRect(box, ui.theme.error);
        for (size_t i = 0; i < lines.size(); i++)
            ui::drawText(c, box.x + 16, box.y + 8 + i * 18.0f, lines[i], { 255, 220, 220, 255 });
        if (ui.hovered(box) && ui.input().mousePressed[0]) startError.clear();
    }
}
