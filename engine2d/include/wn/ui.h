#pragma once
// GUI w trybie natychmiastowym rysowane przez Canvas. Implementacja: src/ui.
#include "wn/canvas.h"
#include "wn/font.h"
#include "wn/platform.h"
#include <memory>
#include <string>
#include <vector>

namespace wn::ui
{
    // ---------------- typografia (wygładzane czcionki: "inter" w interfejsie, "jetbrains-mono" w kodzie)
    constexpr float TextSize = 14.0f;  // zwykły tekst interfejsu
    constexpr float SmallSize = 12.5f; // podpowiedzi i opisy
    constexpr float CodeSize = 14.0f;  // edytor kodu
    const Font& interfaceFont();
    const Font& codeFont();
    float codeAdvance(float px = CodeSize); // szerokość znaku siatki czcionki kodu
    float textWidth(const std::string& text, float px = TextSize);
    float textWidth(const std::string& text, const Font& font, float px);
    // Skraca tekst z "…" na końcu (albo na początku, np. ścieżki), żeby zmieścił się w 'width' pikselach
    std::string ellipsize(const std::string& text, float width, float px = TextSize);
    std::string ellipsize(const std::string& text, float width, const Font& font, float px);
    std::string ellipsizeStart(const std::string& text, float width, float px = TextSize);
    // Łamie na słowach tak, by każda linia mieściła się w 'width' pikselach
    std::vector<std::string> wrapLines(const std::string& text, float width, float px = TextSize);
    std::vector<std::string> wrapLines(const std::string& text, float width, const Font& font, float px);
    // y to górna krawędź wiersza o wysokości 16 px: środek liter wypada w y + 8
    void drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, float px = TextSize);
    void drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, const Font& font, float px);

    struct Theme
    {
        // Wygląd Predator Studio (client/src/studio.css): ciemne płaskie powierzchnie, szare zaznaczenie z pomarańczowym
        // obramowaniem, czerwień tylko dla głównych akcji
        Color background{ 27, 27, 29 }, panel{ 36, 36, 39 }, panelHeader{ 43, 43, 47 };
        Color widget{ 52, 52, 55 }, widgetHover{ 63, 63, 68 }, widgetActive{ 74, 74, 80 };
        Color accent{ 213, 139, 53 }, text{ 232, 232, 234 }, textDim{ 157, 157, 163 };
        Color error{ 240, 134, 139 }, success{ 98, 179, 107 }, border{ 69, 69, 74 };
    };

    // Użycie co klatkę: begin(...); widżety; end();
    // Każdy widżet dostaje prostokąt od wywołującego (układ jawny). 'id' musi być unikalne w klatce.
    class Context
    {
    public:
        Context();
        ~Context();
        Theme theme;

        void begin(Canvas& canvas, const InputState& input, float dt);
        void end(); // rysuje warstwy na wierzchu (listy rozwijane, menu, tooltip)

        Canvas& canvas();
        const InputState& input() const;
        bool hovered(Rect r) const;          // uwzględnia otwarte popupy
        bool wantsKeyboard() const;          // jakieś pole tekstowe ma fokus
        void clearFocus();
        void cancelPress();                  // anuluje trzymany widżet (np. gdy przeciąganie palcem zaczęło przewijać listę)

        void panel(Rect r, const std::string& title = ""); // tytuł: pasek 24 px
        void label(float x, float y, const std::string& text, Color c);
        void label(float x, float y, const std::string& text); // kolor theme.text
        bool button(const std::string& id, Rect r, const std::string& text, bool enabled = true);
        bool toggleButton(const std::string& id, Rect r, const std::string& text, bool active);
        bool checkbox(const std::string& id, Rect r, const std::string& label, bool& value);
        // true w klatce, w której wartość została zatwierdzona/zmieniona
        bool textField(const std::string& id, Rect r, std::string& value);
        bool numberField(const std::string& id, Rect r, double& value, double dragStep = 1.0); // wpisywanie i przeciąganie
        bool colorField(const std::string& id, Rect r, std::string& value); // "#rrggbb" z próbką i paletą
        bool dropdown(const std::string& id, Rect r, int& index, const std::vector<std::string>& items);
        bool listItem(const std::string& id, Rect r, const std::string& text, bool selected);
        // Pionowe przewijanie: zwraca przesunięcie; między begin/end działa clip na 'view'
        float beginScroll(const std::string& id, Rect view, float contentHeight);
        void endScroll();
        void tooltip(Rect r, const std::string& text);

        // Edytor kodu: numery linii, kolorowanie WaterScript, zaznaczanie (mysz i Shift),
        // Ctrl+C/X/V/A/Z/Y, Tab = 2 spacje, auto-wcięcia, przewijanie.
        // errorLine (od 1, 0 = brak) podświetlana. true gdy tekst się zmienił.
        bool codeEditor(const std::string& id, Rect r, std::string& text, int errorLine = 0);

    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };
}
