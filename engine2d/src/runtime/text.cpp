// Czcionki gry: wbudowane i z plików projektu; "pixel" to dotychczasowa bitmapa.
#include "world.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    namespace
    {
        constexpr size_t MaxFonts = 64;
        constexpr size_t MaxFontBytes = 16u << 20;

        int pixelScale(double size) { return std::max(1, int(std::lround(std::clamp(size, MinTextSize, MaxTextSize)))); }
        float fontPixels(double size) { return float(16 * std::clamp(size, MinTextSize, MaxTextSize)); }
    }

    bool isFontPath(const std::string& id)
    {
        if (id.compare(0, 7, "assets/") == 0) return true;
        if (id.size() < 4) return false;
        const std::string end = id.substr(id.size() - 4);
        return end == ".ttf" || end == ".TTF";
    }

    const Font* World::font(const std::string& id)
    {
        if (id.empty() || id == "pixel") return nullptr;
        const auto found = m_fonts.find(id);
        if (found != m_fonts.end()) return found->second.get();
        if (m_fonts.size() >= MaxFonts)
        {
            warnOnce("ostrzeżenie: zbyt wiele różnych czcionek - używam 'pixel'");
            return nullptr;
        }
        FontPtr result;
        std::string problem;
        if (isFontPath(id))
        {
            Bytes data;
            if (!isSafeRelativePath(id)) problem = "niedozwolona ścieżka czcionki '" + id + "'";
            else if (!readFile(joinPath(projectDir, id), data)) problem = "brak pliku czcionki '" + id + "'";
            else if (data.size() > MaxFontBytes) problem = "plik czcionki '" + id + "' jest zbyt duży";
            else
            {
                std::string error;
                result = Font::loadTtf(data, id, error);
                if (!result) problem = "nie można wczytać czcionki '" + id + "': " + error;
            }
        }
        else
        {
            result = builtinFont(id);
            if (!result) problem = "nieznana czcionka '" + id + "'";
        }
        if (!problem.empty()) warnOnce("ostrzeżenie: " + problem + " (używam 'pixel')");
        m_fonts[id] = result;
        return result.get();
    }

    float World::textWidth(const std::string& text, double size, const std::string& id)
    {
        const Font* f = font(id);
        if (!f) return float(Canvas::textWidth(text, pixelScale(size)));
        return f->width(text, fontPixels(size));
    }

    float World::textHeight(const std::string& text, double size, const std::string& id)
    {
        const Font* f = font(id);
        if (!f) return float(Canvas::textHeight(text, pixelScale(size)));
        return f->height(text, fontPixels(size));
    }

    void World::drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, double size,
                         const std::string& id)
    {
        const Font* f = font(id);
        if (!f) canvas.text(x, y, text, color, pixelScale(size));
        else canvas.text(x, y, text, color, *f, fontPixels(size));
    }

    std::vector<std::string> World::fontIds()
    {
        std::vector<std::string> ids;
        for (const FontInfo& info : builtinFonts()) ids.push_back(info.id);
        for (const std::string& file : listFiles(joinPath(projectDir, "assets")))
            if (file.size() > 4 && isFontPath(file) && ids.size() < 1000) ids.push_back("assets/" + file);
        return ids;
    }
}
