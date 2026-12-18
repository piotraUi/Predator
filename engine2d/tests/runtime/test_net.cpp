// Testy sieci w grze: serwer i dwóch klientów w jednym procesie, połączeni pętlą zwrotną (bez prawdziwej sieci).
#include "wn/test.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include <filesystem>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>

using namespace wn;
using namespace wn::runtime;

namespace
{
    struct Call { std::string kind; Json args; };

    // Serwer i klienci rozmawiają przez wspólną kolejkę; serverCall trafia do 'calls' (tak jak do Node w produkcji)
    struct Hub
    {
        Game server;
        std::map<int, std::unique_ptr<Game>> clients;
        std::vector<Call> calls;
        struct ServerHost : NetHost
        {
            Hub& hub;
            explicit ServerHost(Hub& h) : hub(h) {}
            void send(const std::string& name, const Json& data, int target) override
            {
                for (auto& c : hub.clients)
                    if (target < 0 || target == c.first) c.second->netMessage(name, data, 0);
            }
            void setState(const Json&) override {}
            void serverCall(const std::string& kind, const Json& args) override { hub.calls.push_back({ kind, args }); }
        } serverHost{ *this };
        struct ClientHost : NetHost
        {
            Hub& hub;
            int id;
            ClientHost(Hub& h, int i) : hub(h), id(i) {}
            void send(const std::string& name, const Json& data, int) override
            {
                hub.pending.push_back([this, name, data] { hub.server.netMessage(name, data, id); });
            }
            void setState(const Json& state) override
            {
                hub.pending.push_back([this, state] {
                    hub.server.netPlayerState(id, state);
                    for (auto& c : hub.clients)
                        if (c.first != id) c.second->netPlayerState(id, state);
                });
            }
            void serverCall(const std::string&, const Json&) override {}
        };
        std::map<int, std::string> names;
        std::vector<std::function<void()>> pending;
        std::vector<std::unique_ptr<ClientHost>> hosts;

        bool load(const std::string& dir)
        {
            std::string error;
            if (!server.load(dir, error)) return false;
            server.netAttach(&serverHost, true, 0, "serwer");
            return true;
        }
        Game& join(const std::string& dir, int id, const std::string& name)
        {
            auto game = std::make_unique<Game>();
            std::string error;
            if (!game->load(dir, error)) std::printf("  load: %s\n", error.c_str());
            names[id] = name;
            hosts.push_back(std::make_unique<ClientHost>(*this, id));
            game->netAttach(hosts.back().get(), false, id, name);
            for (auto& other : clients)
            {
                game->netPlayerJoin(other.first, names[other.first]);
                other.second->netPlayerJoin(id, name);
            }
            game->netPlayerJoin(id, name);
            server.netPlayerJoin(id, name);
            Game& ref = *game;
            clients[id] = std::move(game);
            return ref;
        }
        void tick(int frames = 1)
        {
            for (int i = 0; i < frames; i++)
            {
                for (auto& fn : std::exchange(pending, {})) fn();
                server.update(InputState(), 1.0f / 60);
                for (auto& c : clients) c.second->update(InputState(), 1.0f / 60);
            }
        }
        bool hasError() const
        {
            if (server.hasErrors()) return true;
            for (auto& c : clients) if (c.second->hasErrors()) return true;
            return false;
        }
        std::string errors() const
        {
            std::string out;
            for (const auto& l : server.log()) if (l.isError) out += "serwer: " + l.text + "\n";
            for (auto& c : clients) for (const auto& l : c.second->log()) if (l.isError) out += "klient: " + l.text + "\n";
            return out;
        }
    };

    std::string project(const std::string& name, const std::string& script)
    {
        const std::string dir = joinPath((std::filesystem::temp_directory_path() / "waternelo-test-net").u8string(), name);
        removeTree(dir);
        writeText(joinPath(dir, "project.json"), "{\"name\":\"N\",\"width\":320,\"height\":180}");
        writeText(joinPath(dir, "scenes/main.scene.json"), "{\"script\":\"scripts/scene.wl\",\"entities\":[]}");
        writeText(joinPath(dir, "scripts/scene.wl"), script);
        return dir;
    }

    const Json* findCall(const Hub& hub, const std::string& kind, size_t nth = 0)
    {
        size_t seen = 0;
        for (const Call& c : hub.calls)
            if (c.kind == kind && seen++ == nth) return &c.args;
        return nullptr;
    }
    size_t countCalls(const Hub& hub, const std::string& kind)
    {
        size_t n = 0;
        for (const Call& c : hub.calls) n += c.kind == kind;
        return n;
    }
}

WN_TEST(net_server_awards_and_client_cannot)
{
    const std::string dir = project("economy", R"(
var got = 0
func on_net(name, data, from) {
  if net_is_server() {
    if name == "collect" {
      give_coins(from, 5)
      give_badge(from, "pierwsza")
      score_add("monety", from, 1)
      net_send_to(from, "ok", { coins: 5 })
    }
  } else {
    if name == "ok" { game.coins = data.coins }
  }
}
func update(dt) {
  if not net_is_server() and net_connected() and game.try_cheat == true {
    game.try_cheat = false
    give_coins(1, 99999)
  }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.join(dir, 1, "Ala");
    hub.join(dir, 2, "Olek");
    hub.tick(3);
    // klient wysyła zdarzenie, serwer przyznaje nagrodę
    hub.clients[1]->netMessage("collect", Json(), 0);          // nic: to wiadomość DO klienta, nie do serwera
    hub.server.netMessage("collect", Json(), 1);
    hub.tick(3);
    CHECK(countCalls(hub, "coins") == 1);
    CHECK(findCall(hub, "coins") && (*findCall(hub, "coins"))["amount"].asInt() == 5 && (*findCall(hub, "coins"))["id"].asInt() == 1);
    CHECK(findCall(hub, "badge") && (*findCall(hub, "badge"))["badge"].asString() == "pierwsza");
    CHECK(findCall(hub, "score") && (*findCall(hub, "score"))["op"].asString() == "add");
    CHECK(!hub.hasError());
}

WN_TEST(net_client_cannot_call_economy_functions)
{
    const std::string dir = project("cheat", R"(
func start() {
  give_coins(1, 100)
}
)");
    Game client;
    std::string error;
    CHECK(client.load(dir, error));
    for (int i = 0; i < 3; i++) client.update(InputState(), 1.0f / 60);
    bool refused = false;
    for (const auto& l : client.log()) refused |= l.isError && l.text.find("tylko skrypt działający na serwerze") != std::string::npos;
    CHECK(refused); // klient dostaje błąd, a nie monety
}

WN_TEST(net_server_rejects_out_of_range_rewards)
{
    const std::string dir = project("range", R"(
func on_net(name, data, from) {
  if name == "big" { give_coins(from, 1001) }
  if name == "neg" { give_coins(from, -5) }
  if name == "nan" { give_coins(from, 0) }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.join(dir, 1, "Ala");
    hub.tick(2);
    for (const char* n : { "big", "neg", "nan" }) hub.server.netMessage(n, Json(), 1);
    hub.tick(2);
    CHECK(countCalls(hub, "coins") == 0);
    CHECK(hub.errors().find("liczba monet") != std::string::npos);
}

WN_TEST(net_state_replicates_and_interpolates)
{
    const std::string dir = project("state", R"(
func update(dt) {
  if not net_is_server() {
    var me = net_me()
    if me.name == "Ala" {
      game.t = (game.t or 0) + dt
      net_set_state({ x: game.t * 100, y: 5 })
    } else {
      for p in net_remote_players() {
        if p.x != nil and p.x > 50 and not game.logged { game.logged = true; print("OLEK widzi " + p.name + " x=" + str(floor(p.x))) }
      }
      for p in net_remote_players() { if p.name == "Olek" { print("BLAD: widze siebie") } }
    }
  } else {
    for p in net_players() {
      if p.x != nil and p.x > 50 and not game.slogged { game.slogged = true; print("SERWER widzi " + p.name + " x=" + str(floor(p.x))) }
    }
  }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.join(dir, 1, "Ala");
    hub.join(dir, 2, "Olek");
    hub.tick(90);
    std::string olek, server;
    for (const auto& l : hub.clients[2]->log()) olek += l.text + "\n";
    for (const auto& l : hub.server.log()) server += l.text + "\n";
    CHECK(olek.find("OLEK widzi Ala x=") != std::string::npos);
    CHECK(olek.find("BLAD") == std::string::npos);
    CHECK(server.find("SERWER widzi Ala x=") != std::string::npos);
    CHECK(!hub.hasError());
}

WN_TEST(net_players_join_leave_events)
{
    const std::string dir = project("events", R"(
func on_player_join(p) { print("join " + p.name + " " + str(p.id)) }
func on_player_leave(p) { print("leave " + p.name) }
func update(dt) {
  if net_is_server() { game.n = len(net_players()) }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.join(dir, 1, "Ala");
    hub.tick(2);
    hub.join(dir, 2, "Olek");
    hub.tick(2);
    hub.server.netPlayerLeave(1);
    hub.tick(2);
    std::string log;
    for (const auto& l : hub.server.log()) log += l.text + "\n";
    CHECK(log.find("join Ala 1") != std::string::npos);
    CHECK(log.find("join Olek 2") != std::string::npos);
    CHECK(log.find("leave Ala") != std::string::npos);
    CHECK(!hub.hasError());
}

WN_TEST(net_player_data_is_kept_on_server)
{
    const std::string dir = project("data", R"(
func on_player_join(p) {
  if net_is_server() {
    var n = player_get(p.id, "wejscia", 0) + 1
    player_set(p.id, "wejscia", n)
  }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.server.netPlayerJoin(7, "Ala");
    Json saved = Json::object();
    saved.set("wejscia", 4);
    hub.server.netPersisted(7, saved);
    hub.tick(3);
    const Json* call = findCall(hub, "player_data");
    CHECK(call != nullptr);
    CHECK(call && (*call)["data"]["wejscia"].asInt() == 5);
    CHECK(!hub.hasError());
}

WN_TEST(net_messages_are_size_limited)
{
    const std::string dir = project("size", R"(
func update(dt) {
  if not net_is_server() and net_connected() and not game.done {
    game.done = true
    var big = ""
    for i in range(5000) { big += "x" }
    net_send("duza", { t: big })
  }
}
)");
    Hub hub;
    CHECK(hub.load(dir));
    hub.join(dir, 1, "Ala");
    hub.tick(3);
    CHECK(hub.errors().find("za duże") != std::string::npos);
}

WN_TEST(gui_themes_of_predator_exist)
{
    const std::string dir = project("themes", R"(
func start() {
  ui_theme("predator")
  print("1:" + ui_theme())
  ui_theme("predator-light")
  print("2:" + ui_theme())
}
)");
    Game g;
    std::string error;
    CHECK(g.load(dir, error));
    g.update(InputState(), 1.0f / 60);
    std::string log;
    for (const auto& l : g.log()) log += l.text + "\n";
    CHECK(log.find("1:predator") != std::string::npos);
    CHECK(log.find("2:predator-light") != std::string::npos);
    CHECK(!g.hasErrors());
}

WN_TEST(check_flags_undefined_names)
{
    const std::string dir = project("undefined", R"(
var licznik = 0
func start() {
  licznik += 1
  print(licznk)          // literówka
  var lokalna = 5
  print(lokalna + PI)
  print(key("a"))
  self.x = 1
}
func inna() { return nieistnieje(2) }
)");
    const std::vector<Diagnostic> problems = checkProject(dir);
    std::string text;
    for (const Diagnostic& d : problems) text += d.file + ":" + std::to_string(d.line) + ": " + d.message + "\n";
    CHECK(text.find("'licznk'") != std::string::npos);
    CHECK(text.find("'nieistnieje'") != std::string::npos);
    CHECK(text.find("'licznik'") == std::string::npos);
    CHECK(text.find("'lokalna'") == std::string::npos);
    CHECK(text.find("'key'") == std::string::npos);
    CHECK(text.find("'PI'") == std::string::npos);
    CHECK(text.find("'self'") == std::string::npos);
    bool lineOk = false;
    for (const Diagnostic& d : problems) lineOk |= d.message.find("'licznk'") != std::string::npos && d.line == 5 && d.isError;
    CHECK(lineOk);
}

namespace
{
    // WAV PCM 16 bitów, 'channels' kanałów, sinus 440 Hz przez 'seconds' sekund
    Bytes makeWav(int rate, int channels, double seconds, int bits = 16)
    {
        const int frames = int(rate * seconds), bytesPer = bits / 8;
        const int dataSize = frames * channels * bytesPer;
        Bytes b;
        auto put32 = [&](uint32_t v) { for (int i = 0; i < 4; i++) b.push_back(uint8_t(v >> (8 * i))); };
        auto put16 = [&](uint16_t v) { b.push_back(uint8_t(v)); b.push_back(uint8_t(v >> 8)); };
        for (char c : std::string("RIFF")) b.push_back(uint8_t(c));
        put32(36 + dataSize);
        for (char c : std::string("WAVEfmt ")) b.push_back(uint8_t(c));
        put32(16); put16(1); put16(uint16_t(channels)); put32(uint32_t(rate)); put32(uint32_t(rate * channels * bytesPer));
        put16(uint16_t(channels * bytesPer)); put16(uint16_t(bits));
        for (char c : std::string("data")) b.push_back(uint8_t(c));
        put32(dataSize);
        for (int i = 0; i < frames; i++)
            for (int c = 0; c < channels; c++)
            {
                const double v = std::sin(6.283185307 * 440 * i / rate) * 0.6;
                if (bits == 8) b.push_back(uint8_t(128 + int(v * 127)));
                else put16(uint16_t(int16_t(v * 32767)));
            }
        return b;
    }

    float loudest(Game& g, int frames = 2048)
    {
        std::vector<float> out(size_t(frames), 0.0f);
        g.audio(out.data(), frames, 44100);
        float m = 0;
        for (float v : out) m = std::max(m, std::abs(v));
        return m;
    }
}

WN_TEST(sound_and_music_play_from_wav_files)
{
    const std::string dir = project("audio", R"(
func start() {
  sound("assets/ping.wav", 0.5)
  music("assets/tlo.wav", 0.4)
}
func update(dt) {
  if key("space") { stop_music() }
}
)");
    writeFile(joinPath(dir, "assets/ping.wav"), makeWav(22050, 2, 0.3));
    writeFile(joinPath(dir, "assets/tlo.wav"), makeWav(8000, 1, 0.1, 8));
    Game g;
    std::string error;
    CHECK(g.load(dir, error));
    g.update(InputState(), 1.0f / 60);
    CHECK(!g.hasErrors());
    CHECK(loudest(g) > 0.1f);              // gra dźwięk i muzyka
    // muzyka zapętlona: długo po końcu 0,1 s nadal gra
    for (int i = 0; i < 40; i++) loudest(g, 4096);
    CHECK(loudest(g) > 0.05f);
    InputState space;
    space.down[int(Key::Space)] = true;
    g.update(space, 1.0f / 60);
    for (int i = 0; i < 5; i++) loudest(g, 4096);
    CHECK(loudest(g) < 0.001f);            // stop_music() zatrzymało pętlę
}

WN_TEST(sound_errors_are_reported_in_polish)
{
    const std::string dir = project("audio-bad", R"(
func start() {
  sound("assets/nie-ma.wav")
}
func update(dt) {
  if not game.once {
    game.once = true
    sound("../poza.wav")
  }
}
)");
    writeFile(joinPath(dir, "assets/zly.wav"), Bytes{ 'R', 'I', 'F', 'F', 0, 0, 0, 0, 'X' });
    writeFile(joinPath(dir, "assets/muzyka.ogg"), Bytes{ 'O', 'g', 'g', 'S', 0, 0, 0, 0 });
    Game g;
    std::string error;
    CHECK(g.load(dir, error));
    g.update(InputState(), 1.0f / 60);
    g.update(InputState(), 1.0f / 60);
    std::string log;
    for (const auto& l : g.log()) log += l.text + "\n";
    CHECK(log.find("brak pliku 'assets/nie-ma.wav'") != std::string::npos);
    CHECK(log.find("niedozwolona ścieżka") != std::string::npos);
    CHECK(log.find("assets/zly.wav") != std::string::npos);   // nieudane wczytanie przy starcie
    CHECK(log.find("działają tylko w przeglądarce") != std::string::npos); // OGG natywnie
}

WN_TEST(wav_decoder_handles_formats)
{
    std::string error;
    CHECK(decodeWavFile(makeWav(44100, 1, 0.1), error));
    CHECK(decodeWavFile(makeWav(22050, 2, 0.1), error));
    CHECK(decodeWavFile(makeWav(8000, 1, 0.1, 8), error));
    CHECK(!decodeWavFile(Bytes{ 1, 2, 3 }, error) && !error.empty());
    Bytes truncated = makeWav(44100, 1, 0.1);
    truncated.resize(60);
    CHECK(decodeWavFile(truncated, error)); // ucięty plik: bierzemy to, co jest
}
