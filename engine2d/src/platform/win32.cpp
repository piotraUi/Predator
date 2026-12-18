// Win32: okno GDI, wejście, waveOut, pętla ~60 klatek/s.
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)

#ifndef UNICODE
#define UNICODE
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <windowsx.h>
#include <mmsystem.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <shlwapi.h>

#include "platform_internal.h"
#include <cstring>
#include <exception>
#include <vector>

namespace wn
{
    namespace
    {
        using namespace platform_detail;

        const wchar_t* const windowClass = L"WaternelooWindow";
        constexpr double framePeriod = 1.0 / 60.0;
        constexpr UINT_PTR modalTimerId = 1;

        std::wstring toWide(const std::string& s)
        {
            if (s.empty()) return {};
            const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
            std::wstring out(size_t(n), L'\0');
            MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), &out[0], n);
            return out;
        }

        std::string toUtf8(const wchar_t* s, size_t length)
        {
            if (!length) return {};
            const int n = WideCharToMultiByte(CP_UTF8, 0, s, int(length), nullptr, 0, nullptr, nullptr);
            std::string out(size_t(n), '\0');
            WideCharToMultiByte(CP_UTF8, 0, s, int(length), &out[0], n, nullptr, nullptr);
            return out;
        }

        template <class Fn> Fn user32Function(const char* name)
        {
            const HMODULE module = GetModuleHandleW(L"user32.dll");
            return reinterpret_cast<Fn>(reinterpret_cast<void*>(GetProcAddress(module, name)));
        }

        void makeDpiAware()
        {
            using SetContext = BOOL(WINAPI*)(HANDLE);
            if (auto fn = user32Function<SetContext>("SetProcessDpiAwarenessContext"))
            {
                if (fn(reinterpret_cast<HANDLE>(intptr_t(-4)))) return; // PER_MONITOR_AWARE_V2
                if (GetLastError() == ERROR_ACCESS_DENIED) return;      // już ustawione (manifest)
                if (fn(reinterpret_cast<HANDLE>(intptr_t(-3)))) return;
            }
            SetProcessDPIAware();
        }

        int systemDpi()
        {
            const HDC dc = GetDC(nullptr);
            const int dpi = GetDeviceCaps(dc, LOGPIXELSX);
            ReleaseDC(nullptr, dc);
            return dpi > 0 ? dpi : 96;
        }

        int windowDpi(HWND hwnd)
        {
            using GetDpi = UINT(WINAPI*)(HWND);
            if (auto fn = user32Function<GetDpi>("GetDpiForWindow"))
                if (const UINT dpi = fn(hwnd)) return int(dpi);
            return systemDpi();
        }

        // Rozmiar całego okna dla podanego obszaru klienta
        SIZE outerSize(int clientW, int clientH, DWORD style, int dpi)
        {
            RECT r{ 0, 0, clientW, clientH };
            using AdjustForDpi = BOOL(WINAPI*)(LPRECT, DWORD, BOOL, DWORD, UINT);
            auto fn = user32Function<AdjustForDpi>("AdjustWindowRectExForDpi");
            if (!fn || !fn(&r, style, FALSE, 0, UINT(dpi))) AdjustWindowRectEx(&r, style, FALSE, 0);
            return { r.right - r.left, r.bottom - r.top };
        }

        // Dźwięk: osobny wątek dopełnia bufory waveOut; wywołania aplikacji chroni sekcja krytyczna
        struct Audio
        {
            static constexpr int sampleRate = 48000;
            static constexpr int bufferFrames = 512;
            static constexpr int bufferCount = 4; // ok. 43 ms opóźnienia

            Application* app = nullptr;
            CRITICAL_SECTION* lock = nullptr;
            volatile LONG* waiting = nullptr;
            HWAVEOUT device = nullptr;
            HANDLE event = nullptr;
            HANDLE thread = nullptr;
            volatile LONG stopping = 0;
            WAVEHDR headers[bufferCount] = {};
            int16_t samples[bufferCount][bufferFrames] = {};

            void fill(int index)
            {
                float mix[bufferFrames] = {};
                InterlockedExchange(waiting, 1);
                EnterCriticalSection(lock);
                InterlockedExchange(waiting, 0);
                try { app->audio(mix, bufferFrames, sampleRate); }
                catch (...) { std::memset(mix, 0, sizeof mix); }
                LeaveCriticalSection(lock);
                for (int i = 0; i < bufferFrames; i++)
                {
                    float v = mix[i];
                    if (!(v >= -1.f)) v = v < -1.f ? -1.f : 0.f; // także NaN
                    if (v > 1.f) v = 1.f;
                    samples[index][i] = int16_t(v * 32767.f);
                }
                waveOutWrite(device, &headers[index], sizeof(WAVEHDR));
            }

            static DWORD WINAPI run(LPVOID param)
            {
                Audio& self = *static_cast<Audio*>(param);
                for (int i = 0; i < bufferCount && !self.stopping; i++) self.fill(i);
                int next = 0;
                while (!self.stopping)
                {
                    // Bufory kończą się w kolejności zapisu
                    while (!self.stopping && (self.headers[next].dwFlags & WHDR_DONE))
                    {
                        self.fill(next);
                        next = (next + 1) % bufferCount;
                    }
                    WaitForSingleObject(self.event, 20);
                }
                return 0;
            }

            void start(Application& application, CRITICAL_SECTION& cs, volatile LONG& waitingFlag)
            {
                app = &application;
                lock = &cs;
                waiting = &waitingFlag;
                event = CreateEventW(nullptr, FALSE, FALSE, nullptr);
                if (!event) return;
                WAVEFORMATEX format{};
                format.wFormatTag = WAVE_FORMAT_PCM;
                format.nChannels = 1;
                format.nSamplesPerSec = sampleRate;
                format.wBitsPerSample = 16;
                format.nBlockAlign = 2;
                format.nAvgBytesPerSec = sampleRate * 2;
                if (waveOutOpen(&device, WAVE_MAPPER, &format, reinterpret_cast<DWORD_PTR>(event), 0, CALLBACK_EVENT) != MMSYSERR_NOERROR)
                {
                    device = nullptr; // brak karty dźwiękowej: gramy po cichu
                    return;
                }
                for (int i = 0; i < bufferCount; i++)
                {
                    headers[i].lpData = reinterpret_cast<LPSTR>(samples[i]);
                    headers[i].dwBufferLength = bufferFrames * sizeof(int16_t);
                    if (waveOutPrepareHeader(device, &headers[i], sizeof(WAVEHDR)) != MMSYSERR_NOERROR) return;
                }
                thread = CreateThread(nullptr, 0, run, this, 0, nullptr);
                if (thread) SetThreadPriority(thread, THREAD_PRIORITY_HIGHEST);
            }

            // Wołać bez zajętej sekcji krytycznej
            void stop()
            {
                InterlockedExchange(&stopping, 1);
                if (thread)
                {
                    SetEvent(event);
                    WaitForSingleObject(thread, INFINITE);
                    CloseHandle(thread);
                    thread = nullptr;
                }
                if (device)
                {
                    waveOutReset(device);
                    for (auto& h : headers)
                        if (h.dwFlags & WHDR_PREPARED) waveOutUnprepareHeader(device, &h, sizeof(WAVEHDR));
                    waveOutClose(device);
                    device = nullptr;
                }
                if (event) { CloseHandle(event); event = nullptr; }
            }
        };

        // Żądany tryb pełnoekranowy; ustawiany także przed otwarciem okna (np. przez skrypt startowy)
        bool fullscreenWanted = false;

        struct Window
        {
            Application* app = nullptr;
            WindowConfig config;
            HWND hwnd = nullptr;
            DWORD style = 0;
            int dpi = 96;
            InputState input;
            LateReleases late;
            Image screen;
            std::vector<uint32_t> bgra;
            int bgraW = 0, bgraH = 0;
            int mouseClientX = 0, mouseClientY = 0;
            bool leftShift = false, rightShift = false;
            bool leftCtrl = false, rightCtrl = false;
            bool leftAlt = false, rightAlt = false;
            bool altGr = false;
            wchar_t highSurrogate = 0;
            bool running = false, quit = false, inFrame = false;
            LARGE_INTEGER frequency{};
            double lastFrame = 0, nextFrame = 0;
            CRITICAL_SECTION appLock;
            volatile LONG audioWaiting = 0;
            std::exception_ptr failure;
            bool fullscreen = false;        // stan okna; żądanie leży w fullscreenWanted
            WINDOWPLACEMENT placement{};    // położenie okna sprzed pełnego ekranu
            bool swallowEnter = false, swallowF11 = false;

            Window() { InitializeCriticalSection(&appLock); QueryPerformanceFrequency(&frequency); }
            ~Window() { DeleteCriticalSection(&appLock); }
            Window(const Window&) = delete;
            Window& operator=(const Window&) = delete;

            double now() const
            {
                LARGE_INTEGER t;
                QueryPerformanceCounter(&t);
                return double(t.QuadPart) / double(frequency.QuadPart);
            }

            // Wywołanie aplikacji pod blokadą; wyjątek kończy pętlę i wraca z runApplication
            template <class Fn> void callApp(Fn fn)
            {
                while (audioWaiting) SwitchToThread();
                EnterCriticalSection(&appLock);
                try { fn(); }
                catch (...) { failure = std::current_exception(); quit = true; }
                LeaveCriticalSection(&appLock);
            }

            SIZE clientSize() const
            {
                RECT r{};
                GetClientRect(hwnd, &r);
                return { r.right, r.bottom };
            }

            Viewport viewport(int imageW, int imageH) const
            {
                const SIZE c = clientSize();
                if (config.fixedResolution)
                    return letterbox(c.cx, c.cy, config.nativeResolution ? config.width : imageW,
                                     config.nativeResolution ? config.height : imageH);
                if (config.nativeResolution) return { 0, 0, c.cx, c.cy };
                const int s = uiScale(dpi / 96.0);
                return { 0, 0, imageW * s, imageH * s };
            }

            void sizeScreen()
            {
                int w = std::max(1, config.width), h = std::max(1, config.height);
                if (config.nativeResolution)
                {
                    const SIZE c = clientSize();
                    if (c.cx <= 0 || c.cy <= 0) // zminimalizowane: zostaje poprzedni rozmiar
                    {
                        if (!screen.empty()) return;
                    }
                    else
                    {
                        const Viewport v = viewport(w, h);
                        w = std::max(1, v.w);
                        h = std::max(1, v.h);
                        limitPixels(w, h, 2560.0 * 1440.0);
                        input.uiScale = config.fixedResolution ? 1.0f
                            : float(uiScale(dpi / 96.0) * (double(w) / std::max(1, v.w)));
                    }
                }
                else if (!config.fixedResolution)
                {
                    const SIZE c = clientSize();
                    if (c.cx <= 0 || c.cy <= 0) // zminimalizowane: zostaje poprzedni rozmiar
                    {
                        if (!screen.empty()) return;
                    }
                    else
                    {
                        const int s = uiScale(dpi / 96.0);
                        w = std::max(1, int(c.cx) / s);
                        h = std::max(1, int(c.cy) / s);
                    }
                }
                if (screen.width != w || screen.height != h) screen.resize(w, h);
            }

            void present(HDC dc)
            {
                const SIZE c = clientSize();
                if (c.cx <= 0 || c.cy <= 0 || bgra.empty()) return;
                const Viewport v = viewport(bgraW, bgraH);
                // Pasy rysujemy tylko poza obrazem, więc nic nie miga
                if (v.y > 0) PatBlt(dc, 0, 0, c.cx, v.y, BLACKNESS);
                if (v.y + v.h < c.cy) PatBlt(dc, 0, v.y + v.h, c.cx, c.cy - v.y - v.h, BLACKNESS);
                if (v.x > 0) PatBlt(dc, 0, v.y, v.x, v.h, BLACKNESS);
                if (v.x + v.w < c.cx) PatBlt(dc, v.x + v.w, v.y, c.cx - v.x - v.w, v.h, BLACKNESS);
                BITMAPINFO info{};
                info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
                info.bmiHeader.biWidth = bgraW;
                info.bmiHeader.biHeight = -bgraH; // wiersze od góry
                info.bmiHeader.biPlanes = 1;
                info.bmiHeader.biBitCount = 32;
                info.bmiHeader.biCompression = BI_RGB;
                const bool smooth = config.nativeResolution && std::abs(v.w - bgraW) > 2 && v.w % bgraW != 0;
                SetStretchBltMode(dc, smooth ? HALFTONE : COLORONCOLOR);
                if (smooth) SetBrushOrgEx(dc, 0, 0, nullptr);
                StretchDIBits(dc, v.x, v.y, v.w, v.h, 0, 0, bgraW, bgraH, bgra.data(), &info, DIB_RGB_COLORS, SRCCOPY);
            }

            void runFrame()
            {
                if (!running || inFrame || quit) return;
                inFrame = true;
                const double t = now();
                const float dt = float(std::min(0.05, std::max(0.0, t - lastFrame)));
                lastFrame = t;
                sizeScreen();
                mapToImage(viewport(screen.width, screen.height), screen.width, screen.height,
                           mouseClientX + 0.5, mouseClientY + 0.5, input.mouseX, input.mouseY);
                // Kopia: zdarzenia nadchodzące w trakcie klatki trafią do następnej
                const InputState snapshot = takeFrame(input, late);
                callApp([&] {
                    app->frame(snapshot, screen, dt);
                    if (app->wantsQuit()) quit = true;
                });
                if (!screen.empty() && screen.pixels.size() >= size_t(screen.width) * size_t(screen.height))
                {
                    bgraW = screen.width;
                    bgraH = screen.height;
                    bgra.resize(size_t(bgraW) * size_t(bgraH));
                    for (size_t i = 0; i < bgra.size(); i++)
                    {
                        const uint32_t p = screen.pixels[i];
                        bgra[i] = (p & 0xFF00FF00u) | (p & 0xFFu) << 16 | (p >> 16 & 0xFFu);
                    }
                    const HDC dc = GetDC(hwnd);
                    present(dc);
                    ReleaseDC(hwnd, dc);
                }
                inFrame = false;
            }

            // Cały monitor, na którym leży (większa część) okna
            void coverMonitor()
            {
                MONITORINFO monitor{};
                monitor.cbSize = sizeof monitor;
                if (!GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &monitor)) return;
                const RECT r = monitor.rcMonitor;
                SetWindowPos(hwnd, HWND_TOP, r.left, r.top, r.right - r.left, r.bottom - r.top,
                             SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
            }

            // Przełącza na okno bez ramki na całym monitorze i z powrotem. Wołane tylko z pętli głównej.
            void applyFullscreen(bool on)
            {
                if (on == fullscreen || IsIconic(hwnd)) return; // zminimalizowane: po przywróceniu
                if (on)
                {
                    placement.length = sizeof placement;
                    GetWindowPlacement(hwnd, &placement);
                    fullscreen = true;
                    SetWindowLongPtrW(hwnd, GWL_STYLE, LONG_PTR(WS_POPUP | (GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_VISIBLE)));
                    coverMonitor();
                }
                else
                {
                    fullscreen = false;
                    SetWindowLongPtrW(hwnd, GWL_STYLE, LONG_PTR(style | WS_VISIBLE));
                    SetWindowPlacement(hwnd, &placement);
                    SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
                }
                POINT cursor{};
                if (GetCursorPos(&cursor) && ScreenToClient(hwnd, &cursor))
                {
                    mouseClientX = cursor.x;
                    mouseClientY = cursor.y;
                }
                InvalidateRect(hwnd, nullptr, FALSE);
            }

            // Klatka, jeśli już na nią pora
            void tick()
            {
                const double t = now();
                if (t < nextFrame - 0.0007) return;
                if (t - nextFrame > framePeriod) nextFrame = t; // zaległości porzucamy
                nextFrame += framePeriod;
                runFrame();
            }

            void focusLost()
            {
                releaseAll(input);
                late = {};
                leftShift = rightShift = leftCtrl = rightCtrl = leftAlt = rightAlt = altGr = false;
                highSurrogate = 0;
                swallowEnter = swallowF11 = false;
                if (GetCapture() == hwnd) ReleaseCapture();
            }

            // AltGr to w Windows fałszywy lewy Ctrl i zaraz po nim prawy Alt z tym samym czasem
            bool isAltGrCtrl() const
            {
                MSG next;
                const DWORD time = DWORD(GetMessageTime());
                if (!PeekMessageW(&next, hwnd, WM_KEYFIRST, WM_KEYLAST, PM_NOREMOVE)) return false;
                return (next.message == WM_KEYDOWN || next.message == WM_SYSKEYDOWN || next.message == WM_KEYUP || next.message == WM_SYSKEYUP)
                    && next.wParam == VK_MENU && (HIWORD(next.lParam) & KF_EXTENDED) && next.time == time;
            }

            static Key translate(WPARAM vk)
            {
                if (vk >= 'A' && vk <= 'Z') return Key(int(Key::A) + int(vk - 'A'));
                if (vk >= '0' && vk <= '9') return Key(int(Key::Num0) + int(vk - '0'));
                if (vk >= VK_NUMPAD0 && vk <= VK_NUMPAD9) return Key(int(Key::Num0) + int(vk - VK_NUMPAD0));
                if (vk >= VK_F1 && vk <= VK_F12) return Key(int(Key::F1) + int(vk - VK_F1));
                switch (vk)
                {
                case VK_LEFT: return Key::Left;
                case VK_RIGHT: return Key::Right;
                case VK_UP: return Key::Up;
                case VK_DOWN: return Key::Down;
                case VK_SPACE: return Key::Space;
                case VK_RETURN: return Key::Enter;
                case VK_ESCAPE: return Key::Escape;
                case VK_TAB: return Key::Tab;
                case VK_BACK: return Key::Backspace;
                case VK_DELETE: return Key::Delete;
                case VK_INSERT: return Key::Insert;
                case VK_HOME: return Key::Home;
                case VK_END: return Key::End;
                case VK_PRIOR: return Key::PageUp;
                case VK_NEXT: return Key::PageDown;
                case VK_OEM_MINUS: case VK_SUBTRACT: return Key::Minus;
                case VK_OEM_PLUS: return Key::Equals;
                case VK_OEM_COMMA: return Key::Comma;
                case VK_OEM_PERIOD: case VK_DECIMAL: return Key::Period;
                case VK_OEM_2: case VK_DIVIDE: return Key::Slash;
                case VK_OEM_5: case VK_OEM_102: return Key::Backslash;
                case VK_OEM_1: return Key::Semicolon;
                case VK_OEM_7: return Key::Quote;
                case VK_OEM_4: return Key::LeftBracket;
                case VK_OEM_6: return Key::RightBracket;
                case VK_OEM_3: return Key::Backquote;
                default: return Key::Unknown;
                }
            }

            void modifier(Key key, bool& side, bool& other, bool down)
            {
                side = down;
                if (down) keyDownOrdered(input, key, late);
                else if (!other) keyUpOrdered(input, key, late);
            }

            void keyMessage(WPARAM vk, LPARAM lParam, bool down)
            {
                const bool extended = (HIWORD(lParam) & KF_EXTENDED) != 0;
                if (vk == VK_SHIFT)
                {
                    const bool right = (HIWORD(lParam) & 0xFF) == 0x36;
                    bool& side = right ? rightShift : leftShift;
                    bool& other = right ? leftShift : rightShift;
                    // Przy dwóch wciśniętych Shiftach Windows wysyła tylko jedno puszczenie
                    if (!down && other && !(GetKeyState(right ? VK_LSHIFT : VK_RSHIFT) & 0x8000)) other = false;
                    modifier(Key::Shift, side, other, down);
                }
                else if (vk == VK_CONTROL)
                {
                    if (!extended && isAltGrCtrl())
                    {
                        if (down) altGr = true;
                        return;
                    }
                    modifier(Key::Ctrl, extended ? rightCtrl : leftCtrl, extended ? leftCtrl : rightCtrl, down);
                }
                else if (vk == VK_MENU)
                {
                    if (extended && altGr)
                    {
                        if (!down) altGr = false;
                        return;
                    }
                    modifier(Key::Alt, extended ? rightAlt : leftAlt, extended ? leftAlt : rightAlt, down);
                }
                else if (down) keyDown(input, translate(vk));
                else
                {
                    // PrintScreen i podobne nie mają mapowania, więc nie trzeba ich obsługiwać
                    keyUp(input, translate(vk));
                }
            }

            void toggleKey(bool& swallow, LPARAM lParam)
            {
                swallow = true;
                if (!(HIWORD(lParam) & KF_REPEAT)) fullscreenWanted = !fullscreenWanted;
            }

            bool swallowed(WPARAM vk)
            {
                bool* flag = vk == VK_RETURN ? &swallowEnter : vk == VK_F11 ? &swallowF11 : nullptr;
                if (!flag || !*flag) return false;
                *flag = false;
                return true;
            }

            void character(wchar_t c)
            {
                if (c >= 0xD800 && c <= 0xDBFF) { highSurrogate = c; return; }
                uint32_t code = c;
                if (c >= 0xDC00 && c <= 0xDFFF)
                {
                    if (!highSurrogate) return;
                    code = 0x10000 + ((uint32_t(highSurrogate) - 0xD800) << 10) + (uint32_t(c) - 0xDC00);
                }
                highSurrogate = 0;
                if (isControlChar(code)) return;
                // Sam Ctrl to skrót, nie pisanie; Ctrl+Alt (AltGr) pisze normalnie
                if (input.isDown(Key::Ctrl) && !input.isDown(Key::Alt) && !altGr) return;
                appendUtf8(input.text, code);
            }

            void mouse(int button, bool down, LPARAM lParam)
            {
                mouseClientX = GET_X_LPARAM(lParam);
                mouseClientY = GET_Y_LPARAM(lParam);
                mouseButton(input, button, down);
                if (down) SetCapture(hwnd);
                else if (!input.mouseDown[0] && !input.mouseDown[1] && !input.mouseDown[2] && GetCapture() == hwnd) ReleaseCapture();
            }

            void requestClose()
            {
                callApp([&] {
                    app->closeRequested();
                    if (app->canClose()) quit = true;
                });
            }

            LRESULT handle(UINT message, WPARAM wParam, LPARAM lParam)
            {
                switch (message)
                {
                case WM_CLOSE:
                    requestClose();
                    return 0;
                case WM_QUERYENDSESSION:
                {
                    BOOL allow = TRUE;
                    callApp([&] { app->closeRequested(); allow = app->canClose() ? TRUE : FALSE; });
                    return allow;
                }
                case WM_ERASEBKGND:
                    return 1;
                case WM_PAINT:
                {
                    PAINTSTRUCT ps;
                    const HDC dc = BeginPaint(hwnd, &ps);
                    if (bgra.empty()) FillRect(dc, &ps.rcPaint, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
                    else present(dc);
                    EndPaint(hwnd, &ps);
                    return 0;
                }
                case WM_SIZE:
                    InvalidateRect(hwnd, nullptr, FALSE);
                    return 0;
                // Podczas przeciągania i zmiany rozmiaru Windows ma własną pętlę: klatki napędza zegar
                case WM_ENTERSIZEMOVE:
                case WM_ENTERMENULOOP:
                    SetTimer(hwnd, modalTimerId, USER_TIMER_MINIMUM, nullptr);
                    break;
                case WM_EXITSIZEMOVE:
                case WM_EXITMENULOOP:
                    KillTimer(hwnd, modalTimerId);
                    break;
                case WM_TIMER:
                    if (wParam == modalTimerId) { tick(); return 0; }
                    break;
                case WM_SIZING:
                case WM_MOVING:
                    tick();
                    break;
                case WM_WINDOWPOSCHANGED:
                {
                    const LRESULT result = DefWindowProcW(hwnd, message, wParam, lParam);
                    tick();
                    return result;
                }
                case WM_DISPLAYCHANGE:
                    if (fullscreen && !IsIconic(hwnd)) coverMonitor();
                    break;
                case WM_GETMINMAXINFO:
                {
                    if (fullscreen) break;
                    const int s = uiScale(dpi / 96.0);
                    const SIZE minimum = outerSize(320 * s, 200 * s, style, dpi);
                    auto* info = reinterpret_cast<MINMAXINFO*>(lParam);
                    info->ptMinTrackSize = { minimum.cx, minimum.cy };
                    return 0;
                }
                case 0x02E0: // WM_DPICHANGED
                {
                    dpi = int(HIWORD(wParam));
                    if (fullscreen)
                    {
                        coverMonitor();
                        return 0;
                    }
                    const RECT* r = reinterpret_cast<const RECT*>(lParam);
                    SetWindowPos(hwnd, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
                    return 0;
                }
                case WM_KILLFOCUS:
                    focusLost();
                    return 0;
                // Alt+Enter i F11 należą do platformy: aplikacja ich nie widzi
                case WM_KEYDOWN:
                    if (wParam == VK_F11) { toggleKey(swallowF11, lParam); return 0; }
                    keyMessage(wParam, lParam, true);
                    return 0;
                case WM_KEYUP:
                    if (swallowed(wParam)) return 0;
                    keyMessage(wParam, lParam, false);
                    return 0;
                case WM_SYSKEYDOWN:
                    if (wParam == VK_F11) { toggleKey(swallowF11, lParam); return 0; }
                    if (wParam == VK_RETURN && (HIWORD(lParam) & KF_ALTDOWN)) { toggleKey(swallowEnter, lParam); return 0; }
                    keyMessage(wParam, lParam, true);
                    if (wParam == VK_F4) break; // Alt+F4
                    return 0;
                case WM_SYSKEYUP:
                    if (swallowed(wParam)) return 0;
                    keyMessage(wParam, lParam, false);
                    return 0;
                case WM_CHAR:
                    character(wchar_t(wParam));
                    return 0;
                case WM_SYSCHAR:
                    return 0; // bez dźwięku systemowego
                case WM_SYSCOMMAND:
                    if ((wParam & 0xFFF0) == SC_KEYMENU) return 0; // Alt i F10 nie zatrzymują gry
                    break;
                case WM_MOUSEMOVE:
                    mouseClientX = GET_X_LPARAM(lParam);
                    mouseClientY = GET_Y_LPARAM(lParam);
                    return 0;
                case WM_LBUTTONDOWN: mouse(0, true, lParam); return 0;
                case WM_LBUTTONUP: mouse(0, false, lParam); return 0;
                case WM_RBUTTONDOWN: mouse(1, true, lParam); return 0;
                case WM_RBUTTONUP: mouse(1, false, lParam); return 0;
                case WM_MBUTTONDOWN: mouse(2, true, lParam); return 0;
                case WM_MBUTTONUP: mouse(2, false, lParam); return 0;
                case WM_CAPTURECHANGED:
                    if (reinterpret_cast<HWND>(lParam) != hwnd)
                        for (int i = 0; i < 3; i++) mouseButton(input, i, false);
                    return 0;
                case WM_MOUSEWHEEL:
                    input.wheel += float(GET_WHEEL_DELTA_WPARAM(wParam)) / float(WHEEL_DELTA);
                    return 0;
                default:
                    break;
                }
                return DefWindowProcW(hwnd, message, wParam, lParam);
            }
        };

        Window* currentWindow = nullptr;

        LRESULT CALLBACK windowProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam)
        {
            if (message == WM_NCCREATE)
            {
                auto* create = reinterpret_cast<CREATESTRUCTW*>(lParam);
                auto* window = static_cast<Window*>(create->lpCreateParams);
                window->hwnd = hwnd;
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(window));
            }
            auto* window = reinterpret_cast<Window*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
            return window ? window->handle(message, wParam, lParam) : DefWindowProcW(hwnd, message, wParam, lParam);
        }

        bool createWindow(Window& window)
        {
            const HINSTANCE instance = GetModuleHandleW(nullptr);
            WNDCLASSEXW wc{};
            wc.cbSize = sizeof wc;
            wc.style = CS_OWNDC;
            wc.lpfnWndProc = windowProc;
            wc.hInstance = instance;
            wc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));  // IDC_ARROW
            // ikona wpisana w plik .exe przez eksport (zasób 1), inaczej systemowa
            wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
            wc.hIconSm = static_cast<HICON>(LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON,
                GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED));
            if (!wc.hIcon) wc.hIcon = LoadIconW(nullptr, MAKEINTRESOURCEW(32512)); // IDI_APPLICATION
            wc.lpszClassName = windowClass;
            if (!RegisterClassExW(&wc) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false;

            const WindowConfig& config = window.config;
            window.style = WS_OVERLAPPEDWINDOW;
            if (!config.resizable) window.style &= ~DWORD(WS_THICKFRAME | WS_MAXIMIZEBOX);

            POINT cursor{};
            GetCursorPos(&cursor);
            MONITORINFO monitor{};
            monitor.cbSize = sizeof monitor;
            GetMonitorInfoW(MonitorFromPoint(cursor, MONITOR_DEFAULTTOPRIMARY), &monitor);
            const RECT work = monitor.rcWork;
            window.dpi = systemDpi();

            const double dpiScale = window.dpi / 96.0;
            const int scale = config.fixedResolution ? std::max(1, int(std::lround(dpiScale))) : uiScale(dpiScale);
            int w = std::max(1, config.width) * scale, h = std::max(1, config.height) * scale;
            const SIZE frame = outerSize(0, 0, window.style, window.dpi);
            const int maxW = std::max(100, int(work.right - work.left - frame.cx));
            const int maxH = std::max(100, int(work.bottom - work.top - frame.cy));
            bool maximize = false;
            if (w > maxW || h > maxH)
            {
                if (config.fixedResolution)
                {
                    const double fit = std::min(double(maxW) / w, double(maxH) / h);
                    w = std::max(1, int(w * fit));
                    h = std::max(1, int(h * fit));
                }
                else
                {
                    w = std::min(w, maxW);
                    h = std::min(h, maxH);
                    maximize = config.resizable;
                }
            }
            const SIZE outer = outerSize(w, h, window.style, window.dpi);
            const int x = std::max(int(work.left), int(work.left + (work.right - work.left - outer.cx) / 2));
            const int y = std::max(int(work.top), int(work.top + (work.bottom - work.top - outer.cy) / 2));

            if (!CreateWindowExW(0, windowClass, toWide(config.title).c_str(), window.style, x, y, outer.cx, outer.cy,
                                 nullptr, nullptr, instance, &window))
                return false;
            window.dpi = windowDpi(window.hwnd);
            if (config.fullscreen) fullscreenWanted = true;
            if (fullscreenWanted)
            {
                window.applyFullscreen(true); // zapamiętuje zwykłe położenie okna
                if (maximize) window.placement.showCmd = SW_SHOWMAXIMIZED;
                else window.placement.showCmd = SW_SHOWNORMAL;
            }
            ShowWindow(window.hwnd, fullscreenWanted ? SW_SHOW : maximize ? SW_SHOWMAXIMIZED : SW_SHOWNORMAL);
            SetForegroundWindow(window.hwnd);
            SetFocus(window.hwnd);
            return true;
        }

        void mainLoop(Window& window)
        {
            // Zegar wysokiej rozdzielczości (Windows 10 1803+); inaczej zwykłe czekanie z okresem 1 ms
            const HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, 0x00000002, TIMER_ALL_ACCESS);
            while (!window.quit)
            {
                MSG message;
                for (int i = 0; i < 256 && !window.quit && PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE); i++)
                {
                    if (message.message == WM_QUIT) { window.quit = true; break; }
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
                if (window.quit) break;
                window.applyFullscreen(fullscreenWanted);
                window.tick();
                if (window.quit) break;
                const double wait = window.nextFrame - window.now();
                if (wait <= 0.0007) continue;
                LARGE_INTEGER due;
                due.QuadPart = -LONGLONG(wait * 1e7);
                if (timer && SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE))
                    MsgWaitForMultipleObjectsEx(1, &timer, 100, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
                else
                    MsgWaitForMultipleObjectsEx(0, nullptr, std::max<DWORD>(1, DWORD(wait * 1000)), QS_ALLINPUT, MWMO_INPUTAVAILABLE);
            }
            if (timer) CloseHandle(timer);
        }

        // Schowek wymaga okna-właściciela, także zanim powstanie okno aplikacji
        bool openClipboard(HWND& temporary)
        {
            HWND owner = currentWindow ? currentWindow->hwnd : nullptr;
            temporary = nullptr;
            if (!owner)
                owner = temporary = CreateWindowExW(0, L"STATIC", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, nullptr, nullptr);
            for (int attempt = 0; attempt < 10; attempt++)
            {
                if (OpenClipboard(owner)) return true;
                Sleep(5);
            }
            if (temporary) DestroyWindow(temporary);
            return false;
        }

        void closeClipboard(HWND temporary)
        {
            CloseClipboard();
            if (temporary) DestroyWindow(temporary);
        }
    }

    int runApplication(Application& app, const WindowConfig& config)
    {
        if (currentWindow) return 1; // jedno okno naraz
        makeDpiAware();

        Window window;
        window.app = &app;
        window.config = config;
        currentWindow = &window;
        if (!createWindow(window))
        {
            currentWindow = nullptr;
            MessageBoxW(nullptr, L"Nie udało się utworzyć okna.", L"Waternelo", MB_OK | MB_ICONERROR);
            return 1;
        }

        const bool finePeriod = timeBeginPeriod(1) == TIMERR_NOERROR;
        Audio audio;
        audio.start(app, window.appLock, window.audioWaiting);

        window.running = true;
        window.lastFrame = window.now() - framePeriod;
        window.nextFrame = window.now();
        mainLoop(window);
        window.running = false;

        audio.stop();
        if (finePeriod) timeEndPeriod(1);
        SetWindowLongPtrW(window.hwnd, GWLP_USERDATA, 0);
        DestroyWindow(window.hwnd);
        currentWindow = nullptr;
        fullscreenWanted = false;
        if (window.failure) std::rethrow_exception(window.failure);
        return 0;
    }

    void setFullscreen(bool fullscreen) { fullscreenWanted = fullscreen; }

    bool isFullscreen() { return fullscreenWanted; }

    void setWindowTitle(const std::string& title)
    {
        if (currentWindow && currentWindow->hwnd) SetWindowTextW(currentWindow->hwnd, toWide(title).c_str());
    }

    std::string clipboardGet()
    {
        HWND temporary;
        if (!openClipboard(temporary)) return {};
        std::string result;
        if (const HANDLE handle = GetClipboardData(CF_UNICODETEXT))
        {
            if (const auto* data = static_cast<const wchar_t*>(GlobalLock(handle)))
            {
                const size_t limit = GlobalSize(handle) / sizeof(wchar_t);
                size_t length = 0;
                while (length < limit && data[length]) length++;
                const std::string text = toUtf8(data, length);
                GlobalUnlock(handle);
                result.reserve(text.size());
                for (size_t i = 0; i < text.size(); i++)
                    if (!(text[i] == '\r' && i + 1 < text.size() && text[i + 1] == '\n')) result += text[i];
            }
        }
        closeClipboard(temporary);
        return result;
    }

    void clipboardSet(const std::string& text)
    {
        std::string crlf;
        crlf.reserve(text.size());
        for (size_t i = 0; i < text.size(); i++)
        {
            if (text[i] == '\n' && (i == 0 || text[i - 1] != '\r')) crlf += '\r';
            crlf += text[i];
        }
        const std::wstring wide = toWide(crlf);
        HWND temporary;
        if (!openClipboard(temporary)) return;
        EmptyClipboard();
        const size_t bytes = (wide.size() + 1) * sizeof(wchar_t);
        if (const HGLOBAL memory = GlobalAlloc(GMEM_MOVEABLE, bytes))
        {
            if (void* target = GlobalLock(memory))
            {
                std::memcpy(target, wide.c_str(), bytes);
                GlobalUnlock(memory);
                if (!SetClipboardData(CF_UNICODETEXT, memory)) GlobalFree(memory);
            }
            else GlobalFree(memory);
        }
        closeClipboard(temporary);
    }

    namespace
    {
        // MP3 dekoduje Media Foundation - część Windows. Funkcje pobieramy przy pierwszym użyciu, żeby gra
        // uruchamiała się także tam, gdzie tego składnika nie ma (np. Windows w wydaniu N).
        struct MediaFoundation
        {
            decltype(&MFStartup) startup = nullptr;
            HRESULT(WINAPI* byteStream)(IStream*, IMFByteStream**) = nullptr; // brak w nagłówkach MinGW
            decltype(&MFCreateMediaType) mediaType = nullptr;
            decltype(&MFCreateSourceReaderFromByteStream) sourceReader = nullptr;
            bool ok = false;

            template <class F> static void load(HMODULE module, const char* name, F& out)
            {
                if (module) out = reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(module, name)));
            }
            MediaFoundation()
            {
                const HMODULE plat = LoadLibraryW(L"mfplat.dll"), rw = LoadLibraryW(L"mfreadwrite.dll");
                load(plat, "MFStartup", startup);
                load(plat, "MFCreateMFByteStreamOnStream", byteStream);
                load(plat, "MFCreateMediaType", mediaType);
                load(rw, "MFCreateSourceReaderFromByteStream", sourceReader);
                if (!startup || !byteStream || !mediaType || !sourceReader) return;
                const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
                if (FAILED(com) && com != RPC_E_CHANGED_MODE) return;
                ok = SUCCEEDED(startup(MF_VERSION, MFSTARTUP_LITE)); // zamyka się razem z procesem
            }
        };

        template <class T> struct ComPtr
        {
            T* p = nullptr;
            ~ComPtr() { if (p) p->Release(); }
            T* operator->() const { return p; }
        };

        bool decodeMp3(MediaFoundation& mf, const std::string& bytes, std::vector<float>& mono)
        {
            constexpr size_t maxSamples = 44100u * 60u * 10u; // najwyżej 10 minut
            ComPtr<IStream> stream;
            stream.p = SHCreateMemStream(reinterpret_cast<const BYTE*>(bytes.data()), UINT(bytes.size()));
            ComPtr<IMFByteStream> byteStream;
            ComPtr<IMFSourceReader> reader;
            ComPtr<IMFMediaType> wanted, actual;
            const DWORD audio = DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM);
            if (!stream.p || FAILED(mf.byteStream(stream.p, &byteStream.p)) || FAILED(mf.sourceReader(byteStream.p, nullptr, &reader.p))) return false;
            if (FAILED(mf.mediaType(&wanted.p))) return false;
            wanted->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
            wanted->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_Float);
            if (FAILED(reader->SetCurrentMediaType(audio, nullptr, wanted.p)) || FAILED(reader->GetCurrentMediaType(audio, &actual.p))) return false;
            UINT32 channels = 0, rate = 0;
            actual->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &channels);
            actual->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &rate);
            if (channels < 1 || channels > 8 || rate < 4000 || rate > 192000) return false;

            std::vector<float> source; // mono w częstotliwości pliku
            const size_t maxSource = maxSamples / 44100u * rate;
            while (source.size() < maxSource)
            {
                DWORD flags = 0;
                ComPtr<IMFSample> sample;
                if (FAILED(reader->ReadSample(audio, 0, nullptr, &flags, nullptr, &sample.p))) return false;
                if (sample.p)
                {
                    ComPtr<IMFMediaBuffer> buffer;
                    BYTE* data = nullptr;
                    DWORD length = 0;
                    if (FAILED(sample->ConvertToContiguousBuffer(&buffer.p)) || FAILED(buffer->Lock(&data, nullptr, &length))) return false;
                    const float* in = reinterpret_cast<const float*>(data);
                    const size_t frames = length / sizeof(float) / channels;
                    for (size_t i = 0; i < frames; i++)
                    {
                        float sum = 0;
                        for (UINT32 c = 0; c < channels; c++) sum += in[i * channels + c];
                        source.push_back(sum / float(channels));
                    }
                    buffer->Unlock();
                }
                if (flags & (MF_SOURCE_READERF_ENDOFSTREAM | MF_SOURCE_READERF_ERROR)) break;
            }
            if (source.empty()) return false;
            mono = resampleTo44100(std::move(source), rate);
            return true;
        }
    }

    // Natywnie dekodujemy MP3 (Media Foundation) i OGG (stb_vorbis) od razu ('done' przed powrotem).
    bool decodeAudioAsync(const std::string& bytes, std::function<void(bool, std::vector<float>)> done)
    {
        const bool mp3 = bytes.size() > 3 && (bytes.compare(0, 3, "ID3") == 0 || (static_cast<unsigned char>(bytes[0]) == 0xFF && (static_cast<unsigned char>(bytes[1]) & 0xE0) == 0xE0));
        if (bytes.compare(0, 4, "OggS") == 0)
        {
            std::vector<float> pcm;
            const bool decoded = decodeOgg(bytes, pcm);
            done(decoded, std::move(pcm));
            return true;
        }
        if (!mp3) return false;
        static MediaFoundation mf;
        if (!mf.ok) return false;
        std::vector<float> mono;
        const bool ok = decodeMp3(mf, bytes, mono);
        done(ok, std::move(mono));
        return true;
    }
    bool hostActive() { return false; }
    bool hostTakeMessage(std::string&, std::string&) { return false; }
    void hostSend(const std::string&, const std::string&) {}
    bool storageSave(const std::string&, const std::string&) { return false; }
    bool storageLoad(const std::string&, std::string&) { return false; }
    bool downloadFile(const std::string&, const std::string&) { return false; }
    bool pickFile(const std::string&, const std::string&, size_t, std::function<void(const PickedFile&)>) { return false; }

    std::string executableDirectory()
    {
        std::wstring path(MAX_PATH, L'\0');
        for (;;)
        {
            const DWORD n = GetModuleFileNameW(nullptr, &path[0], DWORD(path.size()));
            if (n == 0) return ".";
            if (n < path.size()) { path.resize(n); break; }
            path.resize(path.size() * 2);
        }
        const size_t slash = path.find_last_of(L"\\/");
        if (slash == std::wstring::npos) return ".";
        path.resize(slash);
        if (path.size() == 2 && path[1] == L':') path += L'/';
        std::string result = toUtf8(path.data(), path.size());
        for (char& c : result) if (c == '\\') c = '/';
        return result;
    }
}

#endif
