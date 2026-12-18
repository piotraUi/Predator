#include "common.h"
#include "wn/ui.h"
#include "wn/util.h"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <map>
#if defined(_WIN32)
#include <windows.h>
#include <shlobj.h>
#endif

namespace wn::editor
{
    namespace fs = std::filesystem;

    namespace hooks
    {
        static std::map<std::string, Rect>& table()
        {
            static std::map<std::string, Rect> t;
            return t;
        }
        void clear() { table().clear(); }
        void record(const std::string& id, Rect r) { table()[id] = r; }
        bool find(const std::string& id, Rect& out)
        {
            auto it = table().find(id);
            if (it == table().end()) return false;
            out = it->second;
            return true;
        }
        std::vector<std::string> ids()
        {
            std::vector<std::string> out;
            for (auto& e : table()) out.push_back(e.first);
            return out;
        }
    }

    int utf8Length(const std::string& s)
    {
        int n = 0;
        for (unsigned char c : s)
            if ((c & 0xC0) != 0x80) n++;
        return n;
    }

    std::string fitText(const std::string& s, float width, float px) { return ui::ellipsize(s, width, px); }

    std::string fitPath(const std::string& s, float width, float px) { return ui::ellipsizeStart(s, width, px); }

    std::vector<std::string> wrapText(const std::string& s, float width, float px) { return ui::wrapLines(s, width, px); }

    std::string trim(const std::string& s)
    {
        const size_t a = s.find_first_not_of(" \t\r\n");
        if (a == std::string::npos) return "";
        const size_t b = s.find_last_not_of(" \t\r\n");
        return s.substr(a, b - a + 1);
    }

    bool endsWith(const std::string& s, const std::string& suffix)
    {
        return s.size() >= suffix.size() && s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
    }

    bool startsWith(const std::string& s, const std::string& prefix)
    {
        return s.size() >= prefix.size() && s.compare(0, prefix.size(), prefix) == 0;
    }

    std::string formatNumber(double v)
    {
        char buf[64];
        std::snprintf(buf, sizeof buf, "%.10g", v);
        return buf;
    }

    std::string sanitizeFileName(const std::string& name)
    {
        std::string out;
        for (char c : trim(name))
        {
            const unsigned char u = static_cast<unsigned char>(c);
            if (u < 32 || std::string("<>:\"/\\|?*").find(c) != std::string::npos) out += '_';
            else out += c;
        }
        while (!out.empty() && (out.back() == '.' || out.back() == ' ')) out.pop_back();
        while (!out.empty() && out.front() == '.') out.erase(out.begin());
        return out;
    }

    std::string normalizePath(const std::string& path)
    {
        std::string p = path;
        std::replace(p.begin(), p.end(), '\\', '/');
        while (p.size() > 1 && p.back() == '/' && !(p.size() == 3 && p[1] == ':')) p.pop_back();
        return p;
    }

    std::string absolutePath(const std::string& path)
    {
        std::error_code ec;
        const fs::path abs = fs::absolute(fs::u8path(path), ec);
        if (ec) return normalizePath(path);
        return normalizePath(abs.lexically_normal().u8string());
    }

    bool directoryIsEmptyOrMissing(const std::string& path)
    {
        std::error_code ec;
        const fs::path p = fs::u8path(path);
        if (!fs::exists(p, ec)) return true;
        if (!fs::is_directory(p, ec)) return false;
        return fs::directory_iterator(p, ec) == fs::directory_iterator();
    }

    std::vector<std::string> subdirectories(const std::string& dir)
    {
        std::vector<std::string> out;
        std::error_code ec;
        fs::directory_iterator it(fs::u8path(dir), ec), end;
        while (!ec && it != end)
        {
            std::error_code ec2;
            if (it->is_directory(ec2)) out.push_back(normalizePath(it->path().u8string()));
            it.increment(ec);
        }
        std::sort(out.begin(), out.end());
        return out;
    }

    std::string tempDirectory()
    {
        std::error_code ec;
        const fs::path p = fs::temp_directory_path(ec);
        if (ec) return "/tmp";
        return normalizePath(p.u8string());
    }

    std::string uniqueSuffix()
    {
        static unsigned counter = 0;
        const auto now = std::chrono::steady_clock::now().time_since_epoch().count();
        return std::to_string(now) + "-" + std::to_string(++counter);
    }

    void removeDirectoryTree(const std::string& path)
    {
        removeTree(path);
    }

    static std::string environment(const char* name)
    {
#if defined(_WIN32)
        std::wstring wide;
        for (const char* p = name; *p; p++) wide += wchar_t(*p);
        const wchar_t* v = _wgetenv(wide.c_str());
        return v ? normalizePath(fs::path(v).u8string()) : std::string();
#else
        const char* v = std::getenv(name);
        return v ? std::string(v) : std::string();
#endif
    }

    std::string settingsDirectory()
    {
        const std::string home = environment("WATERNELO_HOME");
        if (!home.empty()) return home;
#if defined(__EMSCRIPTEN__)
        return "/settings";
#elif defined(_WIN32)
        const std::string appData = environment("APPDATA");
        return appData.empty() ? joinPath(tempDirectory(), "Waternelo") : joinPath(appData, "Waternelo");
#else
        const std::string user = environment("HOME");
        return joinPath(user.empty() ? "." : user, ".waternelo");
#endif
    }

    std::string projectsDirectory()
    {
        const std::string home = environment("WATERNELO_HOME");
        if (!home.empty()) return joinPath(home, "projects");
#if defined(__EMSCRIPTEN__)
        return "/projects";
#elif defined(_WIN32)
        wchar_t buffer[MAX_PATH] = {};
        if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PERSONAL, nullptr, 0, buffer)))
            return joinPath(normalizePath(fs::path(buffer).u8string()), "Waternelo");
        const std::string profile = environment("USERPROFILE");
        return joinPath(joinPath(profile.empty() ? "." : profile, "Documents"), "Waternelo");
#else
        const std::string user = environment("HOME");
        return joinPath(joinPath(user.empty() ? "." : user, "Documents"), "Waternelo");
#endif
    }
}
