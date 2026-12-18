#pragma once
// Pomocnicze operacje na tekście UTF-8, wspólne dla pól tekstowych i edytora kodu.
#include <cstddef>
#include <string>

namespace wn::ui::detail
{
    inline bool isContinuation(char c) { return (static_cast<unsigned char>(c) & 0xC0) == 0x80; }

    // Początek następnego / poprzedniego znaku
    inline size_t nextChar(const std::string& s, size_t pos)
    {
        if (pos >= s.size()) return s.size();
        pos++;
        while (pos < s.size() && isContinuation(s[pos])) pos++;
        return pos;
    }

    inline size_t prevChar(const std::string& s, size_t pos)
    {
        if (pos > s.size()) pos = s.size();
        if (pos == 0) return 0;
        pos--;
        while (pos > 0 && isContinuation(s[pos])) pos--;
        return pos;
    }

    // Cofa pozycję do początku znaku (i przycina do długości)
    inline size_t snapChar(const std::string& s, size_t pos)
    {
        if (pos >= s.size()) return s.size();
        while (pos > 0 && isContinuation(s[pos])) pos--;
        return pos;
    }

    // 0 = odstęp, 1 = znak słowa (także litery spoza ASCII), 2 = interpunkcja, 3 = nowa linia
    inline int charClass(char c)
    {
        const auto u = static_cast<unsigned char>(c);
        if (c == '\n') return 3;
        if (c == ' ' || c == '\t' || c == '\r') return 0;
        if (u >= 0x80 || c == '_' || (u >= '0' && u <= '9') || (u >= 'a' && u <= 'z') || (u >= 'A' && u <= 'Z')) return 1;
        return 2;
    }

    // Ctrl+strzałka w lewo: początek słowa przed pozycją
    inline size_t wordLeft(const std::string& s, size_t pos)
    {
        if (pos == 0) return 0;
        if (s[pos - 1] == '\n') return pos - 1;
        while (pos > 0 && charClass(s[pos - 1]) == 0) pos--;
        if (pos == 0 || s[pos - 1] == '\n') return pos;
        const int cls = charClass(s[pos - 1]);
        while (pos > 0 && charClass(s[pos - 1]) == cls) pos--;
        return pos;
    }

    // Ctrl+strzałka w prawo: koniec słowa za pozycją
    inline size_t wordRight(const std::string& s, size_t pos)
    {
        const size_t n = s.size();
        if (pos >= n) return n;
        if (s[pos] == '\n') return pos + 1;
        while (pos < n && charClass(s[pos]) == 0) pos++;
        if (pos >= n || s[pos] == '\n') return pos;
        const int cls = charClass(s[pos]);
        while (pos < n && charClass(s[pos]) == cls) pos++;
        return pos;
    }

    // Zakres słowa (lub ciągu tej samej klasy) pod pozycją; używane przy dwukliku
    inline void wordAt(const std::string& s, size_t pos, size_t& begin, size_t& end)
    {
        pos = snapChar(s, pos);
        // Na końcu linii wybierz to, co stoi przed
        if ((pos >= s.size() || s[pos] == '\n') && pos > 0 && s[pos - 1] != '\n') pos = prevChar(s, pos);
        begin = end = pos;
        if (pos >= s.size() || s[pos] == '\n') return;
        const int cls = charClass(s[pos]);
        while (begin > 0 && charClass(s[begin - 1]) == cls) begin--;
        while (end < s.size() && charClass(s[end]) == cls) end++;
    }

    // Liczba kolumn zajmowanych przez fragment jednej linii (tabulator = 2)
    inline int columnsOf(const std::string& s, size_t begin, size_t end)
    {
        int cols = 0;
        for (size_t i = begin; i < end && i < s.size(); i++)
            if (!isContinuation(s[i]) && s[i] != '\r') cols += s[i] == '\t' ? 2 : 1;
        return cols;
    }

    // Usuwa znaki sterujące; dla tekstu wielowierszowego normalizuje końce linii i tabulatory
    inline std::string sanitize(const std::string& in, bool multiline)
    {
        std::string out;
        out.reserve(in.size());
        for (size_t i = 0; i < in.size(); i++)
        {
            const char c = in[i];
            const auto u = static_cast<unsigned char>(c);
            if (c == '\r')
            {
                if (multiline && (i + 1 >= in.size() || in[i + 1] != '\n')) out += '\n';
            }
            else if (c == '\n') out += multiline ? '\n' : ' ';
            else if (c == '\t') out += multiline ? "  " : " ";
            else if (u >= 32 && u != 127) out += c;
        }
        return out;
    }
}
