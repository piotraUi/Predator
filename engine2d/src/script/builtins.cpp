// Funkcje wbudowane w język (lista w docs/SCRIPT.md).
#include "internal.h"

#include <algorithm>
#include <cmath>

namespace wn::script
{
    namespace
    {
        using Args = std::vector<Value>;

        // Argumenty jednego wywołania wraz z czytelnymi komunikatami o błędach
        struct Call
        {
            const char* name;
            Args& args;
            Runtime& rt;

            std::size_t size() const { return args.size(); }
            [[noreturn]] void fail(const std::string& message) const
            {
                throw ScriptError(std::string("funkcja '") + name + "': " + message);
            }
            [[noreturn]] void wrong(std::size_t i, const char* expected) const
            {
                fail("argument " + std::to_string(i + 1) + " musi być " + expected + ", a jest: " + polishType(args[i]));
            }
            double number(std::size_t i) const
            {
                if (!args[i].isNumber()) wrong(i, "liczbą");
                return args[i].asNumber();
            }
            double integer(std::size_t i) const
            {
                const double d = number(i);
                if (!std::isfinite(d) || d != std::floor(d)) fail("argument " + std::to_string(i + 1) + " musi być liczbą całkowitą");
                return d;
            }
            const std::string& string(std::size_t i) const
            {
                if (!args[i].isString()) wrong(i, "napisem");
                rt.charge(args[i].asString().size() / kBytesPerStep);
                return args[i].asString();
            }
            List& list(std::size_t i) const
            {
                if (!args[i].isList()) wrong(i, "listą");
                return *args[i].asList();
            }
            // indeks w zakresie [0, size) lub, dla wstawiania, [0, size]; ujemny liczy od końca
            std::size_t index(std::size_t i, std::size_t length, bool allowEnd) const
            {
                const double d = integer(i);
                const double n = static_cast<double>(length);
                const double at = d < 0 ? d + n : d;
                if (at < 0 || at > n || (!allowEnd && at >= n))
                    fail("indeks " + formatNumber(d) + " poza zakresem (długość " + std::to_string(length) + ")");
                return static_cast<std::size_t>(at);
            }
            // tekst nowo tworzony przez funkcję
            Value made(std::string s) const
            {
                if (s.size() > kMaxString) fail("napis jest zbyt długi");
                rt.charge(s.size() / kBytesPerStep);
                rt.heap->addPressure(s.size() / kBytesPerStep);
                return Value(std::move(s));
            }
            Value made(List items) const
            {
                rt.heap->addPressure(items.size() / 4);
                return Value::list(std::move(items));
            }
            void room(const List& l) const
            {
                if (l.size() >= kMaxItems) fail("lista jest zbyt duża");
                rt.heap->addPressure(1);
            }
        };

        constexpr int kAny = -1;
        using Body = Value (*)(Call&);

        void add(Runtime& rt, const char* name, int min, int max, Body body)
        {
            Runtime* runtime = &rt;
            rt.globals[name] = Value::native(name, [runtime, name, min, max, body](Args& args) {
                Call call{ name, args, *runtime };
                const int n = static_cast<int>(args.size());
                if (n < min || (max != kAny && n > max))
                {
                    std::string expected = std::to_string(min);
                    if (max == kAny) expected = "co najmniej " + expected;
                    else if (max != min) expected = "od " + expected + " do " + std::to_string(max);
                    call.fail("zła liczba argumentów (oczekiwano " + expected + ", jest " + std::to_string(n) + ")");
                }
                return body(call);
            });
        }

        // Zmiana wielkości liter: ASCII, Latin-1 i Latin Extended-A (m.in. polskie znaki)
        unsigned changeCase(unsigned c, bool upper)
        {
            if (upper && c >= 'a' && c <= 'z') return c - 32;
            if (!upper && c >= 'A' && c <= 'Z') return c + 32;
            if (c < 0xC0) return c;
            if (c <= 0xFF)
            {
                if (upper) return c == 0xFF ? 0x178 : (c >= 0xE0 && c != 0xF7) ? c - 32 : c;
                return (c <= 0xDE && c != 0xD7) ? c + 32 : c;
            }
            if (c == 0x178) return upper ? c : 0xFF;
            const bool evenUpper = (c >= 0x100 && c <= 0x137 && c != 0x130 && c != 0x131) || (c >= 0x14A && c <= 0x177);
            const bool oddUpper = (c >= 0x139 && c <= 0x148) || (c >= 0x179 && c <= 0x17E);
            if (!evenUpper && !oddUpper) return c;
            const bool isUpper = (c % 2 == 0) == evenUpper;
            if (upper) return isUpper ? c : c - 1;
            return isUpper ? c + 1 : c;
        }

        std::string changeCase(const std::string& s, bool upper)
        {
            std::string out;
            out.reserve(s.size());
            for (std::size_t i = 0; i < s.size();)
            {
                const unsigned char c = static_cast<unsigned char>(s[i]);
                if (c < 0x80)
                {
                    out.push_back(static_cast<char>(changeCase(c, upper)));
                    ++i;
                    continue;
                }
                const std::size_t size = utf8CharSize(s, i);
                if (size == 2 && (c & 0xE0) == 0xC0)
                {
                    const unsigned code = ((c & 0x1Fu) << 6) | (static_cast<unsigned char>(s[i + 1]) & 0x3Fu);
                    const unsigned changed = changeCase(code, upper);
                    out.push_back(static_cast<char>(0xC0 | (changed >> 6)));
                    out.push_back(static_cast<char>(0x80 | (changed & 0x3F)));
                }
                else out.append(s, i, size);
                i += size;
            }
            return out;
        }

        // porównanie przy szukaniu w liście
        std::size_t findIn(Call& c, const List& list, const Value& v)
        {
            for (std::size_t i = 0; i < list.size(); ++i)
            {
                c.rt.charge(1 + (v.isString() && list[i].isString() ? v.asString().size() / kBytesPerStep : 0));
                if (list[i].equals(v)) return i;
            }
            return list.size();
        }

        Value extreme(Call& c, bool smallest)
        {
            double best = c.number(0);
            for (std::size_t i = 1; i < c.size(); ++i)
            {
                const double v = c.number(i);
                if (smallest ? v < best : v > best) best = v;
            }
            return best;
        }
    }

    void registerBuiltins(Runtime& rt)
    {
        add(rt, "print", 0, kAny, [](Call& c) {
            std::string line;
            for (std::size_t i = 0; i < c.size(); ++i)
            {
                if (i) line += ' ';
                line += c.args[i].toString();
                if (line.size() > kMaxString) c.fail("napis jest zbyt długi");
                c.rt.charge(1);
            }
            c.rt.charge(line.size() / kBytesPerStep);
            if (c.rt.print) c.rt.print(line);
            return Value();
        });
        add(rt, "len", 1, 1, [](Call& c) {
            const Value& v = c.args[0];
            if (v.isString()) return Value(static_cast<double>(utf8Length(c.string(0))));
            if (v.isList()) return Value(static_cast<double>(v.asList()->size()));
            if (v.isMap()) return Value(static_cast<double>(v.asMap()->size()));
            c.wrong(0, "napisem, listą lub mapą");
        });
        add(rt, "type", 1, 1, [](Call& c) { return Value(c.args[0].typeName()); });
        add(rt, "str", 1, 1, [](Call& c) {
            if (c.args[0].isString()) return c.args[0];
            return c.made(c.args[0].toString());
        });
        add(rt, "num", 1, 1, [](Call& c) {
            if (c.args[0].isNumber()) return c.args[0];
            double d = 0;
            if (c.args[0].isString() && parseNumber(c.string(0), d)) return Value(d);
            return Value();
        });
        add(rt, "int", 1, 1, [](Call& c) {
            double d = 0;
            if (c.args[0].isNumber()) d = c.args[0].asNumber();
            else if (!c.args[0].isString() || !parseNumber(c.string(0), d)) return Value();
            return Value(std::trunc(d));
        });

        add(rt, "abs", 1, 1, [](Call& c) { return Value(std::fabs(c.number(0))); });
        add(rt, "floor", 1, 1, [](Call& c) { return Value(std::floor(c.number(0))); });
        add(rt, "ceil", 1, 1, [](Call& c) { return Value(std::ceil(c.number(0))); });
        add(rt, "round", 1, 1, [](Call& c) { return Value(std::round(c.number(0))); });
        add(rt, "sqrt", 1, 1, [](Call& c) {
            const double d = c.number(0);
            if (d < 0) c.fail("pierwiastek z liczby ujemnej");
            return Value(std::sqrt(d));
        });
        add(rt, "sin", 1, 1, [](Call& c) { return Value(std::sin(c.number(0))); });
        add(rt, "cos", 1, 1, [](Call& c) { return Value(std::cos(c.number(0))); });
        add(rt, "atan2", 2, 2, [](Call& c) { return Value(std::atan2(c.number(0), c.number(1))); });
        add(rt, "pow", 2, 2, [](Call& c) { return Value(std::pow(c.number(0), c.number(1))); });
        add(rt, "min", 1, kAny, [](Call& c) { return extreme(c, true); });
        add(rt, "max", 1, kAny, [](Call& c) { return extreme(c, false); });
        add(rt, "clamp", 3, 3, [](Call& c) {
            const double v = c.number(0), lo = c.number(1), hi = c.number(2);
            if (lo > hi) c.fail("dolna granica jest większa od górnej");
            return Value(v < lo ? lo : v > hi ? hi : v);
        });
        add(rt, "lerp", 3, 3, [](Call& c) {
            const double a = c.number(0), b = c.number(1), t = c.number(2);
            return Value(a + (b - a) * t);
        });
        add(rt, "sign", 1, 1, [](Call& c) {
            const double d = c.number(0);
            return Value(d > 0 ? 1.0 : d < 0 ? -1.0 : 0.0);
        });

        add(rt, "range", 1, 3, [](Call& c) {
            const double from = c.size() > 1 ? c.number(0) : 0.0;
            const double to = c.number(c.size() > 1 ? 1 : 0);
            const double step = c.size() > 2 ? c.number(2) : 1.0;
            if (!std::isfinite(from) || !std::isfinite(to) || !std::isfinite(step)) c.fail("argumenty muszą być skończone");
            if (step == 0) c.fail("krok nie może być zerem");
            const double count = std::ceil((to - from) / step);
            if (count > static_cast<double>(kMaxItems)) c.fail("zakres jest zbyt duży");
            const std::size_t n = count > 0 ? static_cast<std::size_t>(count) : 0;
            c.rt.charge(n);
            List items;
            items.reserve(n);
            for (std::size_t i = 0; i < n; ++i) items.emplace_back(from + static_cast<double>(i) * step);
            return c.made(std::move(items));
        });
        add(rt, "push", 2, 2, [](Call& c) {
            List& list = c.list(0);
            c.room(list);
            list.push_back(c.args[1]);
            return Value();
        });
        add(rt, "pop", 1, 1, [](Call& c) {
            List& list = c.list(0);
            if (list.empty()) c.fail("lista jest pusta");
            Value v = std::move(list.back());
            list.pop_back();
            return v;
        });
        add(rt, "insert", 3, 3, [](Call& c) {
            List& list = c.list(0);
            const std::size_t at = c.index(1, list.size(), true);
            c.room(list);
            c.rt.charge((list.size() - at) / 16);
            list.insert(list.begin() + static_cast<std::ptrdiff_t>(at), c.args[2]);
            return Value();
        });
        add(rt, "remove", 2, 2, [](Call& c) {
            if (c.args[0].isMap())
            {
                Map& map = *c.args[0].asMap();
                const auto it = map.find(c.string(1));
                if (it == map.end()) return Value();
                Value v = std::move(it->second);
                map.erase(it);
                return v;
            }
            if (!c.args[0].isList()) c.wrong(0, "listą lub mapą");
            List& list = c.list(0);
            const std::size_t at = c.index(1, list.size(), false);
            c.rt.charge((list.size() - at) / 16);
            Value v = std::move(list[at]);
            list.erase(list.begin() + static_cast<std::ptrdiff_t>(at));
            return v;
        });
        add(rt, "contains", 2, 2, [](Call& c) {
            const Value& where = c.args[0];
            const Value& what = c.args[1];
            if (where.isList()) return Value(findIn(c, *where.asList(), what) < where.asList()->size());
            if (where.isMap()) return Value(what.isString() && where.asMap()->count(what.asString()) != 0);
            if (where.isString())
            {
                const std::string& text = c.string(0);
                return Value(text.find(c.string(1)) != std::string::npos);
            }
            c.wrong(0, "listą, mapą lub napisem");
        });
        add(rt, "index_of", 2, 2, [](Call& c) {
            const List& list = c.list(0);
            const std::size_t at = findIn(c, list, c.args[1]);
            return Value(at < list.size() ? static_cast<double>(at) : -1.0);
        });
        add(rt, "sort", 1, 1, [](Call& c) {
            List& list = c.list(0);
            if (list.empty()) return c.args[0];
            const bool numbers = list[0].isNumber();
            std::size_t bytes = 0;
            for (const Value& v : list)
            {
                if (numbers ? !v.isNumber() : !v.isString()) c.fail("można sortować tylko same liczby albo same napisy");
                if (!numbers) bytes += v.asString().size();
            }
            std::size_t log = 1;
            while ((std::size_t(1) << log) < list.size()) ++log;
            c.rt.charge((list.size() + bytes / kBytesPerStep) * log / 4);
            if (numbers)
                std::stable_sort(list.begin(), list.end(), [](const Value& a, const Value& b) {
                    if (std::isnan(a.asNumber())) return false; // nan na końcu
                    if (std::isnan(b.asNumber())) return true;
                    return a.asNumber() < b.asNumber();
                });
            else
                std::stable_sort(list.begin(), list.end(),
                                 [](const Value& a, const Value& b) { return a.asString() < b.asString(); });
            return c.args[0];
        });
        add(rt, "keys", 1, 1, [](Call& c) {
            if (!c.args[0].isMap()) c.wrong(0, "mapą");
            const Map& map = *c.args[0].asMap();
            c.rt.charge(map.size());
            List items;
            items.reserve(map.size());
            for (const auto& entry : map) items.emplace_back(entry.first);
            return c.made(std::move(items));
        });
        add(rt, "join", 1, 2, [](Call& c) {
            const List& list = c.list(0);
            const std::string separator = c.size() > 1 ? c.string(1) : std::string();
            std::string out;
            for (std::size_t i = 0; i < list.size(); ++i)
            {
                c.rt.charge(1);
                if (i) out += separator;
                if (list[i].isString()) out += list[i].asString();
                else out += list[i].toString();
                if (out.size() > kMaxString) c.fail("napis jest zbyt długi");
            }
            return c.made(std::move(out));
        });
        add(rt, "split", 2, 2, [](Call& c) {
            const std::string& s = c.string(0);
            const std::string& separator = c.string(1);
            List items;
            auto piece = [&](std::size_t from, std::size_t count) {
                if (items.size() >= kMaxItems) c.fail("lista jest zbyt duża");
                c.rt.charge(1);
                items.emplace_back(s.substr(from, count));
            };
            if (separator.empty())
            {
                for (std::size_t i = 0; i < s.size(); i += utf8CharSize(s, i)) piece(i, utf8CharSize(s, i));
            }
            else
            {
                std::size_t from = 0;
                while (true)
                {
                    const std::size_t at = s.find(separator, from);
                    if (at == std::string::npos) break;
                    piece(from, at - from);
                    from = at + separator.size();
                }
                piece(from, s.size() - from);
            }
            return c.made(std::move(items));
        });
        add(rt, "upper", 1, 1, [](Call& c) { return c.made(changeCase(c.string(0), true)); });
        add(rt, "lower", 1, 1, [](Call& c) { return c.made(changeCase(c.string(0), false)); });
        add(rt, "substr", 2, 3, [](Call& c) {
            const std::string& s = c.string(0);
            const double length = static_cast<double>(utf8Length(s));
            double start = c.integer(1);
            if (start < 0) start += length;
            start = std::min(std::max(start, 0.0), length);
            double count = c.size() > 2 ? c.integer(2) : length;
            count = std::min(std::max(count, 0.0), length - start);
            std::size_t from = 0;
            for (double i = 0; i < start; ++i) from += utf8CharSize(s, from);
            std::size_t to = from;
            for (double i = 0; i < count; ++i) to += utf8CharSize(s, to);
            return c.made(s.substr(from, to - from));
        });

        rt.globals["PI"] = Value(3.14159265358979323846);
    }
}
