#pragma once
// Pliki od użytkownika (import do projektu, wczytanie paczki): sprawdzanie i zapis. Bez GUI.
#include <cstddef>
#include <string>

namespace wn::editor
{
    // Limity biorą się z pojemności pamięci przeglądarki (localStorage to zwykle ok. 5 mln znaków)
    constexpr std::size_t kMaxImportBytes = std::size_t(2) << 20;
    constexpr std::size_t kMaxScriptBytes = std::size_t(256) << 10;
    constexpr std::size_t kMaxPackFileBytes = std::size_t(32) << 20;
    constexpr int kMaxImageSide = 4096;

    // Sprawdza plik PNG, TTF albo .wl i wyznacza ścieżkę w projekcie ("assets/..." lub "scripts/...").
    // 'name' to nazwa od użytkownika; katalogi i niedozwolone znaki są usuwane.
    bool prepareImport(const std::string& name, const std::string& data, std::string& target, std::string& error);

    // Rozpakowuje paczkę do nowego folderu w 'projectsDir' (nazwa z project.json albo z 'packName').
    // Istniejących folderów ani projektów zapisanych w przeglądarce nie nadpisuje.
    bool installPack(const std::string& pack, const std::string& packName, const std::string& projectsDir,
        std::string& directory, std::string& error);

    // Klucz, pod którym przeglądarka przechowuje projekt z danego folderu
    std::string storedProjectKey(const std::string& directory);
}
