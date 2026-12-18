#pragma once
// Symulator wejścia: karmi Context sztucznymi InputState klatka po klatce.
#include "wn/ui.h"
#include <functional>
#include <initializer_list>
#include <string>

namespace uitest
{
    // Zamiast schowka systemowego (test nie rusza schowka użytkownika)
    std::string& clipboard();

    struct Sim
    {
        wn::Image image;
        wn::Canvas canvas;
        wn::InputState in;
        wn::ui::Context ui;
        std::function<void()> widgets; // budowa interfejsu, wywoływana co klatkę

        explicit Sim(int w = 800, int h = 600) : image(w, h, { 0, 0, 0, 255 }), canvas(image) {}

        void frame()
        {
            ui.begin(canvas, in, 1.0f / 60);
            widgets();
            ui.end();
            in.endFrame();
        }
        void wait(double seconds)
        {
            for (int i = 0; i < int(seconds * 60) + 1; i++) frame();
        }
        void move(float x, float y)
        {
            in.mouseX = x;
            in.mouseY = y;
            frame();
        }
        void press(float x, float y)
        {
            in.mouseX = x;
            in.mouseY = y;
            in.mouseDown[0] = in.mousePressed[0] = true;
            frame();
        }
        void release()
        {
            in.mouseDown[0] = false;
            in.mouseReleased[0] = true;
            frame();
        }
        // Zwykłe kliknięcie, po przerwie wykluczającej dwuklik
        void click(float x, float y)
        {
            wait(0.5);
            press(x, y);
            release();
        }
        // Kolejne kliknięcie bez przerwy (dwuklik, trzyklik)
        void quickClick(float x, float y)
        {
            press(x, y);
            release();
        }
        void drag(float x0, float y0, float x1, float y1)
        {
            wait(0.5);
            press(x0, y0);
            move((x0 + x1) / 2, (y0 + y1) / 2);
            move(x1, y1);
            release();
        }
        void wheel(float x, float y, float amount)
        {
            in.mouseX = x;
            in.mouseY = y;
            in.wheel = amount;
            frame();
        }
        // Naciśnięcie klawisza z modyfikatorami
        void key(wn::Key k, std::initializer_list<wn::Key> modifiers = {})
        {
            for (auto m : modifiers) in.down[int(m)] = true;
            in.down[int(k)] = in.pressed[int(k)] = in.repeated[int(k)] = true;
            frame();
            in.down[int(k)] = false;
            for (auto m : modifiers) in.down[int(m)] = false;
            in.released[int(k)] = true;
            frame();
        }
        void ctrl(wn::Key k) { key(k, { wn::Key::Ctrl }); }
        void shift(wn::Key k) { key(k, { wn::Key::Shift }); }
        void type(const std::string& text)
        {
            in.text = text;
            frame();
        }
    };
}
