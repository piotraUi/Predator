#pragma once
// Programowy renderer 2D. Implementacja: src/gfx.
#include "wn/image.h"
#include <string>
#include <vector>

namespace wn
{
    class Font;

    struct BlitOptions
    {
        bool flipX = false, flipY = false;
        Color tint{ 255, 255, 255, 255 }; // mnożony przez piksel (alfa też)
        float rotation = 0;               // stopnie, zgodnie z zegarem, wokół środka dst
    };

    // Rysuje po Image. Wszystko przycinane do obrazu i aktualnego clip; alfa mieszana (source-over).
    class Canvas
    {
    public:
        // scaleX/scaleY: ile pikseli obrazu przypada na jedną jednostkę rysowania. Współrzędne, rozmiary i grubości
        // podaje się w jednostkach (width() x height()), a kształty i tekst powstają od razu w pełnej
        // rozdzielczości obrazu (ostre także na ekranach o dużej gęstości).
        explicit Canvas(Image& target, float scaleX = 1, float scaleY = 0); // scaleY 0 = jak scaleX

        int width() const;
        int height() const;
        float scaleX() const { return m_sx; }
        float scaleY() const { return m_sy; }
        Image& target() { return m_target; } // obraz, na którym rysujemy (np. do filtrów pełnoekranowych)

        void clear(Color c); // ignoruje clip i alfę
        void pixel(int x, int y, Color c);
        void fillRect(Rect r, Color c);
        void strokeRect(Rect r, Color c, int thickness = 1);
        void fillRoundRect(Rect r, float radius, Color c);
        void fillRectRotated(Rect r, float degrees, Color c); // obrót wokół środka
        void line(float x0, float y0, float x1, float y1, Color c, int thickness = 1);
        void fillCircle(float cx, float cy, float radius, Color c);
        void fillEllipse(float cx, float cy, float rx, float ry, Color c);
        void strokeCircle(float cx, float cy, float radius, Color c, int thickness = 1);
        void fillTriangle(Vec2 a, Vec2 b, Vec2 c, Color color);
        // Fragment src obrazu w prostokąt dst, skalowanie najbliższym sąsiadem
        void blit(const Image& src, Rect srcRect, Rect dst, const BlitOptions& options = {});

        // Wbudowana czcionka bitmapowa o stałej szerokości; komórka znaku 8x16 przy scale=1.
        // Obsługuje ASCII, polskie litery (ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ); '\n' to nowa linia.
        static constexpr int GlyphWidth = 8;
        static constexpr int GlyphHeight = 16;
        void text(float x, float y, const std::string& utf8, Color c, int scale = 1);
        static int textWidth(const std::string& utf8, int scale = 1);  // najdłuższa linia
        static int textHeight(const std::string& utf8, int scale = 1);

        // Tekst dowolną czcionką (wn/font.h), wygładzany; x,y = lewy górny róg pierwszej linii.
        void text(float x, float y, const std::string& utf8, Color c, const Font& font, float px);

        void pushClip(Rect r); // przecina z aktualnym
        void popClip();

    private:
        Rect scaled(Rect r) const { return { r.x * m_sx, r.y * m_sy, r.w * m_sx, r.h * m_sy }; }
        // jak scaled(), ale krawędzie od razu na pełnych pikselach: sąsiednie prostokąty stykają się bez szpar
        Rect snapped(Rect r) const;
        float scaledSize(float v) const { return v * (m_sx + m_sy) * 0.5f; }
        int scaledThickness(int t) const;

        Image& m_target;
        float m_sx = 1, m_sy = 1;
        std::vector<Rect> m_clip; // w pikselach obrazu
    };

    // "#rgb", "#rrggbb", "#rrggbbaa" albo nazwa: white black red green blue yellow orange
    // purple pink cyan gray brown transparent. false gdy nie rozpoznano.
    bool parseColor(const std::string& text, Color& out);
    std::string colorToString(Color c); // "#rrggbb" lub "#rrggbbaa" gdy a<255
}
