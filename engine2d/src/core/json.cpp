#include "wn/json.h"
#include "wn/util.h"

#include <climits>
#include <clocale>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include <unordered_map>

namespace wn
{
    namespace
    {
        // Maksymalne zagnieżdżenie tablic/obiektów. Chroni stos (także mały stos w WWW)
        // przy parsowaniu, kopiowaniu, zapisie i niszczeniu drzewa.
        constexpr int kMaxDepth = 200;

        const Json& nullJson()
        {
            static const Json value;
            return value;
        }

        char localeDecimalPoint()
        {
            const std::lconv* lc = std::localeconv();
            return (lc && lc->decimal_point && lc->decimal_point[0]) ? lc->decimal_point[0] : '.';
        }

        void dumpNumber(std::string& out, double v)
        {
            if (!std::isfinite(v))
            {
                out += "null";
                return;
            }
            char buf[40];
            if (v == std::floor(v) && std::fabs(v) < 9007199254740992.0)
            {
                std::snprintf(buf, sizeof buf, "%lld", static_cast<long long>(v));
                out += buf;
                return;
            }
            // Najkrótszy zapis, który wraca do tej samej wartości
            for (int precision = 15; precision <= 17; ++precision)
            {
                std::snprintf(buf, sizeof buf, "%.*g", precision, v);
                if (std::strtod(buf, nullptr) == v)
                    break;
            }
            const char point = localeDecimalPoint();
            for (char* p = buf; *p; ++p)
                if (*p == point)
                    *p = '.';
            out += buf;
        }

        void dumpString(std::string& out, const std::string& s)
        {
            out += '"';
            size_t pos = 0;
            while (pos < s.size())
            {
                const unsigned char c = static_cast<unsigned char>(s[pos]);
                if (c >= 0x80)
                {
                    // Błędne bajty są zamieniane na U+FFFD, żeby wynik był poprawnym UTF-8
                    utf8Append(out, utf8Next(s, pos));
                    continue;
                }
                ++pos;
                switch (c)
                {
                case '"': out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:
                    if (c < 0x20)
                    {
                        char buf[8];
                        std::snprintf(buf, sizeof buf, "\\u%04x", c);
                        out += buf;
                    }
                    else
                        out += static_cast<char>(c);
                }
            }
            out += '"';
        }

        void newLine(std::string& out, int indent, int depth)
        {
            out += '\n';
            out.append(static_cast<size_t>(indent) * static_cast<size_t>(depth), ' ');
        }

        void dumpValue(std::string& out, const Json& j, int indent, int depth)
        {
            switch (j.type())
            {
            case Json::Type::Null: out += "null"; break;
            case Json::Type::Bool: out += j.asBool() ? "true" : "false"; break;
            case Json::Type::Number: dumpNumber(out, j.asNumber()); break;
            case Json::Type::String: dumpString(out, j.asString()); break;
            case Json::Type::Array:
            {
                out += '[';
                bool first = true;
                for (const Json& item : j.items())
                {
                    if (!first)
                        out += ',';
                    first = false;
                    if (indent >= 0)
                        newLine(out, indent, depth + 1);
                    dumpValue(out, item, indent, depth + 1);
                }
                if (!first && indent >= 0)
                    newLine(out, indent, depth);
                out += ']';
                break;
            }
            case Json::Type::Object:
            {
                out += '{';
                bool first = true;
                for (const auto& member : j.members())
                {
                    if (!first)
                        out += ',';
                    first = false;
                    if (indent >= 0)
                        newLine(out, indent, depth + 1);
                    dumpString(out, member.first);
                    out += indent >= 0 ? ": " : ":";
                    dumpValue(out, member.second, indent, depth + 1);
                }
                if (!first && indent >= 0)
                    newLine(out, indent, depth);
                out += '}';
                break;
            }
            }
        }

        class Parser
        {
        public:
            explicit Parser(const std::string& text) : m_text(text) {}

            bool run(Json& out, std::string& error)
            {
                if (m_text.compare(0, 3, "\xEF\xBB\xBF") == 0)
                    m_pos = m_start = 3;
                skipSpace();
                bool ok = parseValue(out, 0);
                if (ok)
                {
                    skipSpace();
                    if (m_pos < m_text.size())
                        ok = fail("nieoczekiwane znaki po końcu danych");
                }
                if (!ok)
                    error = location() + ": " + m_error;
                return ok;
            }

        private:
            const std::string& m_text;
            size_t m_pos = 0;
            size_t m_start = 0;
            std::string m_error;

            bool fail(const char* message)
            {
                m_error = message;
                return false;
            }

            std::string location() const
            {
                size_t line = 1, column = 1;
                for (size_t i = m_start; i < m_pos && i < m_text.size(); ++i)
                {
                    const unsigned char c = static_cast<unsigned char>(m_text[i]);
                    if (c == '\n')
                    {
                        ++line;
                        column = 1;
                    }
                    else if ((c & 0xC0) != 0x80) // bajty kontynuacji UTF-8 nie liczą się do kolumny
                        ++column;
                }
                return std::to_string(line) + ":" + std::to_string(column);
            }

            char peek() const { return m_pos < m_text.size() ? m_text[m_pos] : '\0'; }

            void skipSpace()
            {
                while (m_pos < m_text.size())
                {
                    const char c = m_text[m_pos];
                    if (c != ' ' && c != '\t' && c != '\n' && c != '\r')
                        break;
                    ++m_pos;
                }
            }

            bool parseValue(Json& out, int depth)
            {
                if (m_pos >= m_text.size())
                    return fail("nieoczekiwany koniec danych");
                const char c = m_text[m_pos];
                if (c == '{')
                    return parseObject(out, depth + 1);
                if (c == '[')
                    return parseArray(out, depth + 1);
                if (c == '"')
                {
                    std::string s;
                    if (!parseString(s))
                        return false;
                    out = Json(std::move(s));
                    return true;
                }
                if (c == '-' || isDigit(c))
                    return parseNumber(out);
                if (matchWord("true"))
                    out = Json(true);
                else if (matchWord("false"))
                    out = Json(false);
                else if (matchWord("null"))
                    out = Json();
                else
                    return fail("oczekiwano wartości");
                return true;
            }

            bool matchWord(const char* word)
            {
                const size_t length = std::strlen(word);
                if (m_text.compare(m_pos, length, word) != 0)
                    return false;
                m_pos += length;
                return true;
            }

            static bool isDigit(char c) { return c >= '0' && c <= '9'; }

            bool skipDigits()
            {
                if (!isDigit(peek()))
                    return fail("niepoprawna liczba");
                while (isDigit(peek()))
                    ++m_pos;
                return true;
            }

            bool parseNumber(Json& out)
            {
                const size_t begin = m_pos;
                if (peek() == '-')
                    ++m_pos;
                if (peek() == '0')
                {
                    ++m_pos;
                    if (isDigit(peek()))
                        return fail("liczba nie może zaczynać się od zera");
                }
                else if (!skipDigits())
                    return false;
                if (peek() == '.')
                {
                    ++m_pos;
                    if (!skipDigits())
                        return false;
                }
                if (peek() == 'e' || peek() == 'E')
                {
                    ++m_pos;
                    if (peek() == '+' || peek() == '-')
                        ++m_pos;
                    if (!skipDigits())
                        return false;
                }
                std::string token = m_text.substr(begin, m_pos - begin);
                const char point = localeDecimalPoint();
                for (char& ch : token)
                    if (ch == '.')
                        ch = point;
                const double value = std::strtod(token.c_str(), nullptr);
                if (!std::isfinite(value))
                {
                    m_pos = begin;
                    return fail("liczba poza zakresem");
                }
                out = Json(value);
                return true;
            }

            bool parseHex4(uint32_t& value)
            {
                value = 0;
                for (int i = 0; i < 4; ++i)
                {
                    const char c = peek();
                    uint32_t digit;
                    if (c >= '0' && c <= '9')
                        digit = static_cast<uint32_t>(c - '0');
                    else if (c >= 'a' && c <= 'f')
                        digit = static_cast<uint32_t>(c - 'a' + 10);
                    else if (c >= 'A' && c <= 'F')
                        digit = static_cast<uint32_t>(c - 'A' + 10);
                    else
                        return fail("niepoprawna sekwencja \\u");
                    value = value * 16 + digit;
                    ++m_pos;
                }
                return true;
            }

            bool parseString(std::string& out)
            {
                const size_t open = m_pos;
                ++m_pos; // cudzysłów
                for (;;)
                {
                    size_t run = m_pos;
                    while (run < m_text.size())
                    {
                        const unsigned char c = static_cast<unsigned char>(m_text[run]);
                        if (c == '"' || c == '\\' || c < 0x20)
                            break;
                        ++run;
                    }
                    out.append(m_text, m_pos, run - m_pos);
                    m_pos = run;
                    if (m_pos >= m_text.size())
                    {
                        m_pos = open;
                        return fail("niezamknięty napis");
                    }
                    const char c = m_text[m_pos];
                    if (c == '"')
                    {
                        ++m_pos;
                        return true;
                    }
                    if (c != '\\')
                        return fail("niedozwolony znak sterujący w napisie");
                    ++m_pos;
                    const char escape = peek();
                    ++m_pos;
                    switch (escape)
                    {
                    case '"': out += '"'; break;
                    case '\\': out += '\\'; break;
                    case '/': out += '/'; break;
                    case 'b': out += '\b'; break;
                    case 'f': out += '\f'; break;
                    case 'n': out += '\n'; break;
                    case 'r': out += '\r'; break;
                    case 't': out += '\t'; break;
                    case 'u':
                    {
                        uint32_t code;
                        if (!parseHex4(code))
                            return false;
                        if (code >= 0xD800 && code <= 0xDBFF && m_text.compare(m_pos, 2, "\\u") == 0)
                        {
                            const size_t save = m_pos;
                            m_pos += 2;
                            uint32_t low;
                            if (!parseHex4(low))
                                return false;
                            if (low >= 0xDC00 && low <= 0xDFFF)
                                code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                            else
                                m_pos = save; // samotny surogat; następną sekwencję czytamy osobno
                        }
                        utf8Append(out, code); // samotne surogaty -> U+FFFD
                        break;
                    }
                    default:
                        --m_pos;
                        return fail("nieznana sekwencja ucieczki w napisie");
                    }
                }
            }

            bool parseArray(Json& out, int depth)
            {
                if (depth > kMaxDepth)
                    return fail("zbyt głębokie zagnieżdżenie");
                ++m_pos;
                out = Json::array();
                Json::Array& items = out.mutableItems();
                skipSpace();
                if (peek() == ']')
                {
                    ++m_pos;
                    return true;
                }
                for (;;)
                {
                    skipSpace();
                    Json item;
                    if (!parseValue(item, depth))
                        return false;
                    items.push_back(std::move(item));
                    skipSpace();
                    if (peek() == ',')
                    {
                        ++m_pos;
                        continue;
                    }
                    if (peek() == ']')
                    {
                        ++m_pos;
                        return true;
                    }
                    return fail("oczekiwano ',' lub ']'");
                }
            }

            bool parseObject(Json& out, int depth)
            {
                if (depth > kMaxDepth)
                    return fail("zbyt głębokie zagnieżdżenie");
                ++m_pos;
                out = Json::object();
                // Klucze zbieramy z indeksem, żeby duże obiekty nie kosztowały O(n^2).
                // Powtórzony klucz: wygrywa ostatnia wartość.
                // Nagłówek nie daje zapisu do m_object; const_cast jest tu poprawny, bo out nie jest const.
                Json::Object& members = const_cast<Json::Object&>(out.members());
                std::unordered_map<std::string, size_t> index;
                skipSpace();
                if (peek() == '}')
                {
                    ++m_pos;
                    return true;
                }
                for (;;)
                {
                    skipSpace();
                    if (peek() != '"')
                        return fail("oczekiwano klucza w cudzysłowie");
                    std::string key;
                    if (!parseString(key))
                        return false;
                    skipSpace();
                    if (peek() != ':')
                        return fail("oczekiwano ':'");
                    ++m_pos;
                    skipSpace();
                    Json value;
                    if (!parseValue(value, depth))
                        return false;
                    const auto inserted = index.emplace(key, members.size());
                    if (inserted.second)
                        members.emplace_back(std::move(key), std::move(value));
                    else
                        members[inserted.first->second].second = std::move(value);
                    skipSpace();
                    if (peek() == ',')
                    {
                        ++m_pos;
                        continue;
                    }
                    if (peek() == '}')
                    {
                        ++m_pos;
                        break;
                    }
                    return fail("oczekiwano ',' lub '}'");
                }
                return true;
            }
        };
    }

    bool Json::asBool(bool def) const { return isBool() ? m_bool : def; }

    double Json::asNumber(double def) const { return isNumber() ? m_number : def; }

    int Json::asInt(int def) const
    {
        if (!isNumber() || std::isnan(m_number))
            return def;
        if (m_number >= static_cast<double>(INT_MAX))
            return INT_MAX;
        if (m_number <= static_cast<double>(INT_MIN))
            return INT_MIN;
        return static_cast<int>(m_number);
    }

    std::string Json::asString(const std::string& def) const { return isString() ? m_string : def; }

    const Json::Array& Json::items() const
    {
        static const Array empty;
        return isArray() ? m_array : empty;
    }

    const Json::Object& Json::members() const
    {
        static const Object empty;
        return isObject() ? m_object : empty;
    }

    const Json& Json::operator[](const std::string& key) const
    {
        if (isObject())
            for (const auto& member : m_object)
                if (member.first == key)
                    return member.second;
        return nullJson();
    }

    bool Json::has(const std::string& key) const
    {
        if (isObject())
            for (const auto& member : m_object)
                if (member.first == key)
                    return true;
        return false;
    }

    Json& Json::set(const std::string& key, Json value)
    {
        if (!isObject())
            *this = object();
        if (Json* existing = find(key))
            *existing = std::move(value);
        else
            m_object.emplace_back(key, std::move(value));
        return *this;
    }

    bool Json::erase(const std::string& key)
    {
        if (!isObject())
            return false;
        for (auto it = m_object.begin(); it != m_object.end(); ++it)
            if (it->first == key)
            {
                m_object.erase(it);
                return true;
            }
        return false;
    }

    Json* Json::find(const std::string& key)
    {
        if (isObject())
            for (auto& member : m_object)
                if (member.first == key)
                    return &member.second;
        return nullptr;
    }

    void Json::push(Json value)
    {
        mutableItems().push_back(std::move(value));
    }

    size_t Json::size() const
    {
        if (isArray())
            return m_array.size();
        return isObject() ? m_object.size() : 0;
    }

    const Json& Json::at(size_t index) const
    {
        return (isArray() && index < m_array.size()) ? m_array[index] : nullJson();
    }

    Json::Array& Json::mutableItems()
    {
        if (!isArray())
            *this = array();
        return m_array;
    }

    std::string Json::dump(int indent) const
    {
        std::string out;
        dumpValue(out, *this, indent > 16 ? 16 : indent, 0);
        return out;
    }

    bool Json::parse(const std::string& text, Json& out, std::string& error)
    {
        try
        {
            Json result;
            Parser parser(text);
            if (!parser.run(result, error))
            {
                out = Json();
                return false;
            }
            out = std::move(result);
            error.clear();
            return true;
        }
        catch (const std::bad_alloc&)
        {
            out = Json();
            error = "1:1: brak pamięci";
            return false;
        }
    }
}
