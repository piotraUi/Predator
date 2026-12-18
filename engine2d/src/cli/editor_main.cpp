// Program edytora: okienkowy na Windows, strona WWW w Emscripten.
#include "wn/editor.h"
#include "wn/platform.h"

#include "../editor/common.h"

#include <cstdio>
#include <exception>
#include <filesystem>
#include <string>
#include <system_error>

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#endif

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
extern "C"
{
    // Testy przeglądarkowe (scripts/e2e): prostokąt widżetu z ostatniej klatki jako "x,y,w,h" (puste, gdy brak)
    EMSCRIPTEN_KEEPALIVE const char* wn_editor_widget(const char* id)
    {
        static std::string text;
        wn::Rect r;
        text.clear();
        if (wn::editor::hooks::find(id, r))
            text = std::to_string(r.x) + "," + std::to_string(r.y) + "," + std::to_string(r.w) + "," + std::to_string(r.h);
        return text.c_str();
    }
}
#endif

namespace
{
    int startEditor(const std::string& project)
    {
        // na stercie: w przeglądarce runApplication nie wraca, a aplikacja musi żyć dalej
        auto* app = new wn::editor::EditorApp(project);
        const int code = wn::runApplication(*app, app->windowConfig());
#ifndef __EMSCRIPTEN__
        delete app;
#endif
        return code;
    }
}

#ifdef _WIN32
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int)
{
    try
    {
        std::string project;
        int count = 0;
        wchar_t** args = CommandLineToArgvW(GetCommandLineW(), &count);
        if (args && count > 1 && args[1][0])
        {
            std::error_code ec;
            const std::filesystem::path given(args[1]);
            const std::filesystem::path full = std::filesystem::absolute(given, ec);
            project = (ec ? given : full).u8string();
        }
        if (args) LocalFree(args);
        return startEditor(project);
    }
    catch (const std::exception& e)
    {
        const std::wstring text = std::filesystem::u8path(std::string("Edytor napotkał błąd: ") + e.what()).wstring();
        MessageBoxW(nullptr, text.c_str(), L"Waternelo", MB_OK | MB_ICONERROR);
        return 1;
    }
}
#else
int main(int argc, char** argv)
{
    try
    {
        return startEditor(argc > 1 ? argv[1] : "");
    }
    catch (const std::exception& e)
    {
        std::fprintf(stderr, "Edytor napotkał błąd: %s\n", e.what());
        return 1;
    }
}
#endif
