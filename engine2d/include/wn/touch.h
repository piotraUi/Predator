#pragma once
// Sterowanie ekranowe gry (joystick i przyciski) dla telefonów i tabletów.
// Zamienia dotyk w stan klawiszy, więc skrypty gry (key, pressed...) działają bez zmian.
#include "wn/canvas.h"
#include "wn/json.h"
#include "wn/platform.h"
#include <string>
#include <vector>

namespace wn::runtime
{
    // project.json -> "touch":
    //   { "mode": "auto" | "on" | "off",
    //     "stick": { "keys": ["left","right","up","down"], "x": 0.14, "y": 0.78, "radius": 0.2 },   // lub false
    //     "aim": { "label": "KOP", "x": 0.86, "y": 0.7, "radius": 0.18 },               // drugi joystick (touch_aim())
//     "buttons": [ { "label": "Skok", "key": "space", "x": 0.9, "y": 0.8, "radius": 0.1 }, ... ] }
    // x,y,radius to ułamki ekranu (promień względem krótszego boku); brak = układ domyślny.
    class TouchControls
    {
    public:
        void configure(const Json& touch); // null = ustawienia domyślne (joystick + Skok + Akcja)
        bool visible(const InputState& in) const;
        // Zwraca wejście z dodanymi klawiszami od palców; palec trzymający kontrolkę nie klika myszą.
        InputState process(const InputState& in, int width, int height);
        void draw(Canvas& canvas, int width, int height) const;
        bool holding() const; // któryś palec trzyma kontrolkę

        struct Button { std::string label, key; float x = -1, y = -1, radius = -1; int keyIndex = 0; };
        const std::vector<Button>& buttons() const { return m_buttons; }
        bool hasStick() const { return m_stick; }

    private:
        struct Layout { float cx = 0, cy = 0, r = 0; };
        Layout stickLayout(int w, int h) const;
        Layout buttonLayout(size_t index, int w, int h) const;

        std::string m_mode = "auto";
        bool m_stick = true;
        bool m_aim = false, m_aimHeld = false;
        std::string m_aimLabel;
        float m_ax = 0.86f, m_ay = 0.7f, m_ar = 0.18f, m_aimX = 0, m_aimY = 0;
        Layout aimLayout(int w, int h) const;
        int m_stickKeys[4] = {};      // lewo, prawo, góra, dół (indeks Key)
        float m_sx = -1, m_sy = -1, m_sr = -1;
        std::vector<Button> m_buttons;
        // palec -> kontrolka: -1 brak, 0 joystick, 1+i przycisk i, -2 joystick celowania
        struct Owner { int touch = 0; int control = 0; float dx = 0, dy = 0; };
        std::vector<Owner> m_owners;
        bool m_keyState[int(Key::Count)] = {};
        bool m_buttonDown[16] = {};
        float m_stickX = 0, m_stickY = 0; // wychylenie -1..1 do rysowania
        bool m_stickHeld = false;
        bool m_mouseBlocked = false;
    };
}
