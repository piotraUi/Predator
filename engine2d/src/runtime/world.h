#pragma once
// Stan działającej gry: obiekty sceny, skrypty, wejście, rysowanie.
#include "internal.h"
#include "wn/font.h"
#include "wn/platform.h"
#include <chrono>
#include <array>
#include <deque>
#include <map>
#include <functional>
#include <random>

namespace wn::runtime
{
    struct Timer
    {
        double remaining = 0, interval = 0;
        bool repeat = false, done = false;
        script::Value function;
        std::weak_ptr<Entity> owner; // obiekt, którego skrypt ustawił timer
        bool owned = false;
    };

    struct UiEvent
    {
        std::weak_ptr<Entity> element;
        const char* name; // "click", "change", "submit", "hover"
        script::Value value;
    };

    // Element interfejsu z wyliczonym położeniem, w kolejności rysowania
    struct UiItem
    {
        EntityPtr e;
        Rect r;
        bool enabled = true;
    };

    class World
    {
    public:
        World();
        World(const World&) = delete;
        World& operator=(const World&) = delete;

        bool load(const std::string& directory, std::string& error, const std::string& startScene);
        void update(const InputState& input, float dt);
        void render(Canvas& canvas);
        Json snapshot() const;

        // Nowy silnik skryptów z zarejestrowanym API gry
        void resetEngine();

        void addLog(const std::string& text, bool isError);

        // Limit czasu rzeczywistego na jeden krok gry (lub rysowanie klatki, wczytanie sceny):
        // sam limit instrukcji nie chroni przed tysiącami obiektów z pętlą bez końca
        void startBudget() { m_deadline = std::chrono::steady_clock::now() + FrameBudget; }
        bool overBudget() const { return std::chrono::steady_clock::now() > m_deadline; }
        bool skipOverBudget();     // true (i błąd w logu), gdy czas minął
        void checkBudget() const;  // jak wyżej, dla funkcji wywoływanych ze skryptu: rzuca ScriptError
        void scriptError(const script::Error& error);

        script::Value hostValue(const EntityPtr& e);
        EntityPtr spawn(EntityPtr e);
        void destroy(Entity& e) { e.alive = false; }
        EntityPtr findById(uint64_t id) const;
        void requestScene(const std::string& pathOrName);
        void callFunction(const EntityPtr& owner, const script::Value& function);

        const Image* loadImage(const std::string& path);

        // Czcionki (fonts.cpp). nullptr = bitmapowa "pixel". Nieznana: pixel i jedno ostrzeżenie.
        const Font* font(const std::string& id);
        float textWidth(const std::string& text, double size, const std::string& fontId);
        float textHeight(const std::string& text, double size, const std::string& fontId);
        void drawText(Canvas& canvas, float x, float y, const std::string& text, Color color, double size,
                      const std::string& fontId);
        std::vector<std::string> fontIds();
        void warnOnce(const std::string& text);

        // Interfejs (gui.cpp, gui_draw.cpp)
        std::vector<UiItem> uiLayout();           // widoczne elementy, od spodu
        EntityPtr uiParent(Entity& e);
        void uiStep();                            // wejście i animacje; zdarzenia trafiają do uiEvents
        void uiDispatch();
        void uiFocus(const EntityPtr& e, bool keyboard);
        void drawUi(Canvas& canvas);
        std::string uiThemeOf(const Entity& e) const;
        bool inputConsumed(int key) const { return consumedKeys[key] || (typing && key != int(Key::Escape)); }

        uint64_t uiFocused = 0, uiHovered = 0, uiActive = 0, uiOpen = 0;
        bool uiRing = false;                      // fokus z klawiatury: pokazuj obwódkę
        bool overUi = false, typing = false;
        bool uiMouseLast = false;                 // ostatnio użyto myszy: nie pokazuj obwódki fokusu
        bool consumedMouse[3] = {};
        bool capturedMouse = false;               // lewy przycisk trzymany po kliknięciu w UI
        bool consumedKeys[int(Key::Count)] = {};
        float uiMouseX = -1, uiMouseY = -1;
        std::vector<UiEvent> uiEvents;
        bool gamePaused = false;
        uint64_t uiClock = 0;                     // kroki od wczytania sceny (mruganie kursora)
        bool ownsWindow = false, fullscreen = false;
        void invoke(const EntityPtr& e, const char* function, std::vector<script::Value> args);

        // Efekty, kamera, mapy kafelków, animacje i teksty (effects.cpp)
        using ParticleSpec = runtime::ParticleSpec;
        using Particle = runtime::Particle;
        struct EntityEmitter { EmitterConfig config; bool ok = false; std::string key; };
        std::map<uint64_t, EntityEmitter> entityEmitters; // emitery przypięte do obiektów (pole "emitter")
        uint64_t spawnEmitterFromAsset(const std::string& path, double x, double y, std::string& error);
        struct Emitter
        {
            uint64_t id = 0;
            double x = 0, y = 0, rate = 20, accumulator = 0, remaining = -1;
            ParticleSpec spec;
        };
        struct Light { double x, y, radius; Color color; double intensity; };
        std::vector<Particle> particles;
        std::vector<Emitter> emitters;
        uint64_t nextEmitter = 1;
        std::vector<Light> lights;
        double zoom = 1;                          // kamera: przybliżenie 0.25..4
        uint64_t followId = 0;
        double followSmooth = 0, followOffsetX = 0, followOffsetY = 0;
        bool hasBounds = false;
        double boundsX1 = 0, boundsY1 = 0, boundsX2 = 0, boundsY2 = 0;
        std::string language = "pl";
        std::map<std::string, Json> translations; // kod języka -> płaska mapa klucz -> tekst
        double viewWidth() const { return config.width / zoom; }
        double viewHeight() const { return config.height / zoom; }
        void stepEffects(double dt);              // cząsteczki, animacje klipów, kamera
        void spawnParticles(double x, double y, const ParticleSpec& spec, int count);
        void drawTilemaps(Canvas& canvas, double ox, double oy, int maxLayer, int& next);
        void drawParticles(Canvas& canvas, double ox, double oy);
        void applyLights(Canvas& canvas, double ox, double oy);
        Tilemap* findTilemap(const std::string& name);
        std::string translate(const std::string& key);
        void loadLanguage(const std::string& code);

        // Dźwięki z plików projektu (sound.cpp)
        struct SoundAsset
        {
            enum class State { Loading, Ready, Failed } state = State::Loading;
            std::shared_ptr<const std::vector<float>> pcm;
            struct Pending { double volume; bool loop, music; };
            std::vector<Pending> pending; // odtworzenia zlecone w trakcie dekodowania
        };
        std::map<std::string, SoundAsset> sounds;
        std::shared_ptr<bool> alive = std::make_shared<bool>(true);
        void playSound(const std::string& path, double volume, bool loop, bool music);
        void preloadSounds();

        // Sieć (net.cpp)
        struct NetSnap { double t = 0; Json state; };
        struct NetPlayer
        {
            int id = 0;
            std::string name;
            Json state = Json::object();
            std::deque<NetSnap> history; // klient: ostatnie stany do interpolacji
            Json data = Json::object();  // serwer: zapisane dane gracza (player_get / player_set)
            // serwer: kontrola ruchu (net.movement): ostatnia zaakceptowana pozycja, zapas przemieszczenia w pikselach, naruszenia
            bool hasPos = false;
            double px = 0, py = 0, budget = 0;
            int violations = 0, lastSeq = 0;
        };
        // Kontrola ruchu graczy na serwerze: prędkość (worek pikseli uzupełniany w czasie), teleporty, granice świata.
        // Ustawiana w project.json ("net": {"movement": {...}}) albo ze skryptu serwera (net_set_movement).
        struct NetMovement
        {
            double maxSpeed = 0;      // piksele na sekundę; 0 = kontrola prędkości wyłączona
            double teleport = 0;      // skok większy niż to jest odrzucany od razu; 0 = max(300, 1,5 * maxSpeed)
            double burst = 0.6;       // zapas na opóźnienia sieci: tyle sekund ruchu z pełną prędkością
            double tolerance = 12;    // dodatkowy zapas w pikselach
            bool bounds = false;
            double x1 = 0, y1 = 0, x2 = 0, y2 = 0;
            std::string xField = "x", yField = "y", entity; // entity: obiekt gracza u klienta, który cofa się przy korekcie
            bool enabled() const { return maxSpeed > 0 || bounds; }
        };
        NetMovement netMove;
        int netSeq = 0, netCorrectionFloor = 0;
        std::deque<std::array<double, 3>> netSentStates; // klient: wysłane stany {seq, x, y} do uzgodnienia z korektami serwera
        Json netRoom = Json::object();             // informacje o pokoju z serwera: name, code, host, max, private
        int netHost = 0;
        void netLoadMovement(const Json& j);
        void netValidate(NetPlayer& p, Json& state);
        void netServerCorrect(NetPlayer& p, double x, double y, const std::string& reason, double fromX, double fromY, int seq, bool absolute);
        void netApplyCorrection(const Json& c);
        struct NetEvent { int kind = 0; std::string name; Json data; int from = 0; }; // 0 wiadomość, 1 dołączył, 2 wyszedł, 3 naruszenie ruchu (serwer), 4 korekta ruchu (klient)
        NetHost* net = nullptr;
        bool netServer = false;
        int netMe = 0;
        std::string netMeName;
        std::map<int, NetPlayer> netPlayers;
        std::vector<NetEvent> netQueue;
        Json netGlobal = Json::object();
        Json netMyState = Json::object();
        bool netStateDirty = false;
        double netStateSent = -1, netClock = 0;
        int netSent = 0; double netSentWindow = 0; // limit wysyłania: wiadomości na sekundę
        void netStep(double dt);                 // wołane w każdym kroku gry
        void netRequireServer(const char* what) const;

        // Zapis trwały
        void saveValue(const std::string& key, const script::Value& value);
        script::Value loadValue(const std::string& key, const script::Value& fallback);

        double randomUnit() { return double(rng()) / 4294967296.0; }
        double cameraLeft() const;
        double cameraTop() const;

        ProjectConfig config;
        std::string projectDir;
        std::unique_ptr<script::Engine> engine;
        Mixer mixer;

        SceneData scene;
        std::string scenePath;
        std::vector<EntityPtr> entities;
        std::shared_ptr<script::Instance> sceneInstance;
        std::vector<Timer> timers;
        double sceneTime = 0;
        double cameraX = 0, cameraY = 0;
        double shakeStrength = 0, shakeDuration = 0, shakeLeft = 0, shakeX = 0, shakeY = 0;

        InputState input;
        bool quit = false;
        bool loaded = false;
        std::string pendingScene;

        std::vector<LogLine> log;
        bool hasError = false;

        std::mt19937 rng;
        bool seeded = false;
        unsigned seed = 1;

        Canvas* canvas = nullptr; // ustawiony tylko podczas draw()
        std::vector<std::function<void(Canvas&)>> hud;

        std::weak_ptr<Entity> current; // obiekt, którego kod właśnie działa
        bool hasCurrent = false;
        int depth = 0;                 // zagnieżdżenie spawn()/call()

    private:
        void step();
        bool loadScene(const std::string& path, std::string& error);
        void attachScript(const EntityPtr& e);
        void checkCallbackNames(const script::Instance& instance, const std::string& path);
        void startEntity(const EntityPtr& e);
        std::shared_ptr<const script::Program> program(const std::string& path);
        std::shared_ptr<script::Instance> instantiate(const std::string& path, const script::Map& globals);
        void invokeScene(const char* function, std::vector<script::Value> args);
        void runClicks();
        void runTimers();
        void runCollisions();
        void removeDestroyed();
        bool interrupted() const { return !pendingScene.empty() || quit; }
        void loadSaveFile();

        std::map<std::string, std::shared_ptr<const script::Program>> m_programs;
        std::map<std::string, std::unique_ptr<Image>> m_images;
        std::map<std::string, FontPtr> m_fonts;
        std::set<std::string> m_loggedErrors;
        std::set<std::string> m_warnings;
        InputState m_pendingInput;
        double m_accumulator = 0;
        uint64_t m_nextId = 1;
        std::mt19937 m_shakeRng{ 7 };
        Json m_save = Json::object();
        bool m_saveLoaded = false;
        bool m_memorySave = false;
        size_t m_saveSize = 0; // przybliżony rozmiar zapisu w bajtach
        std::chrono::steady_clock::time_point m_deadline = std::chrono::steady_clock::time_point::max();
    };

    // api.cpp, net.cpp
    void registerApi(World& world, script::Engine& engine);
    void registerNetApi(World& world, script::Engine& engine);
    void registerEffectsApi(World& world, script::Engine& engine);
}
