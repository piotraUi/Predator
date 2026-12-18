// Odtwarzacz WWW: rozpakowuje /game.wnpack (zapisany przez stronę przed startem) i uruchamia grę.
#include "wn/platform.h"
#include "wn/runtime.h"
#include "wn/util.h"

#include <cstdio>
#include <exception>
#include <string>

namespace
{
    // Strona (web/player.html) pokazuje to, co trafiło na stderr, gdy program kończy się bez obrazu
    int showError(const std::string& message)
    {
        std::fprintf(stderr, "Błąd odtwarzacza Waternelo: %s\n", message.c_str());
        return 1;
    }
}

int main()
{
    try
    {
        std::string pack, error;
        if (!wn::readText("/game.wnpack", pack))
            return showError("Brak pliku game.wnpack. Gra musi być udostępniana przez serwer HTTP, razem ze wszystkimi plikami eksportu.");
        if (!wn::unpackToDirectory(pack, "/game", error))
            return showError("Uszkodzona paczka gry: " + error);
        // na stercie: runApplication w przeglądarce nie wraca
        auto* app = new wn::runtime::GameApp("/game");
        if (!app->ok()) return showError(app->error());
        const wn::WindowConfig config = app->windowConfig();
        wn::setWindowTitle(config.title);
        return wn::runApplication(*app, config);
    }
    catch (const std::exception& e)
    {
        return showError(e.what());
    }
}
