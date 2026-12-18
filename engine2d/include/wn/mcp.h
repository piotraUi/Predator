#pragma once
// Serwer MCP (stdio, JSON-RPC 2.0, jedna wiadomość na linię). Implementacja: src/mcp.
#include "wn/json.h"
#include <iosfwd>
#include <string>

namespace wn::mcp
{
    struct Options
    {
        std::string root;      // narzędzia działają tylko wewnątrz tego katalogu
        std::string webPlayer; // katalog gotowego odtwarzacza WWW (do eksportu)
    };
    class Server
    {
    public:
        explicit Server(Options options);
        // Jedna wiadomość -> odpowiedź; null dla notyfikacji
        Json handle(const Json& message);
        // Pętla: czyta linie z 'in' do EOF, pisze odpowiedzi do 'out' (nic innego!)
        int run(std::istream& in, std::ostream& out);
    private:
        Options m_options;
    };
}
