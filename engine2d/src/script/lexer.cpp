#include "lexer.h"

#include "internal.h"

namespace wn::script
{
    namespace
    {
        bool isDigit(char c) { return c >= '0' && c <= '9'; }
        bool isNameStart(char c)
        {
            return c == '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || static_cast<unsigned char>(c) >= 0x80;
        }
        bool isNameChar(char c) { return isNameStart(c) || isDigit(c); }

        Tok keyword(const std::string& s)
        {
            static const std::unordered_map<std::string, Tok> words = {
                { "var", Tok::Var }, { "func", Tok::Func }, { "if", Tok::If }, { "else", Tok::Else },
                { "while", Tok::While }, { "for", Tok::For }, { "in", Tok::In }, { "return", Tok::Return },
                { "break", Tok::Break }, { "continue", Tok::Continue }, { "true", Tok::True },
                { "false", Tok::False }, { "nil", Tok::Nil }, { "and", Tok::And }, { "or", Tok::Or },
                { "not", Tok::Not } };
            const auto it = words.find(s);
            return it == words.end() ? Tok::Name : it->second;
        }
    }

    std::vector<Token> tokenize(const std::string& src)
    {
        std::vector<Token> tokens;
        std::size_t i = src.compare(0, 3, "\xEF\xBB\xBF") == 0 ? 3 : 0;
        int line = 1;
        bool newline = false;
        const std::size_t n = src.size();
        auto peek = [&](std::size_t k) { return i + k < n ? src[i + k] : '\0'; };

        while (true)
        {
            // białe znaki i komentarze
            while (i < n)
            {
                const char c = src[i];
                if (c == '\n') { ++line; newline = true; ++i; }
                else if (c == ' ' || c == '\t' || c == '\r' || c == '\f' || c == '\v') ++i;
                else if (c == '\xC2' && peek(1) == '\xA0') i += 2; // twarda spacja
                else if (c == '/' && peek(1) == '/')
                {
                    while (i < n && src[i] != '\n') ++i;
                }
                else if (c == '/' && peek(1) == '*')
                {
                    const int start = line;
                    i += 2;
                    while (true)
                    {
                        if (i >= n) throw CompileError{ start, "niezamknięty komentarz '/*'" };
                        if (src[i] == '*' && peek(1) == '/') { i += 2; break; }
                        if (src[i] == '\n') { ++line; newline = true; }
                        ++i;
                    }
                }
                else break;
            }

            Token t;
            t.line = line;
            t.newlineBefore = newline;
            newline = false;
            if (i >= n)
            {
                tokens.push_back(t);
                return tokens;
            }
            const char c = src[i];
            if (isDigit(c) || (c == '.' && isDigit(peek(1))))
            {
                const std::size_t start = i;
                while (isDigit(peek(0))) ++i;
                if (peek(0) == '.' && isDigit(peek(1)))
                {
                    ++i;
                    while (isDigit(peek(0))) ++i;
                }
                if ((peek(0) == 'e' || peek(0) == 'E') &&
                    (isDigit(peek(1)) || ((peek(1) == '+' || peek(1) == '-') && isDigit(peek(2)))))
                {
                    i += 2;
                    while (isDigit(peek(0))) ++i;
                }
                if (isNameChar(peek(0)))
                {
                    while (isNameChar(peek(0))) ++i;
                    throw CompileError{ line, "błędna liczba '" + src.substr(start, i - start) + "'" };
                }
                t.type = Tok::Number;
                t.text = src.substr(start, i - start);
                if (!parseNumber(t.text, t.number)) throw CompileError{ line, "błędna lub zbyt duża liczba '" + t.text + "'" };
            }
            else if (isNameStart(c))
            {
                const std::size_t start = i;
                while (i < n && isNameChar(src[i])) ++i;
                t.text = src.substr(start, i - start);
                t.type = keyword(t.text);
            }
            else if (c == '"' || c == '\'')
            {
                ++i;
                t.type = Tok::String;
                while (true)
                {
                    if (i >= n || src[i] == '\n') throw CompileError{ line, "niezamknięty napis" };
                    char ch = src[i++];
                    if (ch == c) break;
                    if (ch == '\\')
                    {
                        if (i >= n || src[i] == '\n') throw CompileError{ line, "niezamknięty napis" };
                        const char e = src[i++];
                        if (e == 'n') ch = '\n';
                        else if (e == 't') ch = '\t';
                        else if (e == '\\' || e == '"' || e == '\'') ch = e;
                        else
                        {
                            const std::size_t size = utf8CharSize(src, i - 1);
                            throw CompileError{ line, "nieznana sekwencja '\\" + src.substr(i - 1, size) + "' w napisie" };
                        }
                    }
                    t.text.push_back(ch);
                }
                if (t.text.size() > kMaxString) throw CompileError{ line, "zbyt długi napis" };
            }
            else
            {
                const bool eq = peek(1) == '=';
                auto one = [&](Tok type) { t.type = type; t.text = src.substr(i, 1); i += 1; };
                auto pair = [&](Tok withEq, Tok alone) {
                    t.type = eq ? withEq : alone;
                    t.text = src.substr(i, eq ? 2 : 1);
                    i += eq ? 2 : 1;
                };
                switch (c)
                {
                case '(': one(Tok::LParen); break;
                case ')': one(Tok::RParen); break;
                case '{': one(Tok::LBrace); break;
                case '}': one(Tok::RBrace); break;
                case '[': one(Tok::LBracket); break;
                case ']': one(Tok::RBracket); break;
                case ',': one(Tok::Comma); break;
                case ':': one(Tok::Colon); break;
                case ';': one(Tok::Semicolon); break;
                case '.': one(Tok::Dot); break;
                case '%':
                    if (eq) throw CompileError{ line, "operator '%=' nie istnieje" };
                    one(Tok::Percent);
                    break;
                case '=': pair(Tok::Eq, Tok::Assign); break;
                case '+':
                    if (peek(1) == '+') throw CompileError{ line, "operator '++' nie istnieje, użyj '+= 1'" };
                    pair(Tok::PlusAssign, Tok::Plus);
                    break;
                case '-': pair(Tok::MinusAssign, Tok::Minus); break;
                case '*': pair(Tok::StarAssign, Tok::Star); break;
                case '/': pair(Tok::SlashAssign, Tok::Slash); break;
                case '<': pair(Tok::Le, Tok::Lt); break;
                case '>': pair(Tok::Ge, Tok::Gt); break;
                case '!':
                    if (!eq) throw CompileError{ line, "nieoczekiwany znak '!', użyj 'not'" };
                    pair(Tok::Ne, Tok::Ne);
                    break;
                case '&': throw CompileError{ line, "nieoczekiwany znak '&', użyj 'and'" };
                case '|': throw CompileError{ line, "nieoczekiwany znak '|', użyj 'or'" };
                case '#': throw CompileError{ line, "nieoczekiwany znak '#' (komentarz zaczyna się od '//', długość listy to len(x))" };
                default:
                {
                    const std::string shown = static_cast<unsigned char>(c) < 32 ? std::string("(sterujący)") : std::string(1, c);
                    throw CompileError{ line, "nieoczekiwany znak '" + shown + "'" };
                }
                }
            }
            tokens.push_back(std::move(t));
        }
    }
}
