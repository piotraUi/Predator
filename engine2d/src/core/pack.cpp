// Paczka projektu: wszystkie pliki katalogu w jednym JSON-ie (zawartość w base64)
#include "wn/json.h"
#include "wn/util.h"

#include <algorithm>
#include <filesystem>
#include <new>
#include <set>
#include <system_error>

namespace fs = std::filesystem;

namespace wn
{
    namespace
    {
        constexpr const char* kFormat = "waternelo-pack";
        constexpr size_t kMaxPackContent = size_t(512) << 20; // suma rozmiarów plików w paczce

        bool collectFiles(const std::string& dir, std::vector<std::string>& out, std::string& error)
        {
            try
            {
                const fs::path root = fs::u8path(dir);
                std::error_code ec;
                fs::recursive_directory_iterator it(root, ec);
                const fs::recursive_directory_iterator end;
                while (!ec && it != end)
                {
                    const std::string name = it->path().filename().u8string();
                    std::error_code entryError;
                    const bool directory = it->is_directory(entryError);
                    const bool hidden = !name.empty() && name[0] == '.';
                    // za dowiązaniem nie idziemy: spakowałyby się pliki spoza projektu
                    if (isLink(it->path().u8string()) || (directory && (hidden || name == "build" || name == "export")))
                        it.disable_recursion_pending();
                    else if (!hidden && !directory && it->is_regular_file(entryError))
                        out.push_back(it->path().lexically_relative(root).generic_u8string());
                    it.increment(ec);
                }
                if (ec)
                {
                    error = "Nie można odczytać katalogu: " + dir;
                    return false;
                }
            }
            catch (const std::exception&)
            {
                error = "Nie można odczytać katalogu (niepoprawna nazwa pliku?): " + dir;
                return false;
            }
            std::sort(out.begin(), out.end());
            return true;
        }

        // Ścieżka z paczki -> postać kanoniczna z '/', bez "." i pustych członów.
        // Odrzuca ścieżki niebezpieczne i ukryte (paczka nigdy ich nie zawiera, np. ".git").
        bool normalizePackPath(const std::string& path, std::string& out)
        {
            if (!isSafeRelativePath(path) || path.back() == '/' || path.back() == '\\')
                return false;
            out.clear();
            size_t begin = 0;
            while (begin < path.size())
            {
                size_t end = path.find_first_of("/\\", begin);
                if (end == std::string::npos)
                    end = path.size();
                const std::string component = path.substr(begin, end - begin);
                if (!component.empty() && component != ".")
                {
                    if (component[0] == '.')
                        return false;
                    if (!out.empty())
                        out += '/';
                    out += component;
                }
                begin = end + 1;
            }
            return !out.empty();
        }

        // true, gdy istniejący element na drodze do celu jest dowiązaniem (symbolicznym lub junction)
        bool goesThroughLink(const std::string& dir, const std::string& relative)
        {
            size_t end = 0;
            while (end != std::string::npos)
            {
                end = relative.find('/', end + 1);
                if (isLink(joinPath(dir, relative.substr(0, end))))
                    return true;
            }
            return false;
        }
    }

    bool packDirectory(const std::string& dir, std::string& outJson, std::string& error)
    {
        outJson.clear();
        error.clear();
        if (!isDirectory(dir))
        {
            error = "Katalog nie istnieje: " + dir;
            return false;
        }
        std::vector<std::string> files;
        if (!collectFiles(dir, files, error))
            return false;
        try
        {
            std::string out = "{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{";
            size_t total = 0;
            bool first = true;
            for (const std::string& file : files)
            {
                std::string normalized;
                if (!normalizePackPath(file, normalized))
                {
                    error = "Niedozwolona nazwa pliku: " + file;
                    return false;
                }
                Bytes data;
                if (!readFile(joinPath(dir, file), data))
                {
                    error = "Nie można odczytać pliku: " + file;
                    return false;
                }
                total += data.size();
                if (total > kMaxPackContent)
                {
                    error = "Projekt jest zbyt duży, aby go spakować (limit 512 MB)";
                    return false;
                }
                if (!first)
                    out += ',';
                first = false;
                out += Json(file).dump();
                out += ":\"";
                out += base64Encode(data);
                out += '"';
            }
            out += "}}";
            outJson = std::move(out);
            return true;
        }
        catch (const std::bad_alloc&)
        {
            error = "Brak pamięci przy pakowaniu projektu";
            return false;
        }
    }

    bool unpackToDirectory(const std::string& packJson, const std::string& dir, std::string& error)
    {
        error.clear();
        Json pack;
        std::string parseError;
        if (!Json::parse(packJson, pack, parseError))
        {
            error = "Niepoprawna paczka: " + parseError;
            return false;
        }
        if (pack["format"].asString() != kFormat)
        {
            error = "To nie jest paczka projektu Waternelo";
            return false;
        }
        if (!pack["version"].isNumber() || pack["version"].asNumber() != 1)
        {
            error = "Nieobsługiwana wersja paczki";
            return false;
        }
        if (!pack["files"].isObject())
        {
            error = "Niepoprawna paczka: brak listy plików";
            return false;
        }
        try
        {
            // Najpierw sprawdzamy wszystko, dopiero potem zapisujemy
            std::vector<std::pair<std::string, Bytes>> files;
            std::set<std::string> names;
            for (const auto& entry : pack["files"].members())
            {
                std::string path;
                if (!normalizePackPath(entry.first, path))
                {
                    error = "Niebezpieczna ścieżka w paczce: " + entry.first;
                    return false;
                }
                Bytes data;
                if (!entry.second.isString() || !base64Decode(entry.second.asString(), data))
                {
                    error = "Uszkodzona zawartość pliku w paczce: " + entry.first;
                    return false;
                }
                if (!names.insert(path).second)
                {
                    error = "Powtórzona ścieżka w paczce: " + entry.first;
                    return false;
                }
                files.emplace_back(std::move(path), std::move(data));
            }
            for (const std::string& name : names)
                for (size_t slash = name.find('/'); slash != std::string::npos; slash = name.find('/', slash + 1))
                    if (names.count(name.substr(0, slash)))
                    {
                        error = "Ścieżka jest jednocześnie plikiem i katalogiem: " + name.substr(0, slash);
                        return false;
                    }
            for (const auto& file : files)
            {
                if (goesThroughLink(dir, file.first))
                {
                    error = "Ścieżka prowadzi przez dowiązanie: " + file.first;
                    return false;
                }
                if (!writeFile(joinPath(dir, file.first), file.second))
                {
                    error = "Nie można zapisać pliku: " + file.first;
                    return false;
                }
            }
            return true;
        }
        catch (const std::exception&)
        {
            error = "Błąd przy rozpakowywaniu paczki";
            return false;
        }
    }
}
