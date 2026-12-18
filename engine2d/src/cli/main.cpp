// Program "waternelo": wiersz poleceń silnika.
#include "wn/editor.h"
#include "wn/mcp.h"
#include "wn/platform.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include "../mcp/support.h"
#include "game_names.h"

#include <atomic>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <filesystem>
#include <iostream>
#include <memory>
#include <streambuf>
#include <string>
#include <system_error>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <fcntl.h>
#include <io.h>
#else
#include <csignal>
#include <unistd.h>
#endif

namespace fs = std::filesystem;
namespace sp = wn::mcp::support;
using namespace wn;

namespace
{
    const char* const Help =
        "Waternelo - silnik gier 2D\n"
        "\n"
        "Użycie: waternelo [polecenie] [opcje]\n"
        "\n"
        "Bez polecenia otwiera edytor.\n"
        "\n"
        "  new <katalog> [--template empty|platformer|topdown|shooter|menu]\n"
        "                          tworzy nowy projekt\n"
        "  run <katalog>           uruchamia grę\n"
        "  edit [katalog]          otwiera edytor\n"
        "  check <katalog>         sprawdza projekt (kod wyjścia 1, gdy są błędy)\n"
        "  screenshot <katalog> <obraz.png> [--frames N]\n"
        "                          uruchamia grę bez okna i zapisuje zrzut ekranu\n"
        "  export-web <katalog> <wyjście>\n"
        "                          eksportuje grę do przeglądarki\n"
        "  export-windows <katalog> [plik.exe]\n"
        "                          eksportuje grę do jednego pliku .exe (domyślnie <katalog>/export/<Nazwa>.exe)\n"
        "  serve <katalog> [--port N] [--no-open]\n"
        "                          udostępnia grę pod http://127.0.0.1 (projekt albo gotowy eksport)\n"
        "  install [--mcp]         instaluje skille dla Claude Code (--mcp: włącza też serwer MCP)\n"
        "  uninstall [--mcp]       usuwa skille \"waternelo*\" (--mcp: wyłącza też serwer MCP)\n"
        "  mcp [--root katalog]    serwer MCP na stdio (domyślnie w bieżącym katalogu)\n"
        "  mcp enable [--root katalog] [--dry-run]\n"
        "                          dodaje serwer MCP do Claude Code (domyślnie Dokumenty/Waternelo)\n"
        "  mcp disable [--dry-run] usuwa serwer MCP z Claude Code\n"
        "  help, version\n";

    int fail(const std::string& message)
    {
        std::fprintf(stderr, "Błąd: %s\n", message.c_str());
        return 1;
    }

    int usage(const std::string& message)
    {
        std::fprintf(stderr, "Błąd: %s\nUruchom \"waternelo help\", aby zobaczyć pomoc.\n", message.c_str());
        return 2;
    }

    struct Arguments
    {
        std::vector<std::string> positional;
        std::string templateName = "empty", root;
        int frames = 60, port = -1;
        bool mcp = false, dryRun = false, noOpen = false;
    };

    bool parseNumber(const std::string& text, int low, int high, int& out)
    {
        if (text.empty() || text.size() > 9) return false;
        for (char c : text) if (c < '0' || c > '9') return false;
        out = std::atoi(text.c_str());
        return out >= low && out <= high;
    }

    // 'allowed' to lista opcji dozwolonych dla polecenia, rozdzielonych i otoczonych spacjami
    bool parseArguments(const std::vector<std::string>& input, size_t from, const std::string& allowed,
                        Arguments& out, std::string& error)
    {
        for (size_t i = from; i < input.size(); i++)
        {
            std::string a = input[i];
            if (a.size() < 3 || a.compare(0, 2, "--") != 0) { out.positional.push_back(a); continue; }
            std::string value;
            bool hasValue = false;
            const size_t equals = a.find('=');
            if (equals != std::string::npos) { value = a.substr(equals + 1); a.resize(equals); hasValue = true; }
            if (allowed.find(" " + a + " ") == std::string::npos) { error = "Nieznana opcja: " + a; return false; }
            if (a == "--mcp" || a == "--dry-run" || a == "--no-open")
            {
                if (hasValue) { error = "Opcja " + a + " nie przyjmuje wartości."; return false; }
                if (a == "--mcp") out.mcp = true;
                else if (a == "--dry-run") out.dryRun = true;
                else out.noOpen = true;
                continue;
            }
            if (!hasValue)
            {
                if (i + 1 >= input.size()) { error = "Brak wartości opcji " + a; return false; }
                value = input[++i];
            }
            if (a == "--template") out.templateName = value;
            else if (a == "--root")
            {
                if (value.empty()) { error = "Pusta wartość --root."; return false; }
                out.root = value;
            }
            else if (a == "--frames")
            {
                if (!parseNumber(value, 1, 36000, out.frames)) { error = "--frames: podaj liczbę od 1 do 36000."; return false; }
            }
            else if (a == "--port")
            {
                if (!parseNumber(value, 0, 65535, out.port)) { error = "--port: podaj liczbę od 0 do 65535."; return false; }
            }
        }
        return true;
    }

    std::string exeDirectory()
    {
        return executableDirectory();
    }

    std::string playerDirectory()
    {
        const std::string custom = sp::environmentVariable("WATERNELO_WEB");
        return custom.empty() ? joinPath(exeDirectory(), "web") : sp::absolutePath(custom);
    }

    bool requireProject(const std::string& dir)
    {
        if (!isDirectory(dir)) { fail("Nie ma takiego katalogu: " + dir); return false; }
        if (!fileExists(joinPath(dir, "project.json"))) { fail("To nie jest projekt Waternelo (brak project.json): " + dir); return false; }
        return true;
    }

    void printLog(const std::vector<runtime::LogLine>& log)
    {
        for (const auto& line : log) std::fprintf(line.isError ? stderr : stdout, "%s\n", line.text.c_str());
    }

    int openEditor(const std::string& project)
    {
        const std::string dir = project.empty() ? "" : sp::absolutePath(project);
        if (!dir.empty() && !isDirectory(dir)) return fail("Nie ma takiego katalogu: " + dir);
#ifdef _WIN32
        // osobny program okienkowy, żeby konsola nie musiała zostać otwarta
        const std::string editor = joinPath(exeDirectory(), "waternelo-editor.exe");
        if (fileExists(editor))
        {
            std::string line = sp::quoteWindowsArgument(editor);
            if (!dir.empty()) line += " " + sp::quoteWindowsArgument(dir);
            const std::wstring application = fs::u8path(editor).wstring();
            std::wstring wide = fs::u8path(line).wstring();
            STARTUPINFOW startup{};
            startup.cb = sizeof startup;
            PROCESS_INFORMATION process{};
            if (CreateProcessW(application.c_str(), &wide[0], nullptr, nullptr, FALSE, DETACHED_PROCESS,
                               nullptr, nullptr, &startup, &process))
            {
                CloseHandle(process.hThread);
                CloseHandle(process.hProcess);
                return 0;
            }
        }
#endif
        auto app = std::make_unique<editor::EditorApp>(dir);
        return runApplication(*app, app->windowConfig());
    }

    int commandNew(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        std::string error, all;
        bool known = false;
        for (const std::string& name : runtime::templateNames())
        {
            all += (all.empty() ? "" : ", ") + name;
            known = known || name == a.templateName;
        }
        if (!known) return fail("Nieznany szablon \"" + a.templateName + "\". Dostępne: " + all);
        if (!runtime::createProject(dir, a.templateName, error)) return fail(error);
        std::printf("Utworzono projekt: %s (szablon %s)\nUruchom: waternelo run \"%s\"\n",
                    dir.c_str(), a.templateName.c_str(), a.positional[0].c_str());
        return 0;
    }

    int commandRun(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        if (!requireProject(dir)) return 1;
        auto app = std::make_unique<runtime::GameApp>(dir);
        if (!app->ok()) return fail(app->error());
        return runApplication(*app, app->windowConfig());
    }

    int commandCheck(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        if (!isDirectory(dir)) return fail("Nie ma takiego katalogu: " + dir);
        const auto diagnostics = runtime::checkProject(dir);
        int errors = 0;
        for (const auto& d : diagnostics)
        {
            errors += d.isError ? 1 : 0;
            std::string where = d.file;
            if (d.line > 0) where += ":" + std::to_string(d.line);
            std::printf("%s %s: %s\n", d.isError ? "BŁĄD " : "UWAGA", where.c_str(), d.message.c_str());
        }
        if (diagnostics.empty()) std::printf("Projekt wygląda poprawnie.\n");
        else std::printf("Błędy: %d, ostrzeżenia: %d\n", errors, int(diagnostics.size()) - errors);
        return errors ? 1 : 0;
    }

    int commandScreenshot(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        const std::string out = sp::absolutePath(a.positional[1]);
        if (!requireProject(dir)) return 1;
        const runtime::HeadlessResult result = runtime::runHeadless(dir, a.frames, {});
        printLog(result.log);
        if (!result.screen.empty())
        {
            if (!writeFile(out, encodePng(result.screen))) return fail("Nie można zapisać: " + out);
            std::printf("Zapisano zrzut (%dx%d, klatek: %d): %s\n", result.screen.width, result.screen.height,
                        result.framesRun, out.c_str());
        }
        if (!result.ok) return fail(result.error);
        if (result.screen.empty()) return fail("Gra nie wygenerowała obrazu.");
        return 0;
    }

    int commandExport(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        const std::string out = sp::absolutePath(a.positional[1]);
        if (!requireProject(dir)) return 1;
        std::error_code ec;
        if (fs::equivalent(fs::u8path(dir), fs::u8path(out), ec)) return fail("Katalog wyjściowy nie może być katalogiem projektu.");
        std::string error;
        if (!runtime::exportWeb(dir, out, playerDirectory(), error)) return fail(error);
        std::printf("Wyeksportowano do: %s\nPodgląd w przeglądarce: waternelo serve \"%s\"\n", out.c_str(), a.positional[1].c_str());
        return 0;
    }

    int commandExportWindows(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        if (!requireProject(dir)) return 1;
        std::string error, out;
        if (a.positional.size() > 1) out = sp::absolutePath(a.positional[1]);
        else
        {
            runtime::ProjectConfig project;
            if (!runtime::loadProjectConfig(dir, project, error)) return fail(error);
            out = joinPath(joinPath(dir, "export"), safeGameName(project.name) + ".exe");
        }
        if (!runtime::exportWindows(dir, out, sp::windowsPlayer(), error)) return fail(error);
        std::printf("Wyeksportowano grę: %s\nTen jeden plik wystarczy, aby zagrać. Obok zapisano plik z licencjami.\n", out.c_str());
        return 0;
    }

    std::atomic<bool> g_stop{ false };

#ifdef _WIN32
    HANDLE g_finished = nullptr;
    BOOL WINAPI onConsoleEvent(DWORD event)
    {
        g_stop = true;
        // przy zamykaniu okna Windows kończy proces po powrocie z tej funkcji - daj czas na sprzątanie
        if (event != CTRL_C_EVENT && event != CTRL_BREAK_EVENT && g_finished) WaitForSingleObject(g_finished, 4000);
        return TRUE;
    }
#else
    void onSignal(int) { g_stop = true; }
#endif

    int commandServe(const Arguments& a)
    {
        const std::string dir = sp::absolutePath(a.positional[0]);
        if (!isDirectory(dir)) return fail("Nie ma takiego katalogu: " + dir);
        const bool exported = !fileExists(joinPath(dir, "project.json")) &&
                              fileExists(joinPath(dir, "index.html")) && fileExists(joinPath(dir, "game.wnpack"));
        std::string served = dir, temporary, error;
        if (!exported)
        {
            if (!requireProject(dir)) return 1;
            std::error_code ec;
            const fs::path base = fs::temp_directory_path(ec);
            if (ec) return fail("Brak katalogu tymczasowego.");
            const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
#ifdef _WIN32
            const unsigned long pid = GetCurrentProcessId();
#else
            const unsigned long pid = static_cast<unsigned long>(getpid());
#endif
            const fs::path target = base / ("waternelo-serve-" + std::to_string(pid) + "-" + std::to_string(stamp));
            if (!fs::create_directory(target, ec) || ec) return fail("Nie można utworzyć katalogu tymczasowego.");
            temporary = target.u8string();
            served = temporary;
        }
        auto cleanup = [&]
        {
            std::string problem;
            if (!temporary.empty() && !sp::removeTree(temporary, problem)) std::fprintf(stderr, "Uwaga: %s\n", problem.c_str());
        };
        if (!temporary.empty() && !runtime::exportWeb(dir, temporary, playerDirectory(), error))
        {
            cleanup();
            return fail(error);
        }
#ifdef _WIN32
        g_finished = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        SetConsoleCtrlHandler(onConsoleEvent, TRUE);
#else
        std::signal(SIGINT, onSignal);
        std::signal(SIGTERM, onSignal);
#endif
        auto ready = [&](int port)
        {
            const std::string url = "http://127.0.0.1:" + std::to_string(port) + "/";
            std::printf("Gra dostępna pod adresem %s\nCtrl+C kończy serwer.\n", url.c_str());
            std::fflush(stdout);
#ifdef _WIN32
            if (!a.noOpen) ShellExecuteW(nullptr, L"open", fs::u8path(url).wstring().c_str(), nullptr, nullptr, SW_SHOWNORMAL);
#endif
        };
        auto stop = [] { return g_stop.load(); };
        bool ok = false;
        // bez --port próbujemy kolejnych portów od 8080
        if (a.port >= 0) ok = sp::serveDirectory(served, a.port, ready, stop, error);
        else
            for (int port = 8080; port < 8100 && !ok; port++) ok = sp::serveDirectory(served, port, ready, stop, error);
        cleanup();
#ifdef _WIN32
        if (g_finished) SetEvent(g_finished);
#endif
        return ok ? 0 : fail(error);
    }

    // --- Claude Code ---

    std::string defaultMcpRoot()
    {
#ifdef _WIN32
        wchar_t buffer[MAX_PATH] = {};
        if (FAILED(SHGetFolderPathW(nullptr, CSIDL_PERSONAL, nullptr, SHGFP_TYPE_CURRENT, buffer))) return std::string();
        return joinPath(sp::absolutePath(fs::path(buffer).u8string()), "Waternelo");
#else
        const std::string home = sp::environmentVariable("HOME");
        return home.empty() ? std::string() : joinPath(home, "Documents/Waternelo");
#endif
    }

    int runClaude(const std::vector<std::string>& arguments, bool dryRun)
    {
        std::string claude = sp::findClaude();
        if (claude.empty() && dryRun) claude = "claude";
        if (claude.empty())
            return fail("Nie znaleziono programu \"claude\" w PATH. Zainstaluj Claude Code i spróbuj ponownie.");
        sp::ProcessCommand command;
        std::string error;
        if (!sp::buildProcessCommand(claude, arguments, sp::environmentVariable("ComSpec"), command, error))
        {
            std::string manual = "claude";
            for (const std::string& argument : arguments) manual += " " + sp::quoteWindowsArgument(argument);
            return fail(error + "\nWykonaj ręcznie:\n  " + manual);
        }
        if (dryRun)
        {
            std::printf("%s\n", command.commandLine.c_str());
            return 0;
        }
        std::fflush(stdout);
        int code = 1;
        if (!sp::runProcess(command, code, error)) return fail(error);
        return code;
    }

    int mcpEnable(const Arguments& a)
    {
        std::string root = a.root.empty() ? defaultMcpRoot() : sp::absolutePath(a.root);
        if (!root.empty()) root = fs::u8path(root).make_preferred().u8string();
        if (root.empty()) return fail("Nie można ustalić katalogu Dokumenty - podaj --root.");
        if (!a.dryRun)
        {
            std::error_code ec;
            fs::create_directories(fs::u8path(root), ec);
            if (!isDirectory(root)) return fail("Nie można utworzyć katalogu: " + root);
        }
        const int code = runClaude(sp::claudeAddArguments(sp::executablePath(), root), a.dryRun);
        if (a.dryRun) return code;
        if (code != 0)
        {
            std::fprintf(stderr, "Nie udało się dodać serwera. Jeśli już istnieje, wykonaj najpierw: waternelo mcp disable\n");
            return code;
        }
        std::printf("Serwer MCP włączony. Katalog gier: %s\n", root.c_str());
        return 0;
    }

    int mcpDisable(const Arguments& a)
    {
        const int code = runClaude(sp::claudeRemoveArguments(), a.dryRun);
        if (code == 0 && !a.dryRun) std::printf("Serwer MCP wyłączony.\n");
        return code;
    }

    int commandInstall(const Arguments& a, bool remove)
    {
        const std::string config = sp::claudeConfigDir();
        if (config.empty()) return fail("Nie można ustalić katalogu konfiguracji Claude (ustaw CLAUDE_CONFIG_DIR).");
        const std::string skills = joinPath(config, "skills");
        std::vector<std::string> done, warnings;
        std::string error;
        const bool ok = remove ? sp::uninstallSkills(skills, done, warnings, error)
                               : sp::installSkills(joinPath(exeDirectory(), "skills"), skills, done, warnings, error);
        for (const std::string& name : done) std::printf("%s skill: %s\n", remove ? "Usunięto" : "Zainstalowano", name.c_str());
        for (const std::string& warning : warnings) std::fprintf(stderr, "Uwaga: %s\n", warning.c_str());
        if (!ok) return fail(error);
        if (remove && done.empty()) std::printf("Brak skilli Waternelo w: %s\n", skills.c_str());
        else std::printf("Katalog skilli: %s\n", skills.c_str());
        if (!a.mcp) return 0;
        return remove ? mcpDisable(a) : mcpEnable(a);
    }

    // Bufor wyjścia na własnym FILE* (serwer MCP ma wyłączność na prawdziwy stdout)
    class FileBuffer : public std::streambuf
    {
    public:
        explicit FileBuffer(std::FILE* file) : m_file(file) {}
    protected:
        int overflow(int c) override
        {
            if (c == traits_type::eof()) return 0;
            return std::fputc(c, m_file) == EOF ? traits_type::eof() : c;
        }
        std::streamsize xsputn(const char* data, std::streamsize size) override
        {
            return std::streamsize(std::fwrite(data, 1, size_t(size), m_file));
        }
        int sync() override { return std::fflush(m_file) == 0 ? 0 : -1; }
    private:
        std::FILE* m_file;
    };

    int mcpServe(const Arguments& a)
    {
        mcp::Options options;
        options.root = sp::absolutePath(a.root);
        options.webPlayer = playerDirectory();
        if (!isDirectory(options.root)) return fail("Katalog główny nie istnieje: " + options.root);

        // Wszystko, co ktokolwiek wypisze na stdout, trafia na stderr; protokół ma osobny deskryptor
        std::fflush(stdout);
#ifdef _WIN32
        _setmode(_fileno(stdin), _O_BINARY);
        const int copy = _dup(_fileno(stdout));
        if (copy < 0) return fail("Brak standardowego wyjścia.");
        _setmode(copy, _O_BINARY);
        std::FILE* protocol = _fdopen(copy, "wb");
        _dup2(_fileno(stderr), _fileno(stdout));
        SetStdHandle(STD_OUTPUT_HANDLE, GetStdHandle(STD_ERROR_HANDLE));
#else
        const int copy = dup(1);
        if (copy < 0) return fail("Brak standardowego wyjścia.");
        std::FILE* protocol = fdopen(copy, "wb");
        dup2(2, 1);
#endif
        if (!protocol) return fail("Brak standardowego wyjścia.");
        std::fprintf(stderr, "Serwer MCP Waternelo, katalog: %s\n", options.root.c_str());
        FileBuffer buffer(protocol);
        std::ostream out(&buffer);
        mcp::Server server(options);
        const int code = server.run(std::cin, out);
        std::fclose(protocol);
        return code;
    }

    int run(const std::vector<std::string>& args)
    {
        if (args.empty()) return openEditor("");
        const std::string command = args[0];
        if (command == "help" || command == "--help" || command == "-h" || command == "/?")
        {
            std::printf("%s", Help);
            return 0;
        }
        if (command == "version" || command == "--version")
        {
            std::printf("Waternelo 1.0.0\n");
            return 0;
        }
        for (size_t i = 1; i < args.size(); i++)
            if (args[i] == "--help" || args[i] == "-h") { std::printf("%s", Help); return 0; }

        Arguments a;
        std::string error;
        auto parse = [&](size_t from, const std::string& allowed, size_t low, size_t high)
        {
            if (!parseArguments(args, from, allowed, a, error)) return false;
            if (a.positional.size() < low) { error = "Za mało argumentów dla polecenia \"" + command + "\"."; return false; }
            if (a.positional.size() > high) { error = "Za dużo argumentów dla polecenia \"" + command + "\"."; return false; }
            for (const std::string& p : a.positional)
                if (p.empty()) { error = "Pusty argument."; return false; }
            return true;
        };

        if (command == "new") return parse(1, " --template ", 1, 1) ? commandNew(a) : usage(error);
        if (command == "run") return parse(1, "", 1, 1) ? commandRun(a) : usage(error);
        if (command == "edit") return parse(1, "", 0, 1) ? openEditor(a.positional.empty() ? "" : a.positional[0]) : usage(error);
        if (command == "check") return parse(1, "", 1, 1) ? commandCheck(a) : usage(error);
        if (command == "screenshot") return parse(1, " --frames ", 2, 2) ? commandScreenshot(a) : usage(error);
        if (command == "export-web") return parse(1, "", 2, 2) ? commandExport(a) : usage(error);
        if (command == "export-windows") return parse(1, "", 1, 2) ? commandExportWindows(a) : usage(error);
        if (command == "serve") return parse(1, " --port --no-open ", 1, 1) ? commandServe(a) : usage(error);
        if (command == "install") return parse(1, " --mcp --root ", 0, 0) ? commandInstall(a, false) : usage(error);
        if (command == "uninstall") return parse(1, " --mcp ", 0, 0) ? commandInstall(a, true) : usage(error);
        if (command == "mcp")
        {
            if (args.size() > 1 && args[1] == "enable")
                return parse(2, " --root --dry-run ", 0, 0) ? mcpEnable(a) : usage(error);
            if (args.size() > 1 && args[1] == "disable")
                return parse(2, " --dry-run ", 0, 0) ? mcpDisable(a) : usage(error);
            return parse(1, " --root ", 0, 0) ? mcpServe(a) : usage(error);
        }
        return usage("Nieznane polecenie: " + command);
    }
}

int main(int argc, char** argv)
{
    std::vector<std::string> args;
#ifdef _WIN32
    (void)argc;
    (void)argv;
    // argumenty w UTF-16, żeby polskie znaki w ścieżkach nie zależały od strony kodowej
    int count = 0;
    wchar_t** wide = CommandLineToArgvW(GetCommandLineW(), &count);
    if (!wide) return fail("Nie można odczytać argumentów.");
    for (int i = 1; i < count; i++) args.push_back(fs::path(wide[i]).u8string());
    LocalFree(wide);
    const UINT previous = GetConsoleOutputCP();
    SetConsoleOutputCP(CP_UTF8);
#else
    for (int i = 1; i < argc; i++) args.push_back(argv[i]);
#endif
    int code = 1;
    try { code = run(args); }
    catch (const std::exception& e) { code = fail(e.what()); }
#ifdef _WIN32
    std::fflush(stdout);
    std::fflush(stderr);
    if (previous) SetConsoleOutputCP(previous);
#endif
    return code;
}
