// Eksport na Windows: kopia odtwarzacza + ikona i informacje o wersji + paczka gry dopisana na końcu.
#include "wn/font.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include "../cli/game_names.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <new>
#include <system_error>

#ifdef _WIN32
#include <windows.h>
#endif

namespace fs = std::filesystem;

namespace wn::runtime
{
    namespace
    {
        constexpr char Magic[] = "WNPACK01";
        constexpr size_t FooterSize = 16; // uint64 długość + 8 bajtów znacznika
        constexpr uint64_t MaxPackBytes = uint64_t(768) << 20;
    }

    bool readEmbeddedPack(const std::string& exePath, std::string& packJson, std::string& error)
    {
        packJson.clear();
        error.clear();
        try
        {
            std::ifstream file(fs::u8path(exePath), std::ios::binary);
            if (!file) { error = "Nie można otworzyć pliku: " + exePath; return false; }
            file.seekg(0, std::ios::end);
            const std::streamoff size = file.tellg();
            unsigned char footer[FooterSize] = {};
            if (size >= std::streamoff(FooterSize))
            {
                file.seekg(size - std::streamoff(FooterSize));
                file.read(reinterpret_cast<char*>(footer), FooterSize);
            }
            if (!file || size < std::streamoff(FooterSize) || std::memcmp(footer + 8, Magic, 8) != 0)
            {
                error = "Plik nie zawiera danych gry Waternelo: " + exePath;
                return false;
            }
            uint64_t length = 0;
            for (int i = 7; i >= 0; i--) length = length << 8 | footer[i];
            if (length == 0 || length > MaxPackBytes || length > uint64_t(size) - FooterSize)
            {
                error = "Dane gry w pliku są uszkodzone (niepełny plik?): " + exePath;
                return false;
            }
            packJson.resize(size_t(length));
            file.seekg(size - std::streamoff(FooterSize) - std::streamoff(length));
            file.read(&packJson[0], std::streamsize(length));
            if (!file || packJson.front() != '{' || packJson.back() != '}')
            {
                packJson.clear();
                error = "Dane gry w pliku są uszkodzone: " + exePath;
                return false;
            }
            return true;
        }
        catch (const std::exception&)
        {
            packJson.clear();
            error = "Nie można odczytać danych gry z pliku: " + exePath;
            return false;
        }
    }

#ifndef _WIN32
    bool exportWindows(const std::string&, const std::string&, const std::string&, std::string& error)
    {
        error = "Eksport na Windows jest dostępny tylko w wersji Waternelo dla Windows.";
        return false;
    }
#else
    namespace
    {
        const char* const LicenseHeader = "Waternelo - licencje składników dołączonych do gry";

        void put16(Bytes& b, uint32_t v) { b.push_back(uint8_t(v)); b.push_back(uint8_t(v >> 8)); }
        void put32(Bytes& b, uint32_t v) { put16(b, v & 0xFFFF); put16(b, v >> 16); }

        size_t offset(const Image& image, int x, int y) { return size_t(y) * size_t(image.width) + size_t(x); }

        // --- ikona ---

        // Domyślna ikona: biała litera W na niebieskim zaokrąglonym kwadracie z falą
        Image defaultIcon()
        {
            constexpr int N = 256, Samples = 3;
            const double w[5][2] = { { 52, 70 }, { 90, 178 }, { 128, 100 }, { 166, 178 }, { 204, 70 } };
            auto segment = [](double x, double y, const double* a, const double* b)
            {
                const double dx = b[0] - a[0], dy = b[1] - a[1];
                const double t = std::max(0.0, std::min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
                return std::hypot(x - a[0] - t * dx, y - a[1] - t * dy);
            };
            Image image(N, N, { 0, 0, 0, 0 });
            for (int py = 0; py < N; py++)
                for (int px = 0; px < N; px++)
                {
                    double r = 0, g = 0, b = 0;
                    int covered = 0;
                    for (int s = 0; s < Samples * Samples; s++)
                    {
                        const double x = px + (s % Samples + 0.5) / Samples, y = py + (s / Samples + 0.5) / Samples;
                        const double qx = std::max(std::fabs(x - 128) - (120 - 52), 0.0), qy = std::max(std::fabs(y - 128) - (120 - 52), 0.0);
                        if (std::hypot(qx, qy) > 52) continue;
                        covered++;
                        const double t = (y - 8) / 240;
                        double cr = 38 - 28 * t, cg = 198 - 108 * t, cb = 245 - 77 * t;
                        if (y > 206 + 9 * std::sin(x / 19.0)) { cr = 8; cg = 62; cb = 128; }
                        for (int i = 0; i < 4; i++)
                            if (segment(x, y, w[i], w[i + 1]) < 15) { cr = cg = cb = 255; }
                        r += cr; g += cg; b += cb;
                    }
                    if (covered)
                        image.pixels[offset(image, px, py)] = Color{ uint8_t(r / covered), uint8_t(g / covered), uint8_t(b / covered),
                                             uint8_t(covered * 255 / (Samples * Samples)) }.pack();
                }
            return image;
        }

        // Skaluje do kwadratu size x size z zachowaniem proporcji. Pomniejszanie: średnia ważona polem
        // (z kanałem alfa); powiększanie wychodzi jako ostre piksele, co pasuje do grafiki pikselowej.
        Image scaleSquare(const Image& source, int size)
        {
            Image out(size, size, { 0, 0, 0, 0 });
            const int side = std::max(source.width, source.height);
            const double step = double(side) / size, left = (source.width - side) / 2.0, top = (source.height - side) / 2.0;
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    const double x0 = left + x * step, x1 = x0 + step, y0 = top + y * step, y1 = y0 + step;
                    double r = 0, g = 0, b = 0, a = 0, area = 0;
                    for (int sy = int(std::floor(y0)); sy < y1; sy++)
                        for (int sx = int(std::floor(x0)); sx < x1; sx++)
                        {
                            const double weight = std::max(0.0, std::min(x1, sx + 1.0) - std::max(x0, double(sx)))
                                                * std::max(0.0, std::min(y1, sy + 1.0) - std::max(y0, double(sy)));
                            area += weight;
                            if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue;
                            const Color c = Color::unpack(source.pixels[offset(source, sx, sy)]);
                            const double wa = weight * c.a;
                            r += c.r * wa; g += c.g * wa; b += c.b * wa; a += wa;
                        }
                    if (a > 0 && area > 0)
                        out.pixels[offset(out, x, y)] = Color{ uint8_t(r / a + 0.5), uint8_t(g / a + 0.5), uint8_t(b / a + 0.5),
                                         uint8_t(std::min(255.0, a / area + 0.5)) }.pack();
                }
            return out;
        }

        // Obraz w formacie zasobu RT_ICON: DIB 32-bit z maską, a dla 256 px PNG
        Bytes iconImage(const Image& image)
        {
            const int n = image.width;
            if (n >= 256) return encodePng(image);
            const int maskRow = (n + 31) / 32 * 4;
            Bytes out;
            put32(out, 40); put32(out, uint32_t(n)); put32(out, uint32_t(n * 2));
            put16(out, 1); put16(out, 32);
            put32(out, 0); put32(out, uint32_t(n * n * 4 + maskRow * n));
            for (int i = 0; i < 4; i++) put32(out, 0);
            for (int y = n - 1; y >= 0; y--)
                for (int x = 0; x < n; x++)
                {
                    const Color c = Color::unpack(image.pixels[offset(image, x, y)]);
                    out.push_back(c.b); out.push_back(c.g); out.push_back(c.r); out.push_back(c.a);
                }
            for (int y = n - 1; y >= 0; y--)
            {
                Bytes row(size_t(maskRow), 0);
                for (int x = 0; x < n; x++)
                    if (Color::unpack(image.pixels[offset(image, x, y)]).a == 0) row[size_t(x / 8)] |= uint8_t(0x80 >> (x % 8));
                out.insert(out.end(), row.begin(), row.end());
            }
            return out;
        }

        // --- informacje o wersji (VS_VERSIONINFO) ---

        std::wstring wide(const std::string& utf8) { return fs::u8path(utf8).wstring(); }

        // Blok: wLength, wValueLength, wType, klucz, [wyrównanie] wartość, dzieci
        Bytes versionBlock(const std::wstring& key, const Bytes& value, uint16_t valueLength, bool text,
                           const std::vector<Bytes>& children)
        {
            Bytes b;
            put16(b, 0); put16(b, valueLength); put16(b, text ? 1 : 0);
            for (wchar_t c : key) put16(b, uint16_t(c));
            put16(b, 0);
            auto align = [&] { while (b.size() % 4) b.push_back(0); };
            if (!value.empty()) { align(); b.insert(b.end(), value.begin(), value.end()); }
            for (const Bytes& child : children) { align(); b.insert(b.end(), child.begin(), child.end()); }
            b[0] = uint8_t(b.size()); b[1] = uint8_t(b.size() >> 8);
            return b;
        }

        Bytes versionString(const wchar_t* key, const std::wstring& value)
        {
            Bytes data;
            for (wchar_t c : value) put16(data, uint16_t(c));
            put16(data, 0);
            return versionBlock(key, data, uint16_t(value.size() + 1), true, {});
        }

        Bytes versionResource(const std::string& gameName, const std::string& fileName)
        {
            const std::wstring name = wide(gameName).substr(0, 200);
            Bytes fixed;
            put32(fixed, 0xFEEF04BD); put32(fixed, 0x00010000);
            for (int i = 0; i < 2; i++) { put32(fixed, 0x00010000); put32(fixed, 0); } // 1.0.0.0
            put32(fixed, 0x3F); put32(fixed, 0); put32(fixed, 0x00040004); put32(fixed, 1);
            for (int i = 0; i < 3; i++) put32(fixed, 0);
            const Bytes table = versionBlock(L"041504B0", {}, 0, true, {
                versionString(L"FileDescription", name),
                versionString(L"FileVersion", L"1.0.0.0"),
                versionString(L"InternalName", name),
                versionString(L"OriginalFilename", wide(fileName).substr(0, 200)),
                versionString(L"ProductName", name),
                versionString(L"ProductVersion", L"1.0.0.0") });
            Bytes translation;
            put16(translation, 0x0415); put16(translation, 0x04B0);
            return versionBlock(L"VS_VERSION_INFO", fixed, uint16_t(fixed.size()), false, {
                versionBlock(L"StringFileInfo", {}, 0, true, { table }),
                versionBlock(L"VarFileInfo", {}, 0, true, { versionBlock(L"Translation", translation, 4, false, {}) }) });
        }

        bool writeResources(const std::wstring& exe, const Image& icon, const Bytes& version)
        {
            const HANDLE update = BeginUpdateResourceW(exe.c_str(), FALSE);
            if (!update) return false;
            bool ok = true;
            auto add = [&](int type, int id, WORD language, const Bytes& data)
            {
                ok = ok && UpdateResourceW(update, MAKEINTRESOURCEW(type), MAKEINTRESOURCEW(id), language,
                                           const_cast<uint8_t*>(data.data()), DWORD(data.size()));
            };
            const int sizes[] = { 16, 20, 24, 32, 40, 48, 64, 128, 256 };
            Bytes group;
            put16(group, 0); put16(group, 1); put16(group, uint32_t(std::size(sizes)));
            int id = 1;
            for (int size : sizes)
            {
                const Bytes image = iconImage(scaleSquare(icon, size));
                add(3 /* RT_ICON */, id, 0, image);
                group.push_back(uint8_t(size)); group.push_back(uint8_t(size)); // 256 zapisuje się jako 0
                group.push_back(0); group.push_back(0);
                put16(group, 1); put16(group, 32); put32(group, uint32_t(image.size())); put16(group, uint32_t(id));
                id++;
            }
            add(14 /* RT_GROUP_ICON */, 1, 0, group);
            add(16 /* RT_VERSION */, 1, 0x0415, version);
            return EndUpdateResourceW(update, ok ? FALSE : TRUE) && ok;
        }

        // Usuwa plik tymczasowy przy każdym wyjściu
        struct TemporaryFile
        {
            fs::path path;
            ~TemporaryFile() { std::error_code ec; fs::remove(path, ec); }
        };

        std::string licensesPath(const std::string& outExe)
        {
            return outExe.substr(0, outExe.size() - 4) + "-licencje.txt";
        }

        bool hasExeExtension(const std::string& path)
        {
            if (path.size() < 5) return false;
            std::string end = path.substr(path.size() - 4);
            for (char& c : end) if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
            const char before = path[path.size() - 5];
            return end == ".exe" && before != '/' && before != '\\';
        }
    }

    bool exportWindows(const std::string& projectDir, const std::string& outExe, const std::string& playerExe, std::string& error)
    {
        error.clear();
        try
        {
            ProjectConfig config;
            if (!loadProjectConfig(projectDir, config, error)) return false;
            if (!hasExeExtension(outExe)) { error = "Plik wyjściowy musi mieć nazwę zakończoną na .exe: " + outExe; return false; }
            if (!isSafeRelativePath(config.mainScene) || !fileExists(joinPath(projectDir, config.mainScene)))
            {
                error = "Brak sceny startowej: " + config.mainScene;
                return false;
            }
            const fs::path out = fs::absolute(fs::u8path(outExe));
            std::error_code ec;

            // wewnątrz projektu tylko export/ i build/ (są pomijane przy pakowaniu)
            const std::string relative = fs::weakly_canonical(out, ec)
                .lexically_relative(fs::weakly_canonical(fs::absolute(fs::u8path(projectDir)), ec)).generic_u8string();
            if (!relative.empty() && relative != ".." && relative.compare(0, 3, "../") != 0
                && relative.compare(0, 7, "export/") != 0 && relative.compare(0, 6, "build/") != 0)
            {
                error = "Eksport wewnątrz projektu musi trafić do katalogu 'export' albo 'build'.";
                return false;
            }

            if (!fileExists(playerExe))
            {
                error = "Brak odtwarzacza gier Windows: " + playerExe + " (zbuduj Waternelo poleceniem build.ps1).";
                return false;
            }
            if (fs::equivalent(out, fs::u8path(playerExe), ec)) { error = "Nie można nadpisać odtwarzacza gier."; return false; }
            std::string previous, ignored;
            if (fs::exists(out, ec) && (!fs::is_regular_file(out, ec) || isLink(outExe) || !readEmbeddedPack(outExe, previous, ignored)))
            {
                error = "Plik już istnieje i nie jest wcześniejszym eksportem gry, więc nie zostanie nadpisany: " + outExe;
                return false;
            }
            const std::string licenses = licensesPath(outExe);
            std::string existing;
            if (fs::exists(fs::u8path(licenses), ec)
                && (isLink(licenses) || !readText(licenses, existing) || existing.compare(0, std::strlen(LicenseHeader), LicenseHeader) != 0))
            {
                error = "Plik już istnieje i nie pochodzi z eksportu, więc nie zostanie nadpisany: " + licenses;
                return false;
            }

            Bytes player;
            if (!readFile(playerExe, player) || player.size() < 1024 || player[0] != 'M' || player[1] != 'Z'
                || std::memcmp(player.data() + player.size() - 8, Magic, 8) == 0)
            {
                error = "Plik odtwarzacza jest uszkodzony albo niewłaściwy: " + playerExe;
                return false;
            }

            Image icon;
            if (config.icon.empty()) icon = defaultIcon();
            else
            {
                Bytes png;
                std::string detail;
                if (!isSafeRelativePath(config.icon) || !readFile(joinPath(projectDir, config.icon), png))
                {
                    error = "Nie znaleziono ikony gry (pole \"icon\" w project.json): " + config.icon;
                    return false;
                }
                if (!decodePng(png, icon, detail) || icon.empty() || icon.width > 4096 || icon.height > 4096)
                {
                    error = "Ikona gry musi być poprawnym obrazem PNG (najwyżej 4096x4096): " + config.icon
                        + (detail.empty() ? "" : " - " + detail);
                    return false;
                }
            }

            std::string pack;
            if (!packDirectory(projectDir, pack, error)) return false;
            if (pack.size() > MaxPackBytes) { error = "Projekt jest zbyt duży na eksport."; return false; }

            if (!out.parent_path().empty()) fs::create_directories(out.parent_path(), ec);
            // Najpierw gotowy plik obok, potem podmiana: nieudany eksport nie niszczy poprzedniego
            TemporaryFile temporary;
            temporary.path = out.parent_path() / (L"~wn-" + std::to_wstring(GetCurrentProcessId()) + L"-"
                + std::to_wstring(GetTickCount64()) + L".tmp");
            const Bytes version = versionResource(config.name, out.filename().u8string());
            bool prepared = false;
            // program antywirusowy potrafi na chwilę zablokować świeżo zapisany plik .exe
            for (int attempt = 0; attempt < 8 && !prepared; attempt++)
            {
                if (attempt) Sleep(150 * attempt);
                if (!writeFile(temporary.path.u8string(), player))
                {
                    if (attempt < 2) continue;
                    error = "Nie można zapisać w katalogu: " + out.parent_path().u8string();
                    return false;
                }
                prepared = writeResources(temporary.path.wstring(), icon, version);
            }
            if (!prepared) { error = "Nie udało się wpisać ikony do pliku .exe (czy program antywirusowy go blokuje?)."; return false; }

            {
                std::ofstream file(temporary.path, std::ios::binary | std::ios::app);
                Bytes footer;
                put32(footer, uint32_t(pack.size())); put32(footer, uint32_t(uint64_t(pack.size()) >> 32));
                footer.insert(footer.end(), Magic, Magic + 8);
                file.write(pack.data(), std::streamsize(pack.size()));
                file.write(reinterpret_cast<const char*>(footer.data()), std::streamsize(footer.size()));
                file.close();
                if (file.fail()) { error = "Nie można zapisać pliku gry (brak miejsca na dysku?)."; return false; }
            }

            const std::string text = std::string(LicenseHeader) + "\nGra: " + config.name
                + "\n\nGra została zbudowana w silniku Waternelo. Poniżej licencje wbudowanych czcionek.\n\n" + fontLicenses() + "\n";
            if (!writeText(licenses, text)) { error = "Nie można zapisać pliku: " + licenses; return false; }

            bool moved = false;
            for (int attempt = 0; attempt < 8 && !moved; attempt++)
            {
                if (attempt) Sleep(150 * attempt);
                moved = MoveFileExW(temporary.path.c_str(), out.c_str(), MOVEFILE_REPLACE_EXISTING) != 0;
            }
            if (!moved) { error = "Nie można zapisać " + outExe + ". Zamknij działającą grę i spróbuj ponownie."; return false; }
            return true;
        }
        catch (const std::bad_alloc&) { error = "Brak pamięci przy eksporcie."; }
        catch (const std::exception& e) { error = std::string("Eksport nieudany: ") + e.what(); }
        return false;
    }
#endif
}
