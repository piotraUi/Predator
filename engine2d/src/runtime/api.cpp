// API gry dostępne w WaterScript (docs/SCRIPT.md).
#include "world.h"
#include "wn/platform.h"
#include <algorithm>
#include <cmath>

namespace wn::runtime
{
    using script::ScriptError;
    using script::Value;
    using Args = std::vector<Value>;

    namespace
    {
        // ---- odczyt argumentów ----

        void arity(const Args& args, size_t min, size_t max, const char* name)
        {
            if (args.size() >= min && args.size() <= max) return;
            std::string expected = min == max ? std::to_string(min) : std::to_string(min) + "-" + std::to_string(max);
            throw ScriptError(std::string(name) + ": zła liczba argumentów (oczekiwano " + expected + ", podano "
                              + std::to_string(args.size()) + ")");
        }

        double toNumber(const Value& v, const std::string& what)
        {
            if (!v.isNumber()) throw ScriptError(what + ": oczekiwano liczby, otrzymano " + v.typeName());
            if (!std::isfinite(v.asNumber())) throw ScriptError(what + ": liczba nie jest skończona");
            return v.asNumber();
        }

        const std::string& toText(const Value& v, const std::string& what)
        {
            if (!v.isString()) throw ScriptError(what + ": oczekiwano napisu, otrzymano " + v.typeName());
            return v.asString();
        }

        bool toBool(const Value& v, const std::string& what)
        {
            if (!v.isBool()) throw ScriptError(what + ": oczekiwano true lub false, otrzymano " + v.typeName());
            return v.asBool();
        }

        std::string shortText(std::string text, const std::string& what)
        {
            if (text.size() > MaxTextBytes)
                throw ScriptError(what + ": napis jest zbyt długi (limit " + std::to_string(MaxTextBytes >> 10) + " KB)");
            return text;
        }

        int toInt(const Value& v, const std::string& what)
        {
            return int(std::floor(std::clamp(toNumber(v, what), -1e9, 1e9)));
        }

        Color toColor(const Value& v, const std::string& what)
        {
            const std::string text = toText(v, what);
            Color c;
            if (!parseColor(text, c)) throw ScriptError(what + ": nieznany kolor '" + text + "'");
            return c;
        }

        void checkTheme(const std::string& theme, const std::string& what)
        {
            const auto& themes = uiThemeNames();
            if (theme.empty() || std::find(themes.begin(), themes.end(), theme) != themes.end()) return;
            std::string list;
            for (const auto& t : themes) list += (list.empty() ? "" : ", ") + t;
            throw ScriptError(what + ": nieznany motyw '" + theme + "' (" + list + ")");
        }

        // ---- obiekt gry widziany ze skryptu ----

        class EntityHost : public script::HostObject
        {
        public:
            EntityHost(World& world, const EntityPtr& e) : m_world(world), m_entity(e), m_name(e->name) {}

            std::string typeName() const override
            {
                const EntityPtr e = m_entity.lock();
                return "obiekt '" + (e ? e->name : m_name) + "'";
            }

            Value get(const std::string& name) override
            {
                const EntityPtr e = m_entity.lock();
                if (name == "alive") return Value(e && e->alive && !e->removed);
                const EntityPtr o = require(name);
                if (name == "x") return o->x;
                if (name == "y") return o->y;
                if (name == "w") return o->w;
                if (name == "h") return o->h;
                if (name == "vx") return o->vx;
                if (name == "vy") return o->vy;
                if (name == "rotation") return o->rotation;
                if (name == "visible") return o->visible;
                if (name == "color") return o->colorText;
                if (name == "text") return o->text;
                if (name == "name") return o->name;
                if (name == "layer") return o->layer;
                if (name == "flip_x") return o->flipX;
                if (name == "frame") return o->frame;
                if (name == "solid") return Value(o->body != BodyType::None && o->solid);
                if (name == "gravity") return o->gravity;
                if (name == "on_ground") return o->onGround;
                if (name == "on_ladder") return o->onLadder;
                if (name == "anim") return o->animName;
                if (name == "anim_done") return o->animDone;
                if (name == "id") return double(o->id);
                if (name == "props") return Value(o->props);
                if (name == "font") return o->font;
                if (name == "size") return o->textSize;
                if (o->ui)
                {
                    const UiData& u = *o->ui;
                    if (name == "value") return u.value;
                    if (name == "min") return u.min;
                    if (name == "max") return u.max;
                    if (name == "checked") return u.checked;
                    if (name == "enabled") return u.enabled;
                    if (name == "selected") return u.selected;
                    if (name == "focused") return Value(m_world.uiFocused == o->id);
                    if (name == "theme") return m_world.uiThemeOf(*o);
                    if (name == "background") return u.background;
                    if (name == "placeholder") return u.placeholder;
                    if (name == "items")
                    {
                        script::List list;
                        for (const auto& item : u.items) list.emplace_back(item);
                        return Value::list(std::move(list));
                    }
                }
                return method(name);
            }

            void set(const std::string& name, const Value& value) override
            {
                const EntityPtr o = require(name);
                const std::string what = "pole '" + name + "'";
                if (name == "x") o->x = toNumber(value, what);
                else if (name == "y") o->y = toNumber(value, what);
                else if (name == "w") o->w = std::max(0.0, toNumber(value, what));
                else if (name == "h") o->h = std::max(0.0, toNumber(value, what));
                else if (name == "vx") o->vx = toNumber(value, what);
                else if (name == "vy") o->vy = toNumber(value, what);
                else if (name == "rotation") o->rotation = toNumber(value, what);
                else if (name == "visible") o->visible = toBool(value, what);
                else if (name == "font") o->font = value.isNil() ? std::string() : shortText(toText(value, what), what);
                else if (name == "size") o->textSize = std::clamp(toNumber(value, what), MinTextSize, MaxTextSize);
                else if (o->ui && setUi(o, name, value, what)) {}
                else if (name == "color" && o->ui)
                {
                    o->textColor = toColor(value, what);
                    o->textColorText = value.asString();
                    o->textColorSet = true;
                }
                else if (name == "color")
                {
                    o->color = toColor(value, what);
                    o->colorText = value.asString();
                    // Obiekt z samym tekstem: kolor dotyczy tekstu; w pozostałych przypadkach kształtu
                    if (!o->hasSprite)
                    {
                        if (!o->text.empty()) { o->textColor = o->color; o->textColorText = o->colorText; }
                        else o->hasSprite = true;
                    }
                }
                else if (name == "text") o->text = shortText(value.toString(), what);
                else if (name == "name") o->name = shortText(toText(value, what), what);
                else if (name == "layer") o->layer = toInt(value, what);
                else if (name == "flip_x") o->flipX = toBool(value, what);
                else if (name == "frame") o->frame = toInt(value, what);
                else if (name == "solid")
                {
                    o->solid = toBool(value, what);
                    if (o->body == BodyType::None && o->solid) o->body = BodyType::Static;
                }
                else if (name == "gravity") o->gravity = toBool(value, what);
                else if (name == "props")
                {
                    if (!value.isMap()) throw ScriptError("pole 'props' musi być mapą");
                    o->props = value.asMap();
                }
                else if (name == "anim")
                {
                    const std::string clip = value.isNil() ? std::string() : toText(value, what);
                    if (!clip.empty() && !o->clips.count(clip)) throw ScriptError("anim: obiekt nie ma klipu '" + clip + "' (sprite.clips)");
                    if (clip != o->animName) { o->animName = clip; o->animTime = 0; o->animDone = false; }
                }
                else if (name == "on_ground" || name == "on_ladder" || name == "anim_done" || name == "alive" || name == "id")
                    throw ScriptError("pole '" + name + "' jest tylko do odczytu");
                else
                    throw ScriptError("obiekt nie ma pola '" + name + "' (własne dane trzymaj w props, np. self.props."
                                      + name + ")");
            }

        private:
            bool setUi(const EntityPtr& o, const std::string& name, const Value& value, const std::string& what)
            {
                UiData& u = *o->ui;
                if (name == "value") { u.value = toNumber(value, what); u.clampValue(); }
                else if (name == "min" || name == "max")
                {
                    (name == "min" ? u.min : u.max) = toNumber(value, what);
                    u.clampValue();
                }
                else if (name == "checked") u.checked = toBool(value, what);
                else if (name == "enabled") u.enabled = toBool(value, what);
                else if (name == "selected") { u.selected = toInt(value, what); u.highlight = -1; u.clampValue(); }
                else if (name == "focused")
                {
                    if (toBool(value, what)) m_world.uiFocus(o, true);
                    else if (m_world.uiFocused == o->id) m_world.uiFocus(nullptr, false);
                }
                else if (name == "theme")
                {
                    const std::string theme = value.isNil() ? std::string() : toText(value, what);
                    checkTheme(theme, what);
                    u.theme = theme;
                }
                else if (name == "background")
                {
                    const std::string color = value.isNil() ? std::string() : toText(value, what);
                    if (!color.empty()) toColor(value, what);
                    u.background = color;
                }
                else if (name == "solid") {} // elementy interfejsu nie mają fizyki
                else if (name == "placeholder") u.placeholder = shortText(toText(value, what), what);
                else if (name == "items")
                {
                    if (!value.isList()) throw ScriptError(what + ": oczekiwano listy");
                    if (value.asList()->size() > MaxItems)
                        throw ScriptError(what + ": zbyt wiele pozycji (limit " + std::to_string(MaxItems) + ")");
                    std::vector<std::string> items;
                    for (const Value& item : *value.asList()) items.push_back(shortText(item.toString(), what));
                    u.items = std::move(items);
                    u.highlight = -1;
                    u.scroll = 0;
                    u.clampValue();
                }
                else return false;
                return true;
            }

            EntityPtr require(const std::string& field) const
            {
                EntityPtr e = m_entity.lock();
                if (!e || e->removed)
                    throw ScriptError("nie można użyć '" + field + "': obiekt '" + (e ? e->name : m_name)
                                      + "' już nie istnieje (został zniszczony albo scena się zmieniła)");
                return e;
            }

            Value method(const std::string& name)
            {
                World* world = &m_world;
                const std::weak_ptr<Entity> weak = m_entity;
                const std::string objectName = m_name;
                auto self = [weak, objectName](const std::string& method) {
                    EntityPtr e = weak.lock();
                    if (!e || e->removed)
                        throw ScriptError(method + "(): obiekt '" + objectName + "' już nie istnieje");
                    return e;
                };
                if (name == "destroy")
                    return Value::native(name, [world, self](Args& args) {
                        arity(args, 0, 0, "destroy");
                        world->destroy(*self("destroy"));
                        return Value();
                    });
                if (name == "play")
                    return Value::native(name, [self](Args& args) {
                        arity(args, 1, 2, "play");
                        const EntityPtr e = self("play");
                        const std::string clip = toText(args[0], "play");
                        if (!e->clips.count(clip)) throw ScriptError("play: obiekt '" + e->name + "' nie ma klipu '" + clip + "' (sprite.clips)");
                        const bool restart = args.size() > 1 && !args[1].isNil() && toBool(args[1], "play");
                        if (e->animName != clip || restart) { e->animName = clip; e->animTime = 0; e->animDone = false; }
                        return Value();
                    });
                if (name == "stop_anim")
                    return Value::native(name, [self](Args& args) {
                        arity(args, 0, 0, "stop_anim");
                        self("stop_anim")->animName.clear();
                        return Value();
                    });
                if (name == "has_tag")
                    return Value::native(name, [self](Args& args) {
                        arity(args, 1, 1, "has_tag");
                        return Value(self("has_tag")->hasTag(toText(args[0], "has_tag")));
                    });
                if (name == "add_tag")
                    return Value::native(name, [self](Args& args) {
                        arity(args, 1, 1, "add_tag");
                        const EntityPtr e = self("add_tag");
                        const std::string tag = toText(args[0], "add_tag");
                        if (e->hasTag(tag)) return Value();
                        if (e->tags.size() >= MaxTags)
                            throw ScriptError("add_tag: zbyt wiele znaczników (limit " + std::to_string(MaxTags) + ")");
                        e->tags.push_back(tag);
                        return Value();
                    });
                if (name == "touching")
                    return Value::native(name, [self](Args& args) {
                        arity(args, 1, 1, "touching");
                        const EntityPtr e = self("touching");
                        if (args[0].isNil()) return Value(false);
                        const EntityHost* other = args[0].isHost() ? dynamic_cast<EntityHost*>(args[0].asHost().get()) : nullptr;
                        if (!other) throw ScriptError("touching: oczekiwano obiektu gry");
                        const EntityPtr o = other->require("touching");
                        return Value(o != e && !o->ui && !e->ui && e->alive && o->alive && touchingEntities(*e, *o));
                    });
                if (name == "call")
                    return Value::native(name, [world, self](Args& args) {
                        if (args.empty()) throw ScriptError("call: podaj nazwę funkcji");
                        const EntityPtr e = self("call");
                        const std::string function = toText(args[0], "call");
                        if (!e->instance || !world->engine->has(*e->instance, function))
                            throw ScriptError("call: obiekt '" + e->name + "' nie ma funkcji '" + function + "'");
                        if (world->depth >= 48) throw ScriptError("call: zbyt głębokie zagnieżdżenie wywołań");
                        world->checkBudget();
                        const auto instance = e->instance;
                        const auto previous = world->current;
                        const bool had = world->hasCurrent;
                        world->current = e;
                        world->hasCurrent = true;
                        ++world->depth;
                        Value result;
                        script::Error error;
                        const bool ok = world->engine->call(*instance, function, Args(args.begin() + 1, args.end()), result, error);
                        --world->depth;
                        world->current = previous;
                        world->hasCurrent = had;
                        // Błąd trafia do logu raz (u wywołującego), z miejscem, w którym powstał
                        if (!ok)
                        {
                            if (error.message.rfind("call: ", 0) == 0) throw ScriptError(error.message);
                            throw ScriptError("call: błąd w funkcji '" + function + "' (" + error.file + ":"
                                              + std::to_string(error.line) + "): " + error.message);
                        }
                        return result;
                    });
                throw ScriptError("obiekt nie ma pola '" + name + "'");
            }

            World& m_world;
            std::weak_ptr<Entity> m_entity;
            std::string m_name;
        };

        // ---- rejestracja ----

        int mouseButton(const Args& args, const char* name)
        {
            arity(args, 0, 1, name);
            const int b = args.empty() ? 0 : toInt(args[0], name);
            if (b < 0 || b > 2) throw ScriptError(std::string(name) + ": przycisk to 0 (lewy), 1 (prawy) albo 2 (środkowy)");
            return b;
        }

        int keyIndex(const Args& args, const char* name)
        {
            arity(args, 1, 1, name);
            const std::string text = toText(args[0], name);
            const Key key = keyFromName(text);
            if (key == Key::Unknown) throw ScriptError(std::string(name) + ": nieznany klawisz '" + text + "'");
            return int(key);
        }

        Canvas& drawing(World& world, const char* name)
        {
            if (!world.canvas) throw ScriptError(std::string(name) + " można wywoływać tylko w funkcji draw()");
            return *world.canvas;
        }

        Color optionalColor(const Args& args, size_t index, const char* name)
        {
            if (args.size() <= index || args[index].isNil()) return { 255, 255, 255, 255 };
            return toColor(args[index], name);
        }

        double optionalSize(const Args& args, size_t index, const char* name)
        {
            if (args.size() <= index || args[index].isNil()) return 1;
            return std::clamp(toNumber(args[index], name), MinTextSize, MaxTextSize);
        }

        std::string optionalFont(const World& world, const Args& args, size_t index, const char* name)
        {
            if (args.size() <= index || args[index].isNil()) return world.config.font;
            return toText(args[index], name);
        }

        // Współrzędne rysowania ograniczone, żeby bardzo duże liczby nie psuły rasteryzacji
        float coordinate(const Value& v, const char* name)
        {
            return float(std::clamp(toNumber(v, name), -1e5, 1e5));
        }
    }

    Value World::hostValue(const EntityPtr& e)
    {
        if (!e->host) e->host = std::make_shared<EntityHost>(*this, e);
        return Value(e->host);
    }

    void registerApi(World& world, script::Engine& engine)
    {
        World* w = &world;
        auto add = [w, &engine](const char* name, script::NativeFn fn) {
            engine.define(name, Value::native(name, [w, fn = std::move(fn)](Args& a) {
                w->checkBudget();
                return fn(a);
            }));
        };

        // Wejście
        add("key", [w](Args& a) {
            const int k = keyIndex(a, "key");
            return Value(w->input.down[k] && !w->inputConsumed(k));
        });
        add("pressed", [w](Args& a) {
            const int k = keyIndex(a, "pressed");
            return Value(w->input.pressed[k] && !w->inputConsumed(k));
        });
        add("released", [w](Args& a) {
            const int k = keyIndex(a, "released");
            return Value(w->input.released[k] && !w->inputConsumed(k));
        });
        add("mouse_x", [w](Args& a) { arity(a, 0, 0, "mouse_x"); return Value(double(w->input.mouseX) / w->zoom + w->cameraLeft()); });
        add("mouse_y", [w](Args& a) { arity(a, 0, 0, "mouse_y"); return Value(double(w->input.mouseY) / w->zoom + w->cameraTop()); });
        add("mouse_down", [w](Args& a) {
            const int b = mouseButton(a, "mouse_down");
            return Value(w->input.mouseDown[b] && !(b == 0 && w->capturedMouse));
        });
        add("mouse_pressed", [w](Args& a) {
            const int b = mouseButton(a, "mouse_pressed");
            return Value(w->input.mousePressed[b] && !w->consumedMouse[b]);
        });
        add("mouse_wheel", [w](Args& a) { arity(a, 0, 0, "mouse_wheel"); return Value(double(w->input.wheel)); });
        // drugi joystick na ekranie (project.json: touch.aim): {x, y} od -1 do 1, gdy trzymany; inaczej nil
        add("touch_aim", [w](Args& a) {
            arity(a, 0, 0, "touch_aim");
            if (!w->input.aimActive) return Value();
            script::Map map;
            map["x"] = Value(double(w->input.aimX));
            map["y"] = Value(double(w->input.aimY));
            return Value::map(std::move(map));
        });
        add("mouse_over_ui", [w](Args& a) { arity(a, 0, 0, "mouse_over_ui"); return Value(w->overUi); });

        // Scena
        add("find", [w](Args& a) {
            arity(a, 1, 1, "find");
            const std::string name = toText(a[0], "find");
            for (const auto& e : w->entities)
                if (e->alive && e->name == name) return w->hostValue(e);
            return Value();
        });
        add("find_all", [w](Args& a) {
            arity(a, 1, 1, "find_all");
            const std::string tag = toText(a[0], "find_all");
            script::List list;
            for (const auto& e : w->entities)
                if (e->alive && e->hasTag(tag)) list.push_back(w->hostValue(e));
            return Value::list(std::move(list));
        });
        add("spawn", [w](Args& a) {
            arity(a, 1, 1, "spawn");
            if (!a[0].isMap()) throw ScriptError(std::string("spawn: oczekiwano mapy, otrzymano ") + a[0].typeName());
            Json description = Json::object();
            script::MapPtr props;
            for (const auto& kv : *a[0].asMap())
            {
                if (kv.first == "props")
                {
                    if (kv.second.isNil()) continue;
                    if (!kv.second.isMap()) throw ScriptError("spawn: pole 'props' musi być mapą");
                    props = kv.second.asMap();
                    if (props->size() > MaxProps)
                        throw ScriptError("spawn: zbyt wiele pól w 'props' (limit " + std::to_string(MaxProps) + ")");
                }
                else description.set(kv.first, valueToJson(kv.second));
            }
            auto e = std::make_shared<Entity>();
            std::vector<Problem> problems;
            parseEntity(description, *e, problems);
            if (!problems.empty()) throw ScriptError("spawn: " + problems.front().message);
            // Kopia, żeby obiekty tworzone z jednego wzorca nie dzieliły danych
            if (props) e->props = std::make_shared<script::Map>(*props);
            return w->hostValue(w->spawn(e));
        });
        add("load_scene", [w](Args& a) {
            arity(a, 1, 1, "load_scene");
            w->requestScene(toText(a[0], "load_scene"));
            return Value();
        });
        add("restart", [w](Args& a) {
            arity(a, 0, 0, "restart");
            w->pendingScene = w->scenePath;
            return Value();
        });
        add("quit", [w](Args& a) { arity(a, 0, 0, "quit"); w->quit = true; return Value(); });
        add("camera", [w](Args& a) {
            arity(a, 2, 2, "camera");
            const double x = toNumber(a[0], "camera"), y = toNumber(a[1], "camera");
            w->cameraX = x;
            w->cameraY = y;
            return Value();
        });
        add("camera_x", [w](Args& a) { arity(a, 0, 0, "camera_x"); return Value(w->cameraX); });
        add("camera_y", [w](Args& a) { arity(a, 0, 0, "camera_y"); return Value(w->cameraY); });
        add("shake", [w](Args& a) {
            arity(a, 2, 2, "shake");
            const double strength = std::clamp(toNumber(a[0], "shake"), 0.0, 200.0);
            const double time = std::clamp(toNumber(a[1], "shake"), 0.0, 60.0);
            // Słabszy wstrząs nie przerywa silniejszego
            const double current = w->shakeDuration > 0 ? w->shakeStrength * w->shakeLeft / w->shakeDuration : 0;
            if (strength >= current)
            {
                w->shakeStrength = strength;
                w->shakeDuration = w->shakeLeft = time;
            }
            return Value();
        });
        add("screen_width", [w](Args& a) { arity(a, 0, 0, "screen_width"); return Value(w->config.width); });
        add("screen_height", [w](Args& a) { arity(a, 0, 0, "screen_height"); return Value(w->config.height); });
        add("time", [w](Args& a) { arity(a, 0, 0, "time"); return Value(w->sceneTime); });
        add("set_gravity", [w](Args& a) {
            arity(a, 2, 2, "set_gravity");
            const double x = toNumber(a[0], "set_gravity"), y = toNumber(a[1], "set_gravity");
            w->scene.gravityX = x;
            w->scene.gravityY = y;
            return Value();
        });
        auto addTimer = [w](Args& a, bool repeat, const char* name) {
            arity(a, 2, 2, name);
            const double seconds = toNumber(a[0], name);
            if (!a[1].isCallable()) throw ScriptError(std::string(name) + ": drugi argument musi być funkcją");
            if (repeat && seconds <= 0) throw ScriptError(std::string(name) + ": odstęp musi być większy od zera");
            if (w->timers.size() >= 10000) throw ScriptError(std::string(name) + ": zbyt wiele aktywnych timerów");
            Timer t;
            t.interval = std::max(seconds, repeat ? Step : 0.0);
            t.remaining = t.interval;
            t.repeat = repeat;
            t.function = a[1];
            t.owner = w->current;
            t.owned = w->hasCurrent;
            w->timers.push_back(std::move(t));
            return Value();
        };
        add("after", [addTimer](Args& a) { return addTimer(a, false, "after"); });
        add("every", [addTimer](Args& a) { return addTimer(a, true, "every"); });

        // Dane
        engine.define("game", Value::map());
        add("save", [w](Args& a) {
            arity(a, 2, 2, "save");
            w->saveValue(toText(a[0], "save"), a[1]);
            return Value();
        });
        add("load", [w](Args& a) {
            arity(a, 1, 2, "load");
            return w->loadValue(toText(a[0], "load"), a.size() > 1 ? a[1] : Value());
        });

        // Losowość i pomocnicze
        add("random", [w](Args& a) {
            arity(a, 0, 2, "random");
            if (a.empty()) return Value(w->randomUnit());
            const double lo = a.size() == 2 ? toNumber(a[0], "random") : 0;
            const double hi = toNumber(a.back(), "random");
            return Value(lo + (hi - lo) * w->randomUnit());
        });
        add("random_int", [w](Args& a) {
            arity(a, 2, 2, "random_int");
            double lo = std::ceil(toNumber(a[0], "random_int")), hi = std::floor(toNumber(a[1], "random_int"));
            if (lo > hi) std::swap(lo, hi);
            return Value(std::min(hi, lo + std::floor(w->randomUnit() * (hi - lo + 1))));
        });
        add("choice", [w](Args& a) {
            arity(a, 1, 1, "choice");
            if (!a[0].isList()) throw ScriptError(std::string("choice: oczekiwano listy, otrzymano ") + a[0].typeName());
            const auto& list = *a[0].asList();
            if (list.empty()) throw ScriptError("choice: lista jest pusta");
            return list[std::min(list.size() - 1, size_t(w->randomUnit() * double(list.size())))];
        });
        add("distance", [](Args& a) {
            arity(a, 4, 4, "distance");
            return Value(std::hypot(toNumber(a[2], "distance") - toNumber(a[0], "distance"),
                                    toNumber(a[3], "distance") - toNumber(a[1], "distance")));
        });

        // Rysowanie w świecie
        add("draw_rect", [w](Args& a) {
            arity(a, 4, 5, "draw_rect");
            Canvas& c = drawing(*w, "draw_rect");
            const double ox = std::floor(w->cameraX - w->viewWidth() / 2.0 + w->shakeX + 0.5);
            const double oy = std::floor(w->cameraY - w->viewHeight() / 2.0 + w->shakeY + 0.5);
            const float x = float(coordinate(a[0], "draw_rect") - ox), y = float(coordinate(a[1], "draw_rect") - oy);
            c.fillRect({ x, y, coordinate(a[2], "draw_rect"), coordinate(a[3], "draw_rect") }, optionalColor(a, 4, "draw_rect"));
            return Value();
        });
        // draw_image(plik, x, y[, {w, h, frame, frame_width, frame_height, flip_x}]): x, y to lewy górny róg w świecie
        add("draw_image", [w](Args& a) {
            arity(a, 3, 4, "draw_image");
            Canvas& c = drawing(*w, "draw_image");
            const std::string path = toText(a[0], "draw_image");
            const double ox = std::floor(w->cameraX - w->viewWidth() / 2.0 + w->shakeX + 0.5);
            const double oy = std::floor(w->cameraY - w->viewHeight() / 2.0 + w->shakeY + 0.5);
            const float x = float(coordinate(a[1], "draw_image") - ox), y = float(coordinate(a[2], "draw_image") - oy);
            const Image* image = w->loadImage(path);
            if (!image) return Value(false);
            float width = -1, height = -1;
            int frame = 0, frameWidth = 0, frameHeight = 0;
            BlitOptions options;
            if (a.size() > 3 && !a[3].isNil())
            {
                if (!a[3].isMap()) throw ScriptError("draw_image: opcje to mapa {w, h, frame, frame_width, frame_height, flip_x}");
                for (const auto& kv : *a[3].asMap())
                {
                    if (kv.first == "w") width = coordinate(kv.second, "draw_image");
                    else if (kv.first == "h") height = coordinate(kv.second, "draw_image");
                    else if (kv.first == "frame") frame = toInt(kv.second, "draw_image");
                    else if (kv.first == "frame_width") frameWidth = toInt(kv.second, "draw_image");
                    else if (kv.first == "frame_height") frameHeight = toInt(kv.second, "draw_image");
                    else if (kv.first == "flip_x") options.flipX = toBool(kv.second, "draw_image");
                    else throw ScriptError("draw_image: nieznana opcja '" + kv.first + "'");
                }
            }
            Rect src{ 0, 0, float(image->width), float(image->height) };
            if (frameWidth > 0)
            {
                if (frameHeight <= 0) frameHeight = image->height;
                const int columns = std::max(1, image->width / frameWidth);
                const int count = columns * std::max(1, image->height / frameHeight);
                frame = ((frame % count) + count) % count;
                src = { float(frame % columns * frameWidth), float(frame / columns * frameHeight), float(frameWidth), float(frameHeight) };
            }
            if (width < 0) width = src.w;
            if (height < 0) height = src.h;
            c.blit(*image, src, { std::floor(x + 0.5f), std::floor(y + 0.5f), width, height }, options);
            return Value(true);
        });
        add("draw_circle", [w](Args& a) {
            arity(a, 3, 4, "draw_circle");
            Canvas& c = drawing(*w, "draw_circle");
            const double ox = std::floor(w->cameraX - w->viewWidth() / 2.0 + w->shakeX + 0.5);
            const double oy = std::floor(w->cameraY - w->viewHeight() / 2.0 + w->shakeY + 0.5);
            c.fillCircle(float(coordinate(a[0], "draw_circle") - ox), float(coordinate(a[1], "draw_circle") - oy),
                         std::min(coordinate(a[2], "draw_circle"), 5000.0f), optionalColor(a, 3, "draw_circle"));
            return Value();
        });
        add("draw_line", [w](Args& a) {
            arity(a, 4, 5, "draw_line");
            Canvas& c = drawing(*w, "draw_line");
            const double ox = std::floor(w->cameraX - w->viewWidth() / 2.0 + w->shakeX + 0.5);
            const double oy = std::floor(w->cameraY - w->viewHeight() / 2.0 + w->shakeY + 0.5);
            c.line(float(coordinate(a[0], "draw_line") - ox), float(coordinate(a[1], "draw_line") - oy),
                   float(coordinate(a[2], "draw_line") - ox), float(coordinate(a[3], "draw_line") - oy),
                   optionalColor(a, 4, "draw_line"));
            return Value();
        });
        add("draw_text", [w](Args& a) {
            arity(a, 3, 6, "draw_text");
            Canvas& c = drawing(*w, "draw_text");
            const double ox = std::floor(w->cameraX - w->viewWidth() / 2.0 + w->shakeX + 0.5);
            const double oy = std::floor(w->cameraY - w->viewHeight() / 2.0 + w->shakeY + 0.5);
            w->drawText(c, float(std::floor(coordinate(a[1], "draw_text") - ox)),
                        float(std::floor(coordinate(a[2], "draw_text") - oy)), a[0].toString(),
                        optionalColor(a, 3, "draw_text"), optionalSize(a, 4, "draw_text"),
                        optionalFont(*w, a, 5, "draw_text"));
            return Value();
        });

        // Rysowanie HUD (zawsze na wierzchu)
        add("ui_rect", [w](Args& a) {
            arity(a, 4, 5, "ui_rect");
            drawing(*w, "ui_rect");
            const Rect r{ coordinate(a[0], "ui_rect"), coordinate(a[1], "ui_rect"), coordinate(a[2], "ui_rect"),
                          coordinate(a[3], "ui_rect") };
            const Color color = optionalColor(a, 4, "ui_rect");
            if (w->hud.size() < 20000) w->hud.push_back([r, color](Canvas& c) { c.fillRect(r, color); });
            return Value();
        });
        add("ui_text", [w](Args& a) {
            arity(a, 3, 6, "ui_text");
            drawing(*w, "ui_text");
            const std::string text = a[0].toString();
            const float x = coordinate(a[1], "ui_text"), y = coordinate(a[2], "ui_text");
            const Color color = optionalColor(a, 3, "ui_text");
            const double size = optionalSize(a, 4, "ui_text");
            const std::string id = optionalFont(*w, a, 5, "ui_text");
            if (w->hud.size() < 20000)
                w->hud.push_back([w, text, x, y, color, size, id](Canvas& c) { w->drawText(c, x, y, text, color, size, id); });
            return Value();
        });

        // Czcionki i okno
        add("text_width", [w](Args& a) {
            arity(a, 1, 3, "text_width");
            return Value(double(w->textWidth(a[0].toString(), optionalSize(a, 1, "text_width"),
                                             optionalFont(*w, a, 2, "text_width"))));
        });
        add("fonts", [w](Args& a) {
            arity(a, 0, 0, "fonts");
            script::List list;
            for (const auto& id : w->fontIds()) list.push_back(Value(id));
            return Value::list(std::move(list));
        });
        add("set_fullscreen", [w](Args& a) {
            arity(a, 1, 1, "set_fullscreen");
            w->fullscreen = toBool(a[0], "set_fullscreen");
            if (w->ownsWindow) setFullscreen(w->fullscreen);
            return Value();
        });
        add("is_fullscreen", [w](Args& a) {
            arity(a, 0, 0, "is_fullscreen");
            return Value(w->ownsWindow ? isFullscreen() : w->fullscreen);
        });

        // Interfejs
        for (size_t t = 0; t < uiTypeNames().size(); t++)
        {
            const std::string type = uiTypeNames()[t];
            const std::string name = "ui_" + type;
            add(name.c_str(), [w, type, name](Args& a) {
                const char* n = name.c_str();
                arity(a, 1, 7, n);
                auto given = [&a](size_t i) { return a.size() > i && !a[i].isNil(); };
                Json description = Json::object();
                Json ui = Json::object();
                ui.set("type", type);
                description.set("name", toText(a[0], name));
                if (type == "image") { if (given(1)) ui.set("image", toText(a[1], name)); }
                else if ((type == "dropdown" || type == "list") && given(1) && a[1].isList())
                {
                    if (a[1].asList()->size() > MaxItems) throw ScriptError(name + ": zbyt wiele pozycji");
                    Json items = Json::array();
                    for (const Value& item : *a[1].asList()) items.push(shortText(item.toString(), name));
                    ui.set("items", items);
                }
                else if (given(1))
                {
                    Json text = Json::object();
                    text.set("value", a[1].toString());
                    description.set("text", text);
                }
                const char* keys[] = { "x", "y", "w", "h" };
                const double defaults[] = { 0, 0, 200, 44 };
                for (size_t i = 0; i < 4; i++)
                    description.set(keys[i], given(i + 2) ? toNumber(a[i + 2], name) : defaults[i]);
                if (given(6)) ui.set("anchor", toText(a[6], name));
                description.set("ui", ui);
                auto e = std::make_shared<Entity>();
                std::vector<Problem> problems;
                parseEntity(description, *e, problems);
                if (!problems.empty()) throw ScriptError(name + ": " + problems.front().message);
                return w->hostValue(w->spawn(e));
            });
        }
        add("ui_focus", [w](Args& a) {
            arity(a, 1, 1, "ui_focus");
            if (a[0].isNil()) { w->uiFocus(nullptr, false); return Value(); }
            EntityPtr target;
            for (const auto& e : w->entities)
            {
                if (!e->alive || !e->ui) continue;
                if (a[0].isString() ? e->name == a[0].asString() : a[0].isHost() && e->host == a[0].asHost())
                {
                    target = e;
                    break;
                }
            }
            if (!target) throw ScriptError("ui_focus: nie ma elementu interfejsu '" + a[0].toString() + "'");
            w->uiFocus(target, true);
            return Value();
        });
        add("ui_theme", [w](Args& a) {
            arity(a, 0, 1, "ui_theme");
            if (a.empty()) return Value(w->scene.uiTheme.empty() ? std::string("dark") : w->scene.uiTheme);
            const std::string theme = toText(a[0], "ui_theme");
            checkTheme(theme, "ui_theme");
            w->scene.uiTheme = theme;
            return Value();
        });
        add("paused", [w](Args& a) {
            arity(a, 0, 1, "paused");
            if (a.empty()) return Value(w->gamePaused);
            w->gamePaused = toBool(a[0], "paused");
            return Value();
        });

        // Dźwięk
        add("volume", [w](Args& a) {
            arity(a, 0, 1, "volume");
            if (a.empty()) return Value(w->mixer.volume());
            w->mixer.setVolume(toNumber(a[0], "volume"));
            return Value();
        });
        add("sfx", [w](Args& a) {
            arity(a, 1, 1, "sfx");
            const std::string name = toText(a[0], "sfx");
            if (!w->mixer.playEffect(name))
                throw ScriptError("sfx: nieznany dźwięk '" + name + "' (jump, coin, hit, explode, laser, powerup, click)");
            return Value();
        });
        // Dźwięki z plików projektu: sound("assets/skok.wav"[, głośność]), music("assets/muzyka.ogg"[, głośność, pętla])
        add("sound", [w](Args& a) {
            arity(a, 1, 2, "sound");
            const double volume = a.size() > 1 && !a[1].isNil() ? toNumber(a[1], "sound") : 1.0;
            w->playSound(toText(a[0], "sound"), volume, false, false);
            return Value();
        });
        add("music", [w](Args& a) {
            arity(a, 1, 3, "music");
            const double volume = a.size() > 1 && !a[1].isNil() ? toNumber(a[1], "music") : 1.0;
            const bool loop = a.size() > 2 && !a[2].isNil() ? toBool(a[2], "music") : true;
            w->playSound(toText(a[0], "music"), volume, loop, true);
            return Value();
        });
        add("stop_music", [w](Args& a) {
            arity(a, 0, 0, "stop_music");
            w->mixer.stopMusic();
            return Value();
        });
        add("music_playing", [w](Args& a) {
            arity(a, 0, 0, "music_playing");
            return Value(w->mixer.musicPlaying());
        });
        add("tone", [w](Args& a) {
            arity(a, 2, 3, "tone");
            const double hz = toNumber(a[0], "tone"), seconds = toNumber(a[1], "tone");
            const std::string wave = a.size() > 2 && !a[2].isNil() ? toText(a[2], "tone") : std::string("square");
            if (!w->mixer.playTone(hz, seconds, wave))
                throw ScriptError("tone: nieznana fala '" + wave + "' (sine, square, triangle, noise)");
            return Value();
        });
    }
}
