// Serwer gry w WebAssembly (Node): ta sama gra co u klienta, ale bez okna i rysowania, jako autorytet dla ekonomii
// i danych (give_coins, give_badge, player_set, score_add...). Pokój Colyseus w Node (server/src/rooms/WnRoom.ts) ładuje
// ten moduł, przekazuje graczy, ich stan i wiadomości, a odbiera wyniki przez wn_srv_emit. Patrz docs/engine2d-net.md.
#include "wn/json.h"
#include "wn/runtime.h"
#include "wn/util.h"

#include <emscripten.h>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>

namespace wn::runtime { bool& memorySaveMode(); }

EM_JS(void, wn_js_srv_emit, (const char* type, const char* payload), {
    if (Module['onWnServer']) Module['onWnServer'](UTF8ToString(type), UTF8ToString(payload));
});

namespace
{
    using namespace wn;
    using namespace wn::runtime;

    void emit(const std::string& type, const Json& payload) { wn_js_srv_emit(type.c_str(), payload.dump().c_str()); }

    struct ServerNet : NetHost
    {
        void send(const std::string& name, const Json& data, int target) override
        {
            Json j = Json::object();
            j.set("name", name).set("data", data).set("target", target);
            emit("send", j);
        }
        void setState(const Json&) override {}
        void serverCall(const std::string& kind, const Json& args) override { emit(kind, args); }
    };

    struct Server
    {
        ServerNet net;
        std::unique_ptr<Game> game;
        std::string error;
    };
    Server* server = nullptr;

    void drainLog()
    {
        if (!server || !server->game) return;
        for (const LogLine& line : server->game->log())
        {
            Json j = Json::object();
            j.set("text", line.text).set("error", line.isError);
            emit("log", j);
        }
        server->game->clearLog();
    }

    Json parse(const char* text)
    {
        Json j;
        std::string error;
        if (!text || !Json::parse(text, j, error)) return Json();
        return j;
    }
}

extern "C"
{
    // Wczytuje grę z paczki projektu (JSON). 1 = ok, 0 = błąd (wn_srv_error).
    EMSCRIPTEN_KEEPALIVE int wn_srv_start(const char* pack)
    {
        delete server;
        server = new Server;
        wn::runtime::memorySaveMode() = true; // serwer nie zapisuje plików; dane trwałe idą przez player_set / global_set
        std::string error;
        removeTree("/game");
        if (!unpackToDirectory(pack, "/game", error))
        {
            server->error = "Uszkodzona paczka gry: " + error;
            return 0;
        }
        server->game = std::make_unique<Game>();
        server->game->netAttach(&server->net, true, 0, "serwer");
        if (!server->game->load("/game", error))
        {
            server->error = error;
            drainLog();
            return 0;
        }
        drainLog();
        return 1;
    }

    EMSCRIPTEN_KEEPALIVE const char* wn_srv_error() { return server ? server->error.c_str() : "serwer nie został uruchomiony"; }

    EMSCRIPTEN_KEEPALIVE void wn_srv_tick(double dt)
    {
        if (!server || !server->game) return;
        server->game->update(InputState(), float(dt));
        drainLog();
    }

    EMSCRIPTEN_KEEPALIVE void wn_srv_join(int id, const char* name)
    {
        if (server && server->game) server->game->netPlayerJoin(id, name ? name : "");
    }
    EMSCRIPTEN_KEEPALIVE void wn_srv_leave(int id)
    {
        if (server && server->game) server->game->netPlayerLeave(id);
    }
    EMSCRIPTEN_KEEPALIVE void wn_srv_state(int id, const char* json)
    {
        if (server && server->game) server->game->netPlayerState(id, parse(json));
    }
    EMSCRIPTEN_KEEPALIVE void wn_srv_message(int id, const char* name, const char* json)
    {
        if (server && server->game && name) server->game->netMessage(name, parse(json), id);
    }
    // id 0 = dane całej gry, inaczej dane gracza (wołać po wn_srv_join)
    EMSCRIPTEN_KEEPALIVE void wn_srv_persisted(int id, const char* json)
    {
        if (server && server->game) server->game->netPersisted(id, parse(json));
    }
    EMSCRIPTEN_KEEPALIVE int wn_srv_has_errors() { return server && server->game && server->game->hasErrors() ? 1 : 0; }
}

int main() { return 0; }
