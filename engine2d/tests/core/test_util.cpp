#include <cstdlib>
#include "wn/test.h"
#include "wn/json.h"
#include "wn/util.h"

#include <filesystem>
#include <random>

using namespace wn;
namespace fs = std::filesystem;

static Bytes bytes(const std::string& s) { return Bytes(s.begin(), s.end()); }

// Świeży katalog roboczy z polskimi znakami w nazwie
static std::string tempDir(const char* name)
{
    const fs::path p = fs::temp_directory_path() / fs::u8path(std::string("wn_test_core_\xC5\xBC\xC3\xB3\xC5\x82w_") + name);
    std::error_code ec;
    removeTree(p.u8string());
    fs::create_directories(p, ec);
    return p.generic_u8string();
}

static void removeDir(const std::string& dir)
{
    removeTree(dir);
}

WN_TEST(base64)
{
    const char* pairs[][2] = { { "", "" }, { "f", "Zg==" }, { "fo", "Zm8=" }, { "foo", "Zm9v" }, { "foob", "Zm9vYg==" },
                               { "fooba", "Zm9vYmE=" }, { "foobar", "Zm9vYmFy" } };
    for (auto& p : pairs)
    {
        CHECK(base64Encode(bytes(p[0])) == p[1]);
        Bytes out;
        CHECK(base64Decode(p[1], out));
        CHECK(out == bytes(p[0]));
    }
    Bytes out;
    CHECK(base64Decode(" Zm9v\r\nYmE ", out) && out == bytes("fooba"));
    for (const char* bad : { "Z", "Zm9vY", "Zg=", "Zg===", "Zm=9", "Zm9v====", "Zm$v", "Zm9v-_", "=" })
    {
        CHECK(!base64Decode(bad, out));
        CHECK(out.empty());
    }
    std::mt19937 rng(7);
    for (int n = 0; n < 300; ++n)
    {
        Bytes data(static_cast<size_t>(n));
        for (auto& b : data)
            b = uint8_t(rng());
        CHECK(base64Decode(base64Encode(data), out) && out == data);
    }
}

WN_TEST(utf8)
{
    std::string s;
    const uint32_t codes[] = { 'a', 0x105, 0x20AC, 0x1F600, 0, 0x10FFFF };
    for (uint32_t c : codes)
        utf8Append(s, c);
    size_t pos = 0;
    for (uint32_t c : codes)
        CHECK(utf8Next(s, pos) == c);
    CHECK(pos == s.size());
    CHECK(utf8Next(s, pos) == 0);
    CHECK(pos == s.size());

    auto decodeAll = [](const std::string& text) {
        std::vector<uint32_t> r;
        size_t p = 0;
        while (p < text.size())
            r.push_back(utf8Next(text, p));
        return r;
    };
    using V = std::vector<uint32_t>;
    CHECK(decodeAll("\x80") == V{ 0xFFFD });
    CHECK(decodeAll("\xC0\xAF") == (V{ 0xFFFD, 0xFFFD }));
    CHECK(decodeAll("\xE2\x82") == V{ 0xFFFD });
    CHECK(decodeAll("\xE2" "A") == (V{ 0xFFFD, 'A' }));
    CHECK(decodeAll("\xED\xA0\x80") == (V{ 0xFFFD, 0xFFFD, 0xFFFD }));
    CHECK(decodeAll("\xF4\x90\x80\x80")[0] == 0xFFFD);
    CHECK(decodeAll("\xFF") == V{ 0xFFFD });
    std::string bad;
    utf8Append(bad, 0xD800);
    utf8Append(bad, 0x110000);
    CHECK(bad == "\xEF\xBF\xBD\xEF\xBF\xBD");
}

WN_TEST(path_strings)
{
    CHECK(joinPath("a", "b") == "a/b");
    CHECK(joinPath("a/", "b") == "a/b");
    CHECK(joinPath("a\\", "b") == "a\\b");
    CHECK(joinPath("", "b") == "b");
    CHECK(joinPath("a", "") == "a");
    CHECK(joinPath("a", "/b") == "/b");
    CHECK(joinPath("a", "C:/b") == "C:/b");
    CHECK(joinPath("C:/", "b") == "C:/b");
    CHECK(parentPath("a/b/c") == "a/b");
    CHECK(parentPath("a\\b\\c") == "a\\b");
    CHECK(parentPath("a/b/") == "a");
    CHECK(parentPath("a") == "");
    CHECK(parentPath("") == "");
    CHECK(parentPath("/a") == "/");
    CHECK(parentPath("/") == "");
    CHECK(parentPath("C:/a") == "C:/");
    CHECK(parentPath("C:/") == "");
    CHECK(fileName("a/b/c.png") == "c.png");
    CHECK(fileName("a\\b") == "b");
    CHECK(fileName("a/b/") == "b");
    CHECK(fileName("x") == "x");
    CHECK(fileName("/") == "");
    CHECK(fileName("C:x") == "x");

    for (const char* good : { "a", "a/b.png", "./a", "a/./b", "scripts\\x.wl", "assets/\xC5\xBC\xC3\xB3\xC5\x82w.png", "a..b", "..a", "console.txt", "a b/c" })
        CHECK(isSafeRelativePath(good));
    for (const char* bad : { "", "/a", "\\a", "\\\\server\\x", "C:/a", "C:a", "a/../b", "..", "../a", "a/..", "a\\..\\..\\b",
                             ".. /a", "a/.../b", "a./b", "a /b", "file.txt:stream", "NUL", "dir/con.txt", "com1", "a?b", "a*b",
                             "a\nb", "a\xFF" })
        CHECK(!isSafeRelativePath(bad));
    CHECK(!isSafeRelativePath(std::string("a\0b", 3)));
}

WN_TEST(files)
{
    const std::string dir = tempDir("files");
    const std::string path = joinPath(dir, "g\xC4\x99\xC5\x9B/za\xC5\xBC\xC3\xB3\xC5\x82\xC4\x87.txt");
    CHECK(!fileExists(path));
    CHECK(writeText(path, "\xEF\xBB\xBFhej\r\n"));
    CHECK(fileExists(path));
    CHECK(!isDirectory(path));
    CHECK(isDirectory(parentPath(path)));
    CHECK(!fileExists(parentPath(path)));
    std::string text;
    CHECK(readText(path, text) && text == "hej\r\n");
    Bytes data;
    CHECK(readFile(path, data) && data.size() == 8);
    CHECK(writeFile(path, {}));
    CHECK(readFile(path, data) && data.empty());
    CHECK(!readFile(dir, data));
    CHECK(!readFile(joinPath(dir, "nie-ma"), data));
    CHECK(!readFile("", data));
    CHECK(!readFile(std::string("a\0b", 3), data));
    CHECK(!writeText(dir, "x"));
    CHECK(!writeText(joinPath(path, "pod-plikiem"), "x"));
    CHECK(!fileExists("\xFF\xFE"));
    CHECK(writeText(joinPath(dir, "b.txt"), "b"));
    CHECK(writeText(joinPath(dir, ".ukryty"), "h"));
    const auto list = listFiles(dir);
    CHECK((list == std::vector<std::string>{ ".ukryty", "b.txt", "g\xC4\x99\xC5\x9B/za\xC5\xBC\xC3\xB3\xC5\x82\xC4\x87.txt" }));
    CHECK(listFiles(joinPath(dir, "nie-ma")).empty());
    CHECK(listFiles(joinPath(dir, "b.txt")).empty());
    removeDir(dir);
}

WN_TEST(pack_roundtrip)
{
    const std::string source = tempDir("pack_src");
    const std::string target = tempDir("pack_dst");
    Bytes binary(1000);
    for (size_t i = 0; i < binary.size(); ++i)
        binary[i] = uint8_t(i * 31);
    CHECK(writeText(joinPath(source, "project.json"), "{}"));
    CHECK(writeFile(joinPath(source, "assets/\xC5\xBC.png"), binary));
    CHECK(writeText(joinPath(source, "scripts/empty.wl"), ""));
    CHECK(writeText(joinPath(source, "scripts/build"), "plik o nazwie build zostaje"));
    CHECK(writeText(joinPath(source, "build/x.bin"), "x"));
    CHECK(writeText(joinPath(source, "export/x.bin"), "x"));
    CHECK(writeText(joinPath(source, "assets/export/x.bin"), "x"));
    CHECK(writeText(joinPath(source, ".git/config"), "x"));
    CHECK(writeText(joinPath(source, "assets/.hidden"), "x"));

    std::string pack, error;
    CHECK(packDirectory(source, pack, error));
    Json j;
    CHECK(Json::parse(pack, j, error));
    CHECK(j["format"].asString() == "waternelo-pack");
    CHECK(j["version"].asInt() == 1);
    CHECK(j["files"].size() == 4);
    CHECK(unpackToDirectory(pack, target, error));
    CHECK(error.empty());
    CHECK((listFiles(target) == std::vector<std::string>{ "assets/\xC5\xBC.png", "project.json", "scripts/build", "scripts/empty.wl" }));
    Bytes back;
    CHECK(readFile(joinPath(target, "assets/\xC5\xBC.png"), back) && back == binary);

    CHECK(!packDirectory(joinPath(source, "nie-ma"), pack, error));
    CHECK(!error.empty());
    removeDir(source);
    removeDir(target);
}

WN_TEST(pack_rejects_bad_input)
{
    const std::string root = tempDir("pack_bad");
    const std::string target = joinPath(root, "out");
    auto packWith = [](const std::string& path, const std::string& content) {
        Json files = Json::object();
        files.set("ok.txt", "aGVq");
        files.set(path, content);
        Json pack = Json::object();
        pack.set("format", "waternelo-pack").set("version", 1).set("files", files);
        return pack.dump();
    };
    for (const char* path : { "../evil", "a/../../evil", "..\\evil", "/etc/evil", "C:/evil", "C:evil", "\\\\host\\share", "",
                              "a/", ".", "./", ".. /evil", "NUL", "x:ads", ".git/hooks/pre-commit", "a/.env" })
    {
        std::string error;
        CHECK(!unpackToDirectory(packWith(path, "aGVq"), target, error));
        CHECK(!error.empty());
    }
    std::string error;
    CHECK(!unpackToDirectory(packWith("b", "!!!"), target, error));
    CHECK(!unpackToDirectory(packWith("./ok.txt", "aGVq"), target, error));
    CHECK(!unpackToDirectory(packWith("ok.txt/b", "aGVq"), target, error));
    CHECK(!unpackToDirectory("nie json", target, error));
    CHECK(!unpackToDirectory("{}", target, error));
    CHECK(!unpackToDirectory("{\"format\":\"waternelo-pack\",\"version\":2,\"files\":{}}", target, error));
    CHECK(!unpackToDirectory("{\"format\":\"waternelo-pack\",\"version\":1}", target, error));
    CHECK(!unpackToDirectory("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{\"a\":5}}", target, error));
    // Nic nie zostało zapisane, bo cała paczka jest sprawdzana przed zapisem
    CHECK(listFiles(root).empty());
    CHECK(unpackToDirectory(packWith("a\\b/./c.txt", "aGVq"), target, error));
    CHECK(fileExists(joinPath(target, "a/b/c.txt")));
    removeDir(root);
}

#ifdef _WIN32
WN_TEST(links_are_never_followed)
{
    namespace sf = std::filesystem;
    const sf::path base = sf::temp_directory_path() / "wn-link-test";
    wn::removeTree(base.u8string());
    sf::create_directories(base / "project");
    sf::create_directories(base / "outside");
    CHECK(wn::writeText((base / "outside" / "keep.txt").u8string(), "important"));
    CHECK(wn::writeText((base / "project" / "own.txt").u8string(), "own"));
    const std::string command = "cmd /c mklink /J \"" + (base / "project" / "link").string() + "\" \""
        + (base / "outside").string() + "\" >nul";
    CHECK(std::system(command.c_str()) == 0);
    CHECK(wn::isLink((base / "project" / "link").u8string()));
    CHECK(wn::listFiles((base / "project").u8string()) == std::vector<std::string>{ "own.txt" });
    std::string pack, error;
    CHECK(wn::packDirectory((base / "project").u8string(), pack, error));
    CHECK(pack.find("keep.txt") == std::string::npos);
    // rozpakowanie nie może pisać przez junction poza katalog docelowy
    CHECK(!wn::unpackToDirectory("{\"format\":\"waternelo-pack\",\"version\":1,\"files\":{\"link/keep.txt\":\"aGVq\"}}",
        (base / "project").u8string(), error));
    std::string kept;
    CHECK(wn::readText((base / "outside" / "keep.txt").u8string(), kept) && kept == "important");
    CHECK(wn::removeTree((base / "project").u8string()));
    CHECK(!sf::exists(base / "project"));
    CHECK(wn::fileExists((base / "outside" / "keep.txt").u8string()));
    CHECK(wn::removeTree(base.u8string()));
}
#endif
