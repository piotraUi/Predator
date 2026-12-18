#pragma once
// Kolorowanie składni WaterScript (patrz docs/SCRIPT.md).
#include <cstddef>
#include <vector>

namespace wn::ui::detail
{
    enum class Token : unsigned char
    {
        Text, Keyword, Constant, Special, Function, Builtin, Number, String, Comment, Operator
    };

    struct Span
    {
        size_t begin, end; // bajty względem początku linii
        Token token;
    };

    // Dzieli jedną linię (bez '\n') na fragmenty. 'inComment' to stan komentarza blokowego na wejściu;
    // funkcja zwraca stan na końcu linii. 'out' może być nullptr, gdy potrzebny jest tylko stan.
    bool tokenizeLine(const char* line, size_t length, bool inComment, std::vector<Span>* out);
}
