#include "support.h"
#include "wn/util.h"

#include <algorithm>
#include <cstdlib>
#include <filesystem>
#include <set>
#include <system_error>

#ifdef _WIN32
#include <windows.h>
#else
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace fs = std::filesystem;

namespace wn::mcp::support
{
    namespace
    {
        std::string toUtf8(const fs::path& p) { return p.u8string(); }

        std::string lowerAscii(std::string s)
        {
            for (char& c : s) if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
            return s;
        }

        bool isReservedDeviceName(const std::string& component)
        {
            std::string base = lowerAscii(component.substr(0, component.find('.')));
            while (!base.empty() && base.back() == ' ') base.pop_back();
            if (base == "con" || base == "prn" || base == "aux" || base == "nul" || base == "conin$" || base == "conout$")
                return true;
            if (base.size() >= 4 && (base.compare(0, 3, "com") == 0 || base.compare(0, 3, "lpt") == 0))
            {
                const std::string tail = base.substr(3);
                // także cyfry w indeksie górnym ¹²³
                if ((tail.size() == 1 && tail[0] >= '0' && tail[0] <= '9') ||
                    tail == "\xC2\xB9" || tail == "\xC2\xB2" || tail == "\xC2\xB3")
                    return true;
            }
            return false;
        }

#ifdef _WIN32
        std::wstring widen(const std::string& s)
        {
            if (s.empty()) return std::wstring();
            const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
            std::wstring w(size_t(n), L'\0');
            MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), &w[0], n);
            return w;
        }

        std::string narrow(const std::wstring& w)
        {
            if (w.empty()) return std::string();
            const int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), nullptr, 0, nullptr, nullptr);
            std::string s(size_t(n), '\0');
            WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), &s[0], n, nullptr, nullptr);
            return s;
        }
#endif

        // Prawdziwa ścieżka istniejącego pliku (po rozwinięciu wszystkich dowiązań).
        // std::filesystem w MinGW nie rozwija dowiązań, stąd WinAPI.
        bool finalPath(const fs::path& p, std::string& out)
        {
#ifdef _WIN32
            HANDLE h = CreateFileW(p.wstring().c_str(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                                   nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
            if (h == INVALID_HANDLE_VALUE) return false;
            std::wstring buffer(32768, L'\0');
            const DWORD n = GetFinalPathNameByHandleW(h, &buffer[0], DWORD(buffer.size()), FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
            CloseHandle(h);
            if (n == 0 || n >= buffer.size()) return false;
            buffer.resize(n);
            std::replace(buffer.begin(), buffer.end(), L'\\', L'/');
            while (!buffer.empty() && buffer.back() == L'/') buffer.pop_back();
            out = narrow(buffer);
            return true;
#else
            std::error_code ec;
            const fs::path c = fs::canonical(p, ec);
            if (ec) return false;
            out = toUtf8(c);
            while (!out.empty() && out.back() == '/') out.pop_back();
            return true;
#endif
        }

        // Czy 'path' to 'root' lub coś w środku; 'relative' dostaje resztę
        bool isWithin(const std::string& root, const std::string& path, std::string& relative)
        {
            relative.clear();
            if (path.size() < root.size()) return false;
#ifdef _WIN32
            const std::wstring a = widen(root), b = widen(path);
            if (b.size() < a.size() || CompareStringOrdinal(b.c_str(), int(a.size()), a.c_str(), int(a.size()), TRUE) != CSTR_EQUAL)
                return false;
#else
            if (path.compare(0, root.size(), root) != 0) return false;
#endif
            if (path.size() == root.size()) return true;
            if (path[root.size()] != '/') return false;
            relative = path.substr(root.size() + 1);
            return true;
        }

        enum class Presence { Exists, Missing, Unknown };
        Presence presence(const fs::path& p)
        {
#ifdef _WIN32
            if (GetFileAttributesW(p.wstring().c_str()) != INVALID_FILE_ATTRIBUTES) return Presence::Exists;
            const DWORD e = GetLastError();
            return e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND ? Presence::Missing : Presence::Unknown;
#else
            std::error_code ec;
            const auto s = fs::symlink_status(p, ec);
            if (s.type() == fs::file_type::not_found) return Presence::Missing;
            return ec ? Presence::Unknown : Presence::Exists;
#endif
        }
    }

    bool normalizeRelativePath(const std::string& input, std::string& out, std::string& error)
    {
        out.clear();
        if (input.empty()) { error = "Pusta ścieżka."; return false; }
        if (input.size() > 1024) { error = "Ścieżka jest zbyt długa."; return false; }
        std::string s = input;
        std::replace(s.begin(), s.end(), '\\', '/');
        for (unsigned char c : s)
        {
            if (c < 32 || c == ':' || c == '<' || c == '>' || c == '"' || c == '|' || c == '?' || c == '*')
            {
                error = "Niedozwolony znak w ścieżce: " + sanitizeUtf8(input);
                return false;
            }
        }
        if (sanitizeUtf8(s) != s) { error = "Ścieżka nie jest poprawnym UTF-8."; return false; }
        if (s[0] == '/') { error = "Ścieżka musi być względna: " + input; return false; }

        size_t start = 0;
        while (start <= s.size())
        {
            size_t end = s.find('/', start);
            if (end == std::string::npos) end = s.size();
            const std::string part = s.substr(start, end - start);
            start = end + 1;
            if (part.empty() || part == ".") continue;
            if (part == "..") { error = "Ścieżka nie może zawierać \"..\": " + input; return false; }
            if (part[0] == '.') { error = "Ukryte pliki i katalogi (od kropki) są niedostępne: " + input; return false; }
            if (part.back() == '.' || part.back() == ' ') { error = "Nazwa nie może kończyć się kropką ani spacją: " + input; return false; }
            if (isReservedDeviceName(part)) { error = "Zarezerwowana nazwa urządzenia w ścieżce: " + input; return false; }
            if (!out.empty()) out += '/';
            out += part;
        }
        return true;
    }

    bool resolveInside(const std::string& root, const std::string& input, std::string& full, std::string& error)
    {
        std::string relative;
        if (!normalizeRelativePath(input, relative, error)) return false;
        if (!relative.empty() && !isSafeRelativePath(relative)) { error = "Niedozwolona ścieżka: " + input; return false; }

        std::string rootReal;
        const fs::path rootPath = fs::u8path(root);
        if (root.empty() || !finalPath(rootPath, rootReal)) { error = "Katalog główny nie istnieje: " + root; return false; }

        fs::path current = rootPath;
        for (const fs::path& part : fs::u8path(relative))
        {
            current /= part;
            const Presence state = presence(current);
            if (state == Presence::Missing) break;
            std::string real, rest;
            if (state == Presence::Unknown || !finalPath(current, real) || !isWithin(rootReal, real, rest))
            {
                error = "Ścieżka wychodzi poza katalog główny (dowiązanie) albo jest niedostępna: " + input;
                return false;
            }
            // krótkie nazwy 8.3 i dowiązania nie mogą prowadzić do ukrytych katalogów
            if (!rest.empty() && (rest[0] == '.' || rest.find("/.") != std::string::npos))
            {
                error = "Ścieżka prowadzi do ukrytego katalogu: " + input;
                return false;
            }
        }

        full = relative.empty() ? toUtf8(rootPath) : toUtf8(rootPath / fs::u8path(relative));
        std::replace(full.begin(), full.end(), '\\', '/');
        return true;
    }

    bool isLink(const std::string& path)
    {
#ifdef _WIN32
        WIN32_FIND_DATAW data;
        const HANDLE h = FindFirstFileW(fs::u8path(path).wstring().c_str(), &data);
        if (h == INVALID_HANDLE_VALUE) return false;
        FindClose(h);
        // pliki z chmury (OneDrive) też są punktami ponownej analizy, ale nie prowadzą gdzie indziej
        return (data.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && IsReparseTagNameSurrogate(data.dwReserved0);
#else
        std::error_code ec;
        return fs::is_symlink(fs::u8path(path), ec);
#endif
    }

    namespace
    {
        bool removeEntry(const fs::path& path, int depth, std::string& error)
        {
            std::error_code ec;
            const bool link = isLink(toUtf8(path));
            if (!link && fs::is_directory(path, ec))
            {
                if (depth > 64) { error = "Zbyt głęboka struktura katalogów: " + toUtf8(path); return false; }
                std::vector<fs::path> children;
                fs::directory_iterator it(path, ec), end;
                for (; !ec && it != end; it.increment(ec)) children.push_back(it->path());
                if (ec) { error = "Nie można odczytać katalogu: " + toUtf8(path); return false; }
                for (const fs::path& child : children)
                    if (!removeEntry(child, depth + 1, error)) return false;
            }
#ifdef _WIN32
            const std::wstring wide = path.wstring();
            const DWORD a = GetFileAttributesW(wide.c_str());
            if (a == INVALID_FILE_ATTRIBUTES)
            {
                const DWORD e = GetLastError();
                if (e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND) return true;
            }
            else
            {
                if (a & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(wide.c_str(), a & ~DWORD(FILE_ATTRIBUTE_READONLY));
                // dla junction RemoveDirectoryW usuwa samo dowiązanie
                if ((a & FILE_ATTRIBUTE_DIRECTORY) ? RemoveDirectoryW(wide.c_str()) : DeleteFileW(wide.c_str())) return true;
            }
#else
            fs::remove(path, ec);
            if (!ec) return true;
#endif
            error = "Nie można usunąć: " + toUtf8(path);
            return false;
        }
    }

    bool removeTree(const std::string& path, std::string& error)
    {
        if (path.empty()) { error = "Pusta ścieżka."; return false; }
        return removeEntry(fs::u8path(path), 0, error);
    }

    bool treeStaysInside(const std::string& root, const std::string& dir, std::string& error)
    {
        std::string rootReal;
        if (!finalPath(fs::u8path(root), rootReal)) { error = "Katalog główny nie istnieje: " + root; return false; }
        std::error_code ec;
        if (!fs::exists(fs::u8path(dir), ec)) return true;

        std::vector<fs::path> queue{ fs::u8path(dir) };
        std::set<std::string> visited;
        size_t entries = 0;
        while (!queue.empty())
        {
            const fs::path current = queue.back();
            queue.pop_back();
            std::string real, rest;
            if (!finalPath(current, real) || !isWithin(rootReal, real, rest))
            {
                error = "Dowiązanie prowadzi poza katalog główny: " + toUtf8(current);
                return false;
            }
            if (!fs::is_directory(current, ec) || !visited.insert(real).second) continue;
            fs::directory_iterator it(current, ec), end;
            if (ec) { error = "Nie można odczytać katalogu: " + toUtf8(current); return false; }
            for (; it != end; it.increment(ec))
            {
                if (ec) { error = "Nie można odczytać katalogu: " + toUtf8(current); return false; }
                if (++entries > 20000) { error = "Katalog zawiera zbyt wiele plików (ponad 20000): " + dir; return false; }
                const std::string path = toUtf8(it->path());
                std::error_code ignored;
                if (isLink(path) || fs::is_directory(it->path(), ignored)) queue.push_back(it->path());
            }
        }
        return true;
    }

    std::string windowsPlayer()
    {
        const std::string custom = environmentVariable("WATERNELO_PLAYER");
        if (!custom.empty()) return absolutePath(custom);
        const std::string base = parentPath(executablePath());
        const std::string packaged = joinPath(joinPath(base, "player"), "waternelo-game.exe");
        if (fileExists(packaged)) return packaged;
        const std::string beside = joinPath(base, "waternelo-game.exe");
        return fileExists(beside) ? beside : packaged;
    }

    std::string absolutePath(const std::string& path)
    {
        std::error_code ec;
        const fs::path p = fs::absolute(fs::u8path(path.empty() ? "." : path), ec);
        if (ec) return path;
        std::string s = toUtf8(p.lexically_normal());
        std::replace(s.begin(), s.end(), '\\', '/');
        while (s.size() > 1 && s.back() == '/' && s[s.size() - 2] != ':') s.pop_back();
        return s;
    }

    std::string sanitizeUtf8(const std::string& text)
    {
        std::string out;
        out.reserve(text.size());
        size_t pos = 0;
        while (pos < text.size())
        {
            if (static_cast<unsigned char>(text[pos]) < 0x80) { out += text[pos++]; continue; }
            const size_t before = pos;
            const uint32_t code = utf8Next(text, pos);
            if (pos <= before) pos = before + 1;
            utf8Append(out, code);
        }
        return out;
    }

    std::string environmentVariable(const std::string& name)
    {
#ifdef _WIN32
        const std::wstring wide = widen(name);
        const DWORD n = GetEnvironmentVariableW(wide.c_str(), nullptr, 0);
        if (n == 0) return std::string();
        std::wstring value(n, L'\0');
        const DWORD got = GetEnvironmentVariableW(wide.c_str(), &value[0], n);
        value.resize(got < n ? got : 0);
        return narrow(value);
#else
        const char* v = std::getenv(name.c_str());
        return v ? v : "";
#endif
    }

    std::string executablePath()
    {
#ifdef _WIN32
        std::wstring buffer(32768, L'\0');
        const DWORD n = GetModuleFileNameW(nullptr, &buffer[0], DWORD(buffer.size()));
        buffer.resize(n < buffer.size() ? n : 0);
        return narrow(buffer);
#else
        std::error_code ec;
        return toUtf8(fs::read_symlink("/proc/self/exe", ec));
#endif
    }

    std::string claudeConfigDir()
    {
        const std::string custom = environmentVariable("CLAUDE_CONFIG_DIR");
        if (!custom.empty()) return absolutePath(custom);
#ifdef _WIN32
        const std::string home = environmentVariable("USERPROFILE");
#else
        const std::string home = environmentVariable("HOME");
#endif
        if (home.empty()) return std::string();
        return absolutePath(joinPath(home, ".claude"));
    }

    bool isWaterneloSkillName(const std::string& name)
    {
        return name.compare(0, 9, "waternelo") == 0 && name.find_first_of("/\\:") == std::string::npos;
    }

    namespace
    {
        // Kopiuje zwykłe pliki i katalogi; dowiązania pomija
        bool copyTree(const fs::path& from, const fs::path& to, int depth, std::string& error)
        {
            std::error_code ec;
            fs::create_directories(to, ec);
            if (ec) { error = "Nie można utworzyć katalogu: " + toUtf8(to); return false; }
            fs::directory_iterator it(from, ec), end;
            if (ec) { error = "Nie można odczytać katalogu: " + toUtf8(from); return false; }
            for (; it != end; it.increment(ec))
            {
                if (ec) { error = "Nie można odczytać katalogu: " + toUtf8(from); return false; }
                if (isLink(toUtf8(it->path()))) continue;
                const fs::path target = to / it->path().filename();
                std::error_code step;
                if (it->is_directory(step))
                {
                    if (depth > 16) { error = "Zbyt głęboka struktura katalogów: " + toUtf8(from); return false; }
                    if (!copyTree(it->path(), target, depth + 1, error)) return false;
                }
                else
                {
                    Bytes data;
                    if (!readFile(toUtf8(it->path()), data) || !writeFile(toUtf8(target), data))
                    {
                        error = "Nie można skopiować pliku: " + toUtf8(it->path());
                        return false;
                    }
                }
            }
            return true;
        }

        // Nazwy podkatalogów "waternelo*" (posortowane)
        std::vector<std::string> skillFolders(const std::string& dir)
        {
            std::vector<std::string> names;
            std::error_code ec;
            fs::directory_iterator it(fs::u8path(dir), ec), end;
            for (; !ec && it != end; it.increment(ec))
            {
                const std::string name = toUtf8(it->path().filename());
                std::error_code step;
                if (isWaterneloSkillName(name) && it->is_directory(step)) names.push_back(name);
            }
            std::sort(names.begin(), names.end());
            return names;
        }
    }

    bool installSkills(const std::string& sourceDir, const std::string& skillsDir,
                       std::vector<std::string>& done, std::vector<std::string>& warnings, std::string& error)
    {
        const std::vector<std::string> names = skillFolders(sourceDir);
        if (names.empty()) { error = "Nie znaleziono skilli \"waternelo*\" w katalogu: " + sourceDir; return false; }
        for (const std::string& name : names)
        {
            const fs::path target = fs::u8path(skillsDir) / fs::u8path(name);
            if (isLink(toUtf8(target)))
            {
                warnings.push_back("Pominięto " + name + ": w miejscu docelowym jest dowiązanie.");
                continue;
            }
            if (!removeTree(toUtf8(target), error)) return false;
            if (!copyTree(fs::u8path(sourceDir) / fs::u8path(name), target, 0, error)) return false;
            done.push_back(name);
        }
        return true;
    }

    bool uninstallSkills(const std::string& skillsDir, std::vector<std::string>& done,
                         std::vector<std::string>& warnings, std::string& error)
    {
        for (const std::string& name : skillFolders(skillsDir))
        {
            const fs::path target = fs::u8path(skillsDir) / fs::u8path(name);
            if (isLink(toUtf8(target)))
            {
                warnings.push_back("Pominięto " + name + ": to dowiązanie, usuń je ręcznie.");
                continue;
            }
            if (!removeTree(toUtf8(target), error)) return false;
            done.push_back(name);
        }
        return true;
    }

    std::string quoteWindowsArgument(const std::string& argument)
    {
        std::string out = "\"";
        size_t slashes = 0;
        for (char c : argument)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') out.append(slashes * 2 + 1, '\\');
            else out.append(slashes, '\\');
            slashes = 0;
            out += c;
        }
        out.append(slashes * 2, '\\');
        out += '"';
        return out;
    }

    std::vector<std::string> claudeAddArguments(const std::string& exe, const std::string& root)
    {
        return { "mcp", "add", "--scope", "user", "waternelo", "--", exe, "mcp", "--root", root };
    }

    std::vector<std::string> claudeRemoveArguments()
    {
        return { "mcp", "remove", "--scope", "user", "waternelo" };
    }

    bool buildProcessCommand(const std::string& program, const std::vector<std::string>& arguments,
                             const std::string& comspec, ProcessCommand& out, std::string& error)
    {
        if (program.empty()) { error = "Brak programu do uruchomienia."; return false; }
        const std::string lower = lowerAscii(program);
        const bool batch = lower.size() > 4 &&
            (lower.compare(lower.size() - 4, 4, ".cmd") == 0 || lower.compare(lower.size() - 4, 4, ".bat") == 0);

        std::string line = quoteWindowsArgument(program);
        for (const std::string& argument : arguments)
        {
            if (argument.find('\0') != std::string::npos) { error = "Argument zawiera znak zerowy."; return false; }
            line += ' ';
            line += quoteWindowsArgument(argument);
        }
        if (!batch)
        {
            out.application = program;
            out.commandLine = line;
            return true;
        }

        // W cudzysłowach cmd.exe traktuje & | < > ^ ( ) dosłownie; % ! " i końce linii już nie
        std::vector<std::string> all = arguments;
        all.push_back(program);
        for (const std::string& argument : all)
        {
            if (argument.find_first_of("%!\"\r\n") != std::string::npos)
            {
                error = "Nie można bezpiecznie przekazać przez cmd.exe argumentu: " + argument;
                return false;
            }
        }
        if (comspec.empty()) { error = "Brak ścieżki do cmd.exe (zmienna ComSpec)."; return false; }
        out.application = comspec;
        out.commandLine = quoteWindowsArgument(comspec) + " /d /v:off /s /c \"" + line + "\"";
        return true;
    }

    std::string findClaude()
    {
#ifdef _WIN32
        const char separator = ';';
        const std::vector<std::string> names = { "claude.exe", "claude.cmd", "claude.bat" };
#else
        const char separator = ':';
        const std::vector<std::string> names = { "claude" };
#endif
        const std::string path = environmentVariable("PATH");
        size_t start = 0;
        while (start < path.size())
        {
            size_t end = path.find(separator, start);
            if (end == std::string::npos) end = path.size();
            std::string dir = path.substr(start, end - start);
            start = end + 1;
            dir.erase(std::remove(dir.begin(), dir.end(), '"'), dir.end());
            if (dir.empty() || !fs::u8path(dir).is_absolute()) continue;
            for (const std::string& name : names)
            {
                std::error_code ec;
                const fs::path candidate = fs::u8path(dir) / name;
                if (fs::is_regular_file(candidate, ec)) return toUtf8(candidate);
            }
        }
        return std::string();
    }

    bool runProcess(const ProcessCommand& command, int& exitCode, std::string& error)
    {
#ifdef _WIN32
        const std::wstring application = widen(command.application);
        std::wstring line = widen(command.commandLine);
        STARTUPINFOW startup{};
        startup.cb = sizeof startup;
        PROCESS_INFORMATION process{};
        if (!CreateProcessW(application.c_str(), &line[0], nullptr, nullptr, TRUE, 0, nullptr, nullptr, &startup, &process))
        {
            error = "Nie można uruchomić " + command.application + " (błąd " + std::to_string(GetLastError()) + ").";
            return false;
        }
        WaitForSingleObject(process.hProcess, INFINITE);
        DWORD code = 1;
        GetExitCodeProcess(process.hProcess, &code);
        CloseHandle(process.hThread);
        CloseHandle(process.hProcess);
        exitCode = int(code);
        return true;
#else
        // poza Windows linię poleceń rozbijamy z powrotem na argumenty (format quoteWindowsArgument)
        std::vector<std::string> arguments;
        const std::string& line = command.commandLine;
        for (size_t i = 0; i < line.size(); i++)
        {
            if (line[i] != '"') continue;
            std::string argument;
            size_t slashes = 0;
            for (i++; i < line.size(); i++)
            {
                if (line[i] == '\\') { slashes++; continue; }
                if (line[i] == '"')
                {
                    argument.append(slashes / 2, '\\');
                    const bool literal = slashes % 2 == 1;
                    slashes = 0;
                    if (!literal) break;
                    argument += '"';
                    continue;
                }
                argument.append(slashes, '\\');
                slashes = 0;
                argument += line[i];
            }
            arguments.push_back(argument);
        }
        std::vector<char*> argv;
        for (std::string& a : arguments) argv.push_back(&a[0]);
        argv.push_back(nullptr);
        const pid_t pid = fork();
        if (pid < 0) { error = "Nie można utworzyć procesu."; return false; }
        if (pid == 0) { execv(command.application.c_str(), argv.data()); _exit(127); }
        int status = 0;
        waitpid(pid, &status, 0);
        exitCode = WIFEXITED(status) ? WEXITSTATUS(status) : 1;
        return true;
#endif
    }
}
