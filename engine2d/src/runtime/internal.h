#pragma once
// Wewnętrzne deklaracje modułu runtime.
#include "wn/runtime.h"
#include "wn/script.h"
#include "wn/util.h"
#include <chrono>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <vector>

namespace wn::runtime
{
    constexpr double Step = 1.0 / 60.0;
    constexpr size_t MaxEntities = 4000;
    constexpr std::chrono::seconds FrameBudget{ 5 };
    constexpr size_t MaxTextBytes = 64u << 10;   // napisy w polach obiektu (text, name)
    constexpr size_t MaxTags = 256;              // znaczników na obiekt dodawanych przez add_tag()
    constexpr size_t MaxProps = 1000;           // pól 'props' w spawn()
    constexpr size_t MaxDataBytes = 8u << 20;    // suma napisów w jednej konwersji do JSON
    constexpr size_t MaxSaveKeys = 10000;
    constexpr size_t MaxSaveBytes = 4u << 20;
    constexpr size_t MaxLogLineBytes = 16000;

    enum class BodyType { None, Static, Dynamic, Kinematic };
    enum class Shape { Rect, Circle };

    constexpr size_t MaxItems = 1000;           // pozycji w 'items' listy i dropdownu
    constexpr double MinTextSize = 0.25, MaxTextSize = 32;

    // ---- interfejs gry (gui.cpp) ----

    enum class UiType { Button, Label, Panel, Image, Slider, Checkbox, Progress, Input, Toggle, Dropdown, List };
    const std::vector<std::string>& uiTypeNames();   // kolejność jak w UiType
    const std::vector<std::string>& uiAnchorNames();
    const std::vector<std::string>& uiThemeNames();

    struct UiData
    {
        // opis z pliku sceny
        UiType type = UiType::Button;
        std::string anchor = "top-left", theme, background, hover, pressed, border, align, image, placeholder, parent;
        double borderWidth = 0, radius = -1; // radius < 0: z motywu
        bool enabled = true, checked = false;
        double value = 0, min = 0, max = 1, step = 0;
        std::vector<std::string> items;
        int selected = 0;

        // stan działającej gry
        uint64_t parentId = 0;
        bool parentWarned = false;
        double hoverT = 0, pressT = 0, focusT = 0, onT = 0, openT = 0, shown = 0;
        bool animated = false; // false: stany początkowe animacji jeszcze nieustawione
        size_t caret = size_t(-1); // bajt w tekście pola input
        int highlight = -1;        // podświetlona pozycja listy/dropdownu
        int scroll = 0;            // pierwsza widoczna pozycja

        void clampValue();
    };

    // Klip animacji arkusza sprite'ów: kolejność klatek, prędkość i zapętlenie
    struct AnimClip
    {
        std::vector<int> frames;
        double fps = 8;
        bool loop = true;
    };

    // Opis efektu cząsteczek (opcje burst/emitter, zasób particles/*.json, pole "emitter" obiektu)
    struct ParticleSpec
    {
        int count = 12;
        double speedMin = 40, speedMax = 120;
        double angle = 0, spread = 360;     // stopnie; spread 360 = we wszystkich kierunkach
        double lifeMin = 0.4, lifeMax = 0.9;
        double sizeStart = 4, sizeEnd = 0;
        Color colorStart{ 255, 255, 255, 255 }, colorEnd{ 255, 255, 255, 255 };
        double gravity = 0;
        bool fade = true;
        int shape = 0;                      // 0 koło, 1 kwadrat, 2 iskra (linia)
    };
    struct Particle
    {
        double x = 0, y = 0, vx = 0, vy = 0, life = 0, maxLife = 1, size0 = 4, size1 = 0, gravity = 0;
        Color c0, c1;
        bool fade = true;
        int shape = 0;
    };
    // Pełny opis emitera z JSON-a: efekt + tempo (rate, 0 = bez strumienia), czas trwania (duration, <0 = bez końca),
    // jednorazowy wybuch na starcie (burst) i przesunięcie względem obiektu (offsetX/offsetY)
    struct EmitterConfig
    {
        ParticleSpec spec;
        double rate = 0, duration = -1, offsetX = 0, offsetY = 0;
        bool burst = false;
    };
    // Czyta opis emitera z JSON-a (patrz docs/FORMAT.md). false + komunikat po polsku przy błędnej wartości.
    bool particleConfigFromJson(const Json& j, EmitterConfig& out, std::string& error);
    void spawnParticleBatch(std::vector<Particle>& out, size_t limit, double x, double y, const ParticleSpec& spec, int count,
                            const std::function<double()>& random);
    void stepParticleList(std::vector<Particle>& list, double dt);
    void drawParticleList(Canvas& canvas, const std::vector<Particle>& list, double ox, double oy);

    struct Entity
    {
        uint64_t id = 0;
        std::string name;
        std::vector<std::string> tags;
        double x = 0, y = 0, w = 32, h = 32, vx = 0, vy = 0, rotation = 0;
        bool visible = true, flipX = false;
        int layer = 0;

        bool hasSprite = false;
        Shape shape = Shape::Rect;
        std::string colorText = "#ffffff";
        Color color{ 255, 255, 255, 255 };
        std::string image;
        int frameWidth = 0, frameHeight = 0, frame = 0;
        std::map<std::string, AnimClip> clips;   // nazwane animacje (sprite.clips), uruchamiane self.play("nazwa")
        std::string animName;                    // grana teraz animacja (pusta: klatka ręczna)
        double animTime = 0;
        bool animDone = false;                   // animacja bez pętli doszła do końca

        std::string text;
        std::string textColorText = "#ffffff";
        Color textColor{ 255, 255, 255, 255 };
        double textSize = 1;       // 1 = 16 px
        bool textColorSet = false; // false: element interfejsu bierze kolor z motywu
        std::string font;          // pusta: domyślna czcionka gry

        std::shared_ptr<UiData> ui; // niepusty: element interfejsu (bez fizyki, współrzędne ekranu)
        Json emitter;               // obiekt: emiter cząsteczek przypięty do obiektu (patrz EmitterConfig)
        double emitAccumulator = 0, emitRemaining = -1;
        bool emitStarted = false;

        BodyType body = BodyType::None;
        bool gravity = true, solid = true;
        double bounce = 0;
        bool hard = false;             // twarde zderzenia z innymi ciałami 'hard': blokują się i można je popychać (skrzynie)
        bool oneWay = false;           // platforma jednokierunkowa: da się wskoczyć od dołu, staje się podłogą od góry
        bool ladder = false;           // drabina: ciała dynamiczne w niej nie spadają i mogą się wspinać (self.on_ladder)
        double spring = 0;             // sprężyna: lądujące ciało dostaje prędkość odbicia (piksele/s)
        bool hasSlope = false;         // pochylnia: powierzchnia biegnie od wysokości slopeL (lewa krawędź) do slopeR (prawa), 0..1 wysokości obiektu
        double slopeL = 0, slopeR = 1;
        bool onSlope = false;          // w poprzednim kroku stało na pochylni (żeby zejść z niej na ziemię bez wiszenia)
        double slopeGrade = 0;
        double stepHeight = 0;         // ciało wchodzi samo na stopnie niższe niż tyle pikseli (schody z kafelków)
        bool onLadder = false;
        bool onGround = false;
        uint64_t groundId = 0;         // obiekt, na którym stoi
        double moveX = 0, moveY = 0;   // przesunięcie ciała kinematycznego/statycznego w tym kroku
        double lastX = 0, lastY = 0;   // pozycja po poprzednim kroku fizyki

        std::string script;
        script::MapPtr props = std::make_shared<script::Map>();

        bool alive = true;     // false po destroy()
        bool removed = false;  // true po usunięciu ze sceny (obiekt jest nieaktualny)
        bool started = false;
        std::shared_ptr<script::Instance> instance;
        script::HostPtr host;  // jeden na obiekt, żeby porównania '==' działały

        bool hasTag(const std::string& tag) const;
    };
    using EntityPtr = std::shared_ptr<Entity>;

    // Mapa kafelków: siatka komórek z identyfikatorami (0 = pusto), obrazem lub kolorami i zbiorem pełnych kafelków.
    // Kafelki można zmieniać ze skryptu (tile_set, tile_dig) - tak powstaje niszczalny teren.
    struct Tilemap
    {
        std::string name;
        double x = 0, y = 0;            // lewy górny róg w świecie
        int cols = 0, rows = 0;
        double tileW = 16, tileH = 16;
        int layer = 0;
        bool visible = true;
        std::string image;              // arkusz kafelków (kolumny liczone z szerokości obrazu); pusty: kolory
        std::vector<int> data;          // cols * rows
        std::set<int> solid;            // identyfikatory kafelków pełnych (blokują ciała)
        std::set<int> oneWay;           // kafelki jednokierunkowe (platformy)
        std::map<int, std::pair<double, double>> slopes; // kafelki-pochylnie: wysokość powierzchni na lewej i prawej krawędzi (0..1 kafelka)
        std::map<int, Color> colors;    // kolor kafelka bez obrazu
        int at(int cx, int cy) const { return cx < 0 || cy < 0 || cx >= cols || cy >= rows ? 0 : data[size_t(cy) * size_t(cols) + size_t(cx)]; }
        bool isSolid(int cx, int cy) const { return solid.count(at(cx, cy)) != 0; }
        bool isOneWay(int cx, int cy) const { return oneWay.count(at(cx, cy)) != 0; }
    };

    struct SceneData
    {
        double darkness = 0;            // 0..1: ściemnienie sceny (światła ją rozjaśniają), patrz api: light()
        std::string darknessColor = "#05060f";
        std::vector<Tilemap> tilemaps;
        std::string backgroundText = "#1d2b3a";
        Color background{ 29, 43, 58, 255 };
        double gravityX = 0, gravityY = 900;
        double cameraX = 0, cameraY = 0;
        std::string script;
        std::string uiTheme; // pusta = "dark"
    };

    struct Problem { std::string message; bool isError = true; };

    // scene.cpp: wspólne dla ładowania sceny, spawn() i checkProject()
    void parseEntity(const Json& j, Entity& out, std::vector<Problem>& problems);
    // false tylko gdy dokument w ogóle nie jest sceną
    bool parseScene(const Json& j, const ProjectConfig& config, SceneData& scene, std::vector<EntityPtr>& entities,
                    std::vector<Problem>& problems);
    // propsBudget: ile bajtów napisów z 'props' może jeszcze trafić do wyniku (nullptr = bez wspólnego limitu)
    Json entityToJson(const Entity& e, size_t* propsBudget = nullptr);
    // Kształt pochylni z JSON-a: [lewa, prawa] (wysokości 0..1) albo nazwa: ramp-right (/), ramp-left (\), ramp-right-low,
    // ramp-right-high (łagodna na dwóch kafelkach), ramp-left-high, ramp-left-low. false przy złej wartości.
    bool slopeShapeFromJson(const Json& j, double& left, double& right);
    // tilemap.cpp: mapy kafelków sceny
    bool parseTilemap(const Json& j, Tilemap& out, std::vector<Problem>& problems);
    Json tilemapToJson(const Tilemap& map);

    // Konwersje wartości skryptu; toJson rzuca ScriptError dla funkcji, obiektów i zbyt głębokich struktur
    Json valueToJson(const script::Value& v, int depth = 0);
    script::Value jsonToValue(const Json& j);

    bool isFontPath(const std::string& id); // czcionka z pliku projektu (fonts.cpp)

    bool touchingEntities(const Entity& a, const Entity& b);
    void stepPhysics(std::vector<EntityPtr>& entities, const std::vector<Tilemap>& tilemaps, double gravityX, double gravityY, double dt);

    // audio.cpp
    class Mixer
    {
    public:
        bool playEffect(const std::string& name); // false gdy nieznany efekt
        bool playTone(double hz, double seconds, const std::string& wave); // false gdy nieznana fala
        void mix(float* out, int frames, int sampleRate);
        void clear();
        size_t activeVoices();
        void setVolume(double volume); // 0..1, dla wszystkich dźwięków
        double volume();
        // Dźwięk z pliku (mono 44100 Hz): głośność 0..1, pętla; muzyka jest jedna naraz (nowa zastępuje starą)
        void playSamples(std::shared_ptr<const std::vector<float>> samples, double volume, bool loop, bool music);
        void stopMusic();
        bool musicPlaying();
    private:
        float m_volume = 1;
        struct Voice
        {
            std::shared_ptr<const std::vector<float>> samples;
            double position = 0;
            float volume = 1;
            bool loop = false, music = false;
        };
        void start(std::shared_ptr<const std::vector<float>> samples);
        std::mutex m_mutex;
        std::vector<Voice> m_voices;
        std::map<std::string, std::shared_ptr<const std::vector<float>>> m_cache;
    };

    // Dekoder WAV (PCM 8/16/24/32 bity i float, dowolna liczba kanałów i częstotliwość) do mono 44100 Hz
    bool decodeWav(const Bytes& data, std::vector<float>& mono44100, std::string& error);
    // Przelicza próbki mono z 'rate' Hz na 44100 Hz (interpolacja liniowa)
    std::vector<float> resampleTo44100(const std::vector<float>& mono, int rate);

    // Tryb bez zapisu na dysk (runHeadless): ustawiany przed Game::load
    bool& memorySaveMode();
    // Gra ma własne okno (GameApp): set_fullscreen() działa naprawdę; ustawiany przed utworzeniem Game
    bool& ownsWindowMode();
}
