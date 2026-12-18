// Minimalny serwer HTTP tylko na 127.0.0.1 (do "waternelo serve").
#include "support.h"
#include "wn/util.h"

#include <atomic>
#include <chrono>
#include <cstring>
#include <thread>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>
#endif

namespace wn::mcp::support
{
    namespace
    {
        std::string lower(std::string s)
        {
            for (char& c : s) if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
            return s;
        }

        int hexValue(char c)
        {
            if (c >= '0' && c <= '9') return c - '0';
            if (c >= 'a' && c <= 'f') return c - 'a' + 10;
            if (c >= 'A' && c <= 'F') return c - 'A' + 10;
            return -1;
        }

        bool percentDecode(const std::string& in, std::string& out)
        {
            out.clear();
            for (size_t i = 0; i < in.size(); i++)
            {
                if (in[i] != '%') { out += in[i]; continue; }
                if (i + 2 >= in.size()) return false;
                const int a = hexValue(in[i + 1]), b = hexValue(in[i + 2]);
                if (a < 0 || b < 0 || (a == 0 && b == 0)) return false;
                out += char(a * 16 + b);
                i += 2;
            }
            return true;
        }

        const char* statusText(int status)
        {
            switch (status)
            {
            case 200: return "OK";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            default: return "Error";
            }
        }

#ifdef _WIN32
        // ws2_32.dll ładowana w czasie działania, żeby nie wymagać jej przy linkowaniu
        struct SocketApi
        {
            decltype(&::WSAStartup) startup = nullptr;
            decltype(&::socket) socket = nullptr;
            decltype(&::bind) bind = nullptr;
            decltype(&::listen) listen = nullptr;
            decltype(&::accept) accept = nullptr;
            decltype(&::recv) recv = nullptr;
            decltype(&::send) send = nullptr;
            decltype(&::closesocket) close = nullptr;
            decltype(&::setsockopt) setsockopt = nullptr;
            decltype(&::getsockname) getsockname = nullptr;
            decltype(&::select) select = nullptr;
            decltype(&::shutdown) shutdown = nullptr;
            decltype(&::htons) htons = nullptr;
            decltype(&::ntohs) ntohs = nullptr;
            decltype(&::htonl) htonl = nullptr;

            template <class T> static bool get(HMODULE module, const char* name, T& out)
            {
                const FARPROC p = GetProcAddress(module, name);
                if (!p) return false;
                static_assert(sizeof(T) == sizeof(FARPROC), "wskaznik funkcji");
                std::memcpy(&out, &p, sizeof out);
                return true;
            }
            bool load()
            {
                HMODULE m = LoadLibraryExW(L"ws2_32.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
                if (!m) return false;
                if (!(get(m, "WSAStartup", startup) && get(m, "socket", socket) && get(m, "bind", bind) &&
                      get(m, "listen", listen) && get(m, "accept", accept) && get(m, "recv", recv) &&
                      get(m, "send", send) && get(m, "closesocket", close) && get(m, "setsockopt", setsockopt) &&
                      get(m, "getsockname", getsockname) && get(m, "select", select) && get(m, "shutdown", shutdown) &&
                      get(m, "htons", htons) && get(m, "ntohs", ntohs) && get(m, "htonl", htonl)))
                    return false;
                WSADATA data;
                return startup(MAKEWORD(2, 2), &data) == 0;
            }
        };
        using SocketHandle = SOCKET;
        const SocketHandle BadSocket = INVALID_SOCKET;
        using LengthType = int;
        const int SendFlags = 0;
#else
        struct SocketApi
        {
            static int socket(int a, int b, int c) { return ::socket(a, b, c); }
            static int bind(int s, const sockaddr* a, socklen_t n) { return ::bind(s, a, n); }
            static int listen(int s, int n) { return ::listen(s, n); }
            static int accept(int s, sockaddr* a, socklen_t* n) { return ::accept(s, a, n); }
            static long recv(int s, void* b, size_t n, int f) { return ::recv(s, b, n, f); }
            static long send(int s, const void* b, size_t n, int f) { return ::send(s, b, n, f); }
            static int close(int s) { return ::close(s); }
            static int setsockopt(int s, int l, int o, const void* v, socklen_t n) { return ::setsockopt(s, l, o, v, n); }
            static int getsockname(int s, sockaddr* a, socklen_t* n) { return ::getsockname(s, a, n); }
            static int select(int n, fd_set* r, fd_set* w, fd_set* e, timeval* t) { return ::select(n, r, w, e, t); }
            static int shutdown(int s, int how) { return ::shutdown(s, how); }
            bool load() { return true; }
        };
        using SocketHandle = int;
        const SocketHandle BadSocket = -1;
        using LengthType = socklen_t;
        const int SendFlags = MSG_NOSIGNAL;
#endif

        bool sendAll(SocketApi& api, SocketHandle s, const char* data, size_t size)
        {
            while (size > 0)
            {
                const int chunk = int(size > 65536 ? 65536 : size);
                const auto n = api.send(s, data, chunk, SendFlags);
                if (n <= 0) return false;
                data += n;
                size -= size_t(n);
            }
            return true;
        }

        void handleConnection(SocketApi& api, SocketHandle client, const std::string& directory, int port)
        {
#ifdef _WIN32
            const DWORD timeout = 5000;
            api.setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeout), sizeof timeout);
            api.setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&timeout), sizeof timeout);
#else
            const timeval timeout{ 5, 0 };
            api.setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
            api.setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout);
#endif
            std::string request;
            char buffer[2048];
            while (request.size() < 16384 && request.find("\r\n\r\n") == std::string::npos)
            {
                const auto n = api.recv(client, buffer, int(sizeof buffer), 0);
                if (n <= 0) break;
                request.append(buffer, size_t(n));
            }
            if (request.find("\r\n\r\n") != std::string::npos)
            {
                HttpReply reply = routeHttpRequest(request, directory, port);
                Bytes body;
                if (reply.status == 200 && !readFile(reply.filePath, body)) reply.status = 404;
                if (reply.status != 200)
                {
                    const std::string text = std::to_string(reply.status) + " " + statusText(reply.status) + "\n";
                    body.assign(text.begin(), text.end());
                    reply.contentType = "text/plain; charset=utf-8";
                }
                const std::string header = "HTTP/1.1 " + std::to_string(reply.status) + " " + statusText(reply.status) +
                    "\r\nContent-Type: " + reply.contentType +
                    "\r\nContent-Length: " + std::to_string(body.size()) +
                    "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
                if (sendAll(api, client, header.data(), header.size()) && !reply.headOnly && !body.empty())
                    sendAll(api, client, reinterpret_cast<const char*>(body.data()), body.size());
                api.shutdown(client, 1);
                // dociągnij resztę, żeby zamknięcie nie wyzerowało połączenia
                for (int i = 0; i < 16 && api.recv(client, buffer, int(sizeof buffer), 0) > 0; i++) {}
            }
            api.close(client);
        }
    }

    std::string mimeType(const std::string& path)
    {
        const size_t dot = path.find_last_of('.');
        const std::string ext = dot == std::string::npos ? "" : lower(path.substr(dot + 1));
        if (ext == "html" || ext == "htm") return "text/html; charset=utf-8";
        if (ext == "js" || ext == "mjs") return "text/javascript; charset=utf-8";
        if (ext == "wasm") return "application/wasm";
        if (ext == "json" || ext == "wnpack") return "application/json; charset=utf-8";
        if (ext == "css") return "text/css; charset=utf-8";
        if (ext == "png") return "image/png";
        if (ext == "svg") return "image/svg+xml";
        if (ext == "ico") return "image/x-icon";
        if (ext == "txt" || ext == "wl" || ext == "md") return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    HttpReply routeHttpRequest(const std::string& request, const std::string& directory, int port)
    {
        HttpReply reply;
        const size_t lineEnd = request.find("\r\n");
        const std::string line = request.substr(0, lineEnd);
        const size_t first = line.find(' ');
        const size_t second = first == std::string::npos ? std::string::npos : line.find(' ', first + 1);
        if (second == std::string::npos || line.compare(second + 1, 5, "HTTP/") != 0) { reply.status = 400; return reply; }
        const std::string method = line.substr(0, first);
        std::string target = line.substr(first + 1, second - first - 1);

        // Host musi wskazywać na ten komputer (ochrona przed DNS rebinding)
        const std::string headers = lower(request);
        const size_t at = headers.find("\r\nhost:");
        if (at == std::string::npos) { reply.status = 403; return reply; }
        size_t begin = at + 7, end = headers.find("\r\n", begin);
        while (begin < headers.size() && headers[begin] == ' ') begin++;
        std::string host = headers.substr(begin, end == std::string::npos ? std::string::npos : end - begin);
        while (!host.empty() && host.back() == ' ') host.pop_back();
        const std::string suffix = ":" + std::to_string(port);
        if (host != "127.0.0.1" + suffix && host != "localhost" + suffix) { reply.status = 403; return reply; }

        if (method != "GET" && method != "HEAD") { reply.status = 405; return reply; }
        reply.headOnly = method == "HEAD";

        target = target.substr(0, target.find_first_of("?#"));
        std::string decoded;
        if (target.empty() || target[0] != '/' || !percentDecode(target, decoded)) { reply.status = 400; return reply; }
        decoded.erase(0, 1);
        if (decoded.empty() || decoded.back() == '/') decoded += "index.html";

        std::string full, error;
        if (decoded[0] == '/' || !resolveInside(directory, decoded, full, error)) { reply.status = 403; return reply; }
        if (!fileExists(full) || isDirectory(full)) { reply.status = 404; return reply; }
        reply.filePath = full;
        reply.contentType = mimeType(full);
        return reply;
    }

    bool serveDirectory(const std::string& directory, int port, const std::function<void(int)>& onReady,
                        const std::function<bool()>& shouldStop, std::string& error)
    {
        static SocketApi api;
        static const bool loaded = api.load();
        if (!loaded) { error = "Nie można uruchomić obsługi sieci."; return false; }
        if (port < 0 || port > 65535) { error = "Nieprawidłowy numer portu."; return false; }

        const SocketHandle server = api.socket(AF_INET, SOCK_STREAM, 0);
        if (server == BadSocket) { error = "Nie można utworzyć gniazda."; return false; }
        const int yes = 1;
#ifdef _WIN32
        api.setsockopt(server, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&yes), sizeof yes);
#else
        api.setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
#endif
        sockaddr_in address{};
        address.sin_family = AF_INET;
#ifdef _WIN32
        address.sin_addr.s_addr = api.htonl(INADDR_LOOPBACK);
        address.sin_port = api.htons(u_short(port));
#else
        address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        address.sin_port = htons(uint16_t(port));
#endif
        LengthType length = sizeof address;
        if (api.bind(server, reinterpret_cast<sockaddr*>(&address), length) != 0 || api.listen(server, 32) != 0 ||
            api.getsockname(server, reinterpret_cast<sockaddr*>(&address), &length) != 0)
        {
            api.close(server);
            error = "Nie można nasłuchiwać na 127.0.0.1:" + std::to_string(port) + " (port zajęty?).";
            return false;
        }
#ifdef _WIN32
        const int actual = api.ntohs(address.sin_port);
#else
        const int actual = ntohs(address.sin_port);
#endif
        if (onReady) onReady(actual);

        std::atomic<int> active{ 0 };
        while (!shouldStop || !shouldStop())
        {
            fd_set set;
            FD_ZERO(&set);
            FD_SET(server, &set);
            timeval wait{ 0, 200000 };
            if (api.select(int(server) + 1, &set, nullptr, nullptr, &wait) <= 0) continue;
            const SocketHandle client = api.accept(server, nullptr, nullptr);
            if (client == BadSocket) continue;
            if (active >= 32) { api.close(client); continue; }
            active++;
            std::thread([client, directory, actual, &active]
            {
                try { handleConnection(api, client, directory, actual); }
                catch (...) { api.close(client); }
                active--;
            }).detach();
        }
        api.close(server);
        while (active > 0) std::this_thread::sleep_for(std::chrono::milliseconds(20));
        return true;
    }
}
