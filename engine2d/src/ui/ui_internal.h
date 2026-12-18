#pragma once
// Wewnętrzny stan Context, wspólny dla widżetów i edytora kodu.
#include "wn/ui.h"
#include "code_doc.h"
#include <unordered_map>

namespace wn::ui
{
    namespace detail
    {
        constexpr float Radius = 6;
        constexpr float RowH = 16; // wysokość wiersza tekstu (patrz drawText)

        inline Rect intersect(Rect a, Rect b)
        {
            const float x = std::max(a.x, b.x), y = std::max(a.y, b.y);
            return { x, y, std::max(0.0f, std::min(a.x + a.w, b.x + b.w) - x), std::max(0.0f, std::min(a.y + a.h, b.y + b.h) - y) };
        }
        inline Rect inset(Rect r, float d) { return { r.x + d, r.y + d, r.w - 2 * d, r.h - 2 * d }; }
        inline Color mix(Color a, Color b, float t)
        {
            auto m = [t](uint8_t x, uint8_t y) { return uint8_t(float(x) + (float(y) - float(x)) * t + 0.5f); };
            return { m(a.r, b.r), m(a.g, b.g), m(a.b, b.b), m(a.a, b.a) };
        }
        inline Color withAlpha(Color c, int alpha) { c.a = uint8_t(alpha); return c; }
        inline bool anyMousePressed(const InputState& in) { return in.mousePressed[0] || in.mousePressed[1] || in.mousePressed[2]; }

        // Klawisz wciśnięty lub autopowtórzony w tej klatce
        inline bool keyHit(const InputState& in, Key k) { return in.wasPressed(k) || in.wasRepeated(k); }
        // Ctrl bez Alt: na polskiej klawiaturze AltGr to Ctrl+Alt i wpisuje litery (ą, ć, ź, ż...)
        inline bool shortcutDown(const InputState& in) { return in.isDown(Key::Ctrl) && !in.isDown(Key::Alt); }

        void box(Canvas& canvas, Rect r, float radius, Color fill, Color border);

    }

    struct Context::Impl
    {
        // Edycja w polu tekstowym (tylko jedno pole ma fokus)
        struct LineEdit
        {
            std::string buffer, original;
            size_t cursor = 0, anchor = 0;
            float scroll = 0;
            int dragMode = 0; // 0 brak, 1 znaki, 2 słowa, 3 wszystko
            size_t dragBegin = 0, dragEnd = 0;
            double activity = 0; // ostatnia akcja (mruganie kursora)
        };
        // Edycja z pola, które straciło fokus, czeka na kolejne wywołanie tego pola
        struct Pending
        {
            std::string buffer, original;
            int frame;
        };
        struct Popup
        {
            enum class Kind { None, Dropdown, Palette };
            Kind kind = Kind::None;
            std::string owner;
            Rect anchor, rect;
            std::vector<std::string> items;
            int selected = -1, highlight = -1;
            float scroll = 0;
            float mouseX = 0, mouseY = 0; // ostatnia pozycja myszy (podświetlenie przejmuje tylko ruch)
            Color current;
            bool seen = true;
        };
        struct Scroll
        {
            float offset = 0, content = 0, grab = 0;
            Rect view;
            bool touchActive = false, touchDrag = false;
            float pressY = 0, pressOffset = 0;
        };
        struct Code
        {
            detail::CodeDoc doc;
            float scrollX = 0, scrollY = 0;
            float grab = 0;
            int dragMode = 0; // 1 znaki, 2 słowa, 3 linie
            size_t dragBegin = 0, dragEnd = 0;
            double activity = 0; // ostatnia akcja (mruganie kursora)
            int errorLine = 0;
            bool started = false;
        };
        struct Interaction
        {
            bool hover = false, pressed = false, held = false, clicked = false;
        };

        Canvas* canvas = nullptr;
        InputState in;
        double time = 0;
        float dt = 0;
        int frame = 0;

        std::string active; // widżet przytrzymywany myszą
        bool activeSeen = false;
        std::string focus; // pole tekstowe lub edytor z klawiaturą
        bool focusSeen = false;
        Rect focusRect;
        LineEdit edit;
        std::unordered_map<std::string, Pending> pending;
        Popup popup;
        float popupWheel = 0; // kółko należy do otwartego popupu

        std::vector<Rect> clips; // obszary, w których mysz może trafiać w widżety
        std::vector<std::string> scrollStack;
        std::unordered_map<std::string, Scroll> scrolls;
        std::unordered_map<std::string, std::unique_ptr<Code>> codes;

        // Przeciąganie liczby
        float dragX = 0;
        double dragValue = 0;
        bool dragging = false;

        std::string lastClickId;
        double lastClickTime = -10;
        float lastClickX = 0, lastClickY = 0;
        int clickCount = 0;

        std::string tipText;
        Rect tipRect;
        double tipTime = 0;
        bool tipSeen = false;

        bool hovered(Rect r) const;
        Rect visible(Rect r) const { return clips.empty() ? r : detail::intersect(r, clips.back()); }
        bool mouseIn(Rect r) const { return r.contains(in.mouseX, in.mouseY); }
        int countClick(const std::string& id);
        Interaction interact(const std::string& id, Rect r, bool enabled = true);
        void takeFocus(const std::string& id);
        void blur(); // zabiera fokus, zachowując wpisany tekst do zatwierdzenia
        void consumeMouse();
        void consumeKey(Key k);
        void closePopup() { popup = Popup(); }

        // Pole tekstowe: true, gdy w tej klatce zatwierdzono nową treść (w 'result')
        bool field(const Theme& theme, const std::string& id, Rect r, const std::string& current, std::string& result,
                   bool invalid = false);
        void fieldInput(const std::string& id, Rect inner, bool& commit, bool& cancel);

        void drawPopup(const Theme& theme);
        void drawTooltip(const Theme& theme);
        // Pasek przewijania; zmienia 'offset'. Zwraca true, gdy jest przeciągany.
        bool scrollbar(const Theme& theme, const std::string& id, Rect bar, bool vertical, float view, float content,
                       float& offset, float& grab, bool handleInput, bool draw);
    };
}
