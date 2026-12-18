#pragma once
// Funkcje pomocnicze wspólne dla serwera MCP i CLI (wewnętrzne, nie część kontraktu include/wn).
#include <functional>
#include <string>
#include <vector>

namespace wn::mcp::support
{
    // --- ścieżki (UTF-8) ---

    // Sprawdza i normalizuje ścieżkę względną: '\' -> '/', bez "..", dysków, strumieni NTFS,
    // nazw urządzeń Windows i elementów zaczynających się od '.'. "." lub "./" daje pusty wynik.
    bool normalizeRelativePath(const std::string& input, std::string& out, std::string& error);
    // Jak wyżej, a dodatkowo pilnuje, że dowiązania (symlink, junction) nie wyprowadzają poza 'root'.
    // 'full' to root + ścieżka względna (cel nie musi istnieć).
    bool resolveInside(const std::string& root, const std::string& input, std::string& full, std::string& error);
    // false, gdy w drzewie 'dir' jest dowiązanie prowadzące poza 'root' (albo drzewo jest zbyt duże)
    bool treeStaysInside(const std::string& root, const std::string& dir, std::string& error);
    bool isLink(const std::string& path); // symlink albo junction (także zerwany)
    // Usuwa plik lub katalog z zawartością. Dowiązania usuwa, ale nigdy za nimi nie idzie
    // (std::filesystem::remove_all w MinGW kasuje zawartość celu junction).
    bool removeTree(const std::string& path, std::string& error);

    std::string absolutePath(const std::string& path);
    std::string sanitizeUtf8(const std::string& text); // błędne bajty -> U+FFFD

    // --- system ---
    std::string environmentVariable(const std::string& name); // pusty gdy brak
    std::string executablePath();
    // Odtwarzacz gier Windows: WATERNELO_PLAYER, <katalog programu>/player/ albo obok programu (katalog budowania)
    std::string windowsPlayer();

    // --- Claude Code ---
    // CLAUDE_CONFIG_DIR, a bez niej <USERPROFILE>/.claude (poza Windows: $HOME/.claude). Pusty gdy się nie da.
    std::string claudeConfigDir();
    bool isWaterneloSkillName(const std::string& name);
    // Kopiuje sourceDir/<waternelo*>/ do skillsDir/<nazwa>/ (zastępuje poprzednią wersję)
    bool installSkills(const std::string& sourceDir, const std::string& skillsDir,
                       std::vector<std::string>& done, std::vector<std::string>& warnings, std::string& error);
    bool uninstallSkills(const std::string& skillsDir, std::vector<std::string>& done,
                         std::vector<std::string>& warnings, std::string& error);

    // Cytowanie jednego argumentu zgodnie z regułami CommandLineToArgvW / CRT
    std::string quoteWindowsArgument(const std::string& argument);
    std::vector<std::string> claudeAddArguments(const std::string& exe, const std::string& root);
    std::vector<std::string> claudeRemoveArguments();

    struct ProcessCommand
    {
        std::string application; // pełna ścieżka uruchamianego programu
        std::string commandLine;
    };
    // Dla .exe uruchamia program wprost; dla .cmd/.bat przez cmd.exe (comspec), odrzucając argumenty,
    // których cmd.exe nie potraktowałby dosłownie.
    bool buildProcessCommand(const std::string& program, const std::vector<std::string>& arguments,
                             const std::string& comspec, ProcessCommand& out, std::string& error);
    // Szuka claude.exe / claude.cmd w katalogach z PATH (tylko bezwzględnych)
    std::string findClaude();
    // Uruchamia i czeka; false gdy nie udało się uruchomić. Bez powłoki (poza .cmd opisanym wyżej).
    bool runProcess(const ProcessCommand& command, int& exitCode, std::string& error);

    // --- HTTP ---
    struct HttpReply
    {
        int status = 200;
        std::string contentType;
        std::string filePath; // plik do wysłania, gdy status == 200
        bool headOnly = false;
    };
    std::string mimeType(const std::string& path);
    // 'request' to nagłówki żądania; serwowane są tylko pliki z 'directory', Host musi być lokalny
    HttpReply routeHttpRequest(const std::string& request, const std::string& directory, int port);
    // Serwer na 127.0.0.1. port 0 = dowolny wolny. 'onReady' dostaje faktyczny port.
    // Kończy się, gdy 'shouldStop' zwróci true (sprawdzane kilka razy na sekundę).
    bool serveDirectory(const std::string& directory, int port, const std::function<void(int)>& onReady,
                        const std::function<bool()>& shouldStop, std::string& error);
}
