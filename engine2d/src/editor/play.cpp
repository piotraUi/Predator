// Gra uruchomiona w widoku edytora.
#include "app.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <cstdlib>

using namespace wn;
using namespace wn::editor;

void EditorApp::Impl::startPlay()
{
    if (!doc || playing()) return;
    std::string directory = doc->directory();
    std::string error;
    doc->refresh();
    // Niezapisane zmiany: gramy na kopii, pliki użytkownika zostają nietknięte
    const bool preview = doc->dirty();
    if (preview)
    {
        previewDir = joinPath(tempDirectory(), "waternelo-podglad-" + uniqueSuffix());
        removeDirectoryTree(previewDir);
        if (!doc->writePreview(previewDir, error))
        {
            log(error, LogKind::Error);
            stopPlay();
            return;
        }
        // Zapisany stan gry (save/load) przechodzi do kopii
        Bytes saved;
        if (readFile(joinPath(directory, ".save.json"), saved)) writeFile(joinPath(previewDir, ".save.json"), saved);
        directory = previewDir;
    }
    playScene = doc->scenePath();
    auto next = std::make_unique<runtime::Game>();
    const bool loaded = next->load(directory, error, playScene);
    log(std::string("--- Start gry: ") + playScene + (preview ? " (z niezapisanymi zmianami) ---" : " ---"));
    runtimeErrorFile.clear();
    runtimeErrorLine = 0;
    logSeen = 0;
    if (!loaded)
    {
        for (auto& line : next->log()) log(line.text, line.isError ? LogKind::Error : LogKind::Game);
        if (next->log().empty()) log(error, LogKind::Error);
        status("Nie udało się uruchomić gry", LogKind::Error);
        stopPlay();
        return;
    }
    {
        std::lock_guard<std::mutex> lock(gameMutex);
        game = std::move(next);
    }
    gameImage = Image(std::max(1, game->config().width), std::max(1, game->config().height), { 0, 0, 0, 255 });
    gameRect = {};
    for (bool& b : gameButton) b = false;
    playFrames = 0;
    playTouch.configure(game->config().touch);
    tab = CenterTab::Scene;
    drag = ViewDrag{};
    ui.clearFocus();
    collectGameLog();
}

void EditorApp::Impl::stopPlay()
{
    {
        std::lock_guard<std::mutex> lock(gameMutex);
        if (game)
        {
            game.reset();
            log("--- Koniec gry ---");
        }
    }
    if (!previewDir.empty())
    {
        // Postępy zapisane przez grę wracają do projektu
        Bytes saved;
        if (doc && readFile(joinPath(previewDir, ".save.json"), saved)) writeFile(joinPath(doc->directory(), ".save.json"), saved);
        removeDirectoryTree(previewDir);
        previewDir.clear();
    }
}

void EditorApp::Impl::restartPlay()
{
    if (!doc) return;
    stopPlay();
    startPlay();
}

void EditorApp::Impl::updateGame()
{
    const InputState& in = ui.input();
    InputState g = in;
    auto drop = [&](Key k) { g.down[int(k)] = g.pressed[int(k)] = g.released[int(k)] = g.repeated[int(k)] = false; };
    drop(Key::F5);
    drop(Key::F6);
    drop(Key::F1);
    if (ui.wantsKeyboard())
    {
        for (int k = 0; k < int(Key::Count); k++) drop(Key(k));
        g.text.clear();
    }
    const bool inside = gameRect.w > 0 && ui.hovered(gameRect);
    for (int b = 0; b < 3; b++)
    {
        // Przycisk myszy należy do gry tylko wtedy, gdy wciśnięto go nad obrazem gry
        if (in.mousePressed[b]) gameButton[b] = inside && playFrames > 0;
        g.mousePressed[b] = in.mousePressed[b] && gameButton[b];
        g.mouseDown[b] = in.mouseDown[b] && gameButton[b];
        g.mouseReleased[b] = in.mouseReleased[b] && gameButton[b];
        if (in.mouseReleased[b]) gameButton[b] = false;
    }
    if (gameRect.w > 0 && gameRect.h > 0)
    {
        g.mouseX = (in.mouseX - gameRect.x) * float(game->config().width) / gameRect.w;
        g.mouseY = (in.mouseY - gameRect.y) * float(game->config().height) / gameRect.h;
    }
    if (!inside) g.wheel = 0;
    if (gameRect.w > 0 && gameRect.h > 0)
    {
        // Palce w układzie obrazu gry, a sterowanie ekranowe zamienia je na klawisze
        for (int i = 0; i < g.touchCount; i++)
        {
            g.touches[i].x = (g.touches[i].x - gameRect.x) * float(game->config().width) / gameRect.w;
            g.touches[i].y = (g.touches[i].y - gameRect.y) * float(game->config().height) / gameRect.h;
        }
        g = playTouch.process(g, game->config().width, game->config().height);
    }
    playFrames++;
    bool quitRequested = false;
    {
        std::lock_guard<std::mutex> lock(gameMutex);
        game->update(g, dt);
        quitRequested = game->wantsQuit();
    }
    collectGameLog();
    if (quitRequested)
    {
        log("Gra wywołała quit().");
        stopPlay();
    }
}

void EditorApp::Impl::collectGameLog()
{
    if (!game) return;
    const std::vector<runtime::LogLine>& lines = game->log();
    if (lines.size() < logSeen) logSeen = 0;
    for (size_t i = logSeen; i < lines.size(); i++)
    {
        const runtime::LogLine& line = lines[i];
        log(line.text, line.isError ? LogKind::Error : LogKind::Game);
        if (!line.isError) continue;
        // "scripts/x.wl:12: opis"
        const size_t ext = line.text.find(".wl:");
        if (ext == std::string::npos) continue;
        runtimeErrorFile = line.text.substr(0, ext + 3);
        runtimeErrorLine = std::atoi(line.text.c_str() + ext + 4);
        const size_t colon = line.text.find(": ", ext + 4);
        runtimeErrorMessage = colon == std::string::npos ? line.text : line.text.substr(colon + 2);
        status("Błąd skryptu - zobacz konsolę", LogKind::Error);
    }
    logSeen = lines.size();
}

void EditorApp::Impl::drawGame(Rect area)
{
    Canvas& c = *canvas;
    c.fillRect(area, { 5, 8, 13, 255 });
    const float gw = float(std::max(1, game->config().width)), gh = float(std::max(1, game->config().height));
    const Rect inner{ area.x + 8, area.y + 28, std::max(1.0f, area.w - 16), std::max(1.0f, area.h - 36) };
    float scale = std::min(inner.w / gw, inner.h / gh);
    // Całkowita skala daje ostre piksele, o ile nie zmniejsza zbytnio obrazu
    if (scale >= 1 && std::floor(scale) >= scale * 0.8f) scale = std::floor(scale);
    const float w = std::floor(gw * scale), h = std::floor(gh * scale);
    gameRect = { std::floor(inner.x + (inner.w - w) / 2), std::floor(inner.y + (inner.h - h) / 2), w, h };
    {
        std::lock_guard<std::mutex> lock(gameMutex);
        // Obraz gry ma tyle pikseli, ile zajmuje w oknie edytora
        const int pw = std::max(1, std::min(2560, int(std::lround(w * c.scaleX()))));
        const int ph = std::max(1, std::min(1440, int(std::lround(h * c.scaleY()))));
        if (gameImage.width != pw || gameImage.height != ph) gameImage = Image(pw, ph, { 0, 0, 0, 255 });
        Canvas target(gameImage, pw / gw, ph / gh);
        game->render(target);
        if (playTouch.visible(ui.input()) && !game->wantsTextInput()) playTouch.draw(target, int(gw), int(gh));
    }
    c.strokeRect({ gameRect.x - 2, gameRect.y - 2, gameRect.w + 4, gameRect.h + 4 }, { 74, 222, 128, 200 }, 2);
    c.blit(gameImage, { 0, 0, float(gameImage.width), float(gameImage.height) }, gameRect);
    c.fillCircle(area.x + 16, area.y + 14, 4, ui.theme.success);
    ui::drawText(c, area.x + 26, area.y + 6, fitText("Gra działa  -  F5 zatrzymuje, F6 od nowa", area.w - 34), ui.theme.textDim);
    hooks::record("game.view", gameRect);
}
