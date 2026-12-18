// Aplikacja okienkowa i uruchamianie bez okna.
#include "internal.h"
#include "wn/platform.h"
#include "wn/touch.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>

namespace wn::runtime
{
    namespace
    {
        // Zawija tekst do podanej liczby znaków (UTF-8)
        std::vector<std::string> wrap(const std::string& text, int columns)
        {
            std::vector<std::string> lines;
            std::string line;
            int length = 0;
            size_t pos = 0;
            while (pos < text.size())
            {
                const uint32_t c = utf8Next(text, pos);
                if (c == '\n' || length >= columns)
                {
                    // Łamanie na ostatniej spacji, jeśli się da
                    std::string rest;
                    if (c != '\n')
                    {
                        const size_t space = line.find_last_of(' ');
                        if (space != std::string::npos && space > line.size() / 2)
                        {
                            rest = line.substr(space + 1);
                            line.resize(space);
                        }
                    }
                    lines.push_back(line);
                    line = rest;
                    length = 0;
                    for (size_t p = 0; p < line.size(); length++) utf8Next(line, p);
                    if (c == '\n') continue;
                }
                utf8Append(line, c);
                length++;
            }
            if (!line.empty()) lines.push_back(line);
            return lines;
        }
    }

    namespace
    {
        // Ustawiają tryb okna tylko na czas konstrukcji Game (kolejność pól w GameApp::Impl)
        struct WindowModeBegin { WindowModeBegin() { ownsWindowMode() = true; } };
        struct WindowModeEnd { WindowModeEnd() { ownsWindowMode() = false; } };
    }

    // Wiadomości do strony-gospodarza (Predator łączy je z pokojem na serwerze): net-out {k: msg|state, ...}
    struct HostNet : NetHost
    {
        void send(const std::string& name, const Json& data, int) override
        {
            Json j = Json::object();
            j.set("k", "msg").set("name", name).set("data", data);
            hostSend("net-out", j.dump());
        }
        void setState(const Json& state) override
        {
            Json j = Json::object();
            j.set("k", "state").set("state", state);
            hostSend("net-out", j.dump());
        }
        void serverCall(const std::string&, const Json&) override {} // klient nie ma uprawnień do ekonomii
    };

    struct GameApp::Impl
    {
        WindowModeBegin windowModeBegin;
        std::string directory;
        Game game;
        WindowModeEnd windowModeEnd;
        bool ok = false;
        std::string error;
        std::vector<std::string> errors; // do nakładki
        size_t errorCount = 0;
        bool hidden = false;
        TouchControls touch;
        HostNet hostNet;
        Json hello; // ostatnie "hello" z serwera pokoju (po Ctrl+R gra łączy się od nowa)

        void applyHello()
        {
            if (!ok || !hello.isObject()) return;
            const Json& me = hello["me"];
            game.netAttach(&hostNet, false, me["id"].asInt(), me["name"].asString());
            for (const Json& p : hello["players"].items()) game.netPlayerJoin(p["id"].asInt(), p["name"].asString(), p["state"]);
            game.netPlayerJoin(me["id"].asInt(), me["name"].asString());
            if (hello["room"].isObject()) game.netRoom(hello["room"]);
        }

        // Wiadomości sieciowe od strony-gospodarza: net-in {k: hello|join|leave|state|msg|disconnected, ...}
        void pollNet()
        {
            if (!hostActive()) return;
            std::string type, payload;
            while (hostTakeMessage(type, payload))
            {
                if (type != "net-in") continue;
                Json j;
                std::string error;
                if (!Json::parse(payload, j, error) || !j.isObject() || !ok) continue;
                const std::string kind = j["k"].asString();
                if (kind == "hello" && j["resync"].asBool(false) && hello.isObject())
                {
                    // ponowne połączenie z tym samym pokojem: lista graczy bez zdarzeń dołączenia, gra trwa dalej
                    hello = j;
                    Json players = j["players"];
                    game.netResync(j["me"]["id"].asInt(), j["me"]["name"].asString(), players);
                    if (j["room"].isObject()) game.netRoom(j["room"]);
                }
                else if (kind == "hello")
                {
                    hello = j;
                    applyHello();
                }
                else if (kind == "correct") game.netCorrect(j);
                else if (kind == "room") game.netRoom(j["room"]);
                else if (kind == "disconnected")
                {
                    hello = Json();
                    game.netAttach(nullptr, false, 0, "");
                }
                else if (kind == "join") game.netPlayerJoin(j["id"].asInt(), j["name"].asString(), j["state"]);
                else if (kind == "leave") game.netPlayerLeave(j["id"].asInt());
                else if (kind == "state") game.netPlayerState(j["id"].asInt(), j["state"]);
                else if (kind == "msg") game.netMessage(j["name"].asString(), j["data"], 0);
            }
        }

        void reload()
        {
            errors.clear();
            errorCount = 0;
            hidden = false;
            ok = game.load(directory, error);
            touch.configure(ok ? game.config().touch : Json());
            applyHello();
            collect();
        }

        // Przenosi nowe wpisy logu na konsolę i do listy błędów
        void collect()
        {
            if (game.log().empty()) return;
            for (const LogLine& line : game.log())
            {
                std::FILE* out = line.isError ? stderr : stdout;
                std::fprintf(out, "%s\n", line.text.c_str());
                std::fflush(out);
                if (!line.isError) continue;
                errors.push_back(line.text);
                errorCount++;
                if (errors.size() > 6) errors.erase(errors.begin());
                hidden = false;
            }
            game.clearLog();
        }

        void drawOverlay(Canvas& canvas) const
        {
            const int width = canvas.width(), height = canvas.height();
            if (hidden)
            {
                const std::string note = "Błędy: " + std::to_string(errorCount) + "  (F8)";
                const float tw = float(Canvas::textWidth(note));
                canvas.fillRect({ width - tw - 12, 4, tw + 8, 20 }, { 150, 30, 40, 230 });
                canvas.text(width - tw - 8, 6, note, { 255, 255, 255, 255 });
                return;
            }
            const int columns = std::max(10, (width - 24) / Canvas::GlyphWidth);
            const int maxRows = std::max(2, (height * 2 / 3 - 56) / Canvas::GlyphHeight);
            std::vector<std::string> rows;
            // Pierwszy błąd jest zwykle przyczyną pozostałych
            for (const std::string& message : errors)
                for (const std::string& row : wrap(message, columns)) rows.push_back(row);
            if (int(rows.size()) > maxRows) rows.resize(size_t(maxRows));
            const float panel = float(int(rows.size()) * Canvas::GlyphHeight + 52);
            const float top = ok ? height - panel : 0;
            if (!ok) canvas.clear({ 30, 12, 18, 255 });
            canvas.fillRect({ 0, top, float(width), panel }, { 40, 10, 16, 238 });
            canvas.fillRect({ 0, top, float(width), 24 }, { 185, 40, 55, 255 });
            canvas.text(12, top + 4, ok ? "Błąd w grze" : "Nie można uruchomić gry", { 255, 255, 255, 255 });
            float y = top + 28;
            for (const std::string& row : rows)
            {
                canvas.text(12, y, row, { 255, 220, 220, 255 });
                y += Canvas::GlyphHeight;
            }
            canvas.text(12, y + 4, ok ? "Ctrl+R: uruchom ponownie   F8: ukryj" : "Ctrl+R: spróbuj ponownie",
                        { 255, 170, 170, 255 });
        }
    };

    GameApp::GameApp(const std::string& projectDir) : m_impl(std::make_unique<Impl>())
    {
        m_impl->directory = projectDir;
        m_impl->reload();
    }

    GameApp::~GameApp() = default;
    bool GameApp::ok() const { return m_impl->ok; }
    const std::string& GameApp::error() const { return m_impl->error; }

    WindowConfig GameApp::windowConfig() const
    {
        WindowConfig config;
        config.title = m_impl->game.config().name;
        config.width = m_impl->game.config().width;
        config.height = m_impl->game.config().height;
        config.resizable = true;
        config.fixedResolution = true;
        config.nativeResolution = true;
        config.fullscreen = m_impl->game.config().fullscreen;
        return config;
    }

    void GameApp::frame(const InputState& input, Image& screen, float dt)
    {
        Impl& app = *m_impl;
        app.pollNet();
        // Obraz może być gęstszy niż gra: rysujemy w skali, a wskaźniki wracają do jednostek gry
        const int gameW = std::max(1, app.game.config().width), gameH = std::max(1, app.game.config().height);
        const float sx = screen.width > 0 ? float(screen.width) / float(gameW) : 1;
        const float sy = screen.height > 0 ? float(screen.height) / float(gameH) : 1;
        InputState local = input;
        local.mouseX /= sx;
        local.mouseY /= sy;
        for (int i = 0; i < local.touchCount; i++)
        {
            local.touches[i].x /= sx;
            local.touches[i].y /= sy;
        }
        const bool reload = input.isDown(Key::Ctrl) && input.wasPressed(Key::R);
        if (reload) app.reload();
        else
        {
            if (input.wasPressed(Key::F8) && !app.errors.empty()) app.hidden = !app.hidden;
            if (app.ok) app.game.update(app.touch.process(local, gameW, gameH), dt);
        }
        if (screen.width <= 0 || screen.height <= 0) return;
        Canvas canvas(screen, sx, sy);
        if (app.ok)
        {
            app.game.render(canvas);
            if (app.touch.visible(local) && !app.game.wantsTextInput()) app.touch.draw(canvas, gameW, gameH);
        }
        else canvas.clear({ 30, 12, 18, 255 });
        app.collect();
        if (!app.errors.empty()) app.drawOverlay(canvas);
    }

    bool GameApp::wantsTextInput() const { return m_impl->ok && m_impl->game.wantsTextInput(); }

    bool GameApp::wantsQuit() const { return m_impl->game.wantsQuit(); }

    void GameApp::audio(float* out, int frames, int sampleRate)
    {
        // Mikser ma własną blokadę i istnieje przez cały czas życia Game
        m_impl->game.audio(out, frames, sampleRate);
    }

    HeadlessResult runHeadless(const std::string& projectDir, int frames, const std::vector<HeadlessInput>& inputs,
                               const std::string& scene, unsigned seed)
    {
        HeadlessResult result;
        for (const HeadlessInput& in : inputs)
            for (const std::string& name : in.keys)
                if (keyFromName(name) == Key::Unknown)
                {
                    result.error = "Nieznany klawisz w danych wejściowych: " + name;
                    return result;
                }

        // Test bez okna nie czyta ani nie nadpisuje zapisu gracza
        struct MemorySave
        {
            bool previous = memorySaveMode();
            MemorySave() { memorySaveMode() = true; }
            ~MemorySave() { memorySaveMode() = previous; }
        };
        std::unique_ptr<Game> game;
        {
            const MemorySave mode;
            game = std::make_unique<Game>();
        }
        game->setSeed(seed);
        if (!game->load(projectDir, result.error, scene))
        {
            result.log = game->log();
            return result;
        }
        result.screen = Image(game->config().width, game->config().height, { 0, 0, 0, 255 });
        Canvas canvas(result.screen);

        InputState input;
        std::vector<LogLine> log;
        auto drain = [&] {
            for (const LogLine& line : game->log())
                if (log.size() < 2000) log.push_back(line);
            game->clearLog();
        };
        // Górna granica czasu całego testu, żeby bardzo wolna gra nie zawiesiła wywołującego
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(60)
            + std::chrono::milliseconds(10) * std::max(frames, 0);
        bool timedOut = false;
        for (int frame = 0; frame < frames && !game->wantsQuit(); frame++)
        {
            if (std::chrono::steady_clock::now() > deadline) { timedOut = true; break; }
            InputState next;
            next.mouseX = input.mouseX;
            next.mouseY = input.mouseY;
            bool starts[int(Key::Count)] = {};
            bool clickStarts = false;
            for (const HeadlessInput& in : inputs)
            {
                if (frame < in.fromFrame || frame > in.toFrame) continue;
                for (const std::string& name : in.keys)
                {
                    const int k = int(keyFromName(name));
                    next.down[k] = true;
                    if (frame == in.fromFrame)
                    {
                        starts[k] = true;
                        // Wpisywanie w pola tekstowe: klawisze liter i cyfr dają też znaki
                        if (name.size() == 1) next.text += name;
                        else if (name == "space") next.text += ' ';
                    }
                }
                if (in.mouseX >= 0) next.mouseX = float(in.mouseX);
                if (in.mouseY >= 0) next.mouseY = float(in.mouseY);
                if (in.mouseDown)
                {
                    next.mouseDown[0] = true;
                    if (frame == in.fromFrame) clickStarts = true;
                }
            }
            for (int k = 0; k < int(Key::Count); k++)
            {
                next.pressed[k] = next.down[k] && (!input.down[k] || starts[k]);
                next.repeated[k] = next.pressed[k];
                next.released[k] = !next.down[k] && input.down[k];
            }
            next.mousePressed[0] = next.mouseDown[0] && (!input.mouseDown[0] || clickStarts);
            next.mouseReleased[0] = !next.mouseDown[0] && input.mouseDown[0];
            input = next;
            game->update(input, float(Step));
            game->render(canvas);
            result.framesRun++;
            drain();
        }
        if (result.framesRun == 0) game->render(canvas);
        drain();
        result.state = game->snapshot();
        result.log = std::move(log);
        result.ok = !game->hasErrors() && !timedOut;
        if (timedOut)
        {
            result.error = "Przerwano test: gra działa zbyt wolno (wykonano " + std::to_string(result.framesRun) + " z "
                + std::to_string(frames) + " klatek)";
            result.log.push_back({ result.error, true });
        }
        else if (!result.ok)
            for (const LogLine& line : result.log)
                if (line.isError) { result.error = line.text; break; }
        return result;
    }
}
