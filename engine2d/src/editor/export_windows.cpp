// "Eksport Windows": okno z ustawieniami, zapis projektu, wywołanie runtime::exportWindows i wynik.
#if defined(_WIN32)
#include <windows.h>
#include <shellapi.h>
#endif
#include "app.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <filesystem>

using namespace wn;
using namespace wn::editor;

namespace
{
    void openFolder(const std::string& directory)
    {
#if defined(_WIN32)
        const std::wstring path = std::filesystem::u8path(directory).make_preferred().wstring();
        ShellExecuteW(nullptr, L"open", path.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
#else
        (void)directory;
#endif
    }
}

std::string EditorApp::Impl::windowsPlayer() const
{
    return joinPath(normalizePath(executableDirectory()), "player/waternelo-game.exe");
}

void EditorApp::Impl::windowsExportDialog()
{
    if (!doc) return;
    openModal(Modal::ExportWindows);
    std::string name = sanitizeFileName(doc->name());
    if (name.empty()) name = "gra";
    dialogField = joinPath(doc->directory(), "export/" + name + ".exe");
}

void EditorApp::Impl::runWindowsExport(const std::string& outInput)
{
    if (!doc) return;
    std::string out = trim(outInput);
    if (out.size() >= 2 && out.front() == '"' && out.back() == '"') out = out.substr(1, out.size() - 2);
    if (out.empty())
    {
        dialogError = "Podaj nazwę pliku .exe.";
        return;
    }
    out = absolutePath(normalizePath(out));
    std::string lowered = out;
    for (char& ch : lowered)
        if (ch >= 'A' && ch <= 'Z') ch = char(ch - 'A' + 'a');
    if (!endsWith(lowered, ".exe")) out += ".exe";
    if (isDirectory(out))
    {
        dialogError = "To jest folder. Podaj nazwę pliku .exe.";
        return;
    }
    const std::string player = windowsPlayer();
    if (!fileExists(player))
    {
        closeModal();
        const std::string message = "Brakuje odtwarzacza gier:\n" + player +
            "\n\nUruchom edytor z folderu dist (zbudowanego przez build.bat), w którym obok programu jest folder "
            "\"player\" z plikiem waternelo-game.exe.";
        log("Eksport Windows nieudany: brak pliku " + player, LogKind::Error);
        ask("Eksport nieudany", message, { { "ok", "OK", {} } });
        return;
    }
    closeModal();
    save([this, out, player] {
        status("Eksportuję...");
        std::string error;
        if (!runtime::exportWindows(doc->directory(), out, player, error))
        {
            log("Eksport Windows nieudany: " + error, LogKind::Error);
            status("Eksport nieudany", LogKind::Error);
            ask("Eksport nieudany", error, { { "ok", "OK", {} } });
            return;
        }
        log("Wyeksportowano grę: " + out, LogKind::Success);
        status("Gra wyeksportowana", LogKind::Success);
        const std::string folder = parentPath(out);
        ask("Gotowe!",
            "Gra jest w pliku:\n" + out + "\n\nTen jeden plik wystarczy, żeby uruchomić grę na innym komputerze z Windows. "
            "Obok leży plik z licencjami czcionek - dołącz go, gdy udostępniasz grę.",
            { { "folder", "Otwórz folder", [folder] { openFolder(folder); } }, { "ok", "OK", {} } });
    });
}

void EditorApp::Impl::drawWindowsExport(Rect box)
{
    Canvas& c = *canvas;
    ui::Context& o = overlay;
    const InputState& in = o.input();
    const float x = box.x + 20, iw = box.w - 40;
    float y = box.y + 48;
    const float by = box.y + box.h - 48;
#if defined(__EMSCRIPTEN__)
    for (const std::string& line : ui::wrapLines(
             "Pliku .exe nie da się zbudować w przeglądarce - eksport na Windows wymaga wersji edytora na Windows.\n\n"
             "Pobierz projekt (.wnpack), otwórz go w edytorze na komputerze i kliknij \"Eksport Windows\" "
             "(albo użyj polecenia waternelo export-windows).", iw))
    {
        ui::drawText(c, x, y, line, o.theme.text);
        y += 19;
    }
    if (button(o, "dialog.cancel", { box.x + box.w - 120, by, 100, 32 }, "Zamknij") || in.wasPressed(Key::Escape))
    {
        closeModal();
        return;
    }
    if (button(o, "dialog.ok", { box.x + box.w - 128 - 190, by, 190, 32 }, "Pobierz projekt"))
    {
        closeModal();
        later.push_back({ 1, [this] { downloadProject(); } });
    }
#else
    if (!doc)
    {
        closeModal();
        return;
    }
    JsonDoc& project = doc->project();
    const std::string prefix = "export." + std::to_string(generation) + ".";
    ui::drawText(c, x, y, "Powstanie jeden samodzielny plik .exe z grą. Zmiany zostaną najpierw zapisane.", o.theme.textDim,
        ui::SmallSize);
    y += 26;
    ui::drawText(c, x, y, "Plik wynikowy", o.theme.textDim);
    y += 20;
    hooks::record("dialog.field", { x, y, iw, 30 });
    const bool enter = in.wasPressed(Key::Enter); // pole "zjada" Enter, więc sprawdzamy przed nim
    const bool submit = o.textField(prefix + "field", { x, y, iw, 30 }, dialogField) && enter;
    y += 42;
    const float label = 110;
    ui::drawText(c, x, y + 6, "Ikona (PNG)", o.theme.textDim);
    {
        std::vector<std::string> items{ "(domyślna)" };
        const std::string current = project.data["icon"].asString();
        int index = 0;
        std::vector<std::string> images_ = doc->imagePaths();
        if (!current.empty() && std::find(images_.begin(), images_.end(), current) == images_.end()) images_.push_back(current);
        for (const std::string& path : images_)
        {
            items.push_back(path);
            if (path == current) index = int(items.size()) - 1;
        }
        const Rect r{ x + label, y, iw - label - 40, 28 };
        hooks::record("export.icon", r);
        if (project.editable() && o.dropdown(prefix + "icon", r, index, items))
        {
            if (index == 0) project.data.erase("icon");
            else project.data.set("icon", items[size_t(index)]);
            project.touch();
        }
        const Rect frame{ x + iw - 32, y - 2, 32, 32 };
        c.fillRoundRect(frame, 5, { 9, 15, 24, 255 });
        if (Image* img = image(project.data["icon"].asString()))
            c.blit(*img, { 0, 0, float(img->width), float(img->height) }, { frame.x + 2, frame.y + 2, 28, 28 });
        else drawLogo(c, frame.x + 2, frame.y + 2, 28);
    }
    y += 38;
    {
        bool full = project.data["fullscreen"].asBool(false);
        const Rect r{ x + label, y, iw - label, 24 };
        hooks::record("export.fullscreen", r);
        ui::drawText(c, x, y + 4, "Ekran", o.theme.textDim);
        if (o.checkbox(prefix + "fullscreen", r, "Start na pełnym ekranie", full) && project.editable())
        {
            if (full) project.data.set("fullscreen", true);
            else project.data.erase("fullscreen");
            project.touch();
        }
    }
    y += 34;
    const std::string chosenFont = project.data["font"].asString();
    ui::drawText(c, x, y, "Czcionka", o.theme.textDim);
    ui::drawText(c, x + label, y, chosenFont.empty() ? std::string("domyślna (zmienisz w ustawieniach projektu)") : fontTitle(chosenFont),
        o.theme.text);
    if (!dialogError.empty()) ui::drawText(c, x, by - 26, ui::ellipsize(dialogError, iw), o.theme.error);
    if (button(o, "dialog.cancel", { box.x + box.w - 120, by, 100, 32 }, "Anuluj") || (in.wasPressed(Key::Escape) && !o.wantsKeyboard()))
    {
        closeModal();
        return;
    }
    if (button(o, "dialog.ok", { box.x + box.w - 128 - 190, by, 190, 32 }, "Zapisz i eksportuj") || submit)
    {
        runWindowsExport(dialogField);
    }
#endif
}
