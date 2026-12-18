// Program edytora: okienkowy na Windows, strona WWW w Emscripten.
#include "wn/editor.h"
#include "wn/platform.h"

#include <cstdio>
#include <exception>
#include <filesystem>
#include <string>
#include <system_error>

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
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
