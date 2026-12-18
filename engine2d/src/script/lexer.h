#pragma once
#include <string>
#include <vector>

namespace wn::script
{
    enum class Tok
    {
        End, Number, String, Name,
        Var, Func, If, Else, While, For, In, Return, Break, Continue, True, False, Nil, And, Or, Not,
        LParen, RParen, LBrace, RBrace, LBracket, RBracket, Comma, Colon, Semicolon, Dot,
        Assign, PlusAssign, MinusAssign, StarAssign, SlashAssign,
        Plus, Minus, Star, Slash, Percent, Eq, Ne, Lt, Le, Gt, Ge
    };

    struct Token
    {
        Tok type = Tok::End;
        std::string text; // nazwa, słowo kluczowe lub treść napisu
        double number = 0;
        int line = 1;
        bool newlineBefore = false;
    };

    struct CompileError
    {
        int line;
        std::string message;
    };

    // Rzuca CompileError
    std::vector<Token> tokenize(const std::string& source);

    inline bool isKeyword(Tok t) { return t >= Tok::Var && t <= Tok::Not; }
}
