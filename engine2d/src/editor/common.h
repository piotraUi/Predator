#pragma once
// Wspólne drobiazgi edytora: pliki użytkownika, tekst, punkty zaczepienia dla testów.
#include "wn/math.h"
#include <string>
#include <vector>

namespace wn::editor
{
    // Testy: prostokąty widżetów narysowanych w ostatniej klatce, po identyfikatorze.
    namespace hooks
    {
        void clear();
        void record(const std::string& id, Rect r);
        bool find(const std::string& id, Rect& out);
        std::vector<std::string> ids();
    }

    int utf8Length(const std::string& s);
    // Skraca tekst tak, by zmieścił się w 'width' pikselach czcionki interfejsu
    std::string fitText(const std::string& s, float width, float px = 14);
    // Jak fitText, ale ucina początek (dla ścieżek)
    std::string fitPath(const std::string& s, float width, float px = 14);
    // Łamie na linie mieszczące się w 'width' pikselach
    std::vector<std::string> wrapText(const std::string& s, float width, float px = 14);
    std::string trim(const std::string& s);
    bool endsWith(const std::string& s, const std::string& suffix);
    bool startsWith(const std::string& s, const std::string& prefix);
    std::string formatNumber(double v);
    // Nazwa nadająca się na plik/katalog (zachowuje polskie litery)
    std::string sanitizeFileName(const std::string& name);

    std::string absolutePath(const std::string& path);
    std::string normalizePath(const std::string& path); // '/' i bez końcowego ukośnika
    bool directoryIsEmptyOrMissing(const std::string& path);
    std::vector<std::string> subdirectories(const std::string& dir); // pełne ścieżki, posortowane
    std::string tempDirectory();
    std::string uniqueSuffix(); // do nazw katalogów tymczasowych
    void removeDirectoryTree(const std::string& path); // TYLKO dla własnych katalogów tymczasowych

    // Zmienna środowiskowa WATERNELO_HOME przenosi ustawienia i projekty (testy)
    std::string settingsDirectory();
    std::string projectsDirectory();
}
