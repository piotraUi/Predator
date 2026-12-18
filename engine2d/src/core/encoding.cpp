// Base64 i UTF-8
#include "wn/util.h"

namespace wn
{
    namespace
    {
        const char kBase64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

        int base64Value(char c)
        {
            if (c >= 'A' && c <= 'Z')
                return c - 'A';
            if (c >= 'a' && c <= 'z')
                return c - 'a' + 26;
            if (c >= '0' && c <= '9')
                return c - '0' + 52;
            if (c == '+')
                return 62;
            if (c == '/')
                return 63;
            return -1;
        }
    }

    std::string base64Encode(const Bytes& data)
    {
        std::string out;
        out.reserve((data.size() + 2) / 3 * 4);
        size_t i = 0;
        for (; i + 2 < data.size(); i += 3)
        {
            const uint32_t v = uint32_t(data[i]) << 16 | uint32_t(data[i + 1]) << 8 | data[i + 2];
            out += kBase64[v >> 18];
            out += kBase64[(v >> 12) & 63];
            out += kBase64[(v >> 6) & 63];
            out += kBase64[v & 63];
        }
        const size_t rest = data.size() - i;
        if (rest)
        {
            const uint32_t v = uint32_t(data[i]) << 16 | (rest == 2 ? uint32_t(data[i + 1]) << 8 : 0u);
            out += kBase64[v >> 18];
            out += kBase64[(v >> 12) & 63];
            out += rest == 2 ? kBase64[(v >> 6) & 63] : '=';
            out += '=';
        }
        return out;
    }

    // Białe znaki są pomijane; wypełnienie '=' może zostać pominięte, ale jeśli jest, musi pasować.
    bool base64Decode(const std::string& text, Bytes& out)
    {
        out.clear();
        out.reserve(text.size() / 4 * 3);
        uint32_t buffer = 0;
        int bits = 0;
        size_t count = 0, padding = 0;
        for (const char c : text)
        {
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n')
                continue;
            if (c == '=')
            {
                ++padding;
                continue;
            }
            const int v = base64Value(c);
            if (v < 0 || padding)
            {
                out.clear();
                return false;
            }
            ++count;
            buffer = (buffer << 6 | uint32_t(v)) & 0xFFFFFF;
            bits += 6;
            if (bits >= 8)
            {
                bits -= 8;
                out.push_back(uint8_t(buffer >> bits));
            }
        }
        const size_t tail = count % 4;
        if (tail == 1 || (padding && (padding > 2 || (count + padding) % 4 != 0)))
        {
            out.clear();
            return false;
        }
        return true;
    }

    uint32_t utf8Next(const std::string& s, size_t& pos)
    {
        if (pos >= s.size())
            return 0;
        const uint8_t first = uint8_t(s[pos++]);
        if (first < 0x80)
            return first;
        int extra;
        uint32_t code;
        // Dozwolony zakres drugiego bajtu wyklucza zbyt długie formy, surogaty i kody > U+10FFFF
        uint8_t low = 0x80, high = 0xBF;
        if (first >= 0xC2 && first <= 0xDF)
        {
            extra = 1;
            code = first & 0x1F;
        }
        else if (first >= 0xE0 && first <= 0xEF)
        {
            extra = 2;
            code = first & 0x0F;
            if (first == 0xE0)
                low = 0xA0;
            if (first == 0xED)
                high = 0x9F;
        }
        else if (first >= 0xF0 && first <= 0xF4)
        {
            extra = 3;
            code = first & 0x07;
            if (first == 0xF0)
                low = 0x90;
            if (first == 0xF4)
                high = 0x8F;
        }
        else
            return 0xFFFD;
        for (int i = 0; i < extra; ++i)
        {
            if (pos >= s.size())
                return 0xFFFD;
            const uint8_t next = uint8_t(s[pos]);
            if (next < low || next > high)
                return 0xFFFD; // błędny bajt zostaje na następne wywołanie
            ++pos;
            code = code << 6 | (next & 0x3F);
            low = 0x80;
            high = 0xBF;
        }
        return code;
    }

    void utf8Append(std::string& s, uint32_t codepoint)
    {
        if (codepoint > 0x10FFFF || (codepoint >= 0xD800 && codepoint <= 0xDFFF))
            codepoint = 0xFFFD;
        if (codepoint < 0x80)
            s += char(codepoint);
        else if (codepoint < 0x800)
        {
            s += char(0xC0 | codepoint >> 6);
            s += char(0x80 | (codepoint & 0x3F));
        }
        else if (codepoint < 0x10000)
        {
            s += char(0xE0 | codepoint >> 12);
            s += char(0x80 | ((codepoint >> 6) & 0x3F));
            s += char(0x80 | (codepoint & 0x3F));
        }
        else
        {
            s += char(0xF0 | codepoint >> 18);
            s += char(0x80 | ((codepoint >> 12) & 0x3F));
            s += char(0x80 | ((codepoint >> 6) & 0x3F));
            s += char(0x80 | (codepoint & 0x3F));
        }
    }
}
