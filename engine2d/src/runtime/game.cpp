// Pętla gry: sceny, obiekty, skrypty, zdarzenia, zapis.
#include "world.h"
#include "wn/platform.h"
#include <algorithm>
#include <cmath>
#include <ctime>

namespace wn::runtime
{
    using script::Value;

    bool& memorySaveMode()
    {
        static thread_local bool mode = false;
        return mode;
    }

    bool& ownsWindowMode()
    {
        static thread_local bool mode = false;
        return mode;
    }

    namespace
    {
        constexpr size_t MaxLogLines = 1000;
        constexpr int MaxDepth = 24;
#ifndef __EMSCRIPTEN__
        constexpr const char* SaveFile = ".save.json";
#endif

        // Ustawia obiekt "bieżący" na czas wywołania skryptu
        struct CurrentScope
        {
            World& world;
            std::weak_ptr<Entity> previous;
            bool had;
            CurrentScope(World& w, const std::weak_ptr<Entity>& e, bool has) : world(w), previous(w.current), had(w.hasCurrent)
            {
                world.current = e;
                world.hasCurrent = has;
            }
            ~CurrentScope()
            {
                world.current = previous;
                world.hasCurrent = had;
            }
        };
    }

    World::World()
    {
        m_memorySave = memorySaveMode();
        ownsWindow = ownsWindowMode();
        rng.seed(unsigned(std::time(nullptr)) ^ std::random_device{}());
    }

    void World::resetEngine()
    {
        engine = std::make_unique<script::Engine>();
        engine->setPrint([this](const std::string& text) { addLog(text, false); });
        registerApi(*this, *engine);
        registerNetApi(*this, *engine);
        registerEffectsApi(*this, *engine);
    }

    void World::addLog(const std::string& text, bool isError)
    {
        if (isError)
        {
            hasError = true;
            // Ten sam błąd powtarzający się co klatkę trafia do logu tylko raz
            if (m_loggedErrors.size() > 500 || !m_loggedErrors.insert(text).second) return;
        }
        if (log.size() >= MaxLogLines) log.erase(log.begin(), log.begin() + MaxLogLines / 4);
        if (text.size() <= MaxLogLineBytes) log.push_back({ text, isError });
        else
        {
            size_t end = MaxLogLineBytes; // bez ucinania znaku UTF-8 w połowie
            while (end > 0 && (static_cast<unsigned char>(text[end]) & 0xC0) == 0x80) end--;
            log.push_back({ text.substr(0, end) + "... (skrócono)", isError });
        }
    }

    void World::warnOnce(const std::string& text)
    {
        if (m_warnings.size() < 500 && m_warnings.insert(text).second) addLog(text, false);
    }

    void World::scriptError(const script::Error& error)
    {
        addLog(error.toString(), true);
    }

    namespace
    {
        std::string budgetMessage()
        {
            return "klatka gry trwa zbyt długo (ponad " + std::to_string(FrameBudget.count())
                + " s) - przerwano skrypty; sprawdź pętle i liczbę obiektów";
        }
    }

    bool World::skipOverBudget()
    {
        if (!overBudget()) return false;
        addLog(budgetMessage(), true);
        return true;
    }

    void World::checkBudget() const
    {
        if (overBudget()) throw script::ScriptError(budgetMessage());
    }

    bool World::load(const std::string& directory, std::string& error, const std::string& startScene)
    {
        // Pełny reset stanu
        loaded = false;
        for (auto& e : entities) e->removed = true;
        entities.clear();
        timers.clear();
        sceneInstance.reset();
        m_programs.clear();
        m_images.clear();
        m_fonts.clear();
        mixer.setVolume(1);
        m_loggedErrors.clear();
        m_warnings.clear();
        log.clear();
        hud.clear();
        hasError = false;
        quit = false;
        pendingScene.clear();
        scenePath.clear();
        input = InputState();
        m_pendingInput = InputState();
        m_accumulator = 0;
        m_nextId = 1;
        m_save = Json::object();
        m_saveLoaded = false;
        m_saveSize = 0;
        mixer.clear();
        if (seeded) rng.seed(seed);

        projectDir = directory;
        if (!loadProjectConfig(directory, config, error))
        {
            addLog(error, true);
            return false;
        }
        resetEngine();
        netLoadMovement(config.net["movement"]);
        fullscreen = config.fullscreen;
        sounds.clear();
        preloadSounds();

        std::string first = startScene.empty() ? config.mainScene : startScene;
        if (!startScene.empty() && !fileExists(joinPath(projectDir, first)))
        {
            const std::string byName = "scenes/" + startScene + ".scene.json";
            if (isSafeRelativePath(byName) && fileExists(joinPath(projectDir, byName))) first = byName;
        }
        if (!loadScene(first, error))
        {
            addLog(error, true);
            return false;
        }
        loaded = true;
        return true;
    }

    bool World::loadScene(const std::string& path, std::string& error)
    {
        startBudget();
        if (!isSafeRelativePath(path))
        {
            error = "Niedozwolona ścieżka sceny: " + path;
            return false;
        }
        std::string text;
        if (!readText(joinPath(projectDir, path), text))
        {
            error = "Nie można odczytać sceny: " + path;
            return false;
        }
        Json json;
        std::string parseError;
        if (!Json::parse(text, json, parseError))
        {
            error = path + ":" + parseError;
            return false;
        }
        SceneData data;
        std::vector<EntityPtr> loadedEntities;
        std::vector<Problem> problems;
        const bool valid = parseScene(json, config, data, loadedEntities, problems);
        if (!valid)
        {
            error = path + ": " + (problems.empty() ? std::string("niepoprawna scena") : problems.back().message);
            return false;
        }

        for (auto& e : entities) e->removed = true;
        entities.clear();
        timers.clear();
        sceneInstance.reset();
        // Ponowne wczytanie skryptów pozwala widzieć zmiany po restarcie sceny
        m_programs.clear();
        uiFocused = uiHovered = uiActive = uiOpen = 0;
        uiRing = overUi = typing = capturedMouse = uiMouseLast = false;
        for (bool& b : consumedMouse) b = false;
        for (bool& b : consumedKeys) b = false;
        uiMouseX = uiMouseY = -1;
        uiEvents.clear();
        gamePaused = false;
        uiClock = 0;

        for (const Problem& p : problems)
            addLog(path + ": " + (p.isError ? "" : "ostrzeżenie: ") + p.message, p.isError);

        scene = data;
        scenePath = path;
        sceneTime = 0;
        cameraX = scene.cameraX;
        cameraY = scene.cameraY;
        shakeStrength = shakeDuration = shakeLeft = shakeX = shakeY = 0;
        particles.clear();
        emitters.clear();
        lights.clear();
        followId = 0;
        hasBounds = false;
        zoom = 1;
        entities = std::move(loadedEntities);
        for (auto& e : entities) e->id = m_nextId++;

        const std::vector<EntityPtr> initial = entities;
        {
            CurrentScope scope(*this, {}, false);
            if (!scene.script.empty()) sceneInstance = instantiate(scene.script, {});
            if (sceneInstance) checkCallbackNames(*sceneInstance, scene.script);
        }
        for (const auto& e : initial) attachScript(e);
        invokeScene("start", {});
        for (const auto& e : initial) startEntity(e);
        removeDestroyed();
        return true;
    }

    std::shared_ptr<const script::Program> World::program(const std::string& path)
    {
        const auto found = m_programs.find(path);
        if (found != m_programs.end()) return found->second;
        std::shared_ptr<const script::Program> result;
        std::string source;
        if (!isSafeRelativePath(path)) addLog("Niedozwolona ścieżka skryptu: " + path, true);
        else if (!readText(joinPath(projectDir, path), source)) addLog("Brak pliku skryptu: " + path, true);
        else
        {
            script::Error error;
            result = engine->compile(source, path, error);
            if (!result) scriptError(error);
        }
        m_programs[path] = result;
        return result;
    }

    std::shared_ptr<script::Instance> World::instantiate(const std::string& path, const script::Map& globals)
    {
        const auto compiled = program(path);
        if (!compiled || skipOverBudget()) return nullptr;
        script::Error error;
        auto instance = engine->instantiate(compiled, globals, error);
        if (!instance) scriptError(error);
        return instance;
    }

    // Ostrzega o literówkach w nazwach funkcji zwrotnych, które inaczej po cichu nie działają
    void World::checkCallbackNames(const script::Instance& instance, const std::string& path)
    {
        static const std::pair<const char*, const char*> mistakes[] = {
            { "Start", "start" }, { "Update", "update" }, { "Draw", "draw" }, { "on_update", "update" },
            { "on_start", "start" }, { "on_draw", "draw" }, { "onCollision", "on_collision" },
            { "OnCollision", "on_collision" }, { "on_collide", "on_collision" }, { "onClick", "on_click" },
            { "OnClick", "on_click" }, { "onChange", "on_change" }, { "OnChange", "on_change" },
            { "onSubmit", "on_submit" }, { "onHover", "on_hover" }, { "onUi", "on_ui" }, { "onUI", "on_ui" },
            { "on_UI", "on_ui" }
        };
        for (const auto& m : mistakes)
        {
            if (!engine->has(instance, m.first) || engine->has(instance, m.second)) continue;
            const std::string text = path + ": ostrzeżenie: silnik nie wywoła funkcji '" + m.first
                + "' - właściwa nazwa to '" + m.second + "'";
            if (m_warnings.insert(text).second) addLog(text, false);
        }
    }

    void World::attachScript(const EntityPtr& e)
    {
        if (e->script.empty() || !e->alive || e->removed) return;
        CurrentScope scope(*this, e, true);
        e->instance = instantiate(e->script, { { "self", hostValue(e) } });
        if (e->instance) checkCallbackNames(*e->instance, e->script);
    }

    void World::startEntity(const EntityPtr& e)
    {
        if (e->started || !e->alive || e->removed) return;
        e->started = true;
        invoke(e, "start", {});
    }

    void World::invoke(const EntityPtr& e, const char* function, std::vector<Value> args)
    {
        if (!e->instance || !e->alive || e->removed) return;
        if (!engine->has(*e->instance, function) || skipOverBudget()) return;
        const auto instance = e->instance;
        // Funkcja zwrotna może pominąć parametry, np. "func update()" bez dt
        const size_t accepted = engine->parameterCount(*instance, function);
        if (args.size() > accepted) args.resize(accepted);
        CurrentScope scope(*this, e, true);
        Value result;
        script::Error error;
        if (!engine->call(*instance, function, std::move(args), result, error)) scriptError(error);
    }

    void World::invokeScene(const char* function, std::vector<Value> args)
    {
        if (!sceneInstance || !engine->has(*sceneInstance, function) || skipOverBudget()) return;
        const auto instance = sceneInstance;
        const size_t accepted = engine->parameterCount(*instance, function);
        if (args.size() > accepted) args.resize(accepted);
        CurrentScope scope(*this, {}, false);
        Value result;
        script::Error error;
        if (!engine->call(*instance, function, std::move(args), result, error)) scriptError(error);
    }

    void World::callFunction(const EntityPtr& owner, const Value& function)
    {
        if (skipOverBudget()) return;
        CurrentScope scope(*this, owner, owner != nullptr);
        Value result;
        script::Error error;
        if (!engine->callValue(function, {}, result, error)) scriptError(error);
    }

    EntityPtr World::spawn(EntityPtr e)
    {
        if (entities.size() >= MaxEntities)
            throw script::ScriptError("spawn: zbyt wiele obiektów w scenie (limit " + std::to_string(MaxEntities) + ")");
        e->id = m_nextId++;
        entities.push_back(e);
        // Skrypt startuje od razu, chyba że spawn() zagnieżdża się bardzo głęboko
        if (depth < MaxDepth)
        {
            ++depth;
            attachScript(e);
            startEntity(e);
            --depth;
        }
        return e;
    }

    EntityPtr World::findById(uint64_t id) const
    {
        for (const auto& e : entities)
            if (e->id == id) return e;
        return nullptr;
    }

    void World::requestScene(const std::string& pathOrName)
    {
        std::string path = pathOrName;
        const std::string byName = "scenes/" + pathOrName + ".scene.json";
        if (!isSafeRelativePath(path))
            throw script::ScriptError("load_scene: niedozwolona ścieżka '" + pathOrName + "'");
        if (!fileExists(joinPath(projectDir, path)) || isDirectory(joinPath(projectDir, path)))
        {
            if (!fileExists(joinPath(projectDir, byName)))
                throw script::ScriptError("load_scene: nie ma sceny '" + pathOrName + "'");
            path = byName;
        }
        pendingScene = path;
    }

    void World::update(const InputState& in, float dt)
    {
        if (!loaded || quit) return;
        // Zdarzenia jednoklatkowe czekają na najbliższy krok fizyki
        for (int i = 0; i < int(Key::Count); i++)
        {
            m_pendingInput.down[i] = in.down[i];
            m_pendingInput.pressed[i] |= in.pressed[i];
            m_pendingInput.released[i] |= in.released[i];
            m_pendingInput.repeated[i] |= in.repeated[i];
        }
        for (int i = 0; i < 3; i++)
        {
            m_pendingInput.mouseDown[i] = in.mouseDown[i];
            m_pendingInput.mousePressed[i] |= in.mousePressed[i];
            m_pendingInput.mouseReleased[i] |= in.mouseReleased[i];
        }
        m_pendingInput.mouseX = in.mouseX;
        m_pendingInput.mouseY = in.mouseY;
        m_pendingInput.wheel += in.wheel;
        m_pendingInput.aimActive = in.aimActive;
        m_pendingInput.aimX = in.aimX;
        m_pendingInput.aimY = in.aimY;
        if (m_pendingInput.text.size() < 4096) m_pendingInput.text += in.text;

        double elapsed = std::isfinite(dt) ? std::clamp(double(dt), 0.0, 0.25) : 0.0;
        if (std::abs(elapsed - Step) < 0.0015) elapsed = Step;
        m_accumulator += elapsed;
        while (m_accumulator >= Step - 1e-9 && !quit)
        {
            input = m_pendingInput;
            m_pendingInput.endFrame();
            const auto started = std::chrono::steady_clock::now();
            step();
            m_accumulator -= Step;
            // Po bardzo wolnym kroku nie nadrabiamy zaległości, żeby okno nie zamarło
            if (std::chrono::steady_clock::now() - started > std::chrono::milliseconds(100)) m_accumulator = 0;
        }
        m_accumulator = std::max(m_accumulator, 0.0);
    }

    void World::step()
    {
        startBudget();
        if (pendingScene.empty())
        {
            netStep(Step);
            uiClock++;
            uiStep();
            uiDispatch();
            if (!interrupted() && !gamePaused) runClicks();
            if (!interrupted()) runTimers();
            if (!interrupted()) invokeScene("update", { Value(Step) });
            const std::vector<EntityPtr> list = entities;
            for (const auto& e : list)
            {
                if (interrupted()) break;
                if (!e->started) { attachScript(e); startEntity(e); }
                if (!gamePaused || e->ui) invoke(e, "update", { Value(Step) });
            }
            const bool frozen = gamePaused;
            if (!frozen)
            {
                stepPhysics(entities, scene.tilemaps, scene.gravityX, scene.gravityY, Step);
                if (!interrupted()) runCollisions();
                sceneTime += Step;
                stepEffects(Step);
            }
            removeDestroyed();

            if (frozen) {}
            else if (shakeLeft > 0)
            {
                shakeLeft = std::max(0.0, shakeLeft - Step);
                const double amount = shakeDuration > 0 ? shakeStrength * shakeLeft / shakeDuration : 0;
                auto unit = [this] { return double(m_shakeRng()) / 2147483648.0 - 1.0; };
                shakeX = unit() * amount;
                shakeY = unit() * amount;
            }
            else shakeX = shakeY = 0;
        }
        if (!pendingScene.empty() && !quit)
        {
            const std::string path = pendingScene;
            pendingScene.clear();
            std::string error;
            if (!loadScene(path, error)) addLog(error, true);
        }
    }

    void World::runClicks()
    {
        if (!input.mousePressed[0] || consumedMouse[0]) return;
        const double mx = input.mouseX / zoom + cameraLeft(), my = input.mouseY / zoom + cameraTop();
        EntityPtr best;
        for (const auto& e : entities)
        {
            if (e->ui || !e->alive || !e->visible || !e->instance) continue;
            if (std::abs(mx - e->x) > e->w / 2 || std::abs(my - e->y) > e->h / 2) continue;
            if (!engine->has(*e->instance, "on_click")) continue;
            if (!best || e->layer >= best->layer) best = e;
        }
        if (best) invoke(best, "on_click", {});
    }

    void World::runTimers()
    {
        // Timery dodane w trakcie tego przebiegu ruszą od następnego kroku
        const size_t count = timers.size();
        for (size_t i = 0; i < count && i < timers.size() && !interrupted(); i++)
        {
            if (timers[i].done) continue;
            const EntityPtr owner = timers[i].owner.lock();
            if (timers[i].repeat && timers[i].owned && (!owner || !owner->alive || owner->removed))
            {
                timers[i].done = true;
                continue;
            }
            // W pauzie stoją timery obiektów świata; sceny i interfejsu działają
            if (gamePaused && timers[i].owned && owner && !owner->ui) continue;
            timers[i].remaining -= Step;
            if (timers[i].remaining > 1e-9) continue;
            if (timers[i].repeat) timers[i].remaining += timers[i].interval;
            else timers[i].done = true;
            const Value function = timers[i].function; // wywołanie może dodać timery i przenieść wektor
            callFunction(owner && !owner->removed ? owner : nullptr, function);
        }
        timers.erase(std::remove_if(timers.begin(), timers.end(), [](const Timer& t) { return t.done; }), timers.end());
    }

    void World::runCollisions()
    {
        const std::vector<EntityPtr> list = entities;
        std::vector<Entity*> touched;
        for (const auto& e : list)
        {
            if (interrupted()) return;
            if (e->ui || !e->alive || !e->instance || !engine->has(*e->instance, "on_collision")) continue;
            std::vector<EntityPtr> others;
            for (const auto& o : list)
                if (o != e && !o->ui && o->alive && touchingEntities(*e, *o)) others.push_back(o);
            for (const auto& o : others)
            {
                if (interrupted() || !e->alive) break;
                if (o->alive) invoke(e, "on_collision", { hostValue(o) });
            }
        }
    }

    void World::removeDestroyed()
    {
        // Elementy interfejsu znikają razem z panelem nadrzędnym
        for (bool changed = true; changed;)
        {
            changed = false;
            for (const auto& e : entities)
            {
                if (!e->alive || !e->ui || e->ui->parent.empty()) continue;
                if (!e->ui->parentId) uiParent(*e);
                if (!e->ui->parentId) continue;
                const EntityPtr p = findById(e->ui->parentId);
                if (!p || !p->alive) { e->alive = false; changed = true; }
            }
        }
        auto dead = [](const EntityPtr& e) {
            if (e->alive) return false;
            e->removed = true;
            // Domknięcia (np. w after) trzymają własne zmienne, więc instancję można zwolnić
            e->instance.reset();
            return true;
        };
        entities.erase(std::remove_if(entities.begin(), entities.end(), dead), entities.end());
    }

    Json World::snapshot() const
    {
        Json j = Json::object();
        j.set("background", scene.backgroundText);
        Json gravity = Json::array();
        gravity.push(scene.gravityX);
        gravity.push(scene.gravityY);
        j.set("gravity", gravity);
        Json camera = Json::array();
        camera.push(cameraX);
        camera.push(cameraY);
        j.set("camera", camera);
        if (!scene.script.empty()) j.set("script", scene.script);
        if (!scene.uiTheme.empty()) j.set("uiTheme", scene.uiTheme);
        Json list = Json::array();
        size_t propsBudget = 2 * MaxDataBytes;
        for (const auto& e : entities)
            if (e->alive) list.push(entityToJson(*e, &propsBudget));
        j.set("entities", list);
        if (scene.darkness > 0) j.set("darkness", scene.darkness).set("darknessColor", scene.darknessColor);
        if (!scene.tilemaps.empty())
        {
            Json maps = Json::array();
            for (const Tilemap& m : scene.tilemaps) maps.push(tilemapToJson(m));
            j.set("tilemaps", maps);
        }
        return j;
    }

    const Image* World::loadImage(const std::string& path)
    {
        const auto found = m_images.find(path);
        if (found != m_images.end()) return found->second.get();
        std::unique_ptr<Image> image;
        Bytes data;
        std::string error;
        if (!isSafeRelativePath(path)) addLog("Niedozwolona ścieżka obrazu: " + path, true);
        else if (!readFile(joinPath(projectDir, path), data)) addLog("Brak pliku obrazu: " + path, true);
        else
        {
            image = std::make_unique<Image>();
            if (!decodePng(data, *image, error) || image->empty())
            {
                addLog("Nie można wczytać obrazu " + path + ": " + error, true);
                image.reset();
            }
        }
        const Image* result = image.get();
        m_images[path] = std::move(image);
        return result;
    }

    void World::loadSaveFile()
    {
        if (m_saveLoaded) return;
        m_saveLoaded = true;
        if (m_memorySave) return;
        std::string text;
        bool found = false;
#ifdef __EMSCRIPTEN__
        found = storageLoad("waternelo.save." + config.name, text);
#else
        const std::string path = joinPath(projectDir, SaveFile);
        found = fileExists(path) && readText(path, text);
#endif
        if (!found) return;
        Json j;
        std::string error;
        if (Json::parse(text, j, error) && j.isObject())
        {
            m_save = j;
            m_saveSize = text.size();
        }
        else addLog("Plik zapisu jest uszkodzony i zostanie utworzony od nowa", false);
    }

    void World::saveValue(const std::string& key, const Value& value)
    {
        Json converted = valueToJson(value);
        loadSaveFile();
        Json* existing = m_save.find(key);
        const std::string before = existing ? existing->dump() : std::string();
        const size_t oldSize = existing ? key.size() + before.size() : 0;
        if (converted.isNull())
        {
            m_save.erase(key);
            m_saveSize -= std::min(m_saveSize, oldSize);
        }
        else
        {
            const std::string after = converted.dump();
            if (existing && before == after) return;
            const size_t total = m_saveSize - std::min(m_saveSize, oldSize) + key.size() + after.size();
            if (total > MaxSaveBytes || (!existing && m_save.size() >= MaxSaveKeys))
                throw script::ScriptError("save: zapis gry jest zbyt duży (limit " + std::to_string(MaxSaveBytes >> 20)
                    + " MB i " + std::to_string(MaxSaveKeys) + " kluczy)");
            m_saveSize = total;
            m_save.set(key, std::move(converted));
        }
        if (m_memorySave) return;
#ifdef __EMSCRIPTEN__
        if (!storageSave("waternelo.save." + config.name, m_save.dump()))
            addLog("Nie udało się zapisać stanu gry w przeglądarce", true);
#else
        // Zapis W MIEJSCU (obcięcie i nadpisanie), bez pliku tymczasowego i zmiany nazwy: odtwarzacz
        // eksportu Windows (src/cli/game_main.cpp) dowiązuje twardo ten plik do %APPDATA%
        if (!writeText(joinPath(projectDir, SaveFile), m_save.dump(2)))
            addLog("Nie udało się zapisać pliku " + std::string(SaveFile), true);
#endif
    }

    Value World::loadValue(const std::string& key, const Value& fallback)
    {
        loadSaveFile();
        if (!m_save.has(key)) return fallback;
        return jsonToValue(m_save[key]);
    }

    double World::cameraLeft() const { return std::floor(cameraX - viewWidth() / 2.0 + 0.5); }
    double World::cameraTop() const { return std::floor(cameraY - viewHeight() / 2.0 + 0.5); }

    // ---- publiczna klasa Game ----

    struct Game::Impl
    {
        World world;
    };

    Game::Game() : m_impl(std::make_unique<Impl>()) {}
    Game::~Game() = default;

    bool Game::load(const std::string& projectDir, std::string& error, const std::string& scene)
    {
        error.clear();
        return m_impl->world.load(projectDir, error, scene);
    }

    const ProjectConfig& Game::config() const { return m_impl->world.config; }
    bool Game::wantsTextInput() const { return m_impl->world.typing; }
    void Game::update(const InputState& input, float dt) { m_impl->world.update(input, dt); }
    void Game::render(Canvas& canvas) { m_impl->world.render(canvas); }
    void Game::audio(float* out, int frames, int sampleRate) { m_impl->world.mixer.mix(out, frames, sampleRate); }
    bool Game::wantsQuit() const { return m_impl->world.quit; }
    const std::vector<LogLine>& Game::log() const { return m_impl->world.log; }
    void Game::clearLog() { m_impl->world.log.clear(); }
    bool Game::hasErrors() const { return m_impl->world.hasError; }
    std::string Game::currentScene() const { return m_impl->world.scenePath; }
    Json Game::snapshot() const { return m_impl->world.snapshot(); }

    void Game::setSeed(unsigned seed)
    {
        World& w = m_impl->world;
        w.seed = seed;
        w.seeded = true;
        w.rng.seed(seed);
    }

    // ---- publiczny interfejs Game ----

    void Game::netAttach(NetHost* host, bool server, int meId, const std::string& meName)
    {
        World& w = m_impl->world;
        w.net = host;
        w.netServer = server && host;
        w.netMe = meId;
        w.netMeName = meName;
        w.netPlayers.clear();
        w.netQueue.clear();
        w.netMyState = Json::object();
        w.netStateDirty = false;
    }

    bool Game::netConnected() const { return m_impl->world.net != nullptr; }

    void Game::netPlayerJoin(int id, const std::string& name, const Json& state)
    {
        World& w = m_impl->world;
        World::NetPlayer& p = w.netPlayers[id];
        p.id = id;
        p.name = name.substr(0, 40);
        if (state.isObject() && state.dump().size() <= 4096) p.state = state;
        if (w.netQueue.size() < 512) w.netQueue.push_back({ 1, p.name, Json(), id });
    }

    void Game::netPlayerLeave(int id)
    {
        World& w = m_impl->world;
        if (!w.netPlayers.count(id)) return;
        if (w.netQueue.size() < 512) w.netQueue.push_back({ 2, w.netPlayers[id].name, Json(), id });
        // gracz znika z listy po obsłużeniu on_player_leave (World::netStep)
    }

    void Game::netCorrect(const Json& correction)
    {
        if (!correction.isObject() || correction.dump().size() > 4096) return;
        m_impl->world.netApplyCorrection(correction);
    }

    void Game::netRoom(const Json& room)
    {
        World& w = m_impl->world;
        if (!room.isObject() || room.dump().size() > 4096) return;
        w.netRoom = room;
        w.netHost = room["host"].asInt(0);
    }

    void Game::netResync(int meId, const std::string& meName, const Json& players)
    {
        World& w = m_impl->world;
        w.netMe = meId;
        w.netMeName = meName;
        std::map<int, World::NetPlayer> next;
        for (const Json& p : players.items())
        {
            World::NetPlayer n;
            n.id = p["id"].asInt();
            n.name = p["name"].asString().substr(0, 40);
            if (p["state"].isObject()) n.state = p["state"];
            next[n.id] = std::move(n);
        }
        World::NetPlayer self;
        self.id = meId;
        self.name = meName;
        next[meId] = std::move(self);
        w.netPlayers = std::move(next);
        // po powrocie serwer zna naszą pozycję; kolejne stany idą od ostatniej wersji u klienta
        w.netStateDirty = true;
    }

    void Game::netPlayerState(int id, const Json& stateIn)
    {
        World& w = m_impl->world;
        const auto it = w.netPlayers.find(id);
        if (it == w.netPlayers.end() || !stateIn.isObject() || stateIn.dump().size() > 4096) return;
        Json state = stateIn;
        if (w.netServer && w.netMove.enabled()) w.netValidate(it->second, state);
        it->second.state = state;
        it->second.history.push_back({ w.netClock, state });
        while (it->second.history.size() > 32) it->second.history.pop_front();
    }

    void Game::netMessage(const std::string& name, const Json& data, int from)
    {
        World& w = m_impl->world;
        if (name.empty() || name.size() > 40 || w.netQueue.size() >= 512) return;
        w.netQueue.push_back({ 0, name, data, from });
    }

    void Game::netPersisted(int playerId, const Json& data)
    {
        World& w = m_impl->world;
        if (!data.isObject()) return;
        if (playerId == 0) w.netGlobal = data;
        else if (const auto it = w.netPlayers.find(playerId); it != w.netPlayers.end()) it->second.data = data;
    }
}
