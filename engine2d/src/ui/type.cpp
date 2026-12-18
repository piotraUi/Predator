// Typografia interfejsu: czcionki, mierzenie, skracanie i łamanie tekstu.
#include "wn/ui.h"
#include "text_util.h"
#include <algorithm>
#include <cmath>

namespace wn::ui
{
    using namespace detail;

    const Font& interfaceFont()
    {
        static const FontPtr font = [] { FontPtr f = builtinFont("inter"); return f ? f : builtinFont("pixel"); }();
        return *font;
    }

    const Font& codeFont()
    {
        static const FontPtr font = [] { FontPtr f = builtinFont("jetbrains-mono"); return f ? f : builtinFont("pixel"); }();
        return *font;
    }

    float codeAdvance(float px) { return codeFont().width("0000000000", px) / 10; }

    float textWidth(const std::string& text, const Font& font, float px) { return std::ceil(font.width(text, px)); }
    float textWidth(const std::string& text, float px) { return textWidth(text, interfaceFont(), px); }

    namespace
    {
        const char* const Ellipsis = "\xE2\x80\xA6";

        // Granice znaków (z zerem i końcem)
        std::vector<size_t> boundaries(const std::string& s)
        {
            std::vector<size_t> out{ 0 };
            for (size_t i = 0; i < s.size();)
            {
                i = nextChar(s, i);
                out.push_back(i);
            }
            return out;
        }

        // Najdłuższy początek (w znakach), którego szerokość z 'tail' nie przekracza 'width'
        size_t longestPrefix(const std::string& s, const std::vector<size_t>& at, float width, const Font& font, float px,
            const std::string& tail)
        {
            size_t lo = 0, hi = at.size() - 1;
            while (lo < hi)
            {
                const size_t mid = (lo + hi + 1) / 2;
                if (font.width(s.substr(0, at[mid]) + tail, px) <= width) lo = mid;
                else hi = mid - 1;
            }
            return lo;
        }
    }

    std::string ellipsize(const std::string& text, float width, const Font& font, float px)
    {
        if (text.empty() || font.width(text, px) <= width) return text;
        if (font.width(Ellipsis, px) > width) return "";
        const std::vector<size_t> at = boundaries(text);
        std::string head = text.substr(0, at[longestPrefix(text, at, width, font, px, Ellipsis)]);
        while (!head.empty() && head.back() == ' ') head.pop_back();
        return head + Ellipsis;
    }

    std::string ellipsize(const std::string& text, float width, float px) { return ellipsize(text, width, interfaceFont(), px); }

    std::string ellipsizeStart(const std::string& text, float width, float px)
    {
        const Font& font = interfaceFont();
        if (text.empty() || font.width(text, px) <= width) return text;
        if (font.width(Ellipsis, px) > width) return "";
        const std::vector<size_t> at = boundaries(text);
        size_t lo = 0, hi = at.size() - 1; // pierwsza granica, od której reszta się mieści
        while (lo < hi)
        {
            const size_t mid = (lo + hi) / 2;
            if (font.width(Ellipsis + text.substr(at[mid]), px) <= width) hi = mid;
            else lo = mid + 1;
        }
        return Ellipsis + text.substr(at[lo]);
    }

    std::vector<std::string> wrapLines(const std::string& s, float width, const Font& font, float px)
    {
        std::vector<std::string> lines;
        width = std::max(width, px * 4);
        size_t start = 0;
        while (start <= s.size())
        {
            const size_t end = s.find('\n', start);
            std::string para = s.substr(start, end == std::string::npos ? std::string::npos : end - start);
            while (font.width(para, px) > width)
            {
                const std::vector<size_t> at = boundaries(para);
                const size_t cut = at[std::max<size_t>(1, longestPrefix(para, at, width, font, px, ""))];
                if (cut >= para.size()) break;
                size_t space = para.rfind(' ', cut);
                if (space == std::string::npos || space < cut / 2 || space == 0) space = cut;
                lines.push_back(para.substr(0, space));
                para = para.substr(para[space] == ' ' ? space + 1 : space);
            }
            lines.push_back(para);
            if (end == std::string::npos) break;
            start = end + 1;
        }
        return lines;
    }

    std::vector<std::string> wrapLines(const std::string& s, float width, float px)
    {
        return wrapLines(s, width, interfaceFont(), px);
    }

    void drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, const Font& font, float px)
    {
        if (text.empty()) return;
        // Środek wersalików (ok. 0.36 em nad linią bazową) trafia w środek wiersza
        const float top = std::floor(y + 8 + 0.36f * px - font.ascent(px) + 0.5f);
        canvas.text(std::floor(x + 0.5f), top, text, color, font, px);
    }

    void drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, float px)
    {
        drawText(canvas, x, y, text, color, interfaceFont(), px);
    }
}
