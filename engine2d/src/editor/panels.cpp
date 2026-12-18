// Zakładki środka, edytor skryptów, lista plików i konsola.
#include "app.h"
#include "wn/script.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <cstdlib>

using namespace wn;
using namespace wn::editor;

static std::string shortName(const std::string& path)
{
    std::string name = fileName(path);
    if (endsWith(name, ".scene.json")) name.resize(name.size() - 11);
    return name;
}

void EditorApp::Impl::drawCenterTabs(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panelHeader);
    c.fillRect({ r.x, r.y + r.h - 1, r.w, 1 }, ui.theme.border);
    const float y = r.y + 4, h = 26;
    const bool sceneTab = tab == CenterTab::Scene;
    const bool narrow = r.w < 640;
    const bool tiny = r.w < 480; // telefon w pionie: karta skryptu tylko jako ikona, krótsze przyciski widoku
    const float controls = sceneTab ? (tiny ? 5 * 4 + 30 + 30 + 50 + 46 + 46 : narrow ? 5 * 4 + 36 + 54 + 52 + 52 + 50 : 5 * 4 + 44 + 70 + 118 + 62 + 90) : 0;
    const bool toolTab = tab == CenterTab::Tiles || tab == CenterTab::Anim || tab == CenterTab::Particles;
    // Karty narzędzi: lista rozwijana (telefon: w menu "...", a przy aktywnej karcie jej nazwa)
    const float toolsW = tiny ? (toolTab ? 84.0f : 0.0f) : 116.0f;
    const float room = r.w - controls - toolsW - (toolsW > 0 ? 4 : 0) - 16;
    const float sceneW = tiny ? std::floor(std::clamp(room - 4 - 36, 40.0f, 180.0f))
        : std::floor(std::min(180.0f, std::max(70.0f, (room - 4) * 0.5f)));
    const std::string sceneName = shortName(doc->scenePath()) + (doc->isDirtyFile(doc->scenePath()) ? " *" : "");
    float x = r.x + 6;
    if (toggle(ui, "tab.scene", { x, y, sceneW, h }, "", sceneTab)) tab = CenterTab::Scene;
    drawIcon(c, Icon::Scene, x + 14, y + 13, ui.theme.text);
    ui::drawText(c, x + 26, y + 5, fitText(narrow || sceneW < 130 ? sceneName : "Scena: " + sceneName, sceneW - 30), ui.theme.text);
    x += sceneW + 4;
    const float scriptW = tiny ? 36.0f : std::floor(std::min(180.0f, std::max(70.0f, room - sceneW - 4)));
    if (toggle(ui, "tab.script", { x, y, scriptW, h }, "", tab == CenterTab::Script))
    {
        if (activeScript.empty() || !doc->script(activeScript))
        {
            const std::vector<std::string> scripts = doc->scriptPaths();
            const std::string own = doc->entityAt(selected)["script"].asString();
            activeScript = !own.empty() && doc->script(own) ? own : scripts.empty() ? std::string() : scripts.front();
        }
        tab = CenterTab::Script;
        ui.clearFocus();
    }
    drawIcon(c, Icon::Script, tiny ? x + 18 : x + 14, y + 13, ui.theme.text);
    const std::string scriptName = activeScript.empty() ? std::string("Skrypt")
        : fileName(activeScript) + (doc->isDirtyFile(activeScript) ? " *" : "");
    if (!tiny) ui::drawText(c, x + 26, y + 5, fitText(scriptName, scriptW - 30), ui.theme.text);
    x += scriptW + 4;
    drawToolTabs(r, x, y, h, tiny);

    if (tab != CenterTab::Scene || !sceneTab) return;
    float right = r.x + r.w - 6;
    const float fitW = tiny ? 46 : narrow ? 50 : 90;
    right -= fitW;
    if (button(ui, "view.fit", { right, y, fitW, h }, narrow ? "Kadr" : "Dopasuj", !playing()) && viewportRect.w > 0) fitView(viewportRect);
    ui.tooltip({ right, y, fitW, h }, "Pokaż cały kadr kamery");
    const float sizeW = tiny ? 46 : narrow ? 52 : 62;
    right -= sizeW + 4;
    static const std::vector<std::string> sizes{ "4", "8", "16", "32", "64" };
    hooks::record("view.gridsize", { right, y, sizeW, h });
    ui.dropdown("view.gridsize", { right, y, sizeW, h }, gridIndex, sizes);
    ui.tooltip({ right, y, sizeW, h }, "Rozmiar oczka siatki");
    const float snapW = tiny ? 50 : narrow ? 52 : 118;
    right -= snapW + 4;
    if (toggle(ui, "view.snap", { right, y, snapW, h }, narrow ? "Snap" : "Przyciąganie", snap)) snap = !snap;
    ui.tooltip({ right, y, snapW, h }, "Przyciąganie do siatki (Alt wyłącza na chwilę)");
    const float gridW = tiny ? 30 : narrow ? 54 : 70;
    right -= gridW + 4;
    if (toggle(ui, "view.grid", { right, y, gridW, h }, tiny ? "#" : "Siatka", showGrid)) showGrid = !showGrid;
    const float uiW = tiny ? 30 : narrow ? 36 : 44;
    right -= uiW + 4;
    if (toggle(ui, "view.ui", { right, y, uiW, h }, "UI", showUi)) showUi = !showUi;
    ui.tooltip({ right, y, uiW, h }, "Pokazuj interfejs gry na tle sceny");
}

void EditorApp::Impl::checkScript()
{
    ScriptDoc* s = activeScript.empty() ? nullptr : doc->script(activeScript);
    if (!s)
    {
        errorLine = 0;
        errorMessage.clear();
        checkedPath.clear();
        return;
    }
    if (checkedPath == s->path && checkedText == s->text) return;
    // Po edycji stary błąd z gry przestaje być aktualny
    if (checkedPath == s->path && runtimeErrorFile == s->path) runtimeErrorFile.clear();
    checkedPath = s->path;
    checkedText = s->text;
    script::Engine engine;
    script::Error error;
    if (engine.compile(s->text, s->path, error))
    {
        errorLine = 0;
        errorMessage.clear();
    }
    else
    {
        errorLine = error.line;
        errorMessage = error.message;
    }
}

void EditorApp::Impl::drawScriptTab(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panel);
    const std::vector<std::string> scripts = doc->scriptPaths();
    const float y = r.y + 4;
    int index = -1;
    for (size_t i = 0; i < scripts.size(); i++)
        if (scripts[i] == activeScript) index = int(i);
    const float selectW = std::floor(std::min(280.0f, r.w - 12 - 88 - 92 - 8));
    hooks::record("script.select", { r.x + 6, y, selectW, 26 });
    if (!scripts.empty() && ui.dropdown("script.select", { r.x + 6, y, selectW, 26 }, index, scripts) && index >= 0)
    {
        activeScript = scripts[size_t(index)];
        ui.clearFocus();
    }
    if (iconButton(ui, "script.new", { r.x + r.w - 88 - 92 - 10, y, 88, 26 }, Icon::Plus, "Nowy", "Nowy skrypt"))
    {
        openModal(Modal::NewScript);
        dialogField = "nowy";
        dialogFlag = false;
    }
    if (iconButton(ui, "script.help", { r.x + r.w - 92 - 6, y, 92, 26 }, Icon::Help, "Ściąga", "Ściąga WaterScript (F1)"))
        openModal(Modal::Help);

    ScriptDoc* s = activeScript.empty() ? nullptr : doc->script(activeScript);
    if (!s)
    {
        float ty = r.y + 52;
        for (auto& line : wrapText("Nie wybrano skryptu. Kliknij \"Nowy\", aby napisać pierwszy, albo wybierz plik .wl z listy plików.",
                 r.w - 32))
        {
            ui::drawText(c, r.x + 16, ty, line, ui.theme.textDim);
            ty += 18;
        }
        return;
    }
    checkScript();
    int shownLine = errorLine;
    std::string message = errorMessage;
    bool fromGame = false;
    if (message.empty() && runtimeErrorFile == s->path && runtimeErrorLine > 0)
    {
        shownLine = runtimeErrorLine;
        message = runtimeErrorMessage;
        fromGame = true;
    }
    const std::vector<std::string> lines = message.empty() ? std::vector<std::string>()
        : wrapText((fromGame ? "Błąd w grze, linia " : "Błąd, linia ") + std::to_string(shownLine) + ": " + message, r.w - 40);
    const float statusH = std::max(1.0f, float(std::min<size_t>(lines.size(), 3))) * 17 + 8;
    const Rect editor{ r.x + 4, r.y + 34, r.w - 8, r.h - 34 - statusH - 2 };
    hooks::record("script.editor", editor);
    if (ui.input().mousePressed[0] || ui.input().mousePressed[1]) codeFocused = ui.hovered(editor);
    // Osobny stan edytora dla każdego pliku
    ui.codeEditor("code." + doc->directory() + "/" + s->path, editor, s->text, shownLine);
    const Rect bar{ r.x + 4, r.y + r.h - statusH, r.w - 8, statusH - 2 };
    hooks::record("script.status", bar);
    if (lines.empty())
    {
        c.fillCircle(bar.x + 12, bar.y + bar.h / 2, 4, ui.theme.success);
        ui::drawText(c, bar.x + 24, bar.y + std::floor((bar.h - 16) / 2), "Brak błędów składni", ui.theme.success);
    }
    else
    {
        c.fillRoundRect(bar, 4, { 70, 28, 40, 255 });
        c.fillCircle(bar.x + 12, bar.y + 11, 4, ui.theme.error);
        for (size_t i = 0; i < lines.size() && i < 3; i++)
            ui::drawText(c, bar.x + 24, bar.y + 3 + i * 17.0f, lines[i], { 255, 200, 200, 255 });
    }
}

void EditorApp::Impl::drawFiles(Rect r)
{
    Canvas& c = *canvas;
    ui.panel(r, "Pliki");
    if (iconButton(ui, "files.import", { r.x + r.w - 28, r.y + 2, 24, 20 }, Icon::Upload, "", "Importuj obraz lub skrypt do projektu"))
        later.push_back({ 1, [this] { importDialog(); } });
    if (iconButton(ui, "files.newscript", { r.x + r.w - 54, r.y + 2, 24, 20 }, Icon::Script, "", "Nowy skrypt"))
    {
        openModal(Modal::NewScript);
        dialogField = "nowy";
        dialogFlag = false;
    }

    struct Group
    {
        const char* title;
        Icon icon;
        std::vector<std::string> files;
    };
    Group groups[5] = { { "Sceny", Icon::Scene, {} }, { "Skrypty", Icon::Script, {} }, { "Obrazy", Icon::Image, {} },
        { "Czcionki", Icon::File, {} }, { "Inne", Icon::File, {} } };
    for (const std::string& f : doc->files())
    {
        const int g = endsWith(f, ".scene.json") ? 0 : endsWith(f, ".wl") ? 1 : endsWith(f, ".png") ? 2
            : endsWith(f, ".ttf") || endsWith(f, ".TTF") ? 3 : 4;
        groups[g].files.push_back(f);
    }

    Image* preview = endsWith(selectedFile, ".png") ? image(selectedFile) : nullptr;
    const float previewH = preview && r.h > 150 ? 76.0f : 0.0f;
    const Rect list{ r.x + 1, r.y + 25, r.w - 2, r.h - 26 - previewH };
    float content = 6;
    for (const Group& g : groups)
        if (!g.files.empty()) content += 20 + g.files.size() * 22.0f;
    const float offset = ui.beginScroll("files", list, content);
    float y = list.y + 3 - offset;
    std::string clicked;
    for (const Group& g : groups)
    {
        if (g.files.empty()) continue;
        ui::drawText(c, list.x + 8, y + 2, g.title, ui.theme.textDim, ui::SmallSize);
        y += 20;
        for (const std::string& f : g.files)
        {
            const Rect item{ list.x + 3, y, list.w - 14, 22 };
            y += 22;
            if (item.y + item.h < list.y || item.y > list.y + list.h) continue;
            const bool active = (f == doc->scenePath()) || (tab == CenterTab::Script && f == activeScript) || f == selectedFile;
            if (item.y >= list.y && item.y + item.h <= list.y + list.h) hooks::record("files." + f, item);
            if (ui.listItem("files." + f, item, "", active)) clicked = f;
            drawIcon(c, g.icon, item.x + 18, item.y + 11, active ? ui.theme.accent : ui.theme.textDim);
            std::string label = g.icon == Icon::Scene ? shortName(f) : fileName(f);
            if (f == doc->mainScene()) drawIcon(c, Icon::Star, item.x + item.w - 12, item.y + 11, { 250, 204, 21, 255 });
            if (doc->isDirtyFile(f)) label += " *";
            ui::drawText(c, item.x + 30, item.y + 3, fitText(label, item.w - 34 - (f == doc->mainScene() ? 16 : 0)), ui.theme.text);
            ui.tooltip(item, f);
        }
    }
    ui.endScroll();

    if (previewH > 0)
    {
        const float py = r.y + r.h - previewH;
        c.fillRect({ r.x + 1, py, r.w - 2, 1 }, ui.theme.border);
        const Rect frame{ r.x + 6, py + 6, 64, 64 };
        c.fillRect(frame, { 12, 20, 32, 255 });
        const float scale = std::min(frame.w / preview->width, frame.h / preview->height);
        const float w = preview->width * scale, h = preview->height * scale;
        c.blit(*preview, { 0, 0, float(preview->width), float(preview->height) },
            { std::floor(frame.x + (frame.w - w) / 2), std::floor(frame.y + (frame.h - h) / 2), w, h });
        const float tx = frame.x + frame.w + 6, tw = r.x + r.w - tx - 6;
        ui::drawText(c, tx, py + 10, fitText(std::to_string(preview->width) + " x " + std::to_string(preview->height), tw), ui.theme.textDim);
        if (button(ui, "files.use", { tx, py + 38, tw, 26 }, tw >= 130 ? "Użyj w obiekcie" : "Użyj",
                selected >= 0 && !playing() && doc->scene().editable()))
        {
            if (Json* e = doc->entity(selected))
            {
                setNested(*e, "sprite", "image", selectedFile);
                doc->scene().touch();
            }
        }
    }

    if (clicked.empty()) return;
    if (endsWith(clicked, ".scene.json"))
    {
        selectedFile.clear();
        later.push_back({ 1, [this, clicked] { showScene(clicked); } });
    }
    else if (endsWith(clicked, ".wl"))
    {
        selectedFile.clear();
        later.push_back({ 1, [this, clicked] { showScript(clicked); } });
    }
    else if (clicked == "project.json")
    {
        selectedFile.clear();
        selected = -1; multi.clear();
        tab = CenterTab::Scene;
    }
    else selectedFile = clicked;
}

void EditorApp::Impl::drawConsole(Rect r)
{
    Canvas& c = *canvas;
    ui.panel(r, "Konsola");
    c.fillRect({ r.x + 1, r.y + 24, r.w - 2, r.h - 25 }, { 10, 17, 27, 255 });
    if (button(ui, "console.clear", { r.x + r.w - 76, r.y + 2, 72, 20 }, "Wyczyść", !console.empty())) console.clear();
    const Rect view_{ r.x + 4, r.y + 27, r.w - 8, r.h - 30 };
    hooks::record("console", view_);
    const float room = view_.w - 20;
    struct Shown
    {
        std::string text;
        size_t source;
    };
    std::vector<Shown> lines;
    for (size_t i = 0; i < console.size(); i++)
        for (auto& part : ui::wrapLines(console[i].text, room, ui::codeFont(), 13.0f)) lines.push_back({ part, i });
    const int fit = std::max(1, int(view_.h / 17));
    const int maxScroll = std::max(0, int(lines.size()) - fit);
    const InputState& in = ui.input();
    if (ui.hovered(view_) && in.wheel != 0) consoleScroll += in.wheel * 3;
    if (in.touchDevice)
    {
        if (in.mousePressed[0] && ui.hovered(view_)) { consoleTouchY = in.mouseY; consoleTouching = true; }
        if (consoleTouching && in.mouseDown[0])
        {
            consoleScroll += (in.mouseY - consoleTouchY) / 17.0f;
            consoleTouchY = in.mouseY;
        }
        if (!in.mouseDown[0]) consoleTouching = false;
    }
    consoleScroll = std::clamp(consoleScroll, 0.0f, float(maxScroll));
    const int first = maxScroll - int(consoleScroll);
    c.pushClip(view_);
    for (int row = 0; row < fit && first + row < int(lines.size()); row++)
    {
        const Shown& line = lines[size_t(first + row)];
        const ConsoleLine& source = console[line.source];
        const Color color = source.kind == LogKind::Error ? ui.theme.error
            : source.kind == LogKind::Success ? ui.theme.success
            : source.kind == LogKind::Game ? ui.theme.text : ui.theme.textDim;
        const Rect item{ view_.x, view_.y + row * 17.0f, view_.w - 8, 17 };
        // Błąd ze wskazaniem pliku .wl prowadzi do skryptu
        const size_t ext = source.text.find(".wl:");
        if (ext != std::string::npos && source.kind == LogKind::Error && ui.hovered(item))
        {
            c.fillRect(item, { 255, 255, 255, 18 });
            if (in.mousePressed[0])
            {
                size_t start = source.text.rfind(' ', ext);
                start = start == std::string::npos ? 0 : start + 1;
                const std::string path = source.text.substr(start, ext + 3 - start);
                later.push_back({ 1, [this, path] { showScript(path); } });
            }
        }
        ui::drawText(c, item.x + 4, item.y, line.text, color, ui::codeFont(), 13.0f);
    }
    c.popClip();
    if (maxScroll > 0)
    {
        const float thumb = std::max(16.0f, view_.h * fit / lines.size());
        const float y = view_.y + (view_.h - thumb) * first / maxScroll;
        c.fillRoundRect({ view_.x + view_.w - 5, y, 4, thumb }, 2, ui.theme.widgetHover);
    }
}
