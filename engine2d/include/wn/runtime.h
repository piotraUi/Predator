#pragma once
// Silnik gry: sceny, obiekty, fizyka, skrypty, dźwięk. Implementacja: src/runtime.
// Format plików projektu i API skryptów: docs/FORMAT.md, docs/SCRIPT.md.
#include "wn/canvas.h"
#include "wn/json.h"
#include "wn/platform.h"
#include "wn/util.h"
#include <memory>
#include <string>
#include <vector>

namespace wn::runtime
{
    struct ProjectConfig
    {
        std::string name = "Gra";
        int width = 640, height = 360;
        std::string mainScene = "scenes/main.scene.json";
        bool fullscreen = false;
        std::string icon; // PNG względem projektu; ikona pliku .exe
        std::string font; // domyślna czcionka gry; pusta = "pixel"
        Json touch;       // sterowanie ekranowe (patrz wn/touch.h); null = domyślne
        Json net, badges; // gra wieloosobowa: {"enabled":true,"maxPlayers":8} i odznaki (docs/engine2d-net.md)
        static ProjectConfig fromJson(const Json& j);
        Json toJson() const;
    };
    bool loadProjectConfig(const std::string& projectDir, ProjectConfig& out, std::string& error);

    struct Diagnostic
    {
        std::string file; // względem projektu
        int line = 0;
        std::string message;
        bool isError = true;
    };

    struct LogLine { std::string text; bool isError = false; };

    // Połączenie gry z siecią (patrz docs/engine2d-net.md). Implementują je: odtwarzacz w przeglądarce (wiadomości
    // do strony-gospodarza), serwer gry (WebAssembly w Node) i testy. Silnik nie zna transportu.
    class NetHost
    {
    public:
        virtual ~NetHost() = default;
        // klient: wiadomość do serwera; serwer: do gracza 'target' albo do wszystkich (target < 0)
        virtual void send(const std::string& name, const Json& data, int target) = 0;
        // klient: nowy publiczny stan własnego gracza (replikowany do innych)
        virtual void setState(const Json& state) = 0;
        // serwer: operacje platformy (give_coins, give_badge, player_data, global_data, score, kick, chat, correct), patrz net.cpp
        virtual void serverCall(const std::string& kind, const Json& args) = 0;
    };

    // Sprawdza, czy to poprawny plik WAV obsługiwany przez silnik (do importu w edytorze); w 'error' powód
    bool decodeWavFile(const Bytes& data, std::string& error);

    class Game
    {
    public:
        Game();
        ~Game();
        Game(const Game&) = delete;
        Game& operator=(const Game&) = delete;

        // Ładuje projekt i scenę startową (albo 'scene', gdy niepuste). Błędy skryptów trafiają do logu.
        bool load(const std::string& projectDir, std::string& error, const std::string& scene = "");
        const ProjectConfig& config() const;

        void update(const InputState& input, float dt);
        void render(Canvas& canvas);                          // canvas o rozmiarze config().width/height
        void audio(float* out, int frames, int sampleRate);
        bool wantsQuit() const;
        bool wantsTextInput() const;                          // pole tekstowe interfejsu ma fokus

        // ---- sieć (net.cpp) ----
        void netAttach(NetHost* host, bool server, int meId, const std::string& meName); // nullptr = tryb jednoosobowy
        void netPlayerJoin(int id, const std::string& name, const Json& state = Json());
        void netPlayerLeave(int id);
        void netPlayerState(int id, const Json& state);                 // replikowany stan innego gracza
        void netMessage(const std::string& name, const Json& data, int from); // from: id gracza albo 0 = serwer
        void netPersisted(int playerId, const Json& data);              // serwer: zapisane dane gracza (id 0 = dane całej gry)
        void netCorrect(const Json& correction);                        // klient: korekta ruchu z serwera {seq, x, y, dx, dy, reason, absolute}
        void netRoom(const Json& room);                                 // informacje o pokoju: {name, code, host, max, private}; host zmienia się w trakcie gry
        void netResync(int meId, const std::string& meName, const Json& players); // po ponownym połączeniu: lista graczy bez zdarzeń dołączenia
        bool netConnected() const;

        const std::vector<LogLine>& log() const;
        void clearLog();
        bool hasErrors() const;                               // wystąpił błąd skryptu od load()

        std::string currentScene() const;                     // ścieżka względna
        Json snapshot() const;                                // aktualny stan sceny w formacie pliku sceny
        void setSeed(unsigned seed);                          // powtarzalne random() w testach

    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };

    // Aplikacja okienkowa uruchamiająca Game (R+Ctrl restart, Esc nie zamyka sam z siebie)
    class GameApp : public Application
    {
    public:
        explicit GameApp(const std::string& projectDir);
        ~GameApp() override;
        bool ok() const;
        const std::string& error() const;
        WindowConfig windowConfig() const;
        void frame(const InputState& input, Image& screen, float dt) override;
        bool wantsQuit() const override;
        bool wantsTextInput() const override;
        void audio(float* out, int frames, int sampleRate) override;
    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };

    // Narzędzia projektu (używane przez CLI, edytor i MCP)
    std::vector<std::string> templateNames(); // m.in. "empty", "platformer", "topdown", "shooter"
    bool createProject(const std::string& dir, const std::string& templateName, std::string& error); // nie nadpisuje istniejącego projektu
    std::vector<Diagnostic> checkProject(const std::string& dir); // JSON, sceny, skrypty, brakujące pliki
    // Kopiuje gotowy odtwarzacz WWW (playerDir: waternelo-player.js/.wasm + player.html) do outDir
    // jako index.html i dodaje game.wnpack
    bool exportWeb(const std::string& projectDir, const std::string& outDir, const std::string& playerDir, std::string& error);

    // Eksport na Windows: jeden samodzielny plik .exe = kopia playerExe (waternelo-game.exe)
    // z ikoną projektu i dołączoną paczką gry. Obok powstaje <nazwa>-licencje.txt (czcionki).
    // Nadpisuje tylko plik będący wcześniejszym eksportem. Implementacja: src/runtime/export_win.cpp.
    bool exportWindows(const std::string& projectDir, const std::string& outExe, const std::string& playerExe, std::string& error);
    // Format dołączonych danych: [exe][paczka JSON z packDirectory][uint64 LE długość paczki]["WNPACK01"]
    bool readEmbeddedPack(const std::string& exePath, std::string& packJson, std::string& error);

    // Podgląd efektu cząsteczek poza grą (edytor): ten sam opis i ta sama symulacja co emiter obiektu albo plik particles/*.json.
    // Format opisu: docs/FORMAT.md ("emitter"). Cząsteczki rysowane są w układzie, w którym punkt emisji to (0,0).
    class ParticlePreview
    {
    public:
        ParticlePreview();
        ~ParticlePreview();
        ParticlePreview(const ParticlePreview&) = delete;
        ParticlePreview& operator=(const ParticlePreview&) = delete;
        bool configure(const Json& options, std::string& error); // false: błędny opis (poprzedni zostaje)
        void restart();                      // czyści cząsteczki i zaczyna od początku (jednorazowy wybuch, jeśli jest)
        void step(double seconds);
        void draw(Canvas& canvas, float originX, float originY, float scale = 1.0f) const;
        size_t count() const;
        double rate() const;
    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };
    // Sprawdza opis emitera (obiekt "emitter" albo plik particles/*.json); pusty tekst = poprawny
    std::string checkParticleOptions(const Json& options);

    struct HeadlessInput { int fromFrame = 0, toFrame = 0; std::vector<std::string> keys; int mouseX = -1, mouseY = -1; bool mouseDown = false; };
    struct HeadlessResult { bool ok = false; std::string error; Image screen; Json state; std::vector<LogLine> log; int framesRun = 0; };
    // Uruchamia grę bez okna przez 'frames' klatek po 1/60 s z podanym wejściem
    HeadlessResult runHeadless(const std::string& projectDir, int frames, const std::vector<HeadlessInput>& inputs, const std::string& scene = "", unsigned seed = 1);
}
