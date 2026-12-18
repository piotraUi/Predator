#pragma once
// Nazwa gry -> nazwa pliku lub katalogu (eksport Windows, odtwarzacz, CLI i MCP muszą liczyć ją tak samo)
#include "wn/util.h"

#include <cstdint>
#include <string>

namespace wn
{
    // Nazwa dozwolona w systemie plików Windows (UTF-8, polskie znaki zostają). Nigdy pusta.
    inline std::string safeGameName(const std::string& name)
    {
        std::string out;
        size_t pos = 0;
        for (int count = 0; pos < name.size() && count < 60; count++)
        {
            const uint32_t c = utf8Next(name, pos);
            const bool bad = c < 32 || c == 127 || (c < 128 && std::string("<>:\"/\\|?*").find(char(c)) != std::string::npos);
            utf8Append(out, bad ? uint32_t('_') : c);
        }
        while (!out.empty() && (out.back() == ' ' || out.back() == '.')) out.pop_back();
        out.erase(0, out.find_first_not_of(" ."));
        if (out.empty()) return "Gra";
        // nazwy urządzeń Windows ("CON", "COM1.txt") są niedozwolone
        std::string base = out.substr(0, out.find('.'));
        while (!base.empty() && base.back() == ' ') base.pop_back();
        for (char& c : base)
            if (c >= 'a' && c <= 'z') c = char(c - 'a' + 'A');
        const bool numbered = base.size() == 4 && (base.compare(0, 3, "COM") == 0 || base.compare(0, 3, "LPT") == 0)
            && base[3] >= '0' && base[3] <= '9';
        if (numbered || base == "CON" || base == "PRN" || base == "AUX" || base == "NUL" || base == "CONIN$" || base == "CONOUT$")
            out.insert(0, "_");
        return out;
    }
}
