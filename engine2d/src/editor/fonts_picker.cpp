// Czcionki w edytorze: pamięć podręczna (także plików projektu), wybór z podglądem i import TTF.
#include "app.h"
#include "import.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    struct Category
    {
        const char* id; // "" = wszystkie, "projekt" = pliki projektu
        const char* label;
    };
    const Category kCategories[] = { { "", "Wszystkie" }, { "ui", "Interfejs" }, { "pixel", "Pikselowe" },
        { "tytulowa", "Tytułowe" }, { "pismo", "Pismo" }, { "mono", "Mono" }, { "zabawna", "Zabawne" }, { "projekt", "Z projektu" } };

    constexpr const char* kSample = "Zażółć gęślą jaźń 123";

    bool isTtf(const std::string& path)
    {
        return endsWith(path, ".ttf") || endsWith(path, ".TTF");
    }
}

FontPtr EditorApp::Impl::font(const std::string& id)
{
    if (id.empty()) return builtinFont("pixel");
    const bool file = startsWith(id, "assets/") || isTtf(id);
    if (!file) return builtinFont(id);
    if (!doc || !isSafeRelativePath(id)) return nullptr;
    CachedFont& cached = fonts[id];
    if (time - cached.checkedAt > 3.0)
    {
        cached.checkedAt = time;
        Bytes data;
        if (!readFile(joinPath(doc->directory(), id), data))
        {
            cached.font = nullptr;
            cached.size = 0;
        }
        else if (!cached.font || cached.size != data.size())
        {
            cached.size = data.size();
            std::string error;
            cached.font = Font::loadTtf(data, id, error);
            if (!cached.font) log(id + ": " + error, LogKind::Error);
        }
    }
    return cached.font;
}

std::string EditorApp::Impl::fontTitle(const std::string& id)
{
    for (const FontInfo& info : builtinFonts())
        if (info.id == id) return info.title;
    if (startsWith(id, "assets/")) return fileName(id);
    return id + " (nieznana)";
}

bool EditorApp::Impl::fontButton(ui::Context& c, const std::string& id, Rect r, const std::string& current,
    const std::string& emptyLabel)
{
    hooks::record(id, r);
    const bool clicked = c.button(id, r, "");
    Canvas& cv = c.canvas();
    const FontPtr f = current.empty() ? nullptr : font(current);
    const std::string label = current.empty() ? emptyLabel : fontTitle(current);
    const float room = r.w - 28;
    if (f)
    {
        const float px = current == "pixel" ? 16.0f : 15.0f;
        ui::drawText(cv, r.x + 8, r.y + (r.h - 16) / 2, ui::ellipsize(label, room, *f, px), c.theme.text, *f, px);
    }
    else ui::drawText(cv, r.x + 8, r.y + (r.h - 16) / 2, ui::ellipsize(label, room), current.empty() ? c.theme.textDim : c.theme.error);
    ui::drawText(cv, r.x + r.w - 17, r.y + (r.h - 16) / 2, "Aa", c.theme.accent, ui::SmallSize);
    c.tooltip(r, "Wybierz czcionkę");
    return clicked;
}

void EditorApp::Impl::openFontPicker(const std::string& current, const std::string& emptyLabel,
    std::function<void(const std::string&)> chosen)
{
    openModal(Modal::Fonts);
    fontCurrent = current;
    fontEmptyLabel = emptyLabel;
    fontChosen = std::move(chosen);
    fontCategory = 0;
}

void EditorApp::Impl::chooseFont(const std::string& id)
{
    const std::function<void(const std::string&)> apply = fontChosen;
    closeModal();
    fontChosen = nullptr;
    if (apply) apply(id);
}

// Czcionka z pliku użytkownika trafia do assets/ i od razu zostaje wybrana
void EditorApp::Impl::importFontData(const std::string& name, const std::string& data)
{
    if (!doc) return;
    std::string target, error;
    if (!prepareImport(name, data, target, error) || !startsWith(target, "assets/") || !isTtf(target))
    {
        dialogError = error.empty() ? "To nie jest plik czcionki TTF." : error;
        return;
    }
    const std::string full = joinPath(doc->directory(), target);
    Bytes old;
    if (readFile(full, old) && std::string(old.begin(), old.end()) != data)
    {
        dialogError = "W projekcie jest już inny plik " + target + ". Zmień nazwę importowanej czcionki.";
        return;
    }
    if (!writeFile(full, Bytes(data.begin(), data.end())))
    {
        dialogError = "Nie udało się zapisać " + target;
        return;
    }
    doc->rescan();
    fonts.erase(target);
    log("Zaimportowano czcionkę " + target, LogKind::Success);
    persistWeb();
    chooseFont(target);
}

void EditorApp::Impl::drawFontPicker(Rect box)
{
    Canvas& c = *canvas;
    ui::Context& o = overlay;
    const InputState& in = o.input();
    const float x = box.x + 16, iw = box.w - 32;
    float y = box.y + 46;

    // kategorie
    float cx = x;
    for (size_t i = 0; i < std::size(kCategories); i++)
    {
        const float w = ui::textWidth(kCategories[i].label) + 20;
        if (cx + w > x + iw)
        {
            cx = x;
            y += 32;
        }
        if (toggle(o, "fontcat." + std::to_string(i), { cx, y, w, 28 }, kCategories[i].label, fontCategory == int(i)))
            fontCategory = int(i);
        cx += w + 6;
    }
    y += 38;

    struct Item { std::string id, title; };
    std::vector<Item> items;
    const std::string wanted = kCategories[size_t(fontCategory)].id;
    if (!fontEmptyLabel.empty() && wanted.empty()) items.push_back({ "", fontEmptyLabel });
    for (const FontInfo& info : builtinFonts())
        if (wanted.empty() || info.category == wanted) items.push_back({ info.id, info.title });
    if (doc && (wanted.empty() || wanted == "projekt"))
        for (const std::string& file : doc->files())
            if (startsWith(file, "assets/") && isTtf(file)) items.push_back({ file, fileName(file) });

    const float bottomH = 44, previewH = box.h < 520 ? 56.0f : 78.0f;
    const Rect view_{ x - 4, y, iw + 8, box.y + box.h - bottomH - previewH - 12 - y };
    c.fillRoundRect(view_, 6, { 9, 15, 24, 255 });
    const int columns = box.w >= 720 ? 3 : 2;
    const float cw = std::floor((view_.w - 18) / columns), ch = 62;
    const float content = std::ceil(items.size() / float(columns)) * ch + 8;
    const float offset = o.beginScroll("fonts." + std::to_string(fontCategory) + "." + std::to_string(generation), view_, content);
    std::string hovered = fontCurrent;
    bool picked = false;
    std::string pickedId;
    for (size_t i = 0; i < items.size(); i++)
    {
        const Rect r{ view_.x + 6 + (i % columns) * cw, view_.y + 6 + (i / columns) * ch - offset, cw - 6, ch - 6 };
        if (r.y + r.h < view_.y || r.y > view_.y + view_.h) continue;
        const Item& item = items[i];
        const std::string hook = "font." + (item.id.empty() ? std::string("default") : item.id);
        if (r.y >= view_.y && r.y + r.h <= view_.y + view_.h) hooks::record(hook, r);
        const bool selectedFont = item.id == fontCurrent;
        if (o.toggleButton(hook, r, "", selectedFont))
        {
            picked = true;
            pickedId = item.id;
        }
        if (o.hovered(r)) hovered = item.id;
        const Color dim = selectedFont ? Color{ 205, 235, 252, 255 } : o.theme.textDim;
        ui::drawText(c, r.x + 10, r.y + 5, ui::ellipsize(item.title, r.w - 20, ui::SmallSize), dim, ui::SmallSize);
        const FontPtr f = item.id.empty() ? nullptr : font(item.id);
        if (f)
        {
            const float px = item.id == "pixel" ? 16.0f : 21.0f;
            c.pushClip({ r.x + 4, r.y + 2, r.w - 8, r.h - 4 });
            ui::drawText(c, r.x + 10, r.y + 29, ui::ellipsize(kSample, r.w - 18, *f, px), o.theme.text, *f, px);
            c.popClip();
        }
        else
            ui::drawText(c, r.x + 10, r.y + 29, item.id.empty() ? "bez własnej czcionki" : "nie można wczytać",
                item.id.empty() ? dim : o.theme.error);
    }
    if (items.empty()) ui::drawText(c, view_.x + 14, view_.y + 14, "Brak plików .ttf w assets/. Zaimportuj poniżej.", o.theme.textDim);
    o.endScroll();

    // duży podgląd czcionki pod kursorem
    const Rect preview{ x - 4, view_.y + view_.h + 6, iw + 8, previewH };
    c.fillRoundRect(preview, 6, { 30, 44, 66, 255 });
    const FontPtr f = hovered.empty() ? nullptr : font(hovered);
    c.pushClip(preview);
    if (f)
    {
        const float px = hovered == "pixel" ? 32.0f : previewH < 70 ? 24.0f : 30.0f;
        const std::string sample = "Zażółć gęślą jaźń! ABC abc 0123456789";
        ui::drawText(c, preview.x + 14, preview.y + previewH / 2 - 8 + (previewH < 70 ? 0 : 8),
            ui::ellipsize(sample, preview.w - 28, *f, px), o.theme.text, *f, px);
        if (previewH >= 70) ui::drawText(c, preview.x + 14, preview.y + 6, fontTitle(hovered), o.theme.accent, ui::SmallSize);
    }
    else ui::drawText(c, preview.x + 14, preview.y + previewH / 2 - 8, "Czcionka domyślna - wynika z ustawień gry lub motywu.", o.theme.textDim);
    c.popClip();

    // import i zamknięcie
    const float by = box.y + box.h - 42;
    const Rect close{ box.x + box.w - 16 - 96, by, 96, 30 };
    const float importW = 130;
#if defined(__EMSCRIPTEN__)
    if (button(o, "fonts.import", { x, by, importW + 20, 30 }, "Importuj TTF"))
    {
        const std::string directory = doc ? doc->directory() : std::string();
        const bool picking = pickFile(".ttf", "Importuj czcionkę TTF", kMaxImportBytes, [this, directory](const PickedFile& file) {
            if (modal != Modal::Fonts || !doc || doc->directory() != directory || file.status == PickStatus::Cancelled) return;
            if (file.status == PickStatus::Ok) importFontData(file.name, file.data);
            else if (file.status == PickStatus::TooLarge) dialogError = "Czcionka jest za duża (najwyżej 2 MB).";
            else dialogError = "Nie można odczytać pliku " + file.name + ".";
        });
        if (!picking) dialogError = "Nie można otworzyć wyboru pliku.";
    }
    if (!dialogError.empty())
        ui::drawText(c, x + importW + 32, by + 7, ui::ellipsize(dialogError, close.x - x - importW - 44), o.theme.error);
#else
    const Rect pathRect{ x, by, close.x - x - importW - 16, 30 };
    hooks::record("fonts.path", pathRect);
    const bool enter = in.wasPressed(Key::Enter); // pole "zjada" Enter, więc sprawdzamy przed nim
    const bool submit = o.textField("fonts.path." + std::to_string(generation), pathRect, dialogField) && enter;
    if (dialogField.empty() && !o.wantsKeyboard())
        ui::drawText(c, pathRect.x + 8, by + 7, ui::ellipsize("Ścieżka pliku .ttf do importu", pathRect.w - 16), o.theme.textDim);
    if (button(o, "fonts.import", { pathRect.x + pathRect.w + 8, by, importW, 30 }, "Importuj TTF") || submit)
    {
        std::string source = trim(dialogField);
        if (source.size() >= 2 && source.front() == '"' && source.back() == '"') source = source.substr(1, source.size() - 2);
        source = normalizePath(source);
        Bytes data;
        if (source.empty()) dialogError = "Wpisz pełną ścieżkę do pliku .ttf.";
        else if (isDirectory(source) || !readFile(source, data)) dialogError = "Nie można odczytać pliku.";
        else importFontData(fileName(source), std::string(data.begin(), data.end()));
        if (modal != Modal::Fonts) return;
    }
    if (!dialogError.empty())
        ui::drawText(c, box.x + 150, box.y + 12, ui::ellipsize(dialogError, box.w - 166), o.theme.error);
#endif
    if (button(o, "dialog.cancel", close, "Zamknij") || (in.wasPressed(Key::Escape) && !o.wantsKeyboard()))
    {
        closeModal();
        fontChosen = nullptr;
        return;
    }
    if (picked && modal == Modal::Fonts) chooseFont(pickedId);
}
