// Operacje na plikach; ścieżki w UTF-8
#include "wn/util.h"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <new>
#include <system_error>

#ifdef _WIN32
#include <windows.h>
#endif

namespace fs = std::filesystem;

namespace wn
{
    namespace
    {
        constexpr uintmax_t kMaxFileSize = uintmax_t(1) << 30; // 1 GiB

        // false dla pustej ścieżki, bajtu zerowego i niepoprawnego UTF-8
        bool toPath(const std::string& text, fs::path& out)
        {
            if (text.empty() || text.find('\0') != std::string::npos)
                return false;
            try
            {
                out = fs::u8path(text);
                return true;
            }
            catch (const std::exception&)
            {
                return false;
            }
        }

        bool isSeparator(char c) { return c == '/' || c == '\\'; }

        bool hasDrive(const std::string& p)
        {
            return p.size() >= 2 && p[1] == ':' && std::isalpha(static_cast<unsigned char>(p[0]));
        }

        // Długość części, której nie można odciąć: "/", "C:", "C:/"
        size_t rootLength(const std::string& p)
        {
            size_t n = hasDrive(p) ? 2 : 0;
            if (n < p.size() && isSeparator(p[n]))
                ++n;
            return n;
        }

        // Długość bez końcowych separatorów
        size_t trimmedLength(const std::string& p)
        {
            const size_t root = rootLength(p);
            size_t end = p.size();
            while (end > root && isSeparator(p[end - 1]))
                --end;
            return end;
        }

        bool isReservedName(const std::string& component)
        {
            std::string base = component.substr(0, component.find('.'));
            while (!base.empty() && base.back() == ' ')
                base.pop_back();
            for (char& c : base)
                c = char(std::toupper(static_cast<unsigned char>(c)));
            if (base == "CON" || base == "PRN" || base == "AUX" || base == "NUL" || base == "CONIN$" || base == "CONOUT$")
                return true;
            return base.size() == 4 && (base.compare(0, 3, "COM") == 0 || base.compare(0, 3, "LPT") == 0)
                && base[3] >= '0' && base[3] <= '9';
        }
    }

    bool readFile(const std::string& path, Bytes& out)
    {
        out.clear();
        fs::path p;
        if (!toPath(path, p))
            return false;
        std::error_code ec;
        if (!fs::is_regular_file(p, ec))
            return false;
        const uintmax_t size = fs::file_size(p, ec);
        if (ec || size > kMaxFileSize)
            return false;
        try
        {
            std::ifstream file(p, std::ios::binary);
            if (!file)
                return false;
            out.resize(size_t(size));
            if (size)
                file.read(reinterpret_cast<char*>(out.data()), std::streamsize(size));
            if (file.bad())
            {
                out.clear();
                return false;
            }
            out.resize(size ? size_t(file.gcount()) : 0);
            return true;
        }
        catch (const std::bad_alloc&)
        {
            out.clear();
            return false;
        }
    }

    bool readText(const std::string& path, std::string& out)
    {
        out.clear();
        Bytes data;
        if (!readFile(path, data))
            return false;
        const size_t skip = (data.size() >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF) ? 3 : 0;
        out.assign(data.begin() + std::ptrdiff_t(skip), data.end());
        return true;
    }

    namespace
    {
        bool writeRaw(const std::string& path, const void* data, size_t size)
        {
            fs::path p;
            if (!toPath(path, p))
                return false;
            std::error_code ec;
            const fs::path parent = p.parent_path();
            if (!parent.empty() && !fs::is_directory(parent, ec))
            {
                fs::create_directories(parent, ec);
                if (!fs::is_directory(parent, ec))
                    return false;
            }
            if (fs::is_directory(p, ec))
                return false;
            std::ofstream file(p, std::ios::binary | std::ios::trunc);
            if (!file)
                return false;
            if (size)
                file.write(static_cast<const char*>(data), std::streamsize(size));
            file.close();
            return !file.fail();
        }
    }

    bool writeFile(const std::string& path, const Bytes& data) { return writeRaw(path, data.data(), data.size()); }

    bool writeText(const std::string& path, const std::string& text) { return writeRaw(path, text.data(), text.size()); }

    bool fileExists(const std::string& path)
    {
        fs::path p;
        std::error_code ec;
        return toPath(path, p) && fs::is_regular_file(p, ec);
    }

    bool isDirectory(const std::string& path)
    {
        fs::path p;
        std::error_code ec;
        return toPath(path, p) && fs::is_directory(p, ec);
    }

    std::vector<std::string> listFiles(const std::string& dir)
    {
        std::vector<std::string> result;
        fs::path root;
        if (!toPath(dir, root))
            return result;
        std::error_code ec;
        fs::recursive_directory_iterator it(root, fs::directory_options::skip_permission_denied, ec);
        const fs::recursive_directory_iterator end;
        while (!ec && it != end)
        {
            std::error_code entryError;
            if (isLink(it->path().u8string()))
                it.disable_recursion_pending();
            else if (it->is_regular_file(entryError))
            {
                try
                {
                    result.push_back(it->path().lexically_relative(root).generic_u8string());
                }
                catch (const std::exception&)
                {
                    // nazwa nie do zapisania w UTF-8: pomijamy
                }
            }
            it.increment(ec);
        }
        std::sort(result.begin(), result.end());
        return result;
    }

    bool isLink(const std::string& path)
    {
        fs::path p;
        if (!toPath(path, p))
            return false;
#ifdef _WIN32
        WIN32_FIND_DATAW data;
        const HANDLE handle = FindFirstFileW(p.wstring().c_str(), &data);
        if (handle == INVALID_HANDLE_VALUE)
            return false;
        FindClose(handle);
        // pliki z chmury (OneDrive) też są punktami ponownej analizy, ale nie prowadzą gdzie indziej
        return (data.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && IsReparseTagNameSurrogate(data.dwReserved0);
#else
        std::error_code ec;
        return fs::is_symlink(p, ec);
#endif
    }

    namespace
    {
        bool removeEntry(const fs::path& path, int depth)
        {
            std::error_code ec;
            if (!isLink(path.u8string()) && fs::is_directory(path, ec))
            {
                if (depth > 64)
                    return false;
                std::vector<fs::path> children;
                fs::directory_iterator it(path, ec), end;
                for (; !ec && it != end; it.increment(ec))
                    children.push_back(it->path());
                if (ec)
                    return false;
                for (const fs::path& child : children)
                    if (!removeEntry(child, depth + 1))
                        return false;
            }
#ifdef _WIN32
            const std::wstring wide = path.wstring();
            const DWORD attributes = GetFileAttributesW(wide.c_str());
            if (attributes == INVALID_FILE_ATTRIBUTES)
            {
                const DWORD code = GetLastError();
                return code == ERROR_FILE_NOT_FOUND || code == ERROR_PATH_NOT_FOUND;
            }
            if (attributes & FILE_ATTRIBUTE_READONLY)
                SetFileAttributesW(wide.c_str(), attributes & ~DWORD(FILE_ATTRIBUTE_READONLY));
            // dla junction RemoveDirectoryW usuwa samo dowiązanie
            return (attributes & FILE_ATTRIBUTE_DIRECTORY) ? RemoveDirectoryW(wide.c_str()) != 0
                                                           : DeleteFileW(wide.c_str()) != 0;
#else
            fs::remove(path, ec);
            return !ec;
#endif
        }
    }

    bool removeTree(const std::string& path)
    {
        fs::path p;
        return toPath(path, p) && removeEntry(p, 0);
    }

    std::string joinPath(const std::string& a, const std::string& b)
    {
        if (a.empty())
            return b;
        if (b.empty())
            return a;
        if (isSeparator(b[0]) || hasDrive(b))
            return b;
        if (isSeparator(a.back()) || (a.size() == 2 && hasDrive(a)))
            return a + b;
        return a + '/' + b;
    }

    std::string parentPath(const std::string& path)
    {
        const size_t root = rootLength(path);
        size_t end = trimmedLength(path);
        if (end <= root)
            return "";
        while (end > root && !isSeparator(path[end - 1]))
            --end;
        while (end > root && isSeparator(path[end - 1]))
            --end;
        return path.substr(0, end);
    }

    std::string fileName(const std::string& path)
    {
        const size_t root = rootLength(path);
        const size_t end = trimmedLength(path);
        size_t begin = end;
        while (begin > root && !isSeparator(path[begin - 1]))
            --begin;
        return path.substr(begin, end - begin);
    }

    bool isSafeRelativePath(const std::string& path)
    {
        if (path.empty() || isSeparator(path[0]))
            return false;
        size_t begin = 0;
        while (begin <= path.size())
        {
            size_t end = begin;
            while (end < path.size() && !isSeparator(path[end]))
            {
                const unsigned char c = static_cast<unsigned char>(path[end]);
                // ':' to dysk lub strumień NTFS; reszta jest niedozwolona w nazwach na Windows
                if (c < 0x20 || c == ':' || c == '<' || c == '>' || c == '"' || c == '|' || c == '?' || c == '*')
                    return false;
                ++end;
            }
            const std::string component = path.substr(begin, end - begin);
            if (!component.empty() && component != ".")
            {
                // Windows obcina końcowe kropki i spacje, więc ".. " mogłoby znaczyć ".."
                if (component.back() == '.' || component.back() == ' ' || isReservedName(component))
                    return false;
            }
            begin = end + 1;
        }
        // Niepoprawne UTF-8 nie jest akceptowane
        size_t pos = 0;
        while (pos < path.size())
        {
            const size_t before = pos;
            if (utf8Next(path, pos) == 0xFFFD && path.compare(before, 3, "\xEF\xBF\xBD") != 0)
                return false;
        }
        return true;
    }
}
