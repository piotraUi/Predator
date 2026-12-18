#include "internal.h"

#include <algorithm>
#include <clocale>
#include <cmath>
#include <cstdlib>
#include <locale>
#include <sstream>

namespace wn::script
{
    std::string formatNumber(double v)
    {
        if (std::isnan(v)) return "nan";
        if (std::isinf(v)) return v > 0 ? "inf" : "-inf";
        if (v == 0) return "0";
        if (v == std::floor(v) && std::fabs(v) < 1e15) return std::to_string(static_cast<long long>(v));
        // najkrótszy zapis, który wraca do tej samej liczby
        std::string text;
        for (int precision = 15; precision <= 17; ++precision)
        {
            std::ostringstream out;
            out.imbue(std::locale::classic());
            out.precision(precision);
            out << v;
            text = out.str();
            double back = 0;
            if (parseNumber(text, back) && back == v) break;
        }
        return text;
    }

    bool parseNumber(const std::string& text, double& out)
    {
        const char* blanks = " \t\r\n";
        const std::size_t first = text.find_first_not_of(blanks);
        if (first == std::string::npos) return false;
        const std::size_t last = text.find_last_not_of(blanks);
        const std::string s = text.substr(first, last - first + 1);
        // tylko zwykły zapis dziesiętny: [+-]cyfry[.cyfry][e[+-]cyfry]
        std::size_t i = (s[0] == '+' || s[0] == '-') ? 1 : 0;
        auto digits = [&] {
            std::size_t n = 0;
            while (i < s.size() && s[i] >= '0' && s[i] <= '9') { ++i; ++n; }
            return n;
        };
        std::size_t count = digits();
        if (i < s.size() && s[i] == '.') { ++i; count += digits(); }
        if (count == 0) return false;
        if (i < s.size() && (s[i] == 'e' || s[i] == 'E'))
        {
            ++i;
            if (i < s.size() && (s[i] == '+' || s[i] == '-')) ++i;
            if (digits() == 0) return false;
        }
        if (i != s.size()) return false;
        // strtod zależy od locale: podstaw jego separator dziesiętny
        std::string local = s;
        const std::size_t dot = local.find('.');
        if (dot != std::string::npos) local.replace(dot, 1, std::localeconv()->decimal_point);
        const double v = std::strtod(local.c_str(), nullptr); // niedomiar daje 0 lub liczbę zdenormalizowaną
        if (!std::isfinite(v)) return false;
        out = v;
        return true;
    }

    std::size_t utf8CharSize(const std::string& s, std::size_t i)
    {
        std::size_t n = 1;
        while (i + n < s.size() && n < 4 && (static_cast<unsigned char>(s[i + n]) & 0xC0) == 0x80) ++n;
        return n;
    }

    std::size_t utf8Length(const std::string& s)
    {
        std::size_t n = 0;
        for (std::size_t i = 0; i < s.size(); i += utf8CharSize(s, i)) ++n;
        return n;
    }

    namespace
    {
        bool isPlainKey(const std::string& key)
        {
            if (key.empty() || (key[0] >= '0' && key[0] <= '9')) return false;
            for (unsigned char c : key)
                if (!(c == '_' || c >= 0x80 || (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')))
                    return false;
            return true;
        }

        struct Printer
        {
            std::string out;
            std::vector<const void*> path;

            bool full() const { return out.size() >= kMaxText; }

            void append(const std::string& s)
            {
                if (full()) return;
                out.append(s, 0, kMaxText - out.size());
            }

            void quoted(const std::string& s)
            {
                append("\"");
                for (std::size_t i = 0; i < s.size() && !full(); ++i)
                {
                    const char c = s[i];
                    if (c == '"') append("\\\"");
                    else if (c == '\\') append("\\\\");
                    else if (c == '\n') append("\\n");
                    else if (c == '\t') append("\\t");
                    else out.push_back(c);
                }
                append("\"");
            }

            void write(const Value& v, bool nested)
            {
                if (full()) return;
                switch (v.type())
                {
                case Type::Nil: append("nil"); break;
                case Type::Bool: append(v.asBool() ? "true" : "false"); break;
                case Type::Number: append(formatNumber(v.asNumber())); break;
                case Type::String:
                    if (nested) quoted(v.asString());
                    else out += v.asString();
                    break;
                case Type::List:
                {
                    const ListPtr& list = v.asList();
                    if (!list) { append("[]"); break; }
                    if (!enter(list.get())) { append("[...]"); break; }
                    append("[");
                    for (std::size_t i = 0; i < list->size() && !full(); ++i)
                    {
                        if (i) append(", ");
                        write((*list)[i], true);
                    }
                    append("]");
                    path.pop_back();
                    break;
                }
                case Type::Map:
                {
                    const MapPtr& map = v.asMap();
                    if (!map) { append("{}"); break; }
                    if (!enter(map.get())) { append("{...}"); break; }
                    append("{");
                    bool first = true;
                    for (const auto& [key, item] : *map)
                    {
                        if (full()) break;
                        if (!first) append(", ");
                        first = false;
                        if (isPlainKey(key)) append(key);
                        else quoted(key);
                        append(": ");
                        write(item, true);
                    }
                    append("}");
                    path.pop_back();
                    break;
                }
                case Type::Function:
                {
                    const auto* closure = dynamic_cast<const Closure*>(v.asFunction().get());
                    if (closure && !closure->proto->name.empty()) append("<funkcja " + closure->proto->name + ">");
                    else append("<funkcja>");
                    break;
                }
                case Type::Native:
                    append(v.asNative() ? "<funkcja " + v.asNative()->name + ">" : std::string("<funkcja>"));
                    break;
                case Type::Host:
                    append(v.asHost() ? "<obiekt " + v.asHost()->typeName() + ">" : std::string("<obiekt>"));
                    break;
                }
            }

            bool enter(const void* p)
            {
                if (path.size() >= 32 || std::find(path.begin(), path.end(), p) != path.end()) return false;
                path.push_back(p);
                return true;
            }
        };
    }

    std::string Value::toString() const
    {
        if (isString()) return asString();
        Printer printer;
        printer.write(*this, false);
        return std::move(printer.out);
    }

    const char* Value::typeName() const
    {
        switch (type())
        {
        case Type::Nil: return "nil";
        case Type::Bool: return "bool";
        case Type::Number: return "number";
        case Type::String: return "string";
        case Type::List: return "list";
        case Type::Map: return "map";
        case Type::Function:
        case Type::Native: return "function";
        case Type::Host: return "object";
        }
        return "nil";
    }

    const char* polishType(const Value& value)
    {
        switch (value.type())
        {
        case Type::Nil: return "nil";
        case Type::Bool: return "wartość logiczna";
        case Type::Number: return "liczba";
        case Type::String: return "napis";
        case Type::List: return "lista";
        case Type::Map: return "mapa";
        case Type::Function:
        case Type::Native: return "funkcja";
        case Type::Host: return "obiekt";
        }
        return "nil";
    }

    bool Value::equals(const Value& other) const
    {
        if (type() != other.type()) return false;
        switch (type())
        {
        case Type::Nil: return true;
        case Type::Bool: return asBool() == other.asBool();
        case Type::Number: return asNumber() == other.asNumber();
        case Type::String: return asString() == other.asString();
        default: return m_data == other.m_data;
        }
    }
}
