#pragma once
// Pliki, PNG, base64, UTF-8, paczki projektów. Implementacja: src/core.
// Wszystkie ścieżki to std::string w UTF-8 (także na Windows).
#include "wn/image.h"
#include <cstdint>
#include <string>
#include <vector>

namespace wn
{
    using Bytes = std::vector<uint8_t>;

    bool readFile(const std::string& path, Bytes& out);
    bool readText(const std::string& path, std::string& out); // usuwa BOM
    bool writeFile(const std::string& path, const Bytes& data); // tworzy brakujące katalogi
    bool writeText(const std::string& path, const std::string& text);
    bool fileExists(const std::string& path);
    bool isDirectory(const std::string& path);
    // Pliki rekurencyjnie, ścieżki względne z '/', posortowane
    // Dowiązania (symlink, junction) są pomijane i nigdy nie są śledzone.
    std::vector<std::string> listFiles(const std::string& dir);
    bool isLink(const std::string& path); // symlink albo junction (także zerwany)
    // Usuwa plik lub katalog. Używaj zamiast std::filesystem::remove_all, które w MinGW
    // kasuje zawartość celu junction. Dowiązania są usuwane bez wchodzenia do nich.
    bool removeTree(const std::string& path);
    std::string joinPath(const std::string& a, const std::string& b);
    std::string parentPath(const std::string& path);
    std::string fileName(const std::string& path);
    // true tylko dla ścieżki względnej, która nie wychodzi poza katalog (bez "..", bez dysku)
    bool isSafeRelativePath(const std::string& path);

    std::string base64Encode(const Bytes& data);
    bool base64Decode(const std::string& text, Bytes& out);

    // Dekoduje 8-bitowe PNG: szarość, RGB, paleta (z tRNS), szarość+alfa, RGBA; bez przeplotu
    bool decodePng(const Bytes& data, Image& out, std::string& error);
    Bytes encodePng(const Image& image); // RGBA

    // UTF-8: czyta kod znaku od pos i przesuwa pos; błędne bajty -> U+FFFD
    uint32_t utf8Next(const std::string& s, size_t& pos);
    void utf8Append(std::string& s, uint32_t codepoint);

    // Paczka projektu: JSON {"format":"waternelo-pack","version":1,"files":{"ścieżka":"base64"}}
    // Pomija katalogi "build", "export" i pliki/katalogi zaczynające się od '.'
    bool packDirectory(const std::string& dir, std::string& outJson, std::string& error);
    bool unpackToDirectory(const std::string& packJson, const std::string& dir, std::string& error);
}
