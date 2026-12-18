#pragma once
// Wspólne dla Win32 i przeglądarki: stany wejścia, skalowanie obrazu, UTF-8.
#include "wn/platform.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace wn::platform_detail
{
    inline void keyDown(InputState& in, Key key)
    {
        if (key == Key::Unknown) return;
        const int i = int(key);
        if (!in.down[i]) in.pressed[i] = true;
        in.down[i] = true;
        in.repeated[i] = true;
    }

    inline void keyUp(InputState& in, Key key)
    {
        if (key == Key::Unknown) return;
        const int i = int(key);
        if (!in.down[i]) return;
        in.down[i] = false;
        in.released[i] = true;
    }

    // Cofa wciśnięcie, którego w rzeczywistości nie było (fałszywy Ctrl przy AltGr)
    inline void keyCancel(InputState& in, Key key)
    {
        const int i = int(key);
        if (!in.down[i]) return;
        if (in.pressed[i]) { in.down[i] = in.pressed[i] = in.repeated[i] = false; }
        else keyUp(in, key);
    }

    inline void mouseButton(InputState& in, int button, bool down)
    {
        if (button < 0 || button > 2 || in.mouseDown[button] == down) return;
        in.mouseDown[button] = down;
        (down ? in.mousePressed : in.mouseReleased)[button] = true;
    }

    inline void releaseAll(InputState& in)
    {
        for (int i = 0; i < int(Key::Count); i++) keyUp(in, Key(i));
        for (int i = 0; i < 3; i++) mouseButton(in, i, false);
    }

    // Skróty wpisane w całości między dwiema klatkami (klawiatura ekranowa, automaty):
    // puszczenie Ctrl/Shift/Alt czeka do następnej klatki, żeby aplikacja widziała np. Ctrl+V.
    struct LateReleases { bool shift = false, ctrl = false, alt = false; };

    inline bool* lateFlag(LateReleases& late, Key key)
    {
        return key == Key::Shift ? &late.shift : key == Key::Ctrl ? &late.ctrl : key == Key::Alt ? &late.alt : nullptr;
    }

    inline void keyDownOrdered(InputState& in, Key key, LateReleases& late)
    {
        if (bool* flag = lateFlag(late, key)) *flag = false;
        keyDown(in, key);
    }

    inline void keyUpOrdered(InputState& in, Key key, LateReleases& late)
    {
        if (bool* flag = lateFlag(late, key))
            for (int i = 0; i < int(Key::Count); i++)
                if (in.pressed[i] && !lateFlag(late, Key(i))) { *flag = in.isDown(key); return; }
        keyUp(in, key);
    }

    // Stan dla bieżącej klatki; 'pending' zbiera dalej zdarzenia dla następnej
    inline InputState takeFrame(InputState& pending, LateReleases& late)
    {
        const InputState snapshot = pending;
        pending.endFrame();
        if (late.shift) keyUp(pending, Key::Shift);
        if (late.ctrl) keyUp(pending, Key::Ctrl);
        if (late.alt) keyUp(pending, Key::Alt);
        late = {};
        return snapshot;
    }

    inline void appendUtf8(std::string& s, uint32_t c)
    {
        if (c > 0x10FFFF || (c >= 0xD800 && c <= 0xDFFF)) c = 0xFFFD;
        if (c < 0x80) s += char(c);
        else if (c < 0x800) { s += char(0xC0 | c >> 6); s += char(0x80 | (c & 63)); }
        else if (c < 0x10000) { s += char(0xE0 | c >> 12); s += char(0x80 | (c >> 6 & 63)); s += char(0x80 | (c & 63)); }
        else
        {
            s += char(0xF0 | c >> 18); s += char(0x80 | (c >> 12 & 63));
            s += char(0x80 | (c >> 6 & 63)); s += char(0x80 | (c & 63));
        }
    }

    inline bool isControlChar(uint32_t c) { return c < 0x20 || (c >= 0x7F && c < 0xA0); }

    // Gdzie na powierzchni okna (w pikselach fizycznych) leży obraz aplikacji
    struct Viewport { int x = 0, y = 0, w = 0, h = 0; };

    // Skala interfejsu dla obrazu zmiennego rozmiaru: całkowita, żeby piksele były równe
    inline int uiScale(double dpiScale) { return std::max(1, int(std::floor(dpiScale + 0.25))); }

    // Stała rozdzielczość: największy prostokąt o proporcjach obrazu, wyśrodkowany
    inline Viewport letterbox(int surfaceW, int surfaceH, int imageW, int imageH)
    {
        if (surfaceW <= 0 || surfaceH <= 0 || imageW <= 0 || imageH <= 0) return {};
        const double scale = std::min(double(surfaceW) / imageW, double(surfaceH) / imageH);
        Viewport v;
        v.w = std::max(1, std::min(surfaceW, int(std::lround(imageW * scale))));
        v.h = std::max(1, std::min(surfaceH, int(std::lround(imageH * scale))));
        v.x = (surfaceW - v.w) / 2;
        v.y = (surfaceH - v.h) / 2;
        return v;
    }

    // Próbki mono o częstotliwości 'rate' -> 44100 Hz (interpolacja liniowa)
    inline std::vector<float> resampleTo44100(std::vector<float> source, unsigned rate)
    {
        if (rate == 44100 || rate == 0 || source.empty()) return source;
        const size_t count = size_t(double(source.size()) * 44100.0 / rate);
        std::vector<float> out(count);
        for (size_t i = 0; i < count; i++)
        {
            const double at = double(i) * rate / 44100.0;
            const size_t a = std::min(size_t(at), source.size() - 1), b = a + 1 < source.size() ? a + 1 : a;
            const float t = float(at - double(a));
            out[i] = source[a] + (source[b] - source[a]) * t;
        }
        return out;
    }

#ifndef __EMSCRIPTEN__
    // false gdy to nie jest poprawny plik OGG Vorbis (np. Opus w kontenerze OGG)
    bool decodeOgg(const std::string& bytes, std::vector<float>& mono);
#endif

    // Zmniejsza rozmiar obrazu (z zachowaniem proporcji), gdy ma więcej niż 'maxPixels' pikseli
    inline void limitPixels(int& w, int& h, double maxPixels)
    {
        const double area = double(w) * double(h);
        if (!(area > maxPixels) || !(maxPixels > 0)) return;
        const double k = std::sqrt(maxPixels / area);
        w = std::max(1, int(std::lround(w * k)));
        h = std::max(1, int(std::lround(h * k)));
    }

    // Punkt powierzchni -> piksel obrazu (może wyjść poza obraz, np. na czarnych pasach)
    inline void mapToImage(const Viewport& v, int imageW, int imageH, double sx, double sy, float& x, float& y)
    {
        if (v.w <= 0 || v.h <= 0) { x = y = 0; return; }
        x = float((sx - v.x) * imageW / v.w);
        y = float((sy - v.y) * imageH / v.h);
    }
}
