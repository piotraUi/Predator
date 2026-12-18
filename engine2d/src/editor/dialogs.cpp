// Okna dialogowe i menu rysowane na osobnej warstwie (osobny ui::Context).
#include "app.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

void EditorApp::Impl::openModal(Modal kind)
{
    ui.clearFocus();
    overlay.clearFocus();
    modal = kind;
    generation++;
    dialogError.clear();
    dialogField.clear();
    dialogFlag = false;
    helpHeight = 400;
}

void EditorApp::Impl::closeModal()
{
    overlay.clearFocus();
    modal = Modal::None;
    dialogButtons.clear();
    dialogCancel = nullptr;
}

void EditorApp::Impl::ask(const std::string& title, const std::string& text, std::vector<DialogButton> buttons, std::function<void()> cancel)
{
    openModal(Modal::Confirm);
    dialogTitle = title;
    dialogText = text;
    dialogButtons = std::move(buttons);
    dialogCancel = std::move(cancel);
}

void EditorApp::Impl::drawPresetIcon(const std::string& id, float cx, float cy)
{
    Canvas& c = *canvas;
    const Color text = overlay.theme.text, ui_{ 251, 191, 36, 255 }, dark{ 26, 38, 56, 255 };
    if (id == "player") c.fillRect({ cx - 5, cy - 8, 10, 16 }, { 56, 189, 248, 255 });
    else if (id == "platform") c.fillRect({ cx - 10, cy - 3, 20, 6 }, { 74, 222, 128, 255 });
    else if (id == "coin") c.fillCircle(cx, cy, 6, { 250, 204, 21, 255 });
    else if (id == "circle") c.fillCircle(cx, cy, 8, { 244, 114, 182, 255 });
    else if (id == "text") ui::drawText(c, cx - 8, cy - 8, "Ab", text);
    else if (id == "empty") c.strokeRect({ cx - 8, cy - 8, 16, 16 }, overlay.theme.textDim);
    else if (id == "ui.button") c.fillRoundRect({ cx - 10, cy - 6, 20, 12 }, 4, ui_);
    else if (id == "ui.label") ui::drawText(c, cx - 8, cy - 8, "Aa", ui_);
    else if (id == "ui.panel") { c.strokeRect({ cx - 10, cy - 8, 20, 16 }, ui_, 1); c.fillRect({ cx - 10, cy - 8, 20, 4 }, ui_); }
    else if (id == "ui.image")
    {
        c.strokeRect({ cx - 9, cy - 8, 18, 16 }, ui_, 1);
        c.fillTriangle({ cx - 7, cy + 6 }, { cx - 1, cy - 2 }, { cx + 6, cy + 6 }, ui_);
    }
    else if (id == "ui.slider") { c.fillRect({ cx - 10, cy - 1, 20, 3 }, ui_); c.fillCircle(cx + 2, cy, 5, ui_); }
    else if (id == "ui.checkbox")
    {
        c.fillRoundRect({ cx - 7, cy - 7, 14, 14 }, 3, ui_);
        c.line(cx - 4, cy, cx - 1, cy + 3, dark, 2);
        c.line(cx - 1, cy + 3, cx + 4, cy - 3, dark, 2);
    }
    else if (id == "ui.progress") { c.strokeRect({ cx - 10, cy - 4, 20, 8 }, ui_, 1); c.fillRect({ cx - 10, cy - 4, 12, 8 }, ui_); }
    else if (id == "ui.input") { c.strokeRect({ cx - 10, cy - 6, 20, 12 }, ui_, 1); c.fillRect({ cx - 6, cy - 4, 2, 8 }, ui_); }
    else if (id == "ui.toggle") { c.fillRoundRect({ cx - 10, cy - 6, 20, 12 }, 6, ui_); c.fillCircle(cx + 4, cy, 4, dark); }
    else if (id == "ui.dropdown")
    {
        c.strokeRect({ cx - 10, cy - 6, 20, 12 }, ui_, 1);
        c.fillTriangle({ cx + 1, cy - 2 }, { cx + 7, cy - 2 }, { cx + 4, cy + 2 }, ui_);
    }
    else if (id == "ui.list")
        for (int i = -1; i <= 1; i++) c.fillRect({ cx - 9, cy + i * 5.0f - 1, 18, 3 }, ui_);
    else
    {
        // zestawy: małe okno z przyciskami
        const Color k{ 192, 132, 252, 255 };
        c.strokeRect({ cx - 10, cy - 9, 20, 18 }, k, 1);
        if (id == "kit.hud") { c.fillRect({ cx - 7, cy - 6, 8, 3 }, k); c.fillRect({ cx - 7, cy - 1, 12, 3 }, k); }
        else for (int i = -1; i <= 1; i++) c.fillRoundRect({ cx - 6, cy + i * 5.0f - 1.5f, 12, 3 }, 1.5f, k);
    }
}

void EditorApp::Impl::drawModal()
{
    Canvas& c = *canvas;
    ui::Context& o = overlay;
    const InputState& in = o.input();
    const float w = float(width), h = float(height);
    const bool escape = in.wasPressed(Key::Escape) && !o.wantsKeyboard();
    const bool enter = in.wasPressed(Key::Enter);

    if (modal == Modal::AddMenu)
    {
        const std::vector<Preset>* lists[3] = { &presets(), &uiPresets(), &kitPresets() };
        const char* heads[3] = { "Obiekty", "Interfejs gry", "Gotowe zestawy" };
        size_t tallest = 0;
        for (const auto* list : lists) tallest = std::max(tallest, list->size());
        const float column = std::floor(std::min(232.0f, (w - 20) / 3)), item = 38;
        const float mw = column * 3 + 12;
        const float mh = tallest * item + 40;
        const float x = std::max(4.0f, std::min(menuAnchor.x, w - mw - 4));
        const float y = std::max(4.0f, std::min(menuAnchor.y + menuAnchor.h + 4, h - mh - 4));
        const Rect box{ x, y, mw, mh };
        c.fillRoundRect({ x + 3, y + 5, mw, mh }, 8, { 0, 0, 0, 100 });
        c.fillRoundRect({ x - 1, y - 1, mw + 2, mh + 2 }, 9, o.theme.accent);
        c.fillRoundRect(box, 8, o.theme.panelHeader);
        std::string chosen;
        for (int k = 0; k < 3; k++)
        {
            const float cx0 = x + 6 + k * column;
            if (k) c.fillRect({ cx0 - 1, y + 10, 1, mh - 20 }, o.theme.border);
            ui::drawText(c, cx0 + 8, y + 10, heads[k], o.theme.accent, 13.0f);
            const std::vector<Preset>& list = *lists[k];
            for (size_t i = 0; i < list.size(); i++)
            {
                const Rect r{ cx0 + 2, y + 34 + i * item, column - 6, item - 2 };
                const std::string id = list[i].id;
                hooks::record("add." + id, r);
                if (o.listItem("add." + id, r, "", false)) chosen = id;
                drawPresetIcon(id, r.x + 18, r.y + r.h / 2);
                ui::drawText(c, r.x + 36, r.y + 2, fitText(list[i].label, r.w - 40), o.theme.text);
                ui::drawText(c, r.x + 36, r.y + 19, fitText(list[i].hint, r.w - 40, 12.0f), o.theme.textDim, 12.0f);
            }
        }
        const bool outside = (in.mousePressed[0] || in.mousePressed[1]) && !box.contains(in.mouseX, in.mouseY);
        if (!chosen.empty())
        {
            closeModal();
            addPreset(chosen);
        }
        else if (outside || escape) closeModal();
        return;
    }

    c.fillRect({ 0, 0, w, h }, { 3, 8, 15, 170 });
    float bw = 480, bh = 200;
    std::string title = dialogTitle;
    std::vector<std::string> textLines;
    bool stacked = false; // przyciski potwierdzenia jeden pod drugim (wąskie okno)
    auto confirmWidth = [](const std::string& label) { return std::max(90.0f, ui::textWidth(label) + 28.0f); };
    if (modal == Modal::Confirm)
    {
        bw = std::min(560.0f, w - 40);
        textLines = wrapText(dialogText, bw - 40);
        if (textLines.size() > 16) textLines.resize(16);
        float row = 40 - 8;
        for (const DialogButton& b : dialogButtons) row += confirmWidth(b.label) + 8;
        stacked = row > bw;
        const float buttonRows = stacked ? float(dialogButtons.size()) : 1.0f;
        bh = 28 + 16 + textLines.size() * 18.0f + 16 + buttonRows * 40 - 6 + 16;
    }
    else if (modal == Modal::Help)
    {
        title = "Ściąga";
        bw = std::min(780.0f, w - 32);
        bh = std::min(600.0f, h - 32);
    }
    else if (modal == Modal::NewScene)
    {
        title = "Nowa scena";
        bh = 190;
    }
    else if (modal == Modal::NewScript)
    {
        title = "Nowy skrypt";
        bh = 216;
    }
    else if (modal == Modal::Export)
    {
        title = "Eksport WWW";
        bw = std::min(560.0f, w - 40);
        bh = 232;
    }
    else if (modal == Modal::Import)
    {
        title = "Importuj plik";
        bw = std::min(560.0f, w - 40);
        bh = 200;
    }
    else if (modal == Modal::Fonts)
    {
        title = "Wybierz czcionkę";
        bw = std::min(860.0f, w - 32);
        bh = std::min(640.0f, h - 24);
    }
    else if (modal == Modal::ExportWindows)
    {
        title = "Eksport Windows";
        bw = std::min(600.0f, w - 40);
        bh = 340;
    }
    const Rect box{ std::floor((w - bw) / 2), std::floor((h - bh) / 2), bw, bh };
    c.fillRoundRect({ box.x + 4, box.y + 8, box.w, box.h }, 10, { 0, 0, 0, 110 });
    c.fillRoundRect({ box.x - 1, box.y - 1, box.w + 2, box.h + 2 }, 10, o.theme.border);
    c.fillRoundRect(box, 9, o.theme.panel);
    c.fillRoundRect({ box.x + 16, box.y + 12, 4, 16 }, 2, o.theme.accent);
    ui::drawText(c, box.x + 28, box.y + 12, title, o.theme.text, 16.0f);
    c.fillRect({ box.x + 12, box.y + 36, box.w - 24, 1 }, o.theme.border);
    const float x = box.x + 20, iw = box.w - 40;
    float y = box.y + 48;
    const std::string prefix = "modal." + std::to_string(generation) + ".";

    // Dolny rząd: akcja i "Anuluj"
    auto footer = [&](const std::string& action) {
        const float by = box.y + box.h - 48;
        if (button(o, "dialog.cancel", { box.x + box.w - 20 - 100, by, 100, 32 }, "Anuluj")) closeModal();
        const float aw = std::max(110.0f, ui::textWidth(action) + 32.0f);
        return button(o, "dialog.ok", { box.x + box.w - 20 - 108 - aw, by, aw, 32 }, action);
    };
    auto error = [&] {
        if (!dialogError.empty()) ui::drawText(c, x, box.y + box.h - 72, fitText(dialogError, iw), o.theme.error);
    };
    auto input_ = [&](const std::string& label) {
        o.label(x, y, label, o.theme.textDim);
        y += 20;
        hooks::record("dialog.field", { x, y, iw, 28 });
        const bool changed = o.textField(prefix + "field", { x, y, iw, 28 }, dialogField);
        y += 38;
        return changed && enter;
    };

    switch (modal)
    {
    case Modal::Fonts: drawFontPicker(box); return;
    case Modal::ExportWindows: drawWindowsExport(box); return;
    case Modal::Confirm:
    {
        for (auto& line : textLines)
        {
            ui::drawText(c, x, y, line, o.theme.text);
            y += 18;
        }
        float right = box.x + box.w - 20;
        float by = box.y + box.h - 48;
        int pressed = -1;
        for (int i = int(dialogButtons.size()) - 1; i >= 0; i--)
        {
            const float aw = stacked ? iw : confirmWidth(dialogButtons[size_t(i)].label);
            right -= aw;
            if (button(o, "dialog." + dialogButtons[size_t(i)].id, { right, by, aw, 32 }, dialogButtons[size_t(i)].label)) pressed = i;
            right -= 8;
            if (stacked)
            {
                right = box.x + box.w - 20;
                by -= 40;
            }
        }
        if (pressed >= 0)
        {
            const std::function<void()> action = dialogButtons[size_t(pressed)].action;
            closeModal();
            if (action) action();
        }
        else if (escape)
        {
            const std::function<void()> cancel = dialogCancel;
            closeModal();
            if (cancel) cancel();
        }
        return;
    }
    case Modal::Help:
    {
        const std::vector<CheatSection>& sections = cheatSheet();
        helpTab = std::clamp(helpTab, 0, int(sections.size()) - 1);
        float tx = box.x + 16;
        const float space = box.w - 32;
        float wanted = 0;
        for (auto& s : sections) wanted += ui::textWidth(s.title) + 20 + 4;
        const float squeeze = std::min(1.0f, space / wanted);
        for (size_t i = 0; i < sections.size(); i++)
        {
            const float tw = std::floor((ui::textWidth(sections[i].title) + 20) * squeeze);
            if (toggle(o, "help.tab." + std::to_string(i), { tx, y, tw, 28 }, sections[i].title, helpTab == int(i)))
            {
                helpTab = int(i);
                helpHeight = 400;
            }
            tx += tw + 4;
        }
        y += 36;
        const Rect view_{ box.x + 12, y, box.w - 24, box.y + box.h - 56 - y };
        c.fillRoundRect(view_, 6, { 9, 16, 26, 255 });
        const std::string text = sections[size_t(helpTab)].text;
        const float codePx = 13.0f, advance = ui::codeAdvance(codePx);
        std::vector<std::string> lines = ui::wrapLines(text, view_.w - 32, ui::codeFont(), codePx);
        // Szeroko: dwie kolumny, jeśli się mieszczą
        size_t widest = 0;
        for (auto& line : ui::wrapLines(text, 4000, ui::codeFont(), codePx)) widest = std::max(widest, size_t(utf8Length(line)));
        const bool two = lines.size() * 17.0f + 16 > view_.h && widest * advance + 40 <= view_.w / 2;
        size_t perColumn = lines.size();
        if (two)
        {
            perColumn = (lines.size() + 1) / 2;
            // Łamiemy przed nagłówkiem, jeśli jest blisko środka
            for (size_t i = perColumn > 6 ? perColumn - 6 : 0; i < std::min(lines.size(), perColumn + 7); i++)
                if (startsWith(lines[i], "# "))
                {
                    perColumn = i;
                    break;
                }
        }
        const size_t tallest = std::max(perColumn, lines.size() - perColumn);
        helpHeight = tallest * 17.0f + 16;
        const float offset = o.beginScroll("help." + std::to_string(helpTab), view_, helpHeight);
        for (size_t i = 0; i < lines.size(); i++)
        {
            const size_t column = i >= perColumn ? 1 : 0;
            const float lx = view_.x + 12 + column * std::floor(view_.w / 2);
            const float ly = view_.y + 8 + (i - column * perColumn) * 17.0f - offset;
            if (ly + 16 < view_.y || ly > view_.y + view_.h) continue;
            const std::string& line = lines[i];
            if (startsWith(line, "# ")) ui::drawText(c, lx, ly, line.substr(2), o.theme.accent, 14.0f);
            else
            {
                const size_t comment = line.find("//");
                if (comment != std::string::npos)
                {
                    ui::drawText(c, lx, ly, line.substr(0, comment), o.theme.text, ui::codeFont(), codePx);
                    ui::drawText(c, lx + utf8Length(line.substr(0, comment)) * advance, ly, line.substr(comment), o.theme.textDim,
                        ui::codeFont(), codePx);
                }
                else ui::drawText(c, lx, ly, line, o.theme.text, ui::codeFont(), codePx);
            }
        }
        o.endScroll();
        if (button(o, "dialog.cancel", { box.x + box.w - 116, box.y + box.h - 44, 100, 32 }, "Zamknij") || escape ||
            in.wasPressed(Key::F1))
            closeModal();
        return;
    }
    case Modal::NewScene:
    {
        const bool submit = input_("Nazwa sceny (np. level2)");
        error();
        if (footer("Utwórz") || submit)
        {
            if (!doc) closeModal();
            else
            {
                std::string message;
                stopPlay();
                if (doc->newScene(dialogField, message))
                {
                    selected = -1; multi.clear();
                    tab = CenterTab::Scene;
                    drag = ViewDrag{};
                    hierarchyScroll = 0;
                    log("Nowa scena: " + doc->scenePath() + " (zapisz, aby powstała na dysku)");
                    closeModal();
                }
                else dialogError = message;
            }
        }
        break;
    }
    case Modal::NewScript:
    {
        const bool submit = input_("Nazwa skryptu (powstanie w scripts/)");
        const bool toEntity = doc && selected >= 0;
        const Rect check{ x, y, iw, 22 };
        hooks::record("dialog.attach", check);
        o.checkbox(prefix + "attach", check, toEntity ? "Przypisz do zaznaczonego obiektu" : "Ustaw jako skrypt sceny", dialogFlag);
        error();
        if (footer("Utwórz") || submit)
        {
            const bool attach = dialogFlag;
            createScriptFile(dialogField, attach && toEntity, attach && !toEntity);
        }
        break;
    }
    case Modal::Export:
    {
#if defined(__EMSCRIPTEN__)
        for (auto& line : wrapText("W przeglądarce pobierzesz paczkę projektu (.wnpack). Gotową stronę z grą zrobisz z niej "
                                   "w wersji na komputer: Eksport WWW albo \"waternelo export-web\".", iw))
        {
            ui::drawText(c, x, y, line, o.theme.text);
            y += 18;
        }
        if (footer("Pobierz paczkę"))
        {
            closeModal();
            later.push_back({ 1, [this] { downloadProject(); } });
        }
#else
        const bool submit = input_("Folder wyjściowy");
        for (auto& line : wrapText("Powstanie index.html z grą gotową do wrzucenia na stronę. Niezapisane zmiany zostaną najpierw zapisane.",
                 iw))
        {
            ui::drawText(c, x, y, line, o.theme.textDim);
            y += 18;
        }
        error();
        if (footer("Zapisz i eksportuj") || submit) runExport(dialogField);
#endif
        break;
    }
    case Modal::Import:
    {
        const bool submit = input_("Pełna ścieżka pliku (np. obrazka PNG)");
        ui::drawText(c, x, y, fitText("Obrazy i czcionki trafią do assets/, skrypty .wl do scripts/.", iw), o.theme.textDim);
        error();
        if (footer("Importuj") || submit)
        {
            const std::string source = dialogField;
            closeModal();
            importFile(source, false);
        }
        break;
    }
    default: break;
    }
    if (escape && modal != Modal::None) closeModal();
}
