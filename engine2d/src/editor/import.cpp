#include "import.h"
#include "common.h"
#include "wn/font.h"
#include "wn/json.h"
#include "wn/platform.h"
#include "wn/runtime.h"
#include "wn/util.h"

namespace wn::editor
{
    namespace
    {
        // Nazwa pliku lub folderu bez ścieżki, o rozsądnej długości (ucinamy na granicy znaku UTF-8)
        std::string cleanName(const std::string& name)
        {
            std::string out = sanitizeFileName(name);
            if (out.size() > 80)
            {
                size_t cut = 80;
                while (cut > 0 && (static_cast<unsigned char>(out[cut]) & 0xC0) == 0x80) cut--;
                out = sanitizeFileName(out.substr(0, cut));
            }
            return out;
        }

        bool isText(const std::string& s)
        {
            size_t pos = 0;
            while (pos < s.size())
            {
                const size_t start = pos;
                const uint32_t c = utf8Next(s, pos);
                // U+FFFD zapisane w pliku zajmuje 3 bajty; krótsze oznacza błędne UTF-8
                if (c == 0 || (c == 0xFFFD && s.compare(start, 3, "\xEF\xBF\xBD") != 0)) return false;
            }
            return true;
        }

        std::string lower(std::string s)
        {
            for (char& c : s)
                if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
            return s;
        }
    }

    std::string storedProjectKey(const std::string& directory) { return "wn.editor.project:" + directory; }

    bool prepareImport(const std::string& name, const std::string& data, std::string& target, std::string& error)
    {
        std::string base = fileName(normalizePath(name));
        const size_t dot = base.find_last_of('.');
        const std::string extension = dot == std::string::npos ? std::string() : lower(base.substr(dot));
        const bool png = extension == ".png", script = extension == ".wl", ttf = extension == ".ttf";
        const bool audio = extension == ".wav" || extension == ".ogg" || extension == ".mp3";
        if (!png && !script && !ttf && !audio)
        {
            error = "Można importować obrazy PNG, dźwięki (WAV, OGG, MP3), czcionki TTF i skrypty .wl.";
            return false;
        }
        const std::string stem = cleanName(base.substr(0, dot));
        base = (stem.empty() ? std::string(png ? "obraz" : ttf ? "czcionka" : audio ? "dzwiek" : "skrypt") : stem) + extension;
        if (ttf)
        {
            if (data.size() > kMaxImportBytes)
            {
                error = "Czcionka jest za duża (najwyżej 2 MB).";
                return false;
            }
            std::string reason;
            if (!Font::loadTtf(Bytes(data.begin(), data.end()), base, reason))
            {
                error = "Tej czcionki nie da się wczytać. " + reason;
                return false;
            }
        }
        else if (audio)
        {
            if (data.size() > size_t(3) << 20)
            {
                error = "Dźwięk jest za duży (najwyżej 3 MB). Skróć go albo zmniejsz jakość.";
                return false;
            }
            if (extension == ".wav")
            {
                std::vector<float> pcm;
                std::string reason;
                if (!runtime::decodeWavFile(Bytes(data.begin(), data.end()), reason))
                {
                    error = "Tego pliku WAV nie da się wczytać: " + reason;
                    return false;
                }
            }
            else
            {
                const bool ogg = data.size() > 4 && data.compare(0, 4, "OggS") == 0;
                const bool mp3 = data.size() > 3 && (data.compare(0, 3, "ID3") == 0 || (uint8_t(data[0]) == 0xFF && (uint8_t(data[1]) & 0xE0) == 0xE0));
                if (extension == ".ogg" ? !ogg : !mp3)
                {
                    error = std::string("To nie jest poprawny plik ") + (extension == ".ogg" ? "OGG." : "MP3.");
                    return false;
                }
            }
        }
        else if (png)
        {
            if (data.size() > kMaxImportBytes)
            {
                error = "Obraz jest za duży (najwyżej 2 MB). Zmniejsz go i spróbuj ponownie.";
                return false;
            }
            Image image;
            std::string reason;
            if (!decodePng(Bytes(data.begin(), data.end()), image, reason))
            {
                error = "To nie jest poprawny obraz. " + reason;
                return false;
            }
            if (image.width > kMaxImageSide || image.height > kMaxImageSide)
            {
                error = "Obraz jest za duży (najwyżej " + std::to_string(kMaxImageSide) + " x " +
                    std::to_string(kMaxImageSide) + " pikseli).";
                return false;
            }
        }
        else
        {
            if (data.size() > kMaxScriptBytes)
            {
                error = "Skrypt jest za duży (najwyżej 256 KB).";
                return false;
            }
            if (!isText(data))
            {
                error = "Skrypt musi być plikiem tekstowym w kodowaniu UTF-8.";
                return false;
            }
        }
        target = (script ? "scripts/" : "assets/") + base;
        if (!isSafeRelativePath(target))
        {
            error = "Niedozwolona nazwa pliku: " + name;
            return false;
        }
        return true;
    }

    bool installPack(const std::string& pack, const std::string& packName, const std::string& projectsDir,
        std::string& directory, std::string& error)
    {
        if (pack.size() > kMaxPackFileBytes)
        {
            error = "Paczka jest za duża (najwyżej 32 MB).";
            return false;
        }
        // Najpierw na bok: w liście projektów nie może zostać pół projektu
        const std::string probe = joinPath(tempDirectory(), "waternelo-import-" + uniqueSuffix());
        removeDirectoryTree(probe);
        std::string text, parseError;
        Json config;
        bool ok = unpackToDirectory(pack, probe, error);
        if (ok && !readText(joinPath(probe, "project.json"), text))
        {
            error = "W paczce nie ma pliku project.json.";
            ok = false;
        }
        if (ok && (!Json::parse(text, config, parseError) || !config.isObject()))
        {
            error = "Plik project.json w paczce jest uszkodzony. " + parseError;
            ok = false;
        }
        removeDirectoryTree(probe);
        if (!ok) return false;

        std::string base = cleanName(config["name"].asString());
        if (base.empty())
        {
            const std::string file = fileName(normalizePath(packName));
            base = cleanName(file.substr(0, file.find_last_of('.')));
        }
        if (base.empty()) base = "Projekt";
        std::string stored;
        std::string candidate = joinPath(projectsDir, base);
        for (int n = 2; !directoryIsEmptyOrMissing(candidate) || storageLoad(storedProjectKey(candidate), stored); n++)
            candidate = joinPath(projectsDir, base + " " + std::to_string(n));
        if (!unpackToDirectory(pack, candidate, error))
        {
            removeDirectoryTree(candidate);
            return false;
        }
        directory = candidate;
        return true;
    }
}
