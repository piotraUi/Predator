// Odtwarzacz wyeksportowanej gry (waternelo-game.exe). Czyta paczkę dopisaną do własnego pliku, rozpakowuje ją
// do %LOCALAPPDATA%\Waternelo\<gra>\data-<skrót>\ i uruchamia. Zapis: %APPDATA%\Waternelo\<gra>\save.json.
#include "wn/platform.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include "game_names.h"

#include <windows.h>
#include <shlobj.h>

#include <cstdio>
#include <exception>
#include <filesystem>
#include <string>
#include <system_error>
#include <vector>

namespace fs = std::filesystem;
using namespace wn;

namespace
{
    std::wstring wide(const std::string& s) { return s.empty() ? std::wstring() : fs::u8path(s).wstring(); }

    int showError(const std::string& title, const std::string& message)
    {
        std::wstring text, caption;
        try { text = wide(message); caption = wide(title); }
        catch (const std::exception&) { text = L"Nie można uruchomić gry."; caption = L"Waternelo"; }
        MessageBoxW(nullptr, text.c_str(), caption.c_str(), MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
        return 1;
    }

    // Katalog użytkownika: zmienna środowiskowa, a bez niej odpowiedź powłoki
    fs::path userFolder(const wchar_t* variable, int csidl)
    {
        wchar_t buffer[32768];
        const DWORD n = GetEnvironmentVariableW(variable, buffer, 32768);
        if (n > 0 && n < 32768 && fs::path(buffer).is_absolute()) return fs::path(buffer);
        wchar_t shell[MAX_PATH] = {};
        if (SUCCEEDED(SHGetFolderPathW(nullptr, csidl | CSIDL_FLAG_CREATE, nullptr, SHGFP_TYPE_CURRENT, shell)))
            return fs::path(shell);
        return {};
    }

    uint64_t hashOf(const std::string& data)
    {
        uint64_t h = 1469598103934665603ull;
        for (unsigned char c : data) h = (h ^ c) * 1099511628211ull;
        return h;
    }

    std::wstring hex(uint64_t v)
    {
        wchar_t buffer[17];
        for (int i = 15; i >= 0; i--, v >>= 4) buffer[i] = L"0123456789abcdef"[v & 15];
        return std::wstring(buffer, 16);
    }

    // Nazwa blokady wskazującej, że jakiś proces korzysta z katalogu danych
    std::wstring lockName(const fs::path& local, const std::wstring& version)
    {
        return L"Local\\Waternelo-" + hex(hashOf(local.u8string())) + L"-" + version;
    }

    bool validSave(const fs::path& path)
    {
        std::string text, error;
        Json json;
        return readText(path.u8string(), text) && Json::parse(text, json, error) && json.isObject();
    }

    // Kopia przez plik tymczasowy: przerwanie nie zostawia połowy zapisu
    bool replaceFile(const fs::path& from, const fs::path& to)
    {
        fs::path temporary = to;
        temporary += L".tmp";
        if (!CopyFileW(from.c_str(), temporary.c_str(), FALSE)) return false;
        if (MoveFileExW(temporary.c_str(), to.c_str(), MOVEFILE_REPLACE_EXISTING)) return true;
        DeleteFileW(temporary.c_str());
        return false;
    }

    // Przenosi do %APPDATA% zapis, który został tylko w katalogu danych (gdy nie dało się utworzyć dowiązania).
    // Gdy zapisu w %APPDATA% nie ma, gracz go usunął - nie przywracamy.
    void syncSave(const fs::path& local, const fs::path& roaming)
    {
        std::error_code ec;
        if (!fs::is_regular_file(local, ec) || !fs::is_regular_file(roaming, ec) || fs::equivalent(local, roaming, ec)) return;
        const auto localTime = fs::last_write_time(local, ec);
        if (ec) return;
        const auto roamingTime = fs::last_write_time(roaming, ec);
        if (!ec && localTime > roamingTime && validSave(local)) replaceFile(local, roaming);
    }

    // Silnik zapisuje do <projekt>/.save.json. Robimy z niego drugie dowiązanie (hard link) do pliku w %APPDATA%,
    // więc każdy zapis trafia tam od razu. Gdy się nie da (inny dysk), pracujemy na kopii i synchronizujemy.
    bool connectSave(const fs::path& data, const fs::path& roamingDir, std::string& error)
    {
        std::error_code ec;
        fs::create_directories(roamingDir, ec);
        const fs::path roaming = roamingDir / L"save.json", backup = roamingDir / L"save.bak", local = data / L".save.json";
        if (!fs::exists(roaming, ec))
        {
            if (!writeText(roaming.u8string(), "{}"))
            {
                error = "Nie można utworzyć pliku zapisu:\n" + roaming.u8string();
                return false;
            }
        }
        // kopia zapasowa na wypadek zapisu przerwanego np. wyłączeniem komputera
        else if (validSave(roaming)) replaceFile(roaming, backup);
        else if (validSave(backup)) replaceFile(backup, roaming);

        fs::remove(local, ec);
        if (!CreateHardLinkW(local.c_str(), roaming.c_str(), nullptr) && !CopyFileW(roaming.c_str(), local.c_str(), FALSE))
        {
            error = "Nie można przygotować pliku zapisu w:\n" + data.u8string();
            return false;
        }
        return true;
    }

    // Czy wszystkie pliki paczki są na dysku i mają właściwy rozmiar
    bool complete(const fs::path& data, const Json& pack)
    {
        std::error_code ec;
        if (!fs::is_regular_file(data / L".complete", ec)) return false;
        for (const auto& file : pack["files"].members())
        {
            const std::string& text = file.second.asString();
            size_t size = text.size() / 4 * 3;
            if (!text.empty() && text.back() == '=') size -= text.size() > 1 && text[text.size() - 2] == '=' ? 2 : 1;
            if (!isSafeRelativePath(file.first) || fs::file_size(data / fs::u8path(file.first), ec) != size || ec) return false;
        }
        return true;
    }

    bool prepareData(const fs::path& local, const std::wstring& version, const std::string& packJson, const Json& pack,
                     fs::path& data, std::string& error)
    {
        std::error_code ec;
        data = local / (L"data-" + version);
        if (complete(data, pack)) return true;
        // Nowy katalog budujemy obok i przenosimy w całości; istniejący (uszkodzony) naprawiamy w miejscu
        const bool repair = fs::exists(data, ec);
        const fs::path target = repair ? data : local / (L"tmp-" + version + L"-" + std::to_wstring(GetCurrentProcessId()));
        if (!unpackToDirectory(packJson, target.u8string(), error) || !writeText((target / L".complete").u8string(), "1"))
        {
            if (error.empty()) error = "Nie można zapisać plików gry.";
            error += "\nKatalog: " + target.u8string();
            if (!repair) removeTree(target.u8string());
            return false;
        }
        if (!repair)
        {
            bool moved = false;
            for (int attempt = 0; attempt < 10 && !moved && !complete(data, pack); attempt++)
            {
                if (attempt) Sleep(100);
                moved = MoveFileExW(target.c_str(), data.c_str(), 0) != 0;
            }
            if (!moved)
            {
                if (complete(data, pack)) removeTree(target.u8string()); // druga kopia gry była szybsza
                else data = target;                                      // działamy z katalogu tymczasowego
            }
        }
        return true;
    }

    // Usuwa dane poprzednich wersji, których nikt nie używa (zapis najpierw trafia do %APPDATA%)
    void removeOldData(const fs::path& local, const std::wstring& version, const fs::path& roaming)
    {
        std::error_code ec;
        std::vector<fs::path> old;
        for (fs::directory_iterator it(local, ec), end; !ec && it != end; it.increment(ec))
        {
            const std::wstring name = it->path().filename().wstring();
            const size_t prefix = name.compare(0, 5, L"data-") == 0 ? 5 : name.compare(0, 4, L"tmp-") == 0 ? 4 : 0;
            if (!prefix || name.size() < prefix + 16) continue;
            const std::wstring other = name.substr(prefix, 16);
            if (other == version) continue;
            if (const HANDLE held = OpenMutexW(SYNCHRONIZE, FALSE, lockName(local, other).c_str())) CloseHandle(held);
            else old.push_back(it->path());
        }
        for (const fs::path& dir : old)
        {
            syncSave(dir / L".save.json", roaming);
            removeTree(dir.u8string());
        }
    }

    // GameApp z pilnowaniem pliku zapisu
    class Player : public Application
    {
    public:
        Player(runtime::GameApp& game, fs::path local, fs::path roaming)
            : m_game(game), m_local(std::move(local)), m_roaming(std::move(roaming)) {}
        void frame(const InputState& input, Image& screen, float dt) override
        {
            m_game.frame(input, screen, dt);
            m_time += dt;
            if (m_time >= 1.f) { m_time = 0; syncSave(m_local, m_roaming); }
        }
        bool wantsQuit() const override { return m_game.wantsQuit(); }
        void closeRequested() override { m_game.closeRequested(); }
        bool canClose() override { return m_game.canClose(); }
        void audio(float* out, int frames, int sampleRate) override { m_game.audio(out, frames, sampleRate); }
    private:
        runtime::GameApp& m_game;
        fs::path m_local, m_roaming;
        float m_time = 0;
    };

    int run()
    {
        std::wstring module(32768, L'\0');
        module.resize(GetModuleFileNameW(nullptr, &module[0], DWORD(module.size())));
        if (module.empty()) return showError("Waternelo", "Nie można ustalić położenia pliku gry.");
        const std::string exe = fs::path(module).u8string();

        std::string packJson, error;
        if (!runtime::readEmbeddedPack(exe, packJson, error))
            return showError("Waternelo",
                "Nie można uruchomić gry.\n\n" + error + "\n\nTen program to odtwarzacz gier Waternelo. Pobierz grę ponownie "
                "albo wyeksportuj ją poleceniem \"waternelo export-windows\".");
        Json pack, projectJson;
        Bytes projectBytes;
        if (!Json::parse(packJson, pack, error) || !pack["files"].isObject()
            || !base64Decode(pack["files"]["project.json"].asString(), projectBytes))
            return showError("Waternelo", "Dane gry są uszkodzone. Pobierz grę ponownie.\n\n" + error);
        std::string projectText(projectBytes.begin(), projectBytes.end());
        if (projectText.compare(0, 3, "\xEF\xBB\xBF") == 0) projectText.erase(0, 3);
        if (!Json::parse(projectText, projectJson, error))
            return showError("Waternelo", "Dane gry są uszkodzone (project.json). Pobierz grę ponownie.\n\n" + error);
        const runtime::ProjectConfig project = runtime::ProjectConfig::fromJson(projectJson);
        const std::string title = project.name.empty() ? "Gra" : project.name;
        const fs::path folder = fs::u8path(safeGameName(title));

        const fs::path localBase = userFolder(L"LOCALAPPDATA", CSIDL_LOCAL_APPDATA);
        const fs::path roamingBase = userFolder(L"APPDATA", CSIDL_APPDATA);
        if (localBase.empty() || roamingBase.empty()) return showError(title, "Nie można ustalić katalogu danych użytkownika.");
        const fs::path local = localBase / L"Waternelo" / folder;
        const fs::path roamingDir = roamingBase / L"Waternelo" / folder;

        const std::wstring version = hex(hashOf(packJson));
        // trzymana do końca procesu: inna wersja gry nie usunie naszych plików
        CreateMutexW(nullptr, FALSE, lockName(local, version).c_str());

        std::error_code ec;
        fs::create_directories(local, ec);
        fs::path data;
        if (!prepareData(local, version, packJson, pack, data, error))
            return showError(title, "Nie można przygotować plików gry. Sprawdź wolne miejsce na dysku.\n\n" + error);
        const fs::path roaming = roamingDir / L"save.json";
        removeOldData(local, version, roaming);
        syncSave(data / L".save.json", roaming);
        if (!connectSave(data, roamingDir, error)) return showError(title, error);
        pack = Json();
        packJson.clear();
        packJson.shrink_to_fit();

        runtime::GameApp game(data.u8string());
        if (!game.ok()) return showError(title, "Nie można uruchomić gry.\n\n" + game.error());
        Player player(game, data / L".save.json", roaming);
        const int code = runApplication(player, game.windowConfig());
        syncSave(data / L".save.json", roaming);
        return code;
    }
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int)
{
    try { return run(); }
    catch (const std::bad_alloc&) { return showError("Waternelo", "Gra została przerwana: zabrakło pamięci."); }
    catch (const std::exception& e) { return showError("Waternelo", std::string("Gra została przerwana przez błąd:\n\n") + e.what()); }
}
