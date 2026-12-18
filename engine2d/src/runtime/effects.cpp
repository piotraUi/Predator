// Efekty i dodatki silnika: cząsteczki, światła i ściemnienie, kamera (śledzenie, przybliżenie, granice), mapy kafelków
// (rysowanie i funkcje tile_*), klipy animacji oraz teksty w kilku językach (t, set_language).
#include "world.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    using script::ScriptError;
    using script::Value;
    using Args = std::vector<Value>;

    namespace
    {
        constexpr size_t MaxParticles = 3000;
        constexpr size_t MaxEmitters = 64;
        constexpr size_t MaxLights = 128;
        constexpr double Deg = 3.14159265358979323846 / 180.0;

        void arity(const Args& a, size_t min, size_t max, const char* name)
        {
            if (a.size() >= min && a.size() <= max) return;
            throw ScriptError(std::string(name) + ": zła liczba argumentów (oczekiwano " + std::to_string(min)
                              + (min == max ? "" : "-" + std::to_string(max)) + ", podano " + std::to_string(a.size()) + ")");
        }
        double num(const Value& v, const std::string& what)
        {
            if (!v.isNumber() || !std::isfinite(v.asNumber())) throw ScriptError(what + ": oczekiwano liczby, otrzymano " + v.typeName());
            return v.asNumber();
        }
        std::string str(const Value& v, const std::string& what)
        {
            if (!v.isString()) throw ScriptError(what + ": oczekiwano napisu, otrzymano " + v.typeName());
            return v.asString();
        }
        Color color(const Value& v, const std::string& what)
        {
            Color c;
            if (!v.isString() || !parseColor(v.asString(), c)) throw ScriptError(what + ": nieznany kolor");
            return c;
        }
        // liczba albo lista [min, max]
        void range(const Value& v, const std::string& what, double& lo, double& hi)
        {
            if (v.isNumber()) { lo = hi = num(v, what); return; }
            if (v.isList() && v.asList()->size() == 2)
            {
                lo = num((*v.asList())[0], what);
                hi = num((*v.asList())[1], what);
                if (hi < lo) std::swap(lo, hi);
                return;
            }
            throw ScriptError(what + ": oczekiwano liczby albo listy [od, do]");
        }
        Color lerpColor(Color a, Color b, double t)
        {
            auto f = [t](uint8_t x, uint8_t y) { return uint8_t(std::lround(x + (y - x) * std::clamp(t, 0.0, 1.0))); };
            return { f(a.r, b.r), f(a.g, b.g), f(a.b, b.b), f(a.a, b.a) };
        }

        // Opis efektu z mapy skryptu: count, speed, angle, spread, life, size, size_end, color, color_end, gravity, fade, shape
        World::ParticleSpec readSpec(const Value& v, const std::string& what)
        {
            World::ParticleSpec s;
            if (v.isNil()) return s;
            if (!v.isMap()) throw ScriptError(what + ": opcje muszą być mapą, np. { count: 20, color: \"#fbbf24\" }");
            for (const auto& kv : *v.asMap())
            {
                const std::string& k = kv.first;
                const Value& x = kv.second;
                const std::string w = what + " ('" + k + "')";
                if (k == "count") s.count = int(std::clamp(num(x, w), 0.0, 500.0));
                else if (k == "speed") range(x, w, s.speedMin, s.speedMax);
                else if (k == "angle") s.angle = num(x, w);
                else if (k == "spread") s.spread = std::clamp(num(x, w), 0.0, 360.0);
                else if (k == "life") range(x, w, s.lifeMin, s.lifeMax);
                else if (k == "size") s.sizeStart = std::clamp(num(x, w), 0.0, 200.0);
                else if (k == "size_end") s.sizeEnd = std::clamp(num(x, w), 0.0, 200.0);
                else if (k == "color") { s.colorStart = color(x, w); s.colorEnd = s.colorStart; }
                else if (k == "color_end") s.colorEnd = color(x, w);
                else if (k == "gravity") s.gravity = num(x, w);
                else if (k == "fade") s.fade = x.truthy();
                else if (k == "shape")
                {
                    const std::string name = str(x, w);
                    if (name == "circle") s.shape = 0;
                    else if (name == "rect") s.shape = 1;
                    else if (name == "spark") s.shape = 2;
                    else throw ScriptError(w + ": kształt to circle, rect albo spark");
                }
                else if (k == "rate" || k == "duration") {} // opcje emitera
                else throw ScriptError(what + ": nieznana opcja '" + k + "' (count, speed, angle, spread, life, size, size_end, color, color_end, gravity, fade, shape, rate, duration)");
            }
            s.lifeMin = std::max(0.02, s.lifeMin);
            s.lifeMax = std::max(s.lifeMin, s.lifeMax);
            return s;
        }
    }

    // ---------------------------------------------------------------- cząsteczki

    void World::spawnParticles(double x, double y, const ParticleSpec& spec, int count)
    {
        for (int i = 0; i < count && particles.size() < MaxParticles; i++)
        {
            Particle p;
            p.x = x;
            p.y = y;
            const double angle = (spec.angle + (randomUnit() - 0.5) * spec.spread) * Deg;
            const double speed = spec.speedMin + (spec.speedMax - spec.speedMin) * randomUnit();
            p.vx = std::cos(angle) * speed;
            p.vy = std::sin(angle) * speed;
            p.maxLife = p.life = spec.lifeMin + (spec.lifeMax - spec.lifeMin) * randomUnit();
            p.size0 = spec.sizeStart;
            p.size1 = spec.sizeEnd;
            p.gravity = spec.gravity;
            p.c0 = spec.colorStart;
            p.c1 = spec.colorEnd;
            p.fade = spec.fade;
            p.shape = spec.shape;
            particles.push_back(p);
        }
    }

    void World::stepEffects(double dt)
    {
        // cząsteczki
        for (Particle& p : particles)
        {
            p.life -= dt;
            p.vy += p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
        }
        particles.erase(std::remove_if(particles.begin(), particles.end(), [](const Particle& p) { return p.life <= 0; }), particles.end());
        for (Emitter& e : emitters)
        {
            if (e.remaining == 0) continue;
            e.accumulator += e.rate * dt;
            const int n = int(e.accumulator);
            if (n > 0)
            {
                e.accumulator -= n;
                spawnParticles(e.x, e.y, e.spec, std::min(n, 50));
            }
            if (e.remaining > 0) e.remaining = std::max(0.0, e.remaining - dt);
        }
        emitters.erase(std::remove_if(emitters.begin(), emitters.end(), [](const Emitter& e) { return e.remaining == 0; }), emitters.end());

        // klipy animacji
        for (const EntityPtr& ptr : entities)
        {
            Entity& e = *ptr;
            if (e.animName.empty() || !e.alive) continue;
            const auto clip = e.clips.find(e.animName);
            if (clip == e.clips.end() || clip->second.frames.empty()) continue;
            e.animTime += dt;
            const size_t count = clip->second.frames.size();
            size_t index = size_t(e.animTime * clip->second.fps);
            if (index >= count)
            {
                if (clip->second.loop) index %= count;
                else { index = count - 1; e.animDone = true; }
            }
            e.frame = clip->second.frames[index];
        }

        // kamera: śledzenie obiektu z wygładzaniem, potem granice
        if (followId)
        {
            const EntityPtr target = findById(followId);
            if (!target || !target->alive) followId = 0;
            else
            {
                const double tx = target->x + followOffsetX, ty = target->y + followOffsetY;
                const double k = followSmooth <= 0 ? 1.0 : std::min(1.0, 1.0 - std::exp(-followSmooth * dt));
                cameraX += (tx - cameraX) * k;
                cameraY += (ty - cameraY) * k;
            }
        }
        if (hasBounds)
        {
            const double hw = viewWidth() / 2, hh = viewHeight() / 2;
            cameraX = boundsX2 - boundsX1 <= 2 * hw ? (boundsX1 + boundsX2) / 2 : std::clamp(cameraX, boundsX1 + hw, boundsX2 - hw);
            cameraY = boundsY2 - boundsY1 <= 2 * hh ? (boundsY1 + boundsY2) / 2 : std::clamp(cameraY, boundsY1 + hh, boundsY2 - hh);
        }
    }

    void World::drawParticles(Canvas& canvas, double ox, double oy)
    {
        for (const Particle& p : particles)
        {
            const double t = 1.0 - std::clamp(p.life / p.maxLife, 0.0, 1.0); // 0 przy narodzinach, 1 przy końcu
            Color c = lerpColor(p.c0, p.c1, t);
            if (p.fade) c.a = uint8_t(std::lround(c.a * (1.0 - t)));
            const float size = float(p.size0 + (p.size1 - p.size0) * t);
            if (size <= 0.05f || c.a == 0) continue;
            const float x = float(p.x - ox), y = float(p.y - oy);
            if (x < -64 || y < -64 || x > canvas.width() + 64 || y > canvas.height() + 64) continue;
            if (p.shape == 0) canvas.fillCircle(x, y, size / 2, c);
            else if (p.shape == 1) canvas.fillRect({ std::floor(x - size / 2), std::floor(y - size / 2), std::max(1.0f, std::floor(size)), std::max(1.0f, std::floor(size)) }, c);
            else
            {
                const double len = std::hypot(p.vx, p.vy);
                const float dx = len > 1e-6 ? float(p.vx / len * size) : 0.0f, dy = len > 1e-6 ? float(p.vy / len * size) : float(size);
                canvas.line(x, y, x - dx, y - dy, c, 1);
            }
        }
    }

    // ---------------------------------------------------------------- światła

    void World::applyLights(Canvas& canvas, double ox, double oy)
    {
        const double darkness = scene.darkness;
        if (darkness <= 0.001) { lights.clear(); return; }
        Image& image = canvas.target();
        const int w = image.width, h = image.height;
        if (w <= 0 || h <= 0) { lights.clear(); return; }
        // mapa światła na kanał, 0..1
        std::vector<float> map(size_t(w) * size_t(h) * 3, 0.0f);
        for (const Light& l : lights)
        {
            const double cx = l.x - ox, cy = l.y - oy, r = std::max(1.0, l.radius);
            const int x0 = std::max(0, int(std::floor(cx - r))), x1 = std::min(w - 1, int(std::ceil(cx + r)));
            const int y0 = std::max(0, int(std::floor(cy - r))), y1 = std::min(h - 1, int(std::ceil(cy + r)));
            const float cr = l.color.r / 255.0f, cg = l.color.g / 255.0f, cb = l.color.b / 255.0f;
            for (int y = y0; y <= y1; y++)
                for (int x = x0; x <= x1; x++)
                {
                    const double dx = x + 0.5 - cx, dy = y + 0.5 - cy;
                    const double d2 = (dx * dx + dy * dy) / (r * r);
                    if (d2 >= 1) continue;
                    const float f = float((1 - d2) * (1 - d2) * l.intensity);
                    float* m = &map[(size_t(y) * size_t(w) + size_t(x)) * 3];
                    m[0] += f * cr;
                    m[1] += f * cg;
                    m[2] += f * cb;
                }
        }
        Color dark;
        if (!parseColor(scene.darknessColor, dark)) dark = { 5, 6, 15, 255 };
        const float k = float(std::clamp(darkness, 0.0, 1.0));
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                uint32_t& px = image.pixels[size_t(y) * size_t(w) + size_t(x)];
                const float* m = &map[(size_t(y) * size_t(w) + size_t(x)) * 3];
                Color c = Color::unpack(px);
                const float dr = k * (1.0f - std::min(1.0f, m[0])), dg = k * (1.0f - std::min(1.0f, m[1])), db = k * (1.0f - std::min(1.0f, m[2]));
                c.r = uint8_t(c.r + (dark.r - c.r) * dr);
                c.g = uint8_t(c.g + (dark.g - c.g) * dg);
                c.b = uint8_t(c.b + (dark.b - c.b) * db);
                px = c.pack();
            }
        lights.clear();
    }

    // ---------------------------------------------------------------- mapy kafelków

    Tilemap* World::findTilemap(const std::string& name)
    {
        for (Tilemap& m : scene.tilemaps)
            if (m.name == name) return &m;
        return nullptr;
    }

    // Rysuje mapy o warstwie <= maxLayer, które jeszcze nie były rysowane (kolejność wg warstwy)
    void World::drawTilemaps(Canvas& canvas, double ox, double oy, int maxLayer, int& next)
    {
        // mapy posortowane po warstwie w render(); 'next' to indeks pierwszej nierysowanej
        while (next < int(scene.tilemaps.size()) && scene.tilemaps[size_t(next)].layer <= maxLayer)
        {
            const Tilemap& m = scene.tilemaps[size_t(next++)];
            if (!m.visible || m.cols <= 0 || m.rows <= 0) continue;
            const Image* image = m.image.empty() ? nullptr : loadImage(m.image);
            const int columns = image ? std::max(1, int(image->width / m.tileW)) : 1;
            const int cx0 = std::max(0, int(std::floor((ox - m.x) / m.tileW))), cx1 = std::min(m.cols - 1, int(std::floor((ox + canvas.width() - m.x) / m.tileH)));
            const int cy0 = std::max(0, int(std::floor((oy - m.y) / m.tileH))), cy1 = std::min(m.rows - 1, int(std::floor((oy + canvas.height() - m.y) / m.tileH)));
            for (int cy = cy0; cy <= cy1; cy++)
                for (int cx = cx0; cx <= cx1; cx++)
                {
                    const int id = m.at(cx, cy);
                    if (id <= 0) continue;
                    const float x = std::floor(float(m.x + cx * m.tileW - ox + 0.5)), y = std::floor(float(m.y + cy * m.tileH - oy + 0.5));
                    const Rect dst{ x, y, std::floor(float(m.x + (cx + 1) * m.tileW - ox + 0.5)) - x, std::floor(float(m.y + (cy + 1) * m.tileH - oy + 0.5)) - y };
                    if (image)
                    {
                        const int tile = id - 1;
                        const Rect src{ float(tile % columns * m.tileW), float(tile / columns * m.tileH), float(m.tileW), float(m.tileH) };
                        if (src.x + src.w <= image->width && src.y + src.h <= image->height) canvas.blit(*image, src, dst);
                    }
                    else
                    {
                        const auto color = m.colors.find(id);
                        canvas.fillRect(dst, color != m.colors.end() ? color->second : Color{ 128, 128, 128, 255 });
                    }
                }
        }
    }

    // ---------------------------------------------------------------- teksty w językach

    void World::loadLanguage(const std::string& code)
    {
        if (translations.count(code)) return;
        Json table = Json::object();
        std::string text;
        if (isSafeRelativePath("lang/" + code + ".json") && readText(joinPath(projectDir, "lang/" + code + ".json"), text))
        {
            Json parsed;
            std::string error;
            if (Json::parse(text, parsed, error) && parsed.isObject()) table = parsed;
            else addLog("lang/" + code + ".json: " + (error.empty() ? "oczekiwano obiektu {klucz: tekst}" : error), true);
        }
        translations[code] = table;
    }

    std::string World::translate(const std::string& key)
    {
        loadLanguage(language);
        const Json& table = translations[language];
        if (table.has(key) && table[key].isString()) return table[key].asString();
        // brak tłumaczenia: język domyślny (pl), a w ostateczności sam klucz
        if (language != "pl")
        {
            loadLanguage("pl");
            const Json& fallback = translations["pl"];
            if (fallback.has(key) && fallback[key].isString()) return fallback[key].asString();
        }
        return key;
    }

    // ---------------------------------------------------------------- API skryptów

    void registerEffectsApi(World& world, script::Engine& engine)
    {
        World* w = &world;
        auto add = [w, &engine](const char* name, script::NativeFn fn) {
            engine.define(name, Value::native(name, [w, fn = std::move(fn)](Args& a) {
                w->checkBudget();
                return fn(a);
            }));
        };

        // cząsteczki
        add("burst", [w](Args& a) {
            arity(a, 2, 3, "burst");
            const auto spec = readSpec(a.size() > 2 ? a[2] : Value(), "burst");
            w->spawnParticles(num(a[0], "burst"), num(a[1], "burst"), spec, spec.count);
            return Value();
        });
        add("emitter", [w](Args& a) {
            arity(a, 2, 3, "emitter");
            if (w->emitters.size() >= MaxEmitters) throw ScriptError("emitter: zbyt wiele emiterów (limit " + std::to_string(MaxEmitters) + ")");
            World::Emitter e;
            e.id = w->nextEmitter++;
            e.x = num(a[0], "emitter");
            e.y = num(a[1], "emitter");
            const Value options = a.size() > 2 ? a[2] : Value();
            e.spec = readSpec(options, "emitter");
            if (options.isMap())
            {
                const auto& m = *options.asMap();
                if (m.count("rate")) e.rate = std::clamp(num(m.at("rate"), "emitter ('rate')"), 0.0, 500.0);
                if (m.count("duration")) e.remaining = std::max(0.001, num(m.at("duration"), "emitter ('duration')"));
            }
            w->emitters.push_back(e);
            return Value(double(e.id));
        });
        add("emitter_move", [w](Args& a) {
            arity(a, 3, 3, "emitter_move");
            const uint64_t id = uint64_t(num(a[0], "emitter_move"));
            for (auto& e : w->emitters)
                if (e.id == id) { e.x = num(a[1], "emitter_move"); e.y = num(a[2], "emitter_move"); }
            return Value();
        });
        add("emitter_stop", [w](Args& a) {
            arity(a, 1, 1, "emitter_stop");
            const uint64_t id = uint64_t(num(a[0], "emitter_stop"));
            for (auto& e : w->emitters)
                if (e.id == id) e.remaining = 0;
            return Value();
        });
        add("particle_count", [w](Args& a) { arity(a, 0, 0, "particle_count"); return Value(double(w->particles.size())); });

        // światła: ściemnienie sceny i punktowe światła (wołaj light() co klatkę w draw())
        add("darkness", [w](Args& a) {
            arity(a, 0, 2, "darkness");
            if (a.empty()) return Value(w->scene.darkness);
            w->scene.darkness = std::clamp(num(a[0], "darkness"), 0.0, 1.0);
            if (a.size() > 1 && !a[1].isNil())
            {
                color(a[1], "darkness");
                w->scene.darknessColor = str(a[1], "darkness");
            }
            return Value();
        });
        add("light", [w](Args& a) {
            arity(a, 3, 5, "light");
            if (!w->canvas) throw ScriptError("light można wywoływać tylko w funkcji draw()");
            if (w->lights.size() >= MaxLights) return Value();
            const Color c = a.size() > 3 && !a[3].isNil() ? color(a[3], "light") : Color{ 255, 255, 255, 255 };
            const double intensity = a.size() > 4 && !a[4].isNil() ? std::clamp(num(a[4], "light"), 0.0, 4.0) : 1.0;
            w->lights.push_back({ num(a[0], "light"), num(a[1], "light"), std::clamp(num(a[2], "light"), 1.0, 4000.0), c, intensity });
            return Value();
        });

        // kamera
        add("camera_follow", [w](Args& a) {
            arity(a, 1, 4, "camera_follow");
            if (a[0].isNil()) { w->followId = 0; return Value(); }
            if (!a[0].isHost()) throw ScriptError("camera_follow: oczekiwano obiektu gry albo nil");
            const Value id = a[0].asHost()->get("id");
            w->followId = uint64_t(id.asNumber());
            w->followSmooth = a.size() > 1 && !a[1].isNil() ? std::clamp(num(a[1], "camera_follow"), 0.0, 100.0) : 0.0;
            w->followOffsetX = a.size() > 2 ? num(a[2], "camera_follow") : 0.0;
            w->followOffsetY = a.size() > 3 ? num(a[3], "camera_follow") : 0.0;
            return Value();
        });
        add("camera_zoom", [w](Args& a) {
            arity(a, 0, 1, "camera_zoom");
            if (a.empty()) return Value(w->zoom);
            w->zoom = std::clamp(num(a[0], "camera_zoom"), 0.25, 4.0);
            return Value();
        });
        add("camera_bounds", [w](Args& a) {
            if (a.empty() || (a.size() == 1 && a[0].isNil())) { w->hasBounds = false; return Value(); }
            arity(a, 4, 4, "camera_bounds");
            w->boundsX1 = num(a[0], "camera_bounds");
            w->boundsY1 = num(a[1], "camera_bounds");
            w->boundsX2 = num(a[2], "camera_bounds");
            w->boundsY2 = num(a[3], "camera_bounds");
            if (w->boundsX2 < w->boundsX1) std::swap(w->boundsX1, w->boundsX2);
            if (w->boundsY2 < w->boundsY1) std::swap(w->boundsY1, w->boundsY2);
            w->hasBounds = true;
            return Value();
        });

        // mapy kafelków
        auto tilemap = [w](const Value& name, const char* what) -> Tilemap& {
            Tilemap* m = w->findTilemap(str(name, what));
            if (!m) throw ScriptError(std::string(what) + ": nie ma mapy kafelków '" + name.asString() + "' w tej scenie");
            return *m;
        };
        add("tile_get", [tilemap](Args& a) {
            arity(a, 3, 3, "tile_get");
            return Value(double(tilemap(a[0], "tile_get").at(int(std::floor(num(a[1], "tile_get"))), int(std::floor(num(a[2], "tile_get"))))));
        });
        add("tile_set", [tilemap](Args& a) {
            arity(a, 4, 4, "tile_set");
            Tilemap& m = tilemap(a[0], "tile_set");
            const int cx = int(std::floor(num(a[1], "tile_set"))), cy = int(std::floor(num(a[2], "tile_set")));
            const int id = int(std::clamp(num(a[3], "tile_set"), 0.0, 65535.0));
            if (cx < 0 || cy < 0 || cx >= m.cols || cy >= m.rows) return Value(false);
            m.data[size_t(cy) * size_t(m.cols) + size_t(cx)] = id;
            return Value(true);
        });
        // tile_at(mapa, x, y): kafelek pod punktem świata; tile_cell: komórka (kolumna, wiersz) pod punktem
        add("tile_at", [tilemap](Args& a) {
            arity(a, 3, 3, "tile_at");
            const Tilemap& m = tilemap(a[0], "tile_at");
            return Value(double(m.at(int(std::floor((num(a[1], "tile_at") - m.x) / m.tileW)), int(std::floor((num(a[2], "tile_at") - m.y) / m.tileH)))));
        });
        add("tile_cell", [tilemap](Args& a) {
            arity(a, 3, 3, "tile_cell");
            const Tilemap& m = tilemap(a[0], "tile_cell");
            script::Map map;
            map["col"] = Value(std::floor((num(a[1], "tile_cell") - m.x) / m.tileW));
            map["row"] = Value(std::floor((num(a[2], "tile_cell") - m.y) / m.tileH));
            return Value::map(std::move(map));
        });
        // tile_dig(mapa, x, y): usuwa kafelek pod punktem świata (niszczalny teren) i zwraca jego identyfikator (0 = nic)
        add("tile_dig", [tilemap](Args& a) {
            arity(a, 3, 3, "tile_dig");
            Tilemap& m = tilemap(a[0], "tile_dig");
            const int cx = int(std::floor((num(a[1], "tile_dig") - m.x) / m.tileW)), cy = int(std::floor((num(a[2], "tile_dig") - m.y) / m.tileH));
            const int old = m.at(cx, cy);
            if (old > 0) m.data[size_t(cy) * size_t(m.cols) + size_t(cx)] = 0;
            return Value(double(old));
        });
        add("tilemap_info", [tilemap](Args& a) {
            arity(a, 1, 1, "tilemap_info");
            const Tilemap& m = tilemap(a[0], "tilemap_info");
            script::Map map;
            map["cols"] = Value(m.cols);
            map["rows"] = Value(m.rows);
            map["tile_width"] = Value(m.tileW);
            map["tile_height"] = Value(m.tileH);
            map["x"] = Value(m.x);
            map["y"] = Value(m.y);
            return Value::map(std::move(map));
        });

        // teksty w językach: t("klucz") bierze tekst z lang/<język>.json (pl, en...), a gdy go brak - z pl albo sam klucz
        add("t", [w](Args& a) {
            if (a.empty()) throw ScriptError("t: podaj klucz tekstu");
            std::string text = w->translate(str(a[0], "t"));
            // {0}, {1}... zastępują kolejne argumenty
            for (size_t i = 1; i < a.size(); i++)
            {
                const std::string token = "{" + std::to_string(i - 1) + "}";
                for (size_t pos; (pos = text.find(token)) != std::string::npos;) text.replace(pos, token.size(), a[i].toString());
            }
            return Value(text);
        });
        add("set_language", [w](Args& a) {
            arity(a, 1, 1, "set_language");
            const std::string code = str(a[0], "set_language");
            if (code.empty() || code.size() > 12 || code.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_") != std::string::npos)
                throw ScriptError("set_language: kod języka to np. \"pl\" albo \"en\"");
            w->language = code;
            return Value();
        });
        add("language", [w](Args& a) { arity(a, 0, 0, "language"); return Value(w->language); });
    }
}
