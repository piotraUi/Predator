// Serwer gry w WebAssembly (Node): ta sama gra co u klienta, ale bez okna i rysowania, jako autorytet dla ekonomii
// i danych (give_coins, give_badge, player_set, score_add...). Pokój Colyseus w Node (server/src/rooms/WnRoom.ts) ładuje
// ten moduł, przekazuje graczy, ich stan i wiadomości, a odbiera wyniki przez wn_srv_emit. Patrz docs/engine2d-net.md.
#include "wn/json.h"
#include "wn/runtime.h"
#include "wn/util.h"

#include <emscripten.h>
#include <cstdlib>
#include <algorithm>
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
    // informacje o pokoju (nazwa, kod, gospodarz, limit): net_room(), net_host()
    EMSCRIPTEN_KEEPALIVE void wn_srv_room(const char* json)
    {
        if (server && server->game) server->game->netRoom(parse(json));
    }
    EMSCRIPTEN_KEEPALIVE int wn_srv_has_errors() { return server && server->game && server->game->hasErrors() ? 1 : 0; }
}

// ---- narzędzia dla asystenta AI i MCP: sprawdzenie projektu i uruchomienie bez okna (z wejściem i zrzutem ekranu) ----
namespace
{
    std::string toolOut;

    bool unpackForTool(const char* pack, std::string& error)
    {
        removeTree("/tool");
        return unpackToDirectory(pack ? pack : "", "/tool", error);
    }

    const char* finish(const Json& j)
    {
        toolOut = j.dump();
        return toolOut.c_str();
    }

    Json failure(const std::string& message)
    {
        Json j = Json::object();
        j.set("ok", false).set("error", message);
        return j;
    }
}

extern "C"
{
    // JSON: {ok, diagnostics:[{file,line,message,error}]}
    EMSCRIPTEN_KEEPALIVE const char* wn_tool_check(const char* pack)
    {
        std::string error;
        if (!unpackForTool(pack, error)) return finish(failure("Uszkodzona paczka gry: " + error));
        Json list = Json::array();
        bool anyError = false;
        for (const Diagnostic& d : checkProject("/tool"))
        {
            Json j = Json::object();
            j.set("file", d.file).set("line", d.line).set("message", d.message).set("error", d.isError);
            list.push(j);
            anyError |= d.isError;
        }
        Json out = Json::object();
        out.set("ok", !anyError).set("diagnostics", list);
        return finish(out);
    }

    // inputs: [{"from":0,"to":60,"keys":["right"],"mouse":[x,y],"down":true}]; wynik: {ok,error,frames,log,state,png(base64)}
    EMSCRIPTEN_KEEPALIVE const char* wn_tool_run(const char* pack, int frames, const char* inputsJson, const char* scene, int screenshot)
    {
        std::string error;
        if (!unpackForTool(pack, error)) return finish(failure("Uszkodzona paczka gry: " + error));
        std::vector<HeadlessInput> inputs;
        const Json in = parse(inputsJson);
        for (const Json& item : in.items())
        {
            HeadlessInput h;
            h.fromFrame = item["from"].asInt(0);
            h.toFrame = item["to"].asInt(frames);
            for (const Json& k : item["keys"].items()) h.keys.push_back(k.asString());
            if (item["mouse"].isArray() && item["mouse"].size() == 2)
            {
                h.mouseX = item["mouse"].at(0).asInt(-1);
                h.mouseY = item["mouse"].at(1).asInt(-1);
            }
            h.mouseDown = item["down"].asBool(false);
            inputs.push_back(h);
        }
        const HeadlessResult r = runHeadless("/tool", std::clamp(frames, 1, 3600), inputs, scene ? scene : "", 1);
        Json out = Json::object();
        out.set("ok", r.ok).set("frames", r.framesRun);
        if (!r.error.empty()) out.set("error", r.error);
        Json log = Json::array();
        for (const LogLine& l : r.log)
        {
            Json j = Json::object();
            j.set("text", l.text).set("error", l.isError);
            log.push(j);
            if (log.size() >= 200) break;
        }
        out.set("log", log).set("state", r.state);
        if (screenshot && !r.screen.empty()) out.set("png", base64Encode(encodePng(r.screen)));
        return finish(out);
    }
}

int main() { return 0; }
