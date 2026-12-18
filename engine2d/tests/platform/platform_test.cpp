// Testy platformy: nazwy klawiszy, skalowanie, a na Windows krótko otwierane okno (ok. 1 s).
#define WN_TEST_MAIN
#include "wn/test.h"
#include "wn/platform.h"
#include "../../src/platform/platform_internal.h"
#include <cmath>
#include <string>

using namespace wn;
using namespace wn::platform_detail;

WN_TEST(key_names_round_trip)
{
    for (int i = 1; i < int(Key::Count); i++)
    {
        const std::string name = keyName(Key(i));
        CHECK(!name.empty());
        CHECK(keyFromName(name) == Key(i));
    }
    CHECK(keyFromName("a") == Key::A);
    CHECK(keyFromName("0") == Key::Num0);
    CHECK(keyFromName("`") == Key::Backquote);
    CHECK(keyFromName("\\") == Key::Backslash);
    CHECK(keyFromName("pagedown") == Key::PageDown);
    CHECK(keyFromName("f12") == Key::F12);
    CHECK(keyFromName("nope") == Key::Unknown);
    CHECK(keyFromName("") == Key::Unknown);
    CHECK(std::string(keyName(Key::Unknown)).empty());
}

WN_TEST(input_state_transitions)
{
    InputState in;
    keyDown(in, Key::A);
    CHECK(in.isDown(Key::A) && in.wasPressed(Key::A) && in.wasRepeated(Key::A));
    in.endFrame();
    keyDown(in, Key::A); // autopowtarzanie
    CHECK(!in.wasPressed(Key::A) && in.wasRepeated(Key::A));
    in.endFrame();
    keyUp(in, Key::A);
    CHECK(!in.isDown(Key::A) && in.wasReleased(Key::A));
    in.endFrame();
    keyDown(in, Key::Ctrl);
    keyCancel(in, Key::Ctrl);
    CHECK(!in.isDown(Key::Ctrl) && !in.wasPressed(Key::Ctrl) && !in.wasReleased(Key::Ctrl));
    keyDown(in, Key::B);
    mouseButton(in, 0, true);
    releaseAll(in);
    CHECK(!in.isDown(Key::B) && in.wasReleased(Key::B));
    CHECK(!in.mouseDown[0] && in.mouseReleased[0]);
}

WN_TEST(quick_shortcut_keeps_modifier)
{
    InputState in;
    LateReleases late;
    keyDownOrdered(in, Key::Ctrl, late);
    keyDownOrdered(in, Key::V, late);
    keyUpOrdered(in, Key::V, late);
    keyUpOrdered(in, Key::Ctrl, late);
    const InputState first = takeFrame(in, late);
    CHECK(first.isDown(Key::Ctrl) && first.wasPressed(Key::V));
    const InputState second = takeFrame(in, late);
    CHECK(!second.isDown(Key::Ctrl) && second.wasReleased(Key::Ctrl) && !second.wasPressed(Key::V));
    // sam modyfikator puszczony w tej samej klatce nie jest opóźniany
    keyDownOrdered(in, Key::Shift, late);
    keyUpOrdered(in, Key::Shift, late);
    CHECK(!takeFrame(in, late).isDown(Key::Shift));
}

WN_TEST(letterbox_and_mapping)
{
    const Viewport wide = letterbox(800, 300, 320, 180);
    CHECK(wide.h == 300 && wide.w == 533 && wide.x == 133 && wide.y == 0);
    const Viewport tall = letterbox(640, 600, 320, 180);
    CHECK(tall.w == 640 && tall.h == 360 && tall.x == 0 && tall.y == 120);
    float x = 0, y = 0;
    mapToImage(tall, 320, 180, 320, 300, x, y);
    CHECK(std::fabs(x - 160) < 0.01f && std::fabs(y - 90) < 0.01f);
    mapToImage(tall, 320, 180, 0, 0, x, y);
    CHECK(y < 0); // czarny pas leży poza obrazem
    CHECK(letterbox(0, 0, 320, 180).w == 0);
    CHECK(uiScale(1.0) == 1 && uiScale(1.5) == 1 && uiScale(1.75) == 2 && uiScale(2.0) == 2);
}

WN_TEST(utf8_append)
{
    std::string s;
    appendUtf8(s, 'a');
    appendUtf8(s, 0x105);
    appendUtf8(s, 0x20AC);
    appendUtf8(s, 0x1F600);
    CHECK(s == "a\xC4\x85\xE2\x82\xAC\xF0\x9F\x98\x80");
}

#ifdef _WIN32
#include <windows.h>
#include <mmsystem.h>
#include <atomic>
#include <cstdlib>

namespace
{
    HWND findOwnWindow()
    {
        HWND hwnd = nullptr;
        while ((hwnd = FindWindowExW(nullptr, hwnd, L"WaternelooWindow", nullptr)) != nullptr)
        {
            DWORD process = 0;
            GetWindowThreadProcessId(hwnd, &process);
            if (process == GetCurrentProcessId()) return hwnd;
        }
        return nullptr;
    }

    constexpr LPARAM extendedKey = LPARAM(1) << 24;
    constexpr LPARAM keyWasUp = LPARAM(0xC0000000u);

    struct Demo : Application
    {
        int frames = 0, step = 0, stepFrame = 0;
        float time = 0, maxDt = 0;
        std::atomic<int> audioFrames{ 0 };
        HWND hwnd = nullptr;
        std::string title;

        void next() { step++; stepFrame = 0; }
        void post(UINT message, WPARAM w, LPARAM l) { CHECK(PostMessageW(hwnd, message, w, l)); }

        void frame(const InputState& in, Image& screen, float dt) override
        {
            frames++;
            stepFrame++;
            time += dt;
            maxDt = dt > maxDt ? dt : maxDt;
            CHECK(screen.width == 320 && screen.height == 180);
            for (int y = 0; y < screen.height; y++)
                for (int x = 0; x < screen.width; x++)
                {
                    const bool inner = x > 20 && x < 300 && y > 20 && y < 160;
                    screen.pixels[size_t(y) * 320 + size_t(x)] =
                        (inner ? Color{ 255, 128, 0, 255 } : Color{ 0, 0, 255, 255 }).pack();
                }
            if (!hwnd) hwnd = findOwnWindow();
            if (!hwnd) return;

            // Każdy krok: w 1. klatce wysyłamy komunikaty, w 4. sprawdzamy ich skutek
            switch (step)
            {
            case 0:
                if (stepFrame == 3)
                {
                    // szersze okno niż obraz -> pasy po bokach
                    RECT outer, client;
                    GetWindowRect(hwnd, &outer);
                    GetClientRect(hwnd, &client);
                    SetWindowPos(hwnd, HWND_TOP, 0, 0, 900 + (outer.right - outer.left - client.right),
                                 360 + (outer.bottom - outer.top - client.bottom), SWP_NOMOVE);
                }
                if (stepFrame == 8)
                {
                    const HDC dc = GetDC(hwnd);
                    CHECK(GetPixel(dc, 450, 180) == RGB(255, 128, 0));
                    CHECK(GetPixel(dc, 5, 180) == RGB(0, 0, 0));
                    CHECK(GetPixel(dc, 894, 180) == RGB(0, 0, 0));
                    CHECK(GetPixel(dc, 135, 5) == RGB(0, 0, 255));
                    ReleaseDC(hwnd, dc);
                    next();
                }
                break;
            case 1:
                if (stepFrame == 1)
                {
                    post(WM_MOUSEMOVE, 0, MAKELPARAM(449, 179));
                    post(WM_LBUTTONDOWN, MK_LBUTTON, MAKELPARAM(449, 179));
                    post(WM_MOUSEWHEEL, MAKEWPARAM(0, WHEEL_DELTA * 2), 0);
                    post(WM_KEYDOWN, VK_LEFT, extendedKey);
                    post(WM_CHAR, 0x105, 0); // ą
                    post(WM_CHAR, 0xD83D, 0);
                    post(WM_CHAR, 0xDE00, 0);
                    post(WM_CHAR, 8, 0);     // sterujące są pomijane
                }
                if (stepFrame == 2)
                {
                    CHECK(in.isDown(Key::Left) && in.wasPressed(Key::Left) && in.wasRepeated(Key::Left));
                    CHECK(in.mouseDown[0] && in.mousePressed[0]);
                    CHECK(std::fabs(in.mouseX - 160) < 1 && std::fabs(in.mouseY - 90) < 1);
                    CHECK(std::fabs(in.wheel - 2) < 0.01f);
                    CHECK(in.text == "\xC4\x85\xF0\x9F\x98\x80");
                    post(WM_KEYDOWN, VK_LEFT, extendedKey);
                }
                if (stepFrame == 3)
                {
                    CHECK(in.isDown(Key::Left) && !in.wasPressed(Key::Left) && in.wasRepeated(Key::Left));
                    CHECK(in.text.empty() && in.wheel == 0 && !in.mousePressed[0]);
                    post(WM_KEYUP, VK_LEFT, extendedKey | keyWasUp);
                    post(WM_LBUTTONUP, 0, MAKELPARAM(449, 179));
                }
                if (stepFrame == 4)
                {
                    CHECK(!in.isDown(Key::Left) && in.wasReleased(Key::Left));
                    CHECK(!in.mouseDown[0] && in.mouseReleased[0]);
                    next();
                }
                break;
            case 2: // AltGr: ani Ctrl, ani Alt, a znak przechodzi
                if (stepFrame == 1)
                {
                    post(WM_KEYDOWN, VK_CONTROL, 0);
                    post(WM_KEYDOWN, VK_MENU, extendedKey);
                    post(WM_CHAR, 0x119, 0); // ę
                }
                if (stepFrame == 2)
                {
                    CHECK(!in.isDown(Key::Ctrl) && !in.isDown(Key::Alt));
                    CHECK(in.text == "\xC4\x99");
                    post(WM_KEYUP, VK_CONTROL, keyWasUp);
                    post(WM_KEYUP, VK_MENU, extendedKey | keyWasUp);
                }
                if (stepFrame == 3) next();
                break;
            case 3: // zwykły Ctrl nie wpisuje tekstu; utrata fokusu puszcza klawisze
                if (stepFrame == 1)
                {
                    post(WM_KEYDOWN, VK_CONTROL, 0);
                    post(WM_CHAR, ' ', 0);
                }
                if (stepFrame == 2)
                {
                    CHECK(in.isDown(Key::Ctrl) && in.text.empty());
                    post(WM_KILLFOCUS, 0, 0);
                }
                if (stepFrame == 3)
                {
                    CHECK(!in.isDown(Key::Ctrl) && in.wasReleased(Key::Ctrl));
                    // Alt i F10 nie mogą zatrzymać gry w menu okna
                    post(WM_SYSKEYDOWN, VK_MENU, 0);
                    post(WM_SYSKEYUP, VK_MENU, keyWasUp);
                    post(WM_SYSKEYDOWN, VK_F10, 0);
                    post(WM_SYSKEYUP, VK_F10, keyWasUp);
                }
                if (stepFrame == 4)
                {
                    CHECK(in.wasPressed(Key::Alt) && in.wasPressed(Key::F10) && !in.isDown(Key::F10));
                    next();
                }
                break;
            case 4: // symulowane przeciąganie okna: klatki idą z zegara
                if (stepFrame == 1) post(WM_ENTERSIZEMOVE, 0, 0);
                if (stepFrame == 5) { post(WM_EXITSIZEMOVE, 0, 0); next(); }
                break;
            default:
                break;
            }
        }

        void audio(float* out, int count, int sampleRate) override
        {
            audioFrames += count;
            for (int i = 0; i < count; i++) out[i] = 0;
            (void)sampleRate;
        }

        bool wantsQuit() const override { return time >= 1.0f; }
    };
}

WN_TEST(window_demo)
{
    Demo demo;
    WindowConfig config;
    config.title = "Waternelo – test (za\xC5\xBC\xC3\xB3\xC5\x82\xC4\x87)";
    config.width = 320;
    config.height = 180;
    const DWORD start = GetTickCount();
    CHECK(runApplication(demo, config) == 0);
    const double seconds = (GetTickCount() - start) / 1000.0;
    std::printf("  %d frames, %.2f s, max dt %.4f, audio frames %d\n", demo.frames, seconds, demo.maxDt, demo.audioFrames.load());
    CHECK(demo.step == 5);
    CHECK(demo.frames >= 45 && demo.frames <= 70);
    CHECK(demo.maxDt <= 0.05f);
    CHECK(seconds < 4.0);
    if (waveOutGetNumDevs() > 0) CHECK(demo.audioFrames > 20000);
    CHECK(findOwnWindow() == nullptr);
}

WN_TEST(close_request_and_second_run)
{
    struct Closer : Application
    {
        int frames = 0, asked = 0;
        bool allow = false;
        void frame(const InputState&, Image& screen, float) override
        {
            frames++;
            if (frames == 1)
            {
                CHECK(screen.width > 100 && screen.height > 100);
                setWindowTitle("Waternelo \xE2\x80\x93 zamykanie");
            }
            if (frames == 2 || frames == 6) PostMessageW(findOwnWindow(), WM_CLOSE, 0, 0);
            if (frames == 4) allow = true;
        }
        void closeRequested() override { asked++; }
        bool canClose() override { return allow; }
        bool wantsQuit() const override { return frames > 60; }
    } closer;
    WindowConfig config;
    config.width = 400;
    config.height = 300;
    config.fixedResolution = false;
    CHECK(runApplication(closer, config) == 0);
    CHECK(closer.asked == 2);
    CHECK(closer.frames >= 6 && closer.frames < 12);
}

WN_TEST(fullscreen_toggle_keys_and_mouse)
{
    struct Full : Application
    {
        int frames = 0;
        RECT normal{};
        bool sawKeys = false, mapped = false;
        static RECT windowRect() { RECT r{}; GetWindowRect(findOwnWindow(), &r); return r; }
        static bool coversMonitor()
        {
            MONITORINFO m{};
            m.cbSize = sizeof m;
            GetMonitorInfoW(MonitorFromWindow(findOwnWindow(), MONITOR_DEFAULTTONEAREST), &m);
            const RECT r = windowRect();
            return EqualRect(&r, &m.rcMonitor) != 0;
        }
        void frame(const InputState& in, Image& screen, float) override
        {
            const HWND hwnd = findOwnWindow();
            if (in.wasPressed(Key::Enter) || in.wasPressed(Key::F11) || in.wasReleased(Key::Enter) || in.wasReleased(Key::F11)) sawKeys = true;
            CHECK(screen.width == 320 && screen.height == 180); // stała rozdzielczość
            RECT c{};
            GetClientRect(hwnd, &c);
            frames++;
            if (frames == 3) CHECK(isFullscreen() && coversMonitor());
            // prawdziwy kursor nad oknem może nadpisać wysłaną pozycję, więc próbujemy kilka razy
            if (frames >= 4 && frames <= 12)
                mapped = mapped || (std::fabs(in.mouseX - 160) < 2 && std::fabs(in.mouseY - 90) < 2);
            if (frames >= 3 && frames < 12)
                PostMessageW(hwnd, WM_MOUSEMOVE, 0, MAKELPARAM(c.right / 2, c.bottom / 2));
            if (frames == 12)
            {
                CHECK(mapped);
                setFullscreen(false);
            }
            if (frames == 15)
            {
                CHECK(!isFullscreen() && !coversMonitor());
                CHECK((GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) == WS_CAPTION);
                normal = windowRect();
                PostMessageW(hwnd, WM_SYSKEYDOWN, VK_RETURN, LPARAM(1) | LPARAM(1) << 29);
                PostMessageW(hwnd, WM_SYSKEYUP, VK_RETURN, LPARAM(0xC0000001u));
            }
            if (frames == 18)
            {
                CHECK(isFullscreen() && coversMonitor());
                PostMessageW(hwnd, WM_KEYDOWN, VK_F11, 1);
                PostMessageW(hwnd, WM_KEYUP, VK_F11, LPARAM(0xC0000001u));
            }
            if (frames == 21)
            {
                CHECK(!isFullscreen());
                const RECT now = windowRect();
                CHECK(EqualRect(&now, &normal) != 0);
            }
        }
        bool wantsQuit() const override { return frames >= 22; }
    } app;
    setFullscreen(false);
    WindowConfig config;
    config.width = 320;
    config.height = 180;
    config.fullscreen = true;
    CHECK(runApplication(app, config) == 0);
    CHECK(app.frames == 22 && !app.sawKeys);
    CHECK(!isFullscreen());
}

WN_TEST(system_helpers)
{
    CHECK(!executableDirectory().empty());
    std::string value;
    CHECK(!storageSave("a", "b"));
    CHECK(!storageLoad("a", value));
    CHECK(!downloadFile("a", "b"));
    bool called = false;
    CHECK(!pickFile(".png", "Wybierz", 100, [&called](const PickedFile&) { called = true; }));
    CHECK(!called);
    // Nie niszczymy schowka użytkownika: tylko gdy jest pusty albo na wyraźne życzenie
    if (CountClipboardFormats() == 0 || std::getenv("WN_TEST_CLIPBOARD"))
    {
        const std::string text = "Za\xC5\xBC\xC3\xB3\xC5\x82\xC4\x87\ng\xC4\x99\xC5\x9Bl\xC4\x85";
        clipboardSet(text);
        CHECK(clipboardGet() == text);
        clipboardSet("");
    }
    else std::printf("  (pominięto test schowka: schowek nie jest pusty)\n");
}
#endif
