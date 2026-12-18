// Aplikacja edytora: pętla klatki, układ okna, pasek narzędzi, skróty.
#include "app.h"
#include "wn/util.h"
#include <algorithm>

namespace wn::editor
{
    namespace
    {
        InputState muted()
        {
            InputState m;
            m.mouseX = m.mouseY = -10000;
            return m;
        }
    }

    EditorApp::EditorApp(const std::string& projectDir) : m_impl(std::make_unique<Impl>())
    {
        m_impl->start(projectDir);
    }

    EditorApp::~EditorApp()
    {
        m_impl->stopPlay();
    }

    WindowConfig EditorApp::windowConfig() const
    {
        WindowConfig c;
        c.title = "Silnik 2D - Predator";
        c.width = 1280;
        c.height = 720;
        c.resizable = true;
        c.fixedResolution = false;
        c.nativeResolution = true;
        return c;
    }

    void EditorApp::frame(const InputState& input, Image& screen, float dt) { m_impl->frame(input, screen, dt); }

    bool EditorApp::wantsQuit() const { return m_impl->quit; }

    void EditorApp::closeRequested()
    {
        Impl& m = *m_impl;
#if defined(__EMSCRIPTEN__)
        // W przeglądarce o niezapisane zmiany pyta sama przeglądarka (canClose), a karty nie zamykamy sami
        (void)m;
        return;
#endif
        if (!m.doc)
        {
            m.quit = true;
            return;
        }
        m.doc->refresh();
        if (!m.doc->dirty())
        {
            m.quit = true;
            return;
        }
        m.ask("Niezapisane zmiany", "Zapisać zmiany przed zamknięciem edytora?",
            { { "save", "Zapisz i zamknij", [&m] { m.save([&m] { m.quit = true; }); } },
              { "discard", "Zamknij bez zapisu", [&m] { m.quit = true; } },
              { "cancel", "Anuluj", {} } });
    }

    bool EditorApp::wantsTextInput() const
    {
        return m_impl->ui.wantsKeyboard() || m_impl->overlay.wantsKeyboard() || (m_impl->game && m_impl->game->wantsTextInput());
    }

    bool EditorApp::canClose()
    {
        Impl& m = *m_impl;
        if (!m.unpersisted.empty()) return false; // przeglądarka: zmiany przepadłyby po zamknięciu karty
        if (m.quit || !m.doc) return true;
        m.doc->refresh();
        return !m.doc->dirty();
    }

    void EditorApp::audio(float* out, int frames, int sampleRate)
    {
        std::lock_guard<std::mutex> lock(m_impl->gameMutex);
        if (m_impl->game) m_impl->game->audio(out, frames, sampleRate);
        else
            for (int i = 0; i < frames; i++) out[i] = 0;
    }
}

using namespace wn;
using namespace wn::editor;

void EditorApp::Impl::frame(const InputState& raw, Image& screen, float delta)
{
    // Ekran o dużej gęstości: interfejs liczymy w jednostkach, a rysujemy w pełnej rozdzielczości
    const float scale = raw.uiScale >= 0.25f && raw.uiScale <= 16 ? raw.uiScale : 1;
    InputState in = raw;
    in.mouseX /= scale;
    in.mouseY /= scale;
    for (int i = 0; i < in.touchCount; i++)
    {
        in.touches[i].x /= scale;
        in.touches[i].y /= scale;
    }
    Canvas target(screen, scale);
    canvas = &target;
    this->screen = &screen;
    input = &in;
    dt = delta;
    time += delta;
    width = target.width();
    height = target.height();
    hooks::clear();
    pollHost();

    if (doc && time - polledAt > 1.0 && !in.mouseDown[0])
    {
        polledAt = time;
        pollDisk();
    }

    // Pod otwartym oknem dialogowym reszta edytora nie dostaje wejścia
    const bool modalFrame = modal != Modal::None;
    ui.begin(target, modalFrame ? muted() : in, delta);
    if (doc) drawEditor();
    else drawStart();
    // Skróty po widżetach: pola tekstowe zdążyły zabrać swoje klawisze
    if (modal == Modal::None) shortcuts();
    ui.end();

    if (modal != Modal::None)
    {
        // Okno otwarte w tej klatce nie dostaje kliknięcia, które je otworzyło
        const InputState overlayInput = modalFrame ? in : muted();
        overlay.begin(target, overlayInput, delta);
        drawModal();
        overlay.end();
    }

    if (doc)
    {
        const bool arrows = in.isDown(Key::Left) || in.isDown(Key::Right) || in.isDown(Key::Up) || in.isDown(Key::Down);
        const bool busy = in.mouseDown[0] || in.mouseDown[1] || in.mouseDown[2] || (arrows && !ui.wantsKeyboard() && !playing());
        if (!busy)
        {
            auto commit = [&](JsonDoc& d) {
                if (d.commit())
                {
                    undoOrder.push_back(d.path);
                    redoOrder.clear();
                    hostChanged = true;
                }
            };
            commit(doc->scene());
            commit(doc->project());
            // Skrypty i zasoby (nowe pliki) nie mają historii kroków: ich zmianę widać po odcisku tekstu
            if (host && time - hostScriptsAt > 1.0)
            {
                hostScriptsAt = time;
                const size_t revision = doc->scriptRevision();
                if (revision != hostScriptRevision)
                {
                    hostScriptRevision = revision;
                    hostChanged = true;
                }
            }
            // Strona-gospodarz (Predator) zapisuje projekt na serwerze po chwili ciszy; nie częściej niż co 1,5 s
            if (host && hostChanged && time - hostChangedAt > 1.5)
            {
                hostChanged = false;
                hostChangedAt = time;
                hostSend("changed", "");
            }
        }
        doc->refresh();
    }

    // Odłożone akcje (np. zapis po zatwierdzeniu wpisywanego tekstu)
    std::vector<std::function<void()>> due;
    for (size_t i = 0; i < later.size();)
    {
        if (--later[i].first <= 0)
        {
            due.push_back(std::move(later[i].second));
            later.erase(later.begin() + i);
        }
        else i++;
    }
    for (auto& action : due) action();

    const bool dirtyNow = doc && doc->dirty();
    const std::string title = doc ? doc->name() + (dirtyNow ? " *" : "") + " - Silnik 2D Predator" : "Silnik 2D Predator";
    if (title != windowTitle)
    {
        windowTitle = title;
        setWindowTitle(title);
    }
    canvas = nullptr;
    input = nullptr;
    this->screen = nullptr;
}

void EditorApp::Impl::shortcuts()
{
    const InputState& in = ui.input();
    auto hit = [&](Key k) { return in.wasPressed(k) || in.wasRepeated(k); };
    // AltGr to na polskiej klawiaturze Ctrl+Alt: nie traktujemy go jako skrótu
    const bool ctrl = in.isDown(Key::Ctrl) && !in.isDown(Key::Alt);
    const bool shift = in.isDown(Key::Shift);

    if (!doc) return;
    if (ctrl && in.wasPressed(Key::S))
    {
        // Zatwierdza wpisywane pole; edytorowi kodu fokus zostaje
        if (!(tab == CenterTab::Script && codeFocused)) ui.clearFocus();
        later.push_back({ 2, [this] { save(); } });
        return;
    }
    if (in.wasPressed(Key::F5))
    {
        if (playing()) stopPlay();
        else
        {
            ui.clearFocus();
            later.push_back({ 2, [this] { startPlay(); } });
        }
        return;
    }
    if (in.wasPressed(Key::F6))
    {
        ui.clearFocus();
        later.push_back({ 2, [this] { restartPlay(); } });
        return;
    }
    if (in.wasPressed(Key::F1))
    {
        openModal(Modal::Help);
        return;
    }
    if (ui.wantsKeyboard() || playing() || tab == CenterTab::Script) return;

    if (ctrl && hit(Key::Z))
    {
        if (shift) redo();
        else undo();
    }
    else if (ctrl && hit(Key::Y)) redo();
    else if (tab != CenterTab::Scene) {} // karty narzędzi: tylko cofanie i ponawianie
    else if (ctrl && in.wasPressed(Key::D)) duplicateSelected();
    else if (ctrl && in.wasPressed(Key::C)) copySelected(false);
    else if (ctrl && in.wasPressed(Key::X)) copySelected(true);
    else if (ctrl && in.wasPressed(Key::V)) pasteClipboard();
    else if (ctrl && in.wasPressed(Key::A)) selectAll();
    else if (in.wasPressed(Key::Delete)) deleteSelected();
    else if (in.wasPressed(Key::Escape)) select(-1);
    else if (!ctrl && in.wasPressed(Key::F)) focusSelection();
    else if (!selection().empty())
    {
        const float step = shift ? gridSize() : 1.0f;
        float dx = 0, dy = 0;
        if (hit(Key::Left)) dx -= step;
        if (hit(Key::Right)) dx += step;
        if (hit(Key::Up)) dy -= step;
        if (hit(Key::Down)) dy += step;
        if ((dx != 0 || dy != 0) && doc->scene().editable())
        {
            for (int i : selection())
                if (Json* e = doc->entity(i))
                {
                    e->set("x", (*e)["x"].asNumber(0) + dx);
                    e->set("y", (*e)["y"].asNumber(0) + dy);
                }
            doc->scene().touch();
        }
    }
}

bool EditorApp::Impl::button(ui::Context& c, const std::string& id, Rect r, const std::string& text, bool enabled)
{
    hooks::record(id, r);
    return c.button(id, r, text, enabled);
}

bool EditorApp::Impl::toggle(ui::Context& c, const std::string& id, Rect r, const std::string& text, bool active)
{
    hooks::record(id, r);
    return c.toggleButton(id, r, text, active);
}

bool EditorApp::Impl::iconButton(ui::Context& c, const std::string& id, Rect r, Icon icon, const std::string& text,
    const std::string& tip, bool enabled, Color iconColor)
{
    hooks::record(id, r);
    const bool clicked = c.button(id, r, "", enabled);
    Canvas& cv = c.canvas();
    const Color textColor = enabled ? c.theme.text : c.theme.textDim;
    if (!enabled) iconColor = c.theme.textDim;
    const std::string shown = ui::ellipsize(text, r.w - 30);
    const float labelWidth = shown.empty() ? 0.0f : ui::textWidth(shown) + 6;
    const float x = std::floor(r.x + (r.w - 14 - labelWidth) / 2);
    const float cy = std::floor(r.y + r.h / 2);
    drawIcon(cv, icon, x + 7, cy, iconColor);
    if (!shown.empty()) ui::drawText(cv, x + 20, cy - 8, shown, textColor);
    if (!tip.empty()) c.tooltip(r, tip);
    return clicked;
}

void EditorApp::Impl::log(const std::string& text, LogKind kind)
{
    console.push_back({ text, kind });
    if (console.size() > 600) console.erase(console.begin(), console.begin() + 100);
    consoleScroll = 0;
}

void EditorApp::Impl::status(const std::string& text, LogKind kind)
{
    statusText = text;
    statusKind = kind;
    statusUntil = time + 4;
}

void EditorApp::Impl::drawEditor()
{
    const float w = float(width), h = float(height);
    canvas->clear(ui.theme.background);
    compact = w < 760 || h < 480;
    if (compact)
    {
        const float top = 44, bar = h < 480 ? 38.0f : 46.0f;
        const Rect content{ 0, top, w, h - top - bar };
        // Inspektor najpierw (jak w układzie dużym): zatwierdzane pola trafiają do obiektu przed zmianą zaznaczenia
        if (pane == 2) drawInspector(content);
        if (!doc) return;
        if (pane == 0)
        {
            const Rect body{ 0, top + 34, w, content.h - 34 };
            drawCenter(body);
            drawCenterTabs({ 0, top, w, 34 });
        }
        else if (pane == 1) drawHierarchy(content);
        else if (pane == 3) drawFiles(content);
        else if (pane == 4) drawConsole(content);
        drawToolbarCompact({ 0, 0, w, top });
        drawPaneBar({ 0, h - bar, w, bar });
        return;
    }
    const float top = 48;
    const float left = std::floor(std::clamp(w * 0.175f, 184.0f, 260.0f));
    const float right = std::floor(std::clamp(w * 0.235f, 264.0f, 330.0f));
    const float bottom = std::floor(std::clamp(h * 0.21f, 112.0f, 200.0f));
    const float center = std::max(100.0f, w - left - right);
    const float tree = std::floor((h - top) * 0.58f);

    // Inspektor najpierw: zatwierdzane pola trafiają do obiektu, zanim zmieni się zaznaczenie
    drawInspector({ w - right, top, right, h - top });
    if (!doc) return;
    drawHierarchy({ 0, top, left, tree });
    drawFiles({ 0, top + tree, left, h - top - tree });
    const Rect content{ left, top + 34, center, h - top - 34 - bottom };
    drawCenter(content);
    drawCenterTabs({ left, top, center, 34 });
    drawConsole({ left, h - bottom, center, bottom });
    drawToolbar({ 0, 0, w, top });

    const Color line = ui.theme.border;
    canvas->fillRect({ left - 1, top, 1, h - top }, line);
    canvas->fillRect({ w - right, top, 1, h - top }, line);
    canvas->fillRect({ 0, top + tree - 1, left - 1, 1 }, line);
}

// Telefon: pasek narzędzi z najważniejszymi przyciskami, reszta w menu "Więcej"
void EditorApp::Impl::drawToolbarCompact(Rect r)
{
    if (!doc) return;
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panelHeader);
    c.fillRect({ r.x, r.y + r.h - 1, r.w, 1 }, ui.theme.border);
    drawLogo(c, 4, 4, 36);
    const float bh = 36, y = r.y + 4, bw = 40, sp = 4;
    float x = r.x + r.w - 4;
    x -= bw;
    if (button(ui, "toolbar.more", { x, y, bw, bh }, "...")) moreMenu();
    x -= 68 + sp;
    const Color widget = ui.theme.widget, hover = ui.theme.widgetHover;
    ui.theme.widget = playing() ? Color{ 150, 52, 58 } : Color{ 47, 125, 70 };
    ui.theme.widgetHover = playing() ? Color{ 182, 64, 74 } : Color{ 54, 143, 81 };
    if (iconButton(ui, "toolbar.play", { x, y, 68, bh }, playing() ? Icon::Stop : Icon::Play, playing() ? "Stop" : "Graj",
            "", true, { 255, 255, 255 }))
    {
        if (playing()) stopPlay();
        else later.push_back({ 2, [this] { startPlay(); } });
    }
    ui.theme.widget = widget;
    ui.theme.widgetHover = hover;
    const bool canUndo = !playing() && (!doc->scene().undo.empty() || !doc->project().undo.empty() || doc->scene().pending());
    const bool canRedo = !playing() && (!doc->scene().redo.empty() || !doc->project().redo.empty());
    x -= bw + sp;
    if (iconButton(ui, "toolbar.redo", { x, y, bw, bh }, Icon::Redo, "", "", canRedo)) redo();
    x -= bw + sp;
    if (iconButton(ui, "toolbar.undo", { x, y, bw, bh }, Icon::Undo, "", "", canUndo)) undo();
    x -= bw + sp;
    if (iconButton(ui, "toolbar.save", { x, y, bw, bh }, Icon::Save, "", "", true, doc->dirty() ? ui.theme.accent : ui.theme.text))
        later.push_back({ 2, [this] { this->save(); } });
    const float nameX = 44, room = x - nameX - 6;
    if (room > 40)
    {
        ui::drawText(c, nameX, 6, fitText(doc->name() + (doc->dirty() ? " *" : ""), room), ui.theme.text);
        const bool showStatus = time < statusUntil;
        const Color sc = statusKind == LogKind::Error ? ui.theme.error : statusKind == LogKind::Success ? ui.theme.success : ui.theme.textDim;
        ui::drawText(c, nameX, 24, fitText(showStatus ? statusText : "Silnik 2D Predator", room, ui::SmallSize),
            showStatus ? sc : ui.theme.textDim, ui::SmallSize);
    }
}

void EditorApp::Impl::moreMenu()
{
    std::vector<DialogButton> b;
    b.push_back({ "restart", "Uruchom od nowa", [this] { if (playing()) restartPlay(); } });
    b.push_back({ "newscene", "Nowa scena", [this] { openModal(Modal::NewScene); } });
    b.push_back({ "tool.tiles", "Malowanie kafelków", [this] { openTool(CenterTab::Tiles); } });
    b.push_back({ "tool.anim", "Edytor animacji", [this] { openTool(CenterTab::Anim); } });
    b.push_back({ "tool.particles", "Edytor cząsteczek", [this] { openTool(CenterTab::Particles); } });
    if (!host) b.push_back({ "export", "Eksport WWW", [this] { later.push_back({ 2, [this] { exportDialog(); } }); } });
#if defined(__EMSCRIPTEN__)
    b.push_back({ "download", "Pobierz projekt (.wnpack)", [this] { later.push_back({ 2, [this] { downloadProject(); } }); } });
#endif
    b.push_back({ "help", "Pomoc", [this] { openModal(Modal::Help); } });
    if (!host) b.push_back({ "projects", "Lista projektów", [this] { later.push_back({ 2, [this] { closeProject(); } }); } });
    b.push_back({ "cancel", "Zamknij", {} });
    ask("Więcej", "", std::move(b));
}

void EditorApp::Impl::drawPaneBar(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panelHeader);
    c.fillRect({ r.x, r.y, r.w, 1 }, ui.theme.border);
    static const char* names[5] = { "Scena", "Obiekty", "Własności", "Pliki", "Konsola" };
    static const Icon icons[5] = { Icon::Scene, Icon::Copy, Icon::Star, Icon::Folder, Icon::Script };
    const float w = std::floor(r.w / 5);
    for (int i = 0; i < 5; i++)
    {
        const Rect b{ r.x + i * w, r.y + 1, w, r.h - 1 };
        if (toggle(ui, std::string("pane.") + std::to_string(i), { b.x + 2, b.y + 3, b.w - 4, b.h - 6 }, "", pane == i))
        {
            pane = i;
            ui.clearFocus();
        }
        const Color col = pane == i ? Color{ 255, 255, 255 } : ui.theme.textDim;
        drawIcon(c, icons[i], b.x + b.w / 2, b.y + 14, col);
        const std::string label = fitText(names[i], b.w - 4, ui::SmallSize);
        ui::drawText(c, std::floor(b.x + (b.w - ui::textWidth(label, ui::SmallSize)) / 2), b.y + b.h - 20, label, col, ui::SmallSize);
    }
}

void EditorApp::Impl::drawToolbar(Rect r)
{
    if (!doc) return;
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panelHeader);
    c.fillRect({ r.x, r.y + r.h - 1, r.w, 1 }, ui.theme.border);
    drawLogo(c, 8, 6, 36);

#if defined(__EMSCRIPTEN__)
    const bool web = true;
#else
    const bool web = false;
#endif
    const bool wide = r.w >= 1360;
    const bool medium = r.w >= 1040;
    const float small = 32, play = 88, gap = 12, sp = 4;
    const float save = medium ? 90 : small;
    const float restart = wide ? 100 : small;
    const float scene = wide ? 122 : small;
    const float exporting = medium ? 142 : 76;
    const float windows = host ? 0.0f : 152.0f; // eksport .exe nie ma sensu w ramce Predatora
    const float download = wide ? 148 : small;
    const float help = wide ? 82 : small;
    const float projects = wide ? 96 : small;
    float total = save + small * 2 + sp * 2 + gap + play + sp + restart + gap + scene + sp + exporting + sp + windows + sp + help + sp +
        projects;
    if (web) total += download + sp;
    if (host) total -= projects + sp + sp + exporting + sp; // bez listy projektów i bez eksportu (publikuje Predator)

    float x = std::floor(r.x + r.w - total - 8);
    const float y = r.y + 8, bh = 32;
    const std::string name = doc->name() + (doc->dirty() ? " *" : "");
    const float nameWidth = x - 60;
    if (nameWidth > 30)
    {
        ui::drawText(c, 52, 8, fitText(name, nameWidth), ui.theme.text);
        const bool showStatus = time < statusUntil;
        const bool lost = unpersisted.count(doc->directory()) != 0;
        const Color sc = statusKind == LogKind::Error ? ui.theme.error : statusKind == LogKind::Success ? ui.theme.success : ui.theme.textDim;
        const std::string idle = lost ? "NIE zapisano w przeglądarce!" : doc->dirty() ? "niezapisane zmiany" : "Silnik 2D Predator";
        ui::drawText(c, 52, 25, fitText(showStatus ? statusText : idle, nameWidth, ui::SmallSize),
            showStatus ? sc : lost ? ui.theme.error : ui.theme.textDim, ui::SmallSize);
    }

    if (iconButton(ui, "toolbar.save", { x, y, save, bh }, Icon::Save, medium ? "Zapisz" : "", "Zapisz wszystko (Ctrl+S)", true,
            doc->dirty() ? ui.theme.accent : ui.theme.text))
        later.push_back({ 2, [this] { this->save(); } });
    x += save + sp;
    const bool canUndo = !playing() && (!doc->scene().undo.empty() || !doc->project().undo.empty() || doc->scene().pending());
    const bool canRedo = !playing() && (!doc->scene().redo.empty() || !doc->project().redo.empty());
    if (iconButton(ui, "toolbar.undo", { x, y, small, bh }, Icon::Undo, "", "Cofnij (Ctrl+Z)", canUndo)) undo();
    x += small + sp;
    if (iconButton(ui, "toolbar.redo", { x, y, small, bh }, Icon::Redo, "", "Ponów (Ctrl+Y)", canRedo)) redo();
    x += small + gap;

    const Color widget = ui.theme.widget, hover = ui.theme.widgetHover;
    ui.theme.widget = playing() ? Color{ 150, 52, 58 } : Color{ 47, 125, 70 };
    ui.theme.widgetHover = playing() ? Color{ 182, 64, 74 } : Color{ 54, 143, 81 };
    if (iconButton(ui, "toolbar.play", { x, y, play, bh }, playing() ? Icon::Stop : Icon::Play, playing() ? "Stop" : "Graj",
            playing() ? "Zatrzymaj grę (F5)" : "Uruchom grę (F5)", true, { 255, 255, 255 }))
    {
        if (playing()) stopPlay();
        else later.push_back({ 2, [this] { startPlay(); } });
    }
    ui.theme.widget = widget;
    ui.theme.widgetHover = hover;
    x += play + sp;
    if (iconButton(ui, "toolbar.restart", { x, y, restart, bh }, Icon::Restart, wide ? "Od nowa" : "", "Uruchom od nowa (F6)", playing()))
        restartPlay();
    x += restart + gap;

    if (iconButton(ui, "toolbar.newscene", { x, y, scene, bh }, Icon::Plus, wide ? "Nowa scena" : "", "Nowa scena"))
        openModal(Modal::NewScene);
    x += scene + sp;
    if (!host)
    {
        if (iconButton(ui, "toolbar.export", { x, y, exporting, bh }, Icon::Export, medium ? "Eksport WWW" : "WWW", "Eksportuj grę do przeglądarki"))
            later.push_back({ 2, [this] { exportDialog(); } });
        x += exporting + sp;
    }
    if (!host)
    {
        ui.theme.widget = { 74, 74, 80 };
        ui.theme.widgetHover = { 90, 90, 97 };
        if (iconButton(ui, "toolbar.exportwin", { x, y, windows, bh }, Icon::Window, "Eksport Windows",
                "Zrób z gry samodzielny plik .exe", true, { 255, 255, 255 }))
            later.push_back({ 2, [this] { windowsExportDialog(); } });
        ui.theme.widget = widget;
        ui.theme.widgetHover = hover;
        x += windows + sp;
    }
    if (web)
    {
        if (iconButton(ui, "toolbar.download", { x, y, download, bh }, Icon::Download, wide ? "Pobierz projekt" : "",
                "Pobierz projekt na dysk (.wnpack)"))
            later.push_back({ 2, [this] { downloadProject(); } });
        x += download + sp;
    }
    if (iconButton(ui, "toolbar.help", { x, y, help, bh }, Icon::Help, wide ? "Pomoc" : "", "Ściąga skryptów i skróty (F1)"))
        openModal(Modal::Help);
    x += help + sp;
    if (!host && iconButton(ui, "toolbar.projects", { x, y, projects, bh }, Icon::Home, wide ? "Projekty" : "", "Wróć do listy projektów"))
        later.push_back({ 2, [this] { closeProject(); } });
}
