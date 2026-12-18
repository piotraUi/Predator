// Sieć w grze: gracze, wiadomości, replikowany stan i operacje platformy tylko dla serwera (patrz docs/engine2d-net.md).
// Ten sam skrypt działa u klienta i na serwerze; net_is_server() mówi, gdzie jest uruchamiany.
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
        constexpr size_t MaxNetBytes = 4096;      // jedna wiadomość lub stan
        constexpr int MaxQueued = 256;            // zaległe zdarzenia sieciowe na klatkę gry
        constexpr double InterpDelay = 0.1;       // klient pokazuje innych graczy 100 ms w przeszłości

        void arity(const Args& a, size_t min, size_t max, const char* name)
        {
            if (a.size() >= min && a.size() <= max) return;
            throw ScriptError(std::string(name) + ": zła liczba argumentów (oczekiwano " + std::to_string(min)
                              + (min == max ? "" : "-" + std::to_string(max)) + ", podano " + std::to_string(a.size()) + ")");
        }

        std::string text(const Value& v, const std::string& what)
        {
            if (!v.isString()) throw ScriptError(what + ": oczekiwano napisu, otrzymano " + v.typeName());
            return v.asString();
        }

        int playerId(const Value& v, const std::string& what)
        {
            if (!v.isNumber() || !std::isfinite(v.asNumber())) throw ScriptError(what + ": oczekiwano numeru gracza");
            return int(v.asNumber());
        }

        double number(const Value& v, const std::string& what)
        {
            if (!v.isNumber() || !std::isfinite(v.asNumber())) throw ScriptError(what + ": oczekiwano liczby");
            return v.asNumber();
        }

        Json checkedData(const Value& v, const std::string& what)
        {
            Json j = valueToJson(v);
            if (j.dump().size() > MaxNetBytes) throw ScriptError(what + ": dane są za duże (limit " + std::to_string(MaxNetBytes) + " bajtów)");
            return j;
        }

        // Liczbowe pola dwóch stanów mieszamy, resztę bierzemy z nowszego
        Json blend(const Json& a, const Json& b, double t)
        {
            if (!a.isObject() || !b.isObject()) return b;
            Json out = Json::object();
            for (const auto& m : b.members())
            {
                const Json& from = a[m.first];
                if (m.second.isNumber() && from.isNumber()) out.set(m.first, from.asNumber() + (m.second.asNumber() - from.asNumber()) * t);
                else out.set(m.first, m.second);
            }
            return out;
        }

        Value playerValue(const World::NetPlayer& p, const Json& state)
        {
            script::Map map;
            if (state.isObject())
                for (const auto& m : state.members()) map[m.first] = jsonToValue(m.second);
            map["id"] = Value(p.id);
            map["name"] = Value(p.name);
            return Value::map(std::move(map));
        }
    }

    void World::netRequireServer(const char* what) const
    {
        if (!netServer)
            throw ScriptError(std::string(what) + ": tę funkcję może wywołać tylko skrypt działający na serwerze gry "
                              "(sprawdź net_is_server()). Klient nie ma uprawnień do monet, odznak ani zapisu danych.");
    }

    // ---- kontrola ruchu (serwer) i uzgadnianie korekt (klient) ----

    void World::netLoadMovement(const Json& j)
    {
        netMove = NetMovement{};
        if (!j.isObject()) return;
        netMove.maxSpeed = std::clamp(j["maxSpeed"].asNumber(0), 0.0, 1e6);
        netMove.teleport = std::clamp(j["teleport"].asNumber(0), 0.0, 1e7);
        netMove.burst = std::clamp(j["burst"].asNumber(0.6), 0.05, 5.0);
        netMove.tolerance = std::clamp(j["tolerance"].asNumber(12), 0.0, 1e4);
        if (j["bounds"].isArray() && j["bounds"].size() == 4)
        {
            netMove.bounds = true;
            netMove.x1 = j["bounds"].at(0).asNumber();
            netMove.y1 = j["bounds"].at(1).asNumber();
            netMove.x2 = j["bounds"].at(2).asNumber();
            netMove.y2 = j["bounds"].at(3).asNumber();
            if (netMove.x2 < netMove.x1) std::swap(netMove.x1, netMove.x2);
            if (netMove.y2 < netMove.y1) std::swap(netMove.y1, netMove.y2);
        }
        if (j["fields"].isArray() && j["fields"].size() == 2 && j["fields"].at(0).isString() && j["fields"].at(1).isString())
        {
            netMove.xField = j["fields"].at(0).asString().substr(0, 24);
            netMove.yField = j["fields"].at(1).asString().substr(0, 24);
        }
        netMove.entity = j["entity"].asString().substr(0, 80);
    }

    void World::netServerCorrect(NetPlayer& p, double x, double y, const std::string& reason, double fromX, double fromY, int seq, bool absolute)
    {
        if (!net) return;
        Json a = Json::object();
        a.set("id", p.id).set("x", x).set("y", y).set("fromX", fromX).set("fromY", fromY).set("seq", seq).set("reason", reason).set("absolute", absolute);
        // nazwy pól stanu z pozycją: serwer platformy poprawia je też w stanie, który rozsyła innym graczom
        a.set("xf", netMove.xField).set("yf", netMove.yField);
        net->serverCall("correct", a);
    }

    // Stan od klienta trafia do reszty graczy dopiero po sprawdzeniu: za szybki ruch jest przycinany do tego, na co klient
    // miał zapas (worek pikseli rośnie z czasem), teleport jest odrzucany, a pozycja poza granicami cofana.
    void World::netValidate(NetPlayer& p, Json& state)
    {
        const Json& jx = state[netMove.xField];
        const Json& jy = state[netMove.yField];
        p.lastSeq = state["seq"].asInt(p.lastSeq);
        if (!jx.isNumber() || !jy.isNumber()) return;
        const double reportedX = jx.asNumber(), reportedY = jy.asNumber();
        double nx = reportedX, ny = reportedY;
        std::string reason;
        const double cap = netMove.maxSpeed * netMove.burst + netMove.tolerance;
        if (netMove.bounds)
        {
            nx = std::clamp(nx, netMove.x1, netMove.x2);
            ny = std::clamp(ny, netMove.y1, netMove.y2);
            if (nx != reportedX || ny != reportedY) reason = "bounds";
        }
        if (!p.hasPos)
        {
            p.hasPos = true;
            p.budget = cap;
        }
        else if (netMove.maxSpeed > 0)
        {
            const double dist = std::hypot(nx - p.px, ny - p.py);
            const double teleport = netMove.teleport > 0 ? netMove.teleport : std::max(300.0, netMove.maxSpeed * 1.5);
            if (dist > teleport)
            {
                nx = p.px;
                ny = p.py;
                reason = "teleport";
            }
            else if (dist > p.budget)
            {
                const double k = dist > 1e-9 ? p.budget / dist : 0.0;
                nx = p.px + (nx - p.px) * k;
                ny = p.py + (ny - p.py) * k;
                p.budget = 0;
                reason = "speed";
            }
            else p.budget -= dist;
        }
        p.px = nx;
        p.py = ny;
        if (reason.empty()) return;
        p.violations++;
        state.set(netMove.xField, nx).set(netMove.yField, ny);
        netServerCorrect(p, nx, ny, reason, reportedX, reportedY, p.lastSeq, false);
        Json info = Json::object();
        info.set("reason", reason).set("x", reportedX).set("y", reportedY).set("accepted_x", nx).set("accepted_y", ny).set("count", p.violations);
        netQueue.push_back({ 3, reason, info, p.id });
    }

    // Klient: korekta dotyczy stanu o numerze seq. Przesunięcie (serwer minus to, co wysłaliśmy w tym stanie) dodajemy do bieżącej pozycji,
    // więc ruch wykonany od tamtej pory nie przepada. Korekty starszych stanów niż ostatnia zastosowana są nieaktualne i ignorowane.
    void World::netApplyCorrection(const Json& c)
    {
        if (netServer || !net) return;
        const int seq = c["seq"].asInt();
        const bool absolute = c["absolute"].asBool(false);
        if (!absolute && seq <= netCorrectionFloor) return;
        const double tx = c["x"].asNumber(), ty = c["y"].asNumber();
        double dx = 0, dy = 0;
        const double curX = netMyState[netMove.xField].asNumber(tx), curY = netMyState[netMove.yField].asNumber(ty);
        double fromX = curX, fromY = curY;
        if (!absolute)
        {
            bool found = false;
            for (const auto& s : netSentStates)
                if (int(s[0]) == seq) { fromX = s[1]; fromY = s[2]; found = true; }
            if (!found) { fromX = curX; fromY = curY; }
        }
        dx = tx - fromX;
        dy = ty - fromY;
        if (dx == 0 && dy == 0) return;
        netCorrectionFloor = netSeq;
        Json state = netMyState;
        state.set(netMove.xField, curX + dx).set(netMove.yField, curY + dy);
        netMyState = state;
        netStateDirty = true;
        // obiekt gracza (project.json: net.movement.entity: nazwa albo znacznik) wraca razem z korektą
        if (!netMove.entity.empty())
            for (const EntityPtr& e : entities)
                if (e->alive && (e->name == netMove.entity || e->hasTag(netMove.entity)))
                {
                    e->x += dx;
                    e->y += dy;
                    e->vx = e->vy = 0;
                    e->lastX = e->x;
                    e->lastY = e->y;
                    break;
                }
        Json info = Json::object();
        info.set("dx", dx).set("dy", dy).set("x", curX + dx).set("y", curY + dy).set("reason", c["reason"].asString()).set("absolute", absolute);
        if (netQueue.size() < 512) netQueue.push_back({ 4, c["reason"].asString(), info, 0 });
    }

    void World::netStep(double dt)
    {
        netClock += dt;
        netSentWindow += dt;
        if (netSentWindow >= 1.0) { netSentWindow = 0; netSent = 0; }
        if (netServer && netMove.maxSpeed > 0)
        {
            const double cap = netMove.maxSpeed * netMove.burst + netMove.tolerance;
            for (auto& kv : netPlayers) kv.second.budget = std::min(cap, kv.second.budget + netMove.maxSpeed * dt);
        }
        if (net && !netServer && netStateDirty && netClock - netStateSent >= 1.0 / 15)
        {
            // numer stanu (seq) pozwala uzgodnić korektę serwera z ruchem wykonanym po wysłaniu
            Json state = netMyState;
            state.set("seq", ++netSeq);
            netSentStates.push_back({ double(netSeq), netMyState[netMove.xField].asNumber(), netMyState[netMove.yField].asNumber() });
            while (netSentStates.size() > 64) netSentStates.pop_front();
            net->setState(state);
            netStateSent = netClock;
            netStateDirty = false;
        }
        int handled = 0;
        while (!netQueue.empty() && handled++ < MaxQueued && !interrupted())
        {
            NetEvent e = std::move(netQueue.front());
            netQueue.erase(netQueue.begin());
            if (e.kind == 0) invokeScene("on_net", { Value(e.name), jsonToValue(e.data), Value(e.from) });
            else if (e.kind == 3)
            {
                const auto it = netPlayers.find(e.from);
                if (it != netPlayers.end()) invokeScene("on_net_violation", { playerValue(it->second, it->second.state), jsonToValue(e.data) });
            }
            else if (e.kind == 4) invokeScene("on_net_correct", { jsonToValue(e.data) });
            else
            {
                const auto it = netPlayers.find(e.from);
                NetPlayer p = it != netPlayers.end() ? it->second : NetPlayer{ e.from, e.name, Json::object(), {}, Json::object() };
                invokeScene(e.kind == 1 ? "on_player_join" : "on_player_leave", { playerValue(p, p.state) });
                if (e.kind == 2) netPlayers.erase(e.from); // dane wychodzącego gracza są dostępne do końca on_player_leave
            }
        }
    }

    void registerNetApi(World& world, script::Engine& engine)
    {
        World* w = &world;
        auto add = [w, &engine](const char* name, script::NativeFn fn) {
            engine.define(name, Value::native(name, [w, fn = std::move(fn)](Args& a) {
                w->checkBudget();
                return fn(a);
            }));
        };

        add("net_is_server", [w](Args& a) { arity(a, 0, 0, "net_is_server"); return Value(w->netServer); });
        add("net_connected", [w](Args& a) { arity(a, 0, 0, "net_connected"); return Value(w->net != nullptr); });

        add("net_me", [w](Args& a) {
            arity(a, 0, 0, "net_me");
            if (w->netServer || !w->net) return Value();
            World::NetPlayer me;
            me.id = w->netMe;
            me.name = w->netMeName;
            return playerValue(me, w->netMyState);
        });

        // wszyscy gracze (u klienta także ja)
        add("net_players", [w](Args& a) {
            arity(a, 0, 0, "net_players");
            script::List list;
            for (const auto& kv : w->netPlayers)
                list.push_back(playerValue(kv.second, kv.first == w->netMe && !w->netServer ? w->netMyState : kv.second.state));
            return Value::list(std::move(list));
        });
        add("net_player", [w](Args& a) {
            arity(a, 1, 1, "net_player");
            const auto it = w->netPlayers.find(playerId(a[0], "net_player"));
            if (it == w->netPlayers.end()) return Value();
            return playerValue(it->second, it->second.state);
        });

        // inni gracze z wygładzonym ruchem (klient pokazuje ich 100 ms w przeszłości)
        add("net_remote_players", [w](Args& a) {
            arity(a, 0, 0, "net_remote_players");
            script::List list;
            const double at = w->netClock - InterpDelay;
            for (const auto& kv : w->netPlayers)
            {
                if (kv.first == w->netMe && !w->netServer) continue;
                const World::NetPlayer& p = kv.second;
                Json state = p.state;
                if (!w->netServer && p.history.size() >= 2)
                {
                    for (size_t i = 1; i < p.history.size(); i++)
                    {
                        const auto& s0 = p.history[i - 1];
                        const auto& s1 = p.history[i];
                        if (at >= s0.t && at <= s1.t)
                        {
                            const double span = s1.t - s0.t;
                            state = blend(s0.state, s1.state, span > 1e-6 ? (at - s0.t) / span : 1.0);
                            break;
                        }
                    }
                    // brak nowszego stanu: krótko ekstrapolujemy ruch (do 200 ms), żeby gracz nie stawał w miejscu przy lagu
                    const auto& s0 = p.history[p.history.size() - 2];
                    const auto& s1 = p.history.back();
                    const double span = s1.t - s0.t;
                    if (at > s1.t && span > 1e-3) state = blend(s0.state, s1.state, 1.0 + std::min(at - s1.t, 0.2) / span);
                }
                list.push_back(playerValue(p, state));
            }
            return Value::list(std::move(list));
        });

        // pokój: nazwa, kod, gospodarz (host = numer gracza), limit graczy
        add("net_room", [w](Args& a) {
            arity(a, 0, 0, "net_room");
            return w->net ? jsonToValue(w->netRoom) : Value();
        });
        add("net_host", [w](Args& a) { arity(a, 0, 0, "net_host"); return w->netHost ? Value(w->netHost) : Value(); });
        add("net_is_host", [w](Args& a) { arity(a, 0, 0, "net_is_host"); return Value(!w->netServer && w->net && w->netHost != 0 && w->netHost == w->netMe); });

        // kontrola ruchu (serwer): net_set_movement({max_speed: 250, teleport: 300, burst: 0.6, tolerance: 12, bounds: [x1, y1, x2, y2], fields: ["x", "y"], entity: "Gracz"})
        add("net_set_movement", [w](Args& a) {
            arity(a, 0, 1, "net_set_movement");
            w->netRequireServer("net_set_movement");
            if (a.empty() || a[0].isNil()) { w->netMove = World::NetMovement{}; return Value(); }
            if (!a[0].isMap()) throw ScriptError("net_set_movement: oczekiwano mapy {max_speed: 250, bounds: [0, 0, 640, 360]}");
            Json j = Json::object();
            for (const auto& kv : *a[0].asMap())
            {
                const std::string& k = kv.first;
                const std::string name = k == "max_speed" ? "maxSpeed" : k;
                if (name != "maxSpeed" && name != "teleport" && name != "burst" && name != "tolerance" && name != "bounds" && name != "fields" && name != "entity")
                    throw ScriptError("net_set_movement: nieznana opcja '" + k + "' (max_speed, teleport, burst, tolerance, bounds, fields, entity)");
                j.set(name, valueToJson(kv.second));
            }
            w->netLoadMovement(j);
            return Value();
        });
        // serwer: ustaw pozycję gracza (teleport z autorytetu: odrodzenie, portal); klient dostaje ją jako korektę
        add("net_correct", [w](Args& a) {
            arity(a, 3, 4, "net_correct");
            w->netRequireServer("net_correct");
            const auto it = w->netPlayers.find(playerId(a[0], "net_correct"));
            if (it == w->netPlayers.end()) return Value(false);
            World::NetPlayer& p = it->second;
            const double x = number(a[1], "net_correct"), y = number(a[2], "net_correct");
            p.hasPos = true;
            p.px = x;
            p.py = y;
            p.budget = w->netMove.maxSpeed * w->netMove.burst + w->netMove.tolerance;
            p.state.set(w->netMove.xField, x).set(w->netMove.yField, y);
            w->netServerCorrect(p, x, y, a.size() > 3 ? text(a[3], "net_correct") : std::string("script"), x, y, p.lastSeq, true);
            return Value(true);
        });
        add("net_violations", [w](Args& a) {
            arity(a, 1, 1, "net_violations");
            w->netRequireServer("net_violations");
            const auto it = w->netPlayers.find(playerId(a[0], "net_violations"));
            return Value(it == w->netPlayers.end() ? 0.0 : double(it->second.violations));
        });

        // własny publiczny stan gracza, replikowany do pozostałych (np. x, y, animacja, kolor)
        add("net_set_state", [w](Args& a) {
            arity(a, 1, 1, "net_set_state");
            if (!a[0].isMap()) throw ScriptError("net_set_state: oczekiwano mapy {x=..., y=...}");
            const Json state = checkedData(a[0], "net_set_state");
            if (w->netServer) return Value();
            if (state.dump() != w->netMyState.dump())
            {
                w->netMyState = state;
                w->netStateDirty = true;
            }
            return Value();
        });

        // klient: do serwera; serwer: do wszystkich graczy
        add("net_send", [w](Args& a) {
            arity(a, 1, 2, "net_send");
            const std::string name = text(a[0], "net_send");
            if (name.empty() || name.size() > 40) throw ScriptError("net_send: nazwa wiadomości ma mieć od 1 do 40 znaków");
            const Json data = a.size() > 1 ? checkedData(a[1], "net_send") : Json();
            if (!w->net) return Value(false);
            if (w->netSent >= 60) return Value(false); // limit wysyłania: 60 wiadomości na sekundę
            w->netSent++;
            w->net->send(name, data, -1);
            return Value(true);
        });
        add("net_send_to", [w](Args& a) {
            arity(a, 2, 3, "net_send_to");
            w->netRequireServer("net_send_to");
            const std::string name = text(a[1], "net_send_to");
            if (name.empty() || name.size() > 40) throw ScriptError("net_send_to: nazwa wiadomości ma mieć od 1 do 40 znaków");
            const int id = playerId(a[0], "net_send_to");
            if (!w->netPlayers.count(id)) return Value(false);
            if (w->netSent >= 600) return Value(false);
            w->netSent++;
            w->net->send(name, a.size() > 2 ? checkedData(a[2], "net_send_to") : Json(), id);
            return Value(true);
        });

        // ---- tylko serwer: ekonomia i dane gry ----
        add("give_coins", [w](Args& a) {
            arity(a, 2, 2, "give_coins");
            w->netRequireServer("give_coins");
            const int id = playerId(a[0], "give_coins");
            const double n = std::floor(number(a[1], "give_coins"));
            if (n < 1 || n > 1000) throw ScriptError("give_coins: liczba monet ma być od 1 do 1000");
            if (!w->netPlayers.count(id)) return Value(false);
            Json args = Json::object();
            args.set("id", id).set("amount", n);
            w->net->serverCall("coins", args);
            return Value(true);
        });
        add("give_badge", [w](Args& a) {
            arity(a, 2, 2, "give_badge");
            w->netRequireServer("give_badge");
            const int id = playerId(a[0], "give_badge");
            const std::string badge = text(a[1], "give_badge");
            if (badge.empty() || badge.size() > 40) throw ScriptError("give_badge: identyfikator odznaki ma mieć od 1 do 40 znaków");
            if (!w->netPlayers.count(id)) return Value(false);
            Json args = Json::object();
            args.set("id", id).set("badge", badge);
            w->net->serverCall("badge", args);
            return Value(true);
        });
        add("player_get", [w](Args& a) {
            arity(a, 2, 3, "player_get");
            w->netRequireServer("player_get");
            const auto it = w->netPlayers.find(playerId(a[0], "player_get"));
            const std::string key = text(a[1], "player_get");
            if (it == w->netPlayers.end() || !it->second.data.has(key)) return a.size() > 2 ? a[2] : Value();
            return jsonToValue(it->second.data[key]);
        });
        add("player_set", [w](Args& a) {
            arity(a, 3, 3, "player_set");
            w->netRequireServer("player_set");
            const int id = playerId(a[0], "player_set");
            const auto it = w->netPlayers.find(id);
            if (it == w->netPlayers.end()) return Value(false);
            const std::string key = text(a[1], "player_set");
            if (key.empty() || key.size() > 40) throw ScriptError("player_set: klucz ma mieć od 1 do 40 znaków");
            Json data = it->second.data;
            data.set(key, checkedData(a[2], "player_set"));
            if (data.dump().size() > 16384) throw ScriptError("player_set: zapisane dane gracza są za duże (limit 16 KB)");
            it->second.data = data;
            Json args = Json::object();
            args.set("id", id).set("data", data);
            w->net->serverCall("player_data", args);
            return Value(true);
        });
        add("global_get", [w](Args& a) {
            arity(a, 1, 2, "global_get");
            w->netRequireServer("global_get");
            const std::string key = text(a[0], "global_get");
            if (!w->netGlobal.has(key)) return a.size() > 1 ? a[1] : Value();
            return jsonToValue(w->netGlobal[key]);
        });
        add("global_set", [w](Args& a) {
            arity(a, 2, 2, "global_set");
            w->netRequireServer("global_set");
            const std::string key = text(a[0], "global_set");
            if (key.empty() || key.size() > 40) throw ScriptError("global_set: klucz ma mieć od 1 do 40 znaków");
            Json data = w->netGlobal;
            data.set(key, checkedData(a[1], "global_set"));
            if (data.dump().size() > 65536) throw ScriptError("global_set: dane gry są za duże (limit 64 KB)");
            w->netGlobal = data;
            Json args = Json::object();
            args.set("data", data);
            w->net->serverCall("global_data", args);
            return Value(true);
        });
        auto score = [w, add](const char* name, const char* op) {
            add(name, [w, name, op](Args& a) {
                arity(a, 3, 3, name);
                w->netRequireServer(name);
                const std::string board = text(a[0], name);
                if (board.empty() || board.size() > 30) throw ScriptError(std::string(name) + ": nazwa tabeli ma mieć od 1 do 30 znaków");
                const int id = playerId(a[1], name);
                if (!w->netPlayers.count(id)) return Value(false);
                Json args = Json::object();
                args.set("board", board).set("id", id).set("op", op).set("value", std::clamp(number(a[2], name), -1e9, 1e9));
                w->net->serverCall("score", args);
                return Value(true);
            });
        };
        score("score_add", "add");
        score("score_set", "set");
        score("score_max", "max");
        add("kick_player", [w](Args& a) {
            arity(a, 1, 2, "kick_player");
            w->netRequireServer("kick_player");
            const int id = playerId(a[0], "kick_player");
            if (!w->netPlayers.count(id)) return Value(false);
            Json args = Json::object();
            args.set("id", id).set("reason", a.size() > 1 ? text(a[1], "kick_player") : std::string());
            w->net->serverCall("kick", args);
            return Value(true);
        });
        add("net_chat", [w](Args& a) {
            arity(a, 1, 1, "net_chat");
            w->netRequireServer("net_chat");
            Json args = Json::object();
            args.set("text", text(a[0], "net_chat"));
            w->net->serverCall("chat", args);
            return Value();
        });
    }
}
