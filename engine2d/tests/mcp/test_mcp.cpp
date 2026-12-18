#define WN_TEST_MAIN
#include "wn/test.h"
#include "wn/mcp.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include "../../src/mcp/support.h"

#include <cstdlib>
#include <filesystem>
#include <sstream>
#include <string>
#include <system_error>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#endif

namespace fs = std::filesystem;
namespace sp = wn::mcp::support;
using wn::Json;

namespace
{
    // Czysty katalog roboczy w bieżącym katalogu (katalog budowania)
    std::string freshDir(const std::string& name)
    {
        const fs::path dir = fs::current_path() / "mcp_test_tmp" / name;
        std::string error;
        if (!sp::removeTree(dir.u8string(), error)) std::printf("  %s\n", error.c_str());
        fs::create_directories(dir);
        return sp::absolutePath(dir.u8string());
    }

    Json parse(const std::string& text)
    {
        Json j;
        std::string error;
        if (!Json::parse(text, j, error)) std::printf("  JSON: %s in %s\n", error.c_str(), text.substr(0, 200).c_str());
        return j;
    }

    Json call(wn::mcp::Server& server, const std::string& tool, Json arguments)
    {
        Json params = Json::object();
        params.set("name", tool).set("arguments", std::move(arguments));
        Json request = Json::object();
        request.set("jsonrpc", "2.0").set("id", 7).set("method", "tools/call").set("params", std::move(params));
        return server.handle(request)["result"];
    }

    Json args(const std::string& text) { return parse(text); }

    std::string allText(const Json& result)
    {
        std::string out;
        for (const Json& c : result["content"].items())
            if (c["type"].asString() == "text") out += c["text"].asString() + "\n";
        return out;
    }

    bool failed(const Json& result) { return result["isError"].asBool(); }

    bool makeLink(const std::string& link, const std::string& target)
    {
#ifdef _WIN32
        std::string l = link, t = target;
        for (char& c : l) if (c == '/') c = '\\';
        for (char& c : t) if (c == '/') c = '\\';
        // junction nie wymaga uprawnień administratora
        return std::system(("mklink /J \"" + l + "\" \"" + t + "\" >nul 2>nul").c_str()) == 0;
#else
        std::error_code ec;
        fs::create_directory_symlink(target, link, ec);
        return !ec;
#endif
    }
}

WN_TEST(protocol_initialize_negotiates_version)
{
    wn::mcp::Server server({ freshDir("proto"), "" });
    Json r = server.handle(parse(R"({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{}}})"));
    CHECK(r["id"].asInt() == 1);
    CHECK(r["result"]["protocolVersion"].asString() == "2024-11-05");
    CHECK(r["result"]["serverInfo"]["name"].asString() == "waternelo");
    CHECK(r["result"]["capabilities"].has("tools"));
    r = server.handle(parse(R"({"jsonrpc":"2.0","id":"a","method":"initialize","params":{"protocolVersion":"1999-01-01"}})"));
    CHECK(r["id"].asString() == "a");
    CHECK(r["result"]["protocolVersion"].asString() == "2025-06-18");
}

WN_TEST(protocol_notifications_ping_errors)
{
    wn::mcp::Server server({ freshDir("proto2"), "" });
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","method":"notifications/initialized"})")).isNull());
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","method":"notifications/unknown","params":{}})")).isNull());
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","id":9,"result":{}})")).isNull());
    Json r = server.handle(parse(R"({"jsonrpc":"2.0","id":2,"method":"ping"})"));
    CHECK(r["result"].isObject() && r["result"].members().empty());
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","id":3,"method":"nope"})"))["error"]["code"].asInt() == -32601);
    CHECK(server.handle(parse(R"({"id":3,"method":"ping"})"))["error"]["code"].asInt() == -32600);
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","id":{},"method":"ping"})"))["error"]["code"].asInt() == -32600);
    CHECK(server.handle(Json(5))["error"]["code"].asInt() == -32600);
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"x"}})"))["error"]["code"].asInt() == -32602);
    CHECK(server.handle(parse(R"({"jsonrpc":"2.0","id":4,"method":"tools/call","params":[]})"))["error"]["code"].asInt() == -32602);
    Json batch = server.handle(parse(R"([{"jsonrpc":"2.0","id":5,"method":"ping"},{"jsonrpc":"2.0","method":"notifications/initialized"}])"));
    CHECK(batch.isArray() && batch.size() == 1);
}

WN_TEST(protocol_stream)
{
    wn::mcp::Server server({ freshDir("proto3"), "" });
    std::istringstream in("{bad\r\n\n{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\r\n"
                          "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}");
    std::ostringstream out;
    CHECK(server.run(in, out) == 0);
    std::istringstream lines(out.str());
    std::string first, second, third;
    std::getline(lines, first);
    std::getline(lines, second);
    CHECK(!std::getline(lines, third));
    CHECK(parse(first)["error"]["code"].asInt() == -32700);
    CHECK(parse(first)["id"].isNull());
    CHECK(parse(second)["id"].asInt() == 1);
    CHECK(out.str().find('\r') == std::string::npos);
}

WN_TEST(tool_list_is_exact)
{
    wn::mcp::Server server({ freshDir("list"), "" });
    const Json r = server.handle(parse(R"({"jsonrpc":"2.0","id":1,"method":"tools/list"})"));
    const char* expected[] = { "waternelo_docs", "waternelo_list_projects", "waternelo_create_project", "waternelo_list_files",
        "waternelo_read_file", "waternelo_write_file", "waternelo_delete_file", "waternelo_check", "waternelo_run",
        "waternelo_export_web", "waternelo_export_windows" };
    const Json& tools = r["result"]["tools"];
    CHECK(tools.size() == 11);
    for (size_t i = 0; i < 11 && i < tools.size(); i++)
    {
        CHECK(tools.at(i)["name"].asString() == expected[i]);
        CHECK(tools.at(i)["description"].asString().size() > 20);
        CHECK(tools.at(i)["inputSchema"]["type"].asString() == "object");
        CHECK(tools.at(i)["inputSchema"]["properties"].isObject());
    }
}

WN_TEST(docs_tool)
{
    wn::mcp::Server server({ freshDir("docs"), "" });
    for (const char* topic : { "script", "format", "overview" })
    {
        const Json r = call(server, "waternelo_docs", args(std::string("{\"topic\":\"") + topic + "\"}"));
        CHECK(!failed(r));
        CHECK(allText(r).size() > 300);
    }
    CHECK(failed(call(server, "waternelo_docs", args(R"({"topic":"../TEAM"})"))));
}

WN_TEST(relative_path_rules)
{
    std::string out, error;
    for (const char* bad : { "", "..", "../x", "a/../../x", "a\\..\\x", "/etc", "\\\\server\\x", "C:/x", "C:x", "a:stream",
                             ".git/config", "a/.hidden", "CON", "a/nul.txt", "com1", "x./y", "x /y", "a*", "a?b", "a\nb" })
    {
        const bool ok = sp::normalizeRelativePath(bad, out, error);
        if (ok) std::printf("  accepted: %s\n", bad);
        CHECK(!ok);
    }
    CHECK(sp::normalizeRelativePath("./a//b\\c.wl", out, error) && out == "a/b/c.wl");
    CHECK(sp::normalizeRelativePath(".", out, error) && out.empty());
    CHECK(sp::normalizeRelativePath("gry/zażółć", out, error) && out == "gry/zażółć");
}

WN_TEST(links_cannot_escape_root)
{
    const std::string base = freshDir("links"), root = wn::joinPath(base, "root"), outside = wn::joinPath(base, "outside");
    wn::writeText(wn::joinPath(outside, "secret.txt"), "tajne");
    wn::writeText(wn::joinPath(root, "game/project.json"), R"({"name":"G"})");
    CHECK(makeLink(wn::joinPath(root, "game/escape"), outside));
    wn::mcp::Server server({ root, "" });
    std::string full, error;
    CHECK(!sp::resolveInside(root, "game/escape/secret.txt", full, error));
    CHECK(!sp::resolveInside(root, "game/escape/new.txt", full, error));
    CHECK(!sp::treeStaysInside(root, root, error));
    CHECK(sp::resolveInside(root, "game/new/deeper.txt", full, error));
    CHECK(failed(call(server, "waternelo_read_file", args(R"({"project":"game","file":"escape/secret.txt"})"))));
    CHECK(failed(call(server, "waternelo_write_file", args(R"({"project":"game","file":"escape/x.txt","content":"x"})"))));
    CHECK(!wn::fileExists(wn::joinPath(outside, "x.txt")));
    CHECK(failed(call(server, "waternelo_delete_file", args(R"({"project":"game","file":"escape/secret.txt"})"))));
    CHECK(wn::fileExists(wn::joinPath(outside, "secret.txt")));
    CHECK(failed(call(server, "waternelo_check", args(R"({"project":"game"})"))));
    CHECK(failed(call(server, "waternelo_run", args(R"({"project":"game"})"))));
    CHECK(failed(call(server, "waternelo_list_files", args(R"({"project":"game/escape"})"))));
}

WN_TEST(project_workflow)
{
    const std::string root = freshDir("flow");
    const std::string player = freshDir("flow_player");
    wn::writeText(wn::joinPath(player, "player.html"), "<html></html>");
    wn::writeText(wn::joinPath(player, "waternelo-player.js"), "//");
    wn::writeText(wn::joinPath(player, "waternelo-player.wasm"), "wasm");
    wn::mcp::Server server({ root, player });

    Json r = call(server, "waternelo_create_project", args(R"({"path":"gry/test","template":"platformer"})"));
    if (failed(r)) std::printf("  %s\n", allText(r).c_str());
    CHECK(!failed(r));
    CHECK(failed(call(server, "waternelo_create_project", args(R"({"path":"gry/test"})"))));
    CHECK(failed(call(server, "waternelo_create_project", args(R"({"path":"../x"})"))));
    CHECK(failed(call(server, "waternelo_create_project", args(R"({"path":"y","template":"nope"})"))));
    CHECK(allText(call(server, "waternelo_list_projects", Json::object())).find("gry/test") != std::string::npos);
    CHECK(allText(call(server, "waternelo_list_files", args(R"({"project":"gry/test"})"))).find("project.json") != std::string::npos);

    for (const char* name : { "empty", "platformer", "topdown", "shooter" })
    {
        const std::string path = std::string("t_") + name;
        CHECK(!failed(call(server, "waternelo_create_project", args("{\"path\":\"" + path + "\",\"template\":\"" + name + "\"}"))));
        r = call(server, "waternelo_run", args("{\"project\":\"" + path + "\",\"frames\":90,\"inputs\":[{\"from\":0,\"to\":60,\"keys\":[\"right\",\"space\"]}]}"));
        const std::string text = allText(r);
        if (failed(r) || text.find("Błędy w logu: 0") == std::string::npos) std::printf("  %s: %s\n", name, text.substr(0, 1500).c_str());
        CHECK(!failed(r));
        CHECK(text.find("Błędy w logu: 0") != std::string::npos);
    }

    // błąd wykonania skryptu: isError, ale log, stan i obraz nadal są zwracane
    wn::writeText(wn::joinPath(root, "t_empty/scripts/boom.wl"), "func update(dt) { var a = [1]\n print(a[5]) }");
    wn::writeText(wn::joinPath(root, "t_empty/scenes/boom.scene.json"), R"({"script":"scripts/boom.wl","entities":[]})");
    r = call(server, "waternelo_run", args(R"({"project":"t_empty","scene":"scenes/boom.scene.json","frames":5})"));
    CHECK(failed(r));
    CHECK(allText(r).find("scripts/boom.wl") != std::string::npos);
    CHECK(allText(r).find("Końcowy stan sceny") != std::string::npos);
    CHECK(r["content"].at(r["content"].size() - 1)["type"].asString() == "image");

    r = call(server, "waternelo_write_file", args(R"({"project":"gry/test","file":"scripts/zly.wl","content":"func ( {"})"));
    CHECK(!failed(r));
    CHECK(allText(r).find("scripts/zly.wl") != std::string::npos);
    r = call(server, "waternelo_read_file", args(R"({"project":"gry/test","file":"scripts/zly.wl"})"));
    CHECK(!failed(r) && r["content"].at(0)["text"].asString() == "func ( {");
    CHECK(!failed(call(server, "waternelo_delete_file", args(R"({"project":"gry/test","file":"scripts/zly.wl"})"))));
    CHECK(failed(call(server, "waternelo_read_file", args(R"({"project":"gry/test","file":"scripts/zly.wl"})"))));
    CHECK(failed(call(server, "waternelo_delete_file", args(R"({"project":"gry/test","file":"project.json"})"))));
    CHECK(failed(call(server, "waternelo_delete_file", args(R"({"project":"gry/test","file":"Project.JSON"})")) ) ||
          wn::fileExists(wn::joinPath(root, "gry/test/project.json")));
    CHECK(failed(call(server, "waternelo_write_file", args(R"({"project":"gry/test","file":"a.bat","content":"x"})"))));
    CHECK(failed(call(server, "waternelo_write_file", args(R"({"project":"gry/test","file":"../x.txt","content":"x"})"))));
    CHECK(failed(call(server, "waternelo_write_file", args(R"({"project":"gry","file":"x.txt","content":"x"})"))));
    CHECK(failed(call(server, "waternelo_read_file", args(R"({"project":"gry/test"})"))));

    r = call(server, "waternelo_run", args(R"({"project":"gry/test","frames":999999,"screenshot":true})"));
    CHECK(!failed(r));
    CHECK(allText(r).find("3600") != std::string::npos);
    const Json& image = r["content"].at(r["content"].size() - 1);
    CHECK(image["type"].asString() == "image" && image["mimeType"].asString() == "image/png");
    wn::Bytes png;
    wn::Image decoded;
    std::string error;
    CHECK(wn::base64Decode(image["data"].asString(), png) && wn::decodePng(png, decoded, error) && decoded.width > 0);
    r = call(server, "waternelo_run", args(R"({"project":"gry/test","frames":2,"screenshot":false})"));
    for (const Json& c : r["content"].items()) CHECK(c["type"].asString() == "text");
    CHECK(failed(call(server, "waternelo_run", args(R"({"project":"gry/test","inputs":[{"from":0,"keys":["bogus"]}]})"))));
    CHECK(failed(call(server, "waternelo_run", args(R"({"project":"gry/test","frames":0})"))));
    CHECK(failed(call(server, "waternelo_run", args(R"({"project":"gry/test","scene":"../../x.json"})"))));
    CHECK(failed(call(server, "waternelo_run", args(R"({"project":"gry/test","scene":"scenes/brak.scene.json"})"))));

    r = call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"export/test"})"));
    if (failed(r)) std::printf("  %s\n", allText(r).c_str());
    CHECK(!failed(r));
    CHECK(wn::fileExists(wn::joinPath(root, "export/test/index.html")));
    CHECK(wn::fileExists(wn::joinPath(root, "export/test/game.wnpack")));
    CHECK(!failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"export/test"})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"."})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"gry"})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"gry/test/scripts"})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"../out"})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":"gry/test","out":"t_empty"})"))));
}

#ifdef _WIN32
WN_TEST(export_windows)
{
    const std::string root = freshDir("winexport");
    wn::mcp::Server server({ root, "" });
    CHECK(!failed(call(server, "waternelo_create_project", args(R"({"path":"gra"})"))));
    for (const char* out : { "../x.exe", "gra/scripts/x.exe", "gra/x.exe", "C:/x.exe" })
    {
        Json a = args(R"({"project":"gra"})");
        a.set("out", out);
        CHECK(failed(call(server, "waternelo_export_windows", a)));
    }
    CHECK(failed(call(server, "waternelo_export_windows", args(R"({"project":"gra"})"))));
    if (!wn::fileExists(sp::windowsPlayer()))
    {
        std::printf("  (pominięto eksport: brak waternelo-game.exe obok testu)\n");
        return;
    }
    // nazwa z polskimi literami i spacją
    const char* out = "wyniki/Za" "\xC5\xBC" "" "\xC3\xB3" "" "\xC5\x82" "" "\xC4\x87" " g" "\xC4\x99" "" "\xC5\x9B" "l" "\xC4\x85" ".exe";
    Json a = args(R"({"project":"gra"})");
    a.set("out", out);
    Json r = call(server, "waternelo_export_windows", a);
    if (failed(r)) std::printf("  %s\n", allText(r).c_str());
    CHECK(!failed(r));
    const std::string exe = wn::joinPath(root, out);
    std::string pack, expected, error;
    CHECK(wn::runtime::readEmbeddedPack(exe, pack, error));
    CHECK(wn::packDirectory(wn::joinPath(root, "gra"), expected, error) && pack == expected);
    CHECK(wn::fileExists(exe.substr(0, exe.size() - 4) + "-licencje.txt"));
    CHECK(!failed(call(server, "waternelo_export_windows", a))); // poprzedni eksport można nadpisać
    // obcego pliku nie nadpisujemy
    CHECK(wn::writeText(wn::joinPath(root, "obcy.exe"), "MZ obcy plik"));
    CHECK(failed(call(server, "waternelo_export_windows", args(R"({"project":"gra","out":"obcy.exe"})"))));
    std::string kept;
    CHECK(wn::readText(wn::joinPath(root, "obcy.exe"), kept) && kept == "MZ obcy plik");
    CHECK(!wn::runtime::readEmbeddedPack(wn::joinPath(root, "obcy.exe"), pack, error) && !error.empty());
    // zła długość w stopce
    CHECK(wn::writeText(wn::joinPath(root, "zly.exe"), std::string("MZ") + std::string(8, '\x7F') + "WNPACK01"));
    CHECK(!wn::runtime::readEmbeddedPack(wn::joinPath(root, "zly.exe"), pack, error));
    // katalog zamiast pliku: dopisywana jest nazwa gry; brakująca ikona to błąd
    r = call(server, "waternelo_export_windows", args(R"({"project":"gra","out":"gra/export"})"));
    CHECK(!failed(r));
    std::string project;
    CHECK(wn::readText(wn::joinPath(root, "gra/project.json"), project));
    Json config = parse(project);
    config.set("icon", "assets/brak.png");
    CHECK(wn::writeText(wn::joinPath(root, "gra/project.json"), config.dump()));
    CHECK(failed(call(server, "waternelo_export_windows", a)));
    CHECK(wn::runtime::readEmbeddedPack(exe, pack, error)); // poprzedni eksport nietknięty
}
#endif

WN_TEST(root_can_be_project)
{
    const std::string root = freshDir("rootproject");
    wn::mcp::Server server({ root, "" });
    CHECK(!failed(call(server, "waternelo_create_project", args(R"({"path":"."})"))));
    CHECK(!failed(call(server, "waternelo_check", args(R"({"project":"."})"))));
    CHECK(failed(call(server, "waternelo_export_web", args(R"({"project":".","out":"scripts"})"))));
}

WN_TEST(claude_command_construction)
{
    const auto add = sp::claudeAddArguments("C:\\Program Files\\w\\waternelo.exe", "C:\\Users\\Zoë & Co\\Gry\\");
    const std::vector<std::string> expected = { "mcp", "add", "--scope", "user", "waternelo", "--",
        "C:\\Program Files\\w\\waternelo.exe", "mcp", "--root", "C:\\Users\\Zoë & Co\\Gry\\" };
    CHECK(add == expected);
    CHECK((sp::claudeRemoveArguments() == std::vector<std::string>{ "mcp", "remove", "--scope", "user", "waternelo" }));
    CHECK(sp::quoteWindowsArgument("a b") == "\"a b\"");
    CHECK(sp::quoteWindowsArgument("C:\\x\\") == "\"C:\\x\\\\\"");
    CHECK(sp::quoteWindowsArgument("a\"b") == "\"a\\\"b\"");
    sp::ProcessCommand command;
    std::string error;
    CHECK(sp::buildProcessCommand("C:\\bin\\claude.exe", add, "", command, error));
    CHECK(command.application == "C:\\bin\\claude.exe");
    CHECK(sp::buildProcessCommand("C:\\npm\\claude.cmd", add, "C:\\Windows\\System32\\cmd.exe", command, error));
    CHECK(command.application == "C:\\Windows\\System32\\cmd.exe");
    CHECK(command.commandLine.find(" /d /v:off /s /c \"\"C:\\npm\\claude.cmd\" \"mcp\"") != std::string::npos);
    CHECK(!sp::buildProcessCommand("C:\\npm\\claude.cmd", { "100%PATH%" }, "cmd.exe", command, error));
    CHECK(!sp::buildProcessCommand("C:\\npm\\claude.cmd", { "a\"&calc&\"" }, "cmd.exe", command, error));
}

#ifdef _WIN32
WN_TEST(quoting_round_trips_through_windows_parser)
{
    const std::vector<std::string> values = { "plain", "with space", "tail\\", "a\\\\\"b", "\"", "", "x & y | z", "\\\\srv\\a b\\" };
    std::string line = "prog";
    for (const auto& v : values) line += " " + sp::quoteWindowsArgument(v);
    int count = 0;
    wchar_t** parsed = CommandLineToArgvW(fs::u8path(line).wstring().c_str(), &count);
    CHECK(parsed && count == int(values.size()) + 1);
    for (int i = 1; parsed && i < count; i++) CHECK(fs::path(parsed[i]).u8string() == values[size_t(i - 1)]);
    if (parsed) LocalFree(parsed);
}

WN_TEST(cmd_script_receives_arguments_literally)
{
    const std::string dir = freshDir("cmd dir & (x)");
    const std::string script = wn::joinPath(dir, "claude.cmd");
    // zapisuje pierwszy argument do pliku obok skryptu
    wn::writeText(script, "@echo off\r\n>\"%~dp0out.txt\" echo %1\r\n");
    std::string windows = script;
    for (char& c : windows) if (c == '/') c = '\\';
    sp::ProcessCommand command;
    std::string error, written;
    CHECK(sp::buildProcessCommand(windows, { "a & echo INJECTED > hack.txt ^ | <b>" }, sp::environmentVariable("ComSpec"), command, error));
    int code = -1;
    CHECK(sp::runProcess(command, code, error));
    CHECK(code == 0);
    CHECK(wn::readText(wn::joinPath(dir, "out.txt"), written));
    CHECK(written.find("\"a & echo INJECTED > hack.txt ^ | <b>\"") == 0);
    CHECK(!wn::fileExists(wn::joinPath(dir, "hack.txt")));
}
#endif

WN_TEST(skills_install_and_uninstall)
{
    const std::string base = freshDir("skills"), source = wn::joinPath(base, "dist/skills"), target = wn::joinPath(base, "claude/skills");
    wn::writeText(wn::joinPath(source, "waternelo/SKILL.md"), "new");
    wn::writeText(wn::joinPath(source, "waternelo/reference/extra.md"), "extra");
    wn::writeText(wn::joinPath(source, "waternelo-art/SKILL.md"), "art");
    wn::writeText(wn::joinPath(source, "other/SKILL.md"), "other");
    wn::writeText(wn::joinPath(target, "waternelo/old.md"), "old");
    wn::writeText(wn::joinPath(target, "mine/SKILL.md"), "mine");
    std::vector<std::string> done, warnings;
    std::string error;
    CHECK(sp::installSkills(source, target, done, warnings, error));
    CHECK(done.size() == 2);
    CHECK(wn::fileExists(wn::joinPath(target, "waternelo/reference/extra.md")));
    CHECK(!wn::fileExists(wn::joinPath(target, "waternelo/old.md")));
    CHECK(!wn::fileExists(wn::joinPath(target, "other/SKILL.md")));
    done.clear();
    CHECK(sp::uninstallSkills(target, done, warnings, error));
    CHECK(done.size() == 2);
    CHECK(!wn::isDirectory(wn::joinPath(target, "waternelo")));
    CHECK(wn::fileExists(wn::joinPath(target, "mine/SKILL.md")));
    CHECK(!sp::installSkills(wn::joinPath(base, "missing"), target, done, warnings, error));

    // dowiązanie wewnątrz skilla: usuwamy dowiązanie, a nie to, na co wskazuje
    const std::string keep = wn::joinPath(base, "keep");
    wn::writeText(wn::joinPath(keep, "file.txt"), "k");
    done.clear();
    CHECK(sp::installSkills(source, target, done, warnings, error));
    CHECK(makeLink(wn::joinPath(target, "waternelo/inner"), keep));
    CHECK(makeLink(wn::joinPath(target, "waternelo-linked"), keep));
    done.clear();
    CHECK(sp::installSkills(source, target, done, warnings, error));
    CHECK(wn::fileExists(wn::joinPath(keep, "file.txt")));
    CHECK(makeLink(wn::joinPath(target, "waternelo/inner"), keep));
    done.clear();
    CHECK(sp::uninstallSkills(target, done, warnings, error));
    CHECK(done.size() == 2 && !warnings.empty());
    CHECK(wn::fileExists(wn::joinPath(keep, "file.txt")));
    CHECK(sp::removeTree(base, error));
    CHECK(!wn::isDirectory(base));
}

WN_TEST(http_routing)
{
    const std::string base = freshDir("http"), dir = wn::joinPath(base, "site");
    wn::writeText(wn::joinPath(dir, "index.html"), "<html></html>");
    wn::writeText(wn::joinPath(dir, "waternelo-player.wasm"), "w");
    wn::writeText(wn::joinPath(base, "secret.txt"), "s");
    auto get = [&](const std::string& target, const std::string& host = "127.0.0.1:8080", const std::string& method = "GET")
    {
        return sp::routeHttpRequest(method + " " + target + " HTTP/1.1\r\nHost: " + host + "\r\n\r\n", dir, 8080);
    };
    CHECK(get("/").status == 200 && get("/").contentType.find("text/html") == 0);
    CHECK(get("/waternelo-player.wasm?v=1").contentType == "application/wasm");
    CHECK(get("/", "localhost:8080").status == 200);
    CHECK(get("/", "evil.example:8080").status == 403);
    CHECK(get("/", "127.0.0.1:8080", "POST").status == 405);
    CHECK(get("/", "127.0.0.1:8080", "HEAD").headOnly);
    for (const char* bad : { "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt", "//etc/passwd",
                             "/C:/Windows/win.ini", "/%2Fsecret.txt" })
        CHECK(get(bad).status == 403);
    CHECK(get("/%00").status == 400);
    CHECK(get("/missing.js").status == 404);
    CHECK(sp::routeHttpRequest("garbage\r\n\r\n", dir, 8080).status == 400);
}

WN_TEST(http_server_starts_and_stops)
{
    const std::string dir = freshDir("httpserve");
    int port = 0, polls = 0;
    std::string error;
    CHECK(sp::serveDirectory(dir, 0, [&](int p) { port = p; }, [&] { return ++polls > 2; }, error));
    CHECK(port > 0);
}
