#pragma once
// Okno, wejście, dźwięk, pętla główna. Implementacja: src/platform (Win32 i Emscripten).
#include "wn/image.h"
#include <cstddef>
#include <functional>
#include <string>
#include <vector>

namespace wn
{
    enum class Key
    {
        Unknown,
        A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z,
        Num0, Num1, Num2, Num3, Num4, Num5, Num6, Num7, Num8, Num9,
        Left, Right, Up, Down,
        Space, Enter, Escape, Tab, Backspace, Delete, Insert,
        Home, End, PageUp, PageDown,
        Shift, Ctrl, Alt,
        Minus, Equals, Comma, Period, Slash, Backslash, Semicolon, Quote, LeftBracket, RightBracket, Backquote,
        F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12,
        Count
    };

    // Jeden palec na ekranie dotykowym; x,y w pikselach obrazu aplikacji (jak mysz)
    struct TouchPoint
    {
        int id = 0;
        float x = 0, y = 0;
        bool down = false;     // palec jest na ekranie (false w klatce puszczenia)
        bool pressed = false;  // dotknął w tej klatce
        bool released = false; // puszczony w tej klatce
    };

    struct InputState
    {
        bool down[int(Key::Count)] = {};
        bool pressed[int(Key::Count)] = {};  // wciśnięte w tej klatce (z autopowtarzaniem w repeated)
        bool released[int(Key::Count)] = {};
        bool repeated[int(Key::Count)] = {}; // pressed lub autopowtarzanie systemu
        float mouseX = 0, mouseY = 0;        // w pikselach obrazu aplikacji
        bool mouseDown[3] = {};              // 0 lewy, 1 prawy, 2 środkowy
        bool mousePressed[3] = {};
        bool mouseReleased[3] = {};
        float wheel = 0;                     // + w górę, 1.0 na ząbek
        bool aimActive = false;              // trzymany drugi joystick ekranowy (wn/touch.h)
        float aimX = 0, aimY = 0;            // jego wychylenie -1..1
        std::string text;                    // wpisane znaki UTF-8 (bez sterujących)
        // Wielodotyk (przeglądarka na telefonie/tablecie). Pierwszy palec dodatkowo działa jak lewy przycisk myszy,
        // dopóki nie dotknie drugi (wtedy mysz jest puszczana, żeby szczypanie nie przeciągało obiektów).
        static constexpr int MaxTouches = 8;
        TouchPoint touches[MaxTouches];
        int touchCount = 0;
        bool touchDevice = false;            // urządzenie z ekranem dotykowym (pokazuj sterowanie ekranowe)
        // Okno o zmiennym rozmiarze z nativeResolution: ile pikseli obrazu ma jedna jednostka interfejsu
        float uiScale = 1;

        bool isDown(Key k) const { return down[int(k)]; }
        bool wasPressed(Key k) const { return pressed[int(k)]; }
        bool wasReleased(Key k) const { return released[int(k)]; }
        bool wasRepeated(Key k) const { return repeated[int(k)]; }
        // Zeruje stany jednoklatkowe
        void endFrame()
        {
            for (int i = 0; i < int(Key::Count); i++) pressed[i] = released[i] = repeated[i] = false;
            for (int i = 0; i < 3; i++) mousePressed[i] = mouseReleased[i] = false;
            wheel = 0;
            text.clear();
        }
    };

    // Nazwy małymi literami: "a".."z","0".."9","left","right","up","down","space","enter","escape",
    // "tab","backspace","delete","insert","home","end","pageup","pagedown","shift","ctrl","alt",
    // "f1".."f12", znaki "-", "=", ",", ".", "/", "\\", ";", "'", "[", "]", "`"
    Key keyFromName(const std::string& name); // Unknown gdy brak
    const char* keyName(Key key);

    struct WindowConfig
    {
        std::string title = "Waternelo";
        int width = 960, height = 540; // rozmiar obrazu aplikacji i startowy rozmiar okna
        bool resizable = true;
        bool fixedResolution = true;   // true: obraz ma stały rozmiar i jest skalowany z czarnymi pasami
                                       // false: obraz zmienia rozmiar razem z oknem (edytor)
        // true: obraz ma tyle pikseli, ile naprawdę zajmuje na ekranie (najwyżej ok. 2560x1440), a aplikacja sama
        // przelicza 'width' x 'height' na te piksele (Canvas ze skalą). Mysz i dotyk są w pikselach obrazu.
        bool nativeResolution = false;
        bool fullscreen = false;       // start na pełnym ekranie (bez ramki); Alt+Enter i F11 przełączają
    };

    void setFullscreen(bool fullscreen); // przeglądarka: Fullscreen API (wymaga gestu), inaczej nic
    bool isFullscreen();

    class Application
    {
    public:
        virtual ~Application() = default;
        // Platforma ustawia rozmiar 'screen' przed wywołaniem; aplikacja rysuje po nim
        virtual void frame(const InputState& input, Image& screen, float dt) = 0;
        virtual bool wantsQuit() const { return false; }
        virtual void closeRequested() {} // użytkownik zamyka okno; domyślnie platforma kończy, gdy wantsClose()
        virtual bool canClose() { return true; }
        // true: aplikacja czeka na wpisywany tekst (pole z fokusem); przeglądarka na telefonie pokaże klawiaturę
        virtual bool wantsTextInput() const { return false; }
        // Wypełnia 'frames' próbek mono w [-1,1]
        virtual void audio(float* out, int frames, int sampleRate) { for (int i = 0; i < frames; i++) out[i] = 0; (void)sampleRate; }
    };

    // Blokuje do zamknięcia. W przeglądarce nie wraca, więc 'app' musi żyć dalej (alokuj na stercie).
    // dt w sekundach, ograniczone do 0.05; około 60 klatek/s.
    int runApplication(Application& app, const WindowConfig& config);

    void setWindowTitle(const std::string& title);
    std::string clipboardGet();
    void clipboardSet(const std::string& text);

    // Przeglądarka: localStorage (napis pod kluczem). Natywnie: nic nie robi i zwraca false.
    bool storageSave(const std::string& key, const std::string& value);
    bool storageLoad(const std::string& key, std::string& value);
    // Przeglądarka: pobiera plik na dysk użytkownika. Natywnie: false.
    bool downloadFile(const std::string& name, const std::string& content);

    // Wynik wyboru pliku. 'data' (surowe bajty) wypełnione tylko przy Ok; 'name' to sama nazwa, bez ścieżki.
    enum class PickStatus { Ok, Cancelled, TooLarge, Failed };
    struct PickedFile
    {
        PickStatus status = PickStatus::Cancelled;
        std::string name, data;
    };
    // Przeglądarka: prosi użytkownika o jeden plik. 'accept' jak w <input type="file"> (np. ".png"),
    // 'title' to nagłówek okienka, pliki większe niż 'maxBytes' nie są wczytywane. Zwraca true i później
    // woła 'done' dokładnie raz, w pętli głównej (przed frame()). Do tego czasu aplikacja jest wstrzymana.
    // false: wybór już trwa albo nie jest dostępny (natywnie zawsze) - 'done' nie zostanie wywołane.
    bool pickFile(const std::string& accept, const std::string& title, size_t maxBytes,
        std::function<void(const PickedFile&)> done);

    // Dekoduje plik dźwiękowy (OGG, MP3, WAV...) do próbek mono 44100 Hz. Przeglądarka: asynchronicznie przez WebAudio
    // ('done' wywoływane później z pętli głównej). Windows: MP3 przez Media Foundation, OGG przez stb_vorbis
    // ('done' od razu, przed powrotem), inne formaty false (silnik ma własny dekoder WAV).
    bool decodeAudioAsync(const std::string& bytes, std::function<void(bool ok, std::vector<float> mono44100)> done);

    // Strona-gospodarz (tylko przeglądarka): aplikacja osadzona w innej stronie (np. w ramce Predatora) rozmawia z nią
    // wiadomościami {type, payload(tekst)}. Włączane parametrem ?host=1 w adresie strony; natywnie zawsze false.
    bool hostActive();
    bool hostTakeMessage(std::string& type, std::string& payload); // z kolejki (strona -> silnik); false gdy pusta
    void hostSend(const std::string& type, const std::string& payload); // silnik -> strona (Module.onWnHost)

    std::string executableDirectory(); // przeglądarka: "/"
}
