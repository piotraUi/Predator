// Serwer MCP: JSON-RPC 2.0 po stdio, jedna wiadomość na linię.
#include "wn/mcp.h"
#include "wn/platform.h"
#include "wn/runtime.h"
#include "wn/util.h"
#include "support.h"
#include "../cli/game_names.h"

#include <algorithm>
#include <cmath>
#include <deque>
#include <filesystem>
#include <istream>
#include <ostream>
#include <stdexcept>
#include <system_error>

namespace fs = std::filesystem;

namespace wn::mcp
{
    namespace
    {
        namespace sp = wn::mcp::support;

        const char* const ProtocolVersions[] = { "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05" };
        constexpr const char* LatestProtocol = "2025-06-18";

        constexpr size_t MaxMessageBytes = 16u * 1024 * 1024;
        constexpr size_t MaxReadBytes = 256u * 1024;
        constexpr size_t MaxWriteBytes = 1024u * 1024;
        constexpr size_t MaxImageBytes = 2u * 1024 * 1024; // PNG przed base64
        constexpr size_t MaxLogChars = 20000;
        constexpr size_t MaxStateChars = 30000;
        constexpr int MaxFrames = 3600;
        constexpr int MaxScreenSide = 4096;

        // Błąd narzędzia: trafia do wyniku z isError, żeby model mógł się poprawić
        struct ToolError : std::runtime_error { using std::runtime_error::runtime_error; };

        // --- budowanie JSON ---

        Json textContent(const std::string& text)
        {
            Json c = Json::object();
            c.set("type", "text").set("text", sp::sanitizeUtf8(text));
            return c;
        }

        Json imageContent(const Bytes& png)
        {
            Json c = Json::object();
            c.set("type", "image").set("data", base64Encode(png)).set("mimeType", "image/png");
            return c;
        }

        Json sanitized(const Json& j, int depth = 0)
        {
            if (depth > 64) return Json("...");
            if (j.isString()) return Json(sp::sanitizeUtf8(j.asString()));
            if (j.isNumber()) return std::isfinite(j.asNumber()) ? j : Json();
            if (j.isArray())
            {
                Json out = Json::array();
                for (const Json& item : j.items()) out.push(sanitized(item, depth + 1));
                return out;
            }
            if (j.isObject())
            {
                Json out = Json::object();
                for (const auto& member : j.members()) out.set(sp::sanitizeUtf8(member.first), sanitized(member.second, depth + 1));
                return out;
            }
            return j;
        }

        Json prop(const char* type, const std::string& description)
        {
            Json p = Json::object();
            p.set("type", type).set("description", description);
            return p;
        }

        Json strings(std::initializer_list<const char*> values)
        {
            Json a = Json::array();
            for (const char* v : values) a.push(v);
            return a;
        }

        Json schema(Json properties, Json required)
        {
            Json s = Json::object();
            s.set("type", "object").set("properties", std::move(properties));
            if (required.size() > 0) s.set("required", std::move(required));
            s.set("additionalProperties", false);
            return s;
        }

        Json tool(const char* name, const char* title, const std::string& description, Json inputSchema,
                  bool readOnly, bool destructive)
        {
            Json annotations = Json::object();
            annotations.set("title", title).set("readOnlyHint", readOnly).set("destructiveHint", destructive)
                       .set("openWorldHint", false);
            Json t = Json::object();
            t.set("name", name).set("title", title).set("description", description)
             .set("inputSchema", std::move(inputSchema)).set("annotations", std::move(annotations));
            return t;
        }

        Json toolList()
        {
            const std::string projectHelp =
                "Katalog projektu względem katalogu głównego serwera, np. \"mojagra\" (\".\" gdy katalog główny jest projektem).";
            const std::string fileHelp = "Ścieżka pliku względem projektu, z '/', np. \"scripts/player.wl\".";
            auto projectOnly = [&]
            {
                Json p = Json::object();
                p.set("project", prop("string", projectHelp));
                return p;
            };
            auto projectFile = [&]
            {
                Json p = projectOnly();
                p.set("file", prop("string", fileHelp));
                return p;
            };

            Json list = Json::array();

            Json docsProps = Json::object();
            Json topic = prop("string", "\"overview\" - wprowadzenie i sposób pracy, \"script\" - język WaterScript i API gry, "
                                        "\"format\" - pliki projektu i scen.");
            topic.set("enum", strings({ "script", "format", "overview" }));
            docsProps.set("topic", std::move(topic));
            list.push(tool("waternelo_docs", "Dokumentacja Waternelo",
                "Zwraca dokumentację silnika gier 2D Waternelo. Przeczytaj \"format\" i \"script\" ZANIM napiszesz "
                "pierwszą scenę lub skrypt - WaterScript to własny język, nie Lua ani JavaScript.",
                schema(std::move(docsProps), strings({ "topic" })), true, false));

            list.push(tool("waternelo_list_projects", "Lista projektów",
                "Wyszukuje projekty Waternelo (katalogi z project.json) w katalogu głównym serwera.",
                schema(Json::object(), Json::array()), true, false));

            Json createProps = Json::object();
            createProps.set("path", prop("string", "Katalog nowego projektu względem katalogu głównego, np. \"gry/skoczek\"."));
            Json templates = Json::array();
            for (const std::string& name : runtime::templateNames()) templates.push(name);
            Json templateProp = prop("string", "Szablon startowy (domyślnie \"empty\").");
            if (templates.size() > 0) templateProp.set("enum", std::move(templates));
            createProps.set("template", std::move(templateProp));
            list.push(tool("waternelo_create_project", "Nowy projekt",
                "Tworzy nowy projekt gry z szablonu i zwraca listę plików. Nie nadpisuje istniejącego projektu.",
                schema(std::move(createProps), strings({ "path" })), false, false));

            list.push(tool("waternelo_list_files", "Pliki projektu", "Lista plików projektu z rozmiarami.",
                schema(projectOnly(), strings({ "project" })), true, false));

            list.push(tool("waternelo_read_file", "Odczyt pliku",
                "Czyta plik projektu: tekst (do 256 KB) albo obraz PNG.",
                schema(projectFile(), strings({ "project", "file" })), true, false));

            Json writeProps = projectFile();
            writeProps.set("content", prop("string", "Pełna nowa zawartość pliku (UTF-8)."));
            list.push(tool("waternelo_write_file", "Zapis pliku",
                "Tworzy lub nadpisuje CAŁY plik tekstowy projektu (.json, .wl, .txt, .md), tworząc brakujące katalogi. "
                "W odpowiedzi zwraca diagnostykę całego projektu - popraw zgłoszone błędy przed dalszą pracą.",
                schema(std::move(writeProps), strings({ "project", "file", "content" })), false, true));

            list.push(tool("waternelo_delete_file", "Usunięcie pliku",
                "Usuwa jeden plik projektu (nie można usunąć project.json) i zwraca diagnostykę.",
                schema(projectFile(), strings({ "project", "file" })), false, true));

            list.push(tool("waternelo_check", "Sprawdzenie projektu",
                "Sprawdza JSON, sceny, składnię skryptów i brakujące pliki bez uruchamiania gry.",
                schema(projectOnly(), strings({ "project" })), true, false));

            Json inputProps = Json::object();
            inputProps.set("from", prop("integer", "Pierwsza klatka (od 0), w której wejście jest aktywne."));
            inputProps.set("to", prop("integer", "Ostatnia aktywna klatka (włącznie); domyślnie równa from."));
            Json keys = prop("array", "Wciśnięte klawisze, np. [\"right\",\"space\"]. Nazwy: a-z, 0-9, left, right, up, down, "
                                      "space, enter, escape, shift, ctrl, alt, tab, f1-f12.");
            Json keyItem = Json::object();
            keyItem.set("type", "string");
            keys.set("items", std::move(keyItem));
            inputProps.set("keys", std::move(keys));
            inputProps.set("mouseX", prop("integer", "Pozycja myszy w pikselach obrazu gry."));
            inputProps.set("mouseY", prop("integer", "Pozycja myszy w pikselach obrazu gry."));
            inputProps.set("mouseDown", prop("boolean", "Czy lewy przycisk myszy jest wciśnięty."));
            Json inputs = prop("array", "Symulowane wejście w przedziałach klatek.");
            inputs.set("items", schema(std::move(inputProps), strings({ "from" })));

            Json runProps = projectOnly();
            runProps.set("frames", prop("integer", "Liczba klatek po 1/60 s (domyślnie 120, maksymalnie 3600)."));
            runProps.set("inputs", std::move(inputs));
            runProps.set("scene", prop("string", "Scena startowa względem projektu (domyślnie mainScene z project.json)."));
            runProps.set("seed", prop("integer", "Ziarno losowości dla powtarzalnych wyników (domyślnie 1)."));
            runProps.set("screenshot", prop("boolean", "Czy dołączyć obraz ostatniej klatki (domyślnie true)."));
            list.push(tool("waternelo_run", "Uruchomienie gry",
                "Uruchamia grę bez okna przez podaną liczbę klatek z symulowanym wejściem. Zwraca log (print i błędy), "
                "końcowy stan sceny i zrzut ekranu. Używaj do testowania, czy gra działa tak jak powinna.",
                schema(std::move(runProps), strings({ "project" })), true, false));

            Json exportProps = projectOnly();
            exportProps.set("out", prop("string", "Katalog wyjściowy względem katalogu głównego, np. \"export/mojagra\". "
                                                  "Pusty albo z poprzednim eksportem."));
            list.push(tool("waternelo_export_web", "Eksport do przeglądarki",
                "Eksportuje grę do wersji WWW (index.html, wasm, game.wnpack), gotowej do wrzucenia na hosting, np. itch.io.",
                schema(std::move(exportProps), strings({ "project", "out" })), false, true));

            Json windowsProps = projectOnly();
            windowsProps.set("out", prop("string", "Plik .exe (albo katalog) względem katalogu głównego, np. "
                                                   "\"export/MojaGra.exe\"."));
            list.push(tool("waternelo_export_windows", "Eksport na Windows",
                "Eksportuje grę do jednego samodzielnego pliku .exe dla Windows (z ikoną i tytułem gry) oraz pliku "
                "z licencjami obok. Nadpisuje tylko wcześniejszy eksport.",
                schema(std::move(windowsProps), strings({ "project", "out" })), false, true));

            return list;
        }

        // --- argumenty ---

        std::string requiredString(const Json& args, const char* name)
        {
            if (!args[name].isString()) throw ToolError(std::string("Brak wymaganego argumentu tekstowego \"") + name + "\".");
            return args[name].asString();
        }

        long long integerArgument(const Json& value, const std::string& name, long long def)
        {
            if (value.isNull()) return def;
            const double d = value.asNumber(0);
            if (!value.isNumber() || !std::isfinite(d) || d != std::floor(d) || std::fabs(d) > 4294967295.0)
                throw ToolError("Argument \"" + name + "\" musi być liczbą całkowitą.");
            return static_cast<long long>(d);
        }

        bool boolArgument(const Json& value, const std::string& name, bool def)
        {
            if (value.isNull()) return def;
            if (!value.isBool()) throw ToolError("Argument \"" + name + "\" musi być true albo false.");
            return value.asBool();
        }

        // --- projekty ---

        std::string insideRoot(const Options& options, const std::string& path)
        {
            std::string full, error;
            if (!sp::resolveInside(options.root, path, full, error)) throw ToolError(error);
            return full;
        }

        std::string projectDirectory(const Options& options, const Json& args, bool mustBeProject = true)
        {
            const std::string name = requiredString(args, "project");
            const std::string dir = insideRoot(options, name);
            if (!isDirectory(dir)) throw ToolError("Nie ma takiego katalogu projektu: " + name);
            if (mustBeProject && !fileExists(joinPath(dir, "project.json")))
                throw ToolError("To nie jest projekt Waternelo (brak project.json): " + name);
            return dir;
        }

        // Narzędzia czytające cały projekt: żadne dowiązanie nie może prowadzić poza katalog główny
        void checkTree(const Options& options, const std::string& dir)
        {
            std::string error;
            if (!sp::treeStaysInside(options.root, dir, error)) throw ToolError(error);
        }

        struct FilePath { std::string project, relative, full; };

        FilePath projectFile(const Options& options, const Json& args)
        {
            FilePath f;
            f.project = projectDirectory(options, args);
            const std::string file = requiredString(args, "file");
            std::string error;
            if (!sp::normalizeRelativePath(file, f.relative, error)) throw ToolError(error);
            if (f.relative.empty()) throw ToolError("Podaj nazwę pliku.");
            // sprawdzane względem projektu: dowiązanie nie może wyprowadzić nawet do innego projektu
            if (!sp::resolveInside(f.project, f.relative, f.full, error)) throw ToolError(error);
            return f;
        }

        bool endsWithIgnoreCase(const std::string& s, const std::string& suffix)
        {
            if (s.size() < suffix.size()) return false;
            for (size_t i = 0; i < suffix.size(); i++)
            {
                char c = s[s.size() - suffix.size() + i];
                if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
                if (c != suffix[i]) return false;
            }
            return true;
        }

        std::string diagnosticsText(const std::string& dir)
        {
            const std::vector<runtime::Diagnostic> list = runtime::checkProject(dir);
            if (list.empty()) return "Diagnostyka: brak błędów i ostrzeżeń.";
            int errors = 0;
            for (const auto& d : list) errors += d.isError ? 1 : 0;
            std::string out = "Diagnostyka: błędy: " + std::to_string(errors) +
                              ", ostrzeżenia: " + std::to_string(int(list.size()) - errors) + "\n";
            size_t shown = 0;
            for (const auto& d : list)
            {
                if (shown == 100 || out.size() > 16000) { out += "... (dalsze pominięto)\n"; break; }
                out += d.isError ? "BŁĄD " : "UWAGA ";
                out += d.file;
                if (d.line > 0) out += ":" + std::to_string(d.line);
                out += ": " + d.message.substr(0, 500) + "\n";
                shown++;
            }
            return out;
        }

        std::vector<std::string> projectFiles(const std::string& dir)
        {
            std::vector<std::string> visible;
            for (const std::string& file : listFiles(dir))
            {
                std::string normalized, full, error;
                if (sp::normalizeRelativePath(file, normalized, error) && sp::resolveInside(dir, normalized, full, error))
                    visible.push_back(normalized);
            }
            return visible;
        }

        std::string filesText(const std::string& dir)
        {
            const std::vector<std::string> files = projectFiles(dir);
            if (files.empty()) return "(brak plików)\n";
            std::string out;
            size_t shown = 0;
            for (const std::string& file : files)
            {
                if (shown++ == 500) { out += "... i " + std::to_string(files.size() - 500) + " kolejnych\n"; break; }
                std::error_code ec;
                const auto size = fs::file_size(fs::u8path(joinPath(dir, file)), ec);
                out += file;
                if (!ec) out += "  (" + std::to_string(static_cast<unsigned long long>(size)) + " B)";
                out += "\n";
            }
            return out;
        }

        void requireSmallFile(const std::string& full, size_t limit, const std::string& name)
        {
            std::error_code ec;
            if (!fs::is_regular_file(fs::u8path(full), ec)) throw ToolError("Nie ma takiego pliku: " + name);
            const auto size = fs::file_size(fs::u8path(full), ec);
            if (ec || size > limit) throw ToolError("Plik jest zbyt duży (limit " + std::to_string(limit / 1024) + " KB): " + name);
        }

        // --- narzędzia ---

        std::string loadDocs(const std::string& topic)
        {
            const std::string name = topic == "script" ? "SCRIPT.md" : topic == "format" ? "FORMAT.md" : "OVERVIEW.md";
            std::vector<std::string> directories;
            const std::string custom = sp::environmentVariable("WATERNELO_DOCS");
            if (!custom.empty()) directories.push_back(custom);
            // obok programu (dist/docs), a dla programów z katalogu budowania - wyżej w drzewie źródeł
            std::string base = executableDirectory();
            for (int level = 0; level < 5 && !base.empty(); level++)
            {
                directories.push_back(joinPath(base, "docs"));
                const std::string parent = parentPath(base);
                if (parent == base) break;
                base = parent;
            }
            for (const std::string& dir : directories)
            {
                std::string text;
                if (readText(joinPath(dir, name), text)) return text;
                // OVERVIEW jest opcjonalny; ten sam katalog z dokumentacją rozpoznajemy po SCRIPT.md
                if (topic == "overview" && fileExists(joinPath(dir, "SCRIPT.md"))) break;
            }
            if (topic != "overview")
                throw ToolError("Nie znaleziono pliku docs/" + name + " obok programu waternelo (ustaw WATERNELO_DOCS albo zainstaluj pełny pakiet).");
            return "# Waternelo\n\n"
                   "Silnik gier 2D z własnym językiem WaterScript (pliki .wl). Projekt to katalog z project.json, "
                   "scenami (scenes/*.scene.json), skryptami (scripts/*.wl) i obrazami (assets/*.png).\n\n"
                   "Sposób pracy:\n"
                   "1. waternelo_docs z tematami \"format\" i \"script\".\n"
                   "2. waternelo_create_project albo waternelo_list_projects.\n"
                   "3. waternelo_read_file / waternelo_write_file - po zapisie popraw błędy z diagnostyki.\n"
                   "4. waternelo_run z symulowanym wejściem; obejrzyj log, stan i zrzut ekranu.\n"
                   "5. waternelo_export_web albo waternelo_export_windows, gdy gra jest gotowa.\n";
        }

        Json single(const std::string& text)
        {
            Json content = Json::array();
            content.push(textContent(text));
            return content;
        }

        Json docsTool(const Options&, const Json& args)
        {
            const std::string topic = requiredString(args, "topic");
            if (topic != "script" && topic != "format" && topic != "overview")
                throw ToolError("Nieznany temat. Dostępne: script, format, overview.");
            return single(loadDocs(topic));
        }

        Json listProjectsTool(const Options& options, const Json&)
        {
            if (!isDirectory(options.root)) throw ToolError("Katalog główny nie istnieje: " + options.root);
            std::vector<std::string> found;
            std::deque<std::pair<std::string, int>> queue{ { "", 0 } };
            size_t visited = 0;
            while (!queue.empty() && visited < 5000 && found.size() < 200)
            {
                const auto [relative, depth] = queue.front();
                queue.pop_front();
                visited++;
                const std::string dir = relative.empty() ? options.root : joinPath(options.root, relative);
                if (fileExists(joinPath(dir, "project.json")))
                {
                    runtime::ProjectConfig config;
                    std::string error, line = relative.empty() ? "." : relative;
                    std::string full;
                    // project.json będący dowiązaniem na zewnątrz nie jest czytany
                    if (!sp::resolveInside(options.root, joinPath(line, "project.json"), full, error)) continue;
                    if (runtime::loadProjectConfig(dir, config, error))
                        line += "  - " + config.name + " (" + std::to_string(config.width) + "x" + std::to_string(config.height) + ")";
                    else
                        line += "  - (błędny project.json)";
                    found.push_back(line);
                    continue;
                }
                if (depth >= 4) continue;
                std::error_code ec;
                fs::directory_iterator it(fs::u8path(dir), fs::directory_options::skip_permission_denied, ec), end;
                std::vector<std::string> children;
                for (; !ec && it != end && children.size() < 2000; it.increment(ec))
                {
                    std::error_code step;
                    if (!it->is_directory(step)) continue;
                    const std::string name = it->path().filename().u8string();
                    if (name.empty() || name[0] == '.' || name == "build" || name == "export" || name == "node_modules") continue;
                    const std::string child = relative.empty() ? name : relative + "/" + name;
                    if (sp::isLink(joinPath(options.root, child))) continue;
                    children.push_back(child);
                }
                std::sort(children.begin(), children.end());
                for (std::string& child : children) queue.emplace_back(std::move(child), depth + 1);
            }
            std::string out = "Katalog główny: " + options.root + "\n";
            if (found.empty()) out += "Brak projektów. Utwórz nowy przez waternelo_create_project.\n";
            else
            {
                out += "Projekty (" + std::to_string(found.size()) + "):\n";
                for (const std::string& line : found) out += "- " + line + "\n";
            }
            return single(out);
        }

        Json createProjectTool(const Options& options, const Json& args)
        {
            const std::string path = requiredString(args, "path");
            if (!args["template"].isNull() && !args["template"].isString()) throw ToolError("Argument \"template\" musi być tekstem.");
            const std::string templateName = args["template"].asString("empty");
            const std::vector<std::string> names = runtime::templateNames();
            if (std::find(names.begin(), names.end(), templateName) == names.end())
            {
                std::string all;
                for (const std::string& n : names) all += (all.empty() ? "" : ", ") + n;
                throw ToolError("Nieznany szablon \"" + templateName + "\". Dostępne: " + all);
            }
            const std::string dir = insideRoot(options, path);
            if (fileExists(dir) && !isDirectory(dir)) throw ToolError("Pod tą ścieżką jest plik: " + path);
            checkTree(options, dir);
            std::string error;
            if (!runtime::createProject(dir, templateName, error)) throw ToolError("Nie utworzono projektu: " + error);
            return single("Utworzono projekt \"" + path + "\" z szablonu \"" + templateName + "\".\nPliki:\n" +
                          filesText(dir) + diagnosticsText(dir));
        }

        Json listFilesTool(const Options& options, const Json& args)
        {
            const std::string dir = projectDirectory(options, args);
            checkTree(options, dir);
            return single(filesText(dir));
        }

        Json readFileTool(const Options& options, const Json& args)
        {
            const FilePath f = projectFile(options, args);
            const bool png = endsWithIgnoreCase(f.relative, ".png");
            requireSmallFile(f.full, png ? MaxImageBytes : MaxReadBytes, f.relative);
            Bytes data;
            if (!readFile(f.full, data)) throw ToolError("Nie można odczytać pliku: " + f.relative);
            if (png)
            {
                Image image;
                std::string error;
                if (!decodePng(data, image, error)) throw ToolError("Uszkodzony PNG: " + error);
                Json content = single("Obraz " + f.relative + ": " + std::to_string(image.width) + "x" + std::to_string(image.height));
                content.push(imageContent(data));
                return content;
            }
            std::string text(data.begin(), data.end());
            if (text.compare(0, 3, "\xEF\xBB\xBF") == 0) text.erase(0, 3);
            if (text.find('\0') != std::string::npos) throw ToolError("To plik binarny, nie można go pokazać jako tekst: " + f.relative);
            return single(text);
        }

        Json writeFileTool(const Options& options, const Json& args)
        {
            const FilePath f = projectFile(options, args);
            const std::string content = requiredString(args, "content");
            if (content.size() > MaxWriteBytes) throw ToolError("Zawartość jest zbyt duża (limit 1024 KB).");
            if (!(endsWithIgnoreCase(f.relative, ".json") || endsWithIgnoreCase(f.relative, ".wl") ||
                  endsWithIgnoreCase(f.relative, ".txt") || endsWithIgnoreCase(f.relative, ".md")))
                throw ToolError("Można zapisywać tylko pliki .json, .wl, .txt i .md.");
            if (isDirectory(f.full)) throw ToolError("Pod tą ścieżką jest katalog: " + f.relative);
            const bool existed = fileExists(f.full);
            if (!writeText(f.full, content)) throw ToolError("Nie można zapisać pliku: " + f.relative);
            checkTree(options, f.project);
            return single(std::string(existed ? "Nadpisano " : "Utworzono ") + f.relative + " (" +
                          std::to_string(content.size()) + " B).\n" + diagnosticsText(f.project));
        }

        Json deleteFileTool(const Options& options, const Json& args)
        {
            const FilePath f = projectFile(options, args);
            std::error_code ec;
            const fs::path path = fs::u8path(f.full);
            if (!fs::is_regular_file(path, ec)) throw ToolError("Nie ma takiego pliku: " + f.relative);
            if (fs::equivalent(path, fs::u8path(joinPath(f.project, "project.json")), ec))
                throw ToolError("Nie można usunąć project.json.");
            if (!fs::remove(path, ec) || ec) throw ToolError("Nie można usunąć pliku: " + f.relative);
            checkTree(options, f.project);
            return single("Usunięto " + f.relative + ".\n" + diagnosticsText(f.project));
        }

        Json checkTool(const Options& options, const Json& args)
        {
            const std::string dir = projectDirectory(options, args, false);
            checkTree(options, dir);
            return single(diagnosticsText(dir));
        }

        std::vector<runtime::HeadlessInput> parseInputs(const Json& value)
        {
            std::vector<runtime::HeadlessInput> inputs;
            if (value.isNull()) return inputs;
            if (!value.isArray()) throw ToolError("\"inputs\" musi być tablicą.");
            if (value.size() > 1000) throw ToolError("Zbyt wiele wpisów w \"inputs\" (limit 1000).");
            for (const Json& item : value.items())
            {
                if (!item.isObject()) throw ToolError("Każdy element \"inputs\" musi być obiektem.");
                runtime::HeadlessInput input;
                auto clampFrame = [](long long v) { return int(std::max<long long>(0, std::min<long long>(v, MaxFrames))); };
                const long long from = integerArgument(item["from"], "inputs.from", 0);
                const long long to = integerArgument(item["to"], "inputs.to", from);
                if (to < from) throw ToolError("\"inputs.to\" nie może być mniejsze niż \"from\".");
                input.fromFrame = clampFrame(from);
                input.toFrame = clampFrame(to);
                if (!item["keys"].isNull() && !item["keys"].isArray()) throw ToolError("\"inputs.keys\" musi być tablicą nazw klawiszy.");
                if (item["keys"].size() > 32) throw ToolError("Zbyt wiele klawiszy w jednym wpisie.");
                for (const Json& key : item["keys"].items())
                {
                    if (keyFromName(key.asString()) == Key::Unknown)
                        throw ToolError("Nieznana nazwa klawisza: " + key.dump().substr(0, 50) +
                                        " (np. \"left\", \"space\", \"a\").");
                    input.keys.push_back(key.asString());
                }
                auto coordinate = [](long long v) { return int(std::max<long long>(-1, std::min<long long>(v, 100000))); };
                input.mouseX = coordinate(integerArgument(item["mouseX"], "inputs.mouseX", -1));
                input.mouseY = coordinate(integerArgument(item["mouseY"], "inputs.mouseY", -1));
                input.mouseDown = boolArgument(item["mouseDown"], "inputs.mouseDown", false);
                inputs.push_back(std::move(input));
            }
            return inputs;
        }

        std::string clip(const std::string& s, size_t limit)
        {
            if (s.size() <= limit) return s;
            size_t end = limit;
            while (end > 0 && (static_cast<unsigned char>(s[end]) & 0xC0) == 0x80) end--;
            return s.substr(0, end) + "...";
        }

        std::string logText(const std::vector<runtime::LogLine>& log)
        {
            if (log.empty()) return "(pusty)\n";
            auto format = [](const runtime::LogLine& l) { return (l.isError ? "[BŁĄD] " : "") + clip(l.text, 500) + "\n"; };
            std::string whole;
            for (size_t i = 0; i < log.size() && whole.size() <= MaxLogChars && i < 200; i++) whole += format(log[i]);
            if (log.size() <= 200 && whole.size() <= MaxLogChars) return whole;
            // za długi: początek, błędy ze środka i koniec
            std::string head, tail;
            size_t headEnd = 0;
            while (headEnd < log.size() && headEnd < 40 && head.size() < MaxLogChars / 4) head += format(log[headEnd++]);
            size_t tailStart = log.size();
            while (tailStart > headEnd && log.size() - tailStart < 100 && tail.size() < MaxLogChars / 2)
                tail = format(log[--tailStart]) + tail;
            std::string errors;
            int count = 0;
            for (size_t i = headEnd; i < tailStart && count < 20 && errors.size() < MaxLogChars / 4; i++)
                if (log[i].isError) { errors += format(log[i]); count++; }
            std::string out = head + "... (pominięto wiersze; razem " + std::to_string(log.size()) + ")\n";
            if (!errors.empty()) out += "Błędy z pominiętej części:\n" + errors + "...\n";
            return out + tail;
        }

        std::string stateText(const Json& raw)
        {
            const Json state = sanitized(raw);
            std::string out = state.dump();
            if (out.size() <= MaxStateChars) return out;
            Json reduced = Json::object();
            for (const auto& member : state.members())
                if (member.first != "entities" && member.second.dump().size() < 2000) reduced.set(member.first, member.second);
            Json entities = Json::array();
            size_t used = reduced.dump().size();
            for (const Json& entity : state["entities"].items())
            {
                const size_t size = entity.dump().size() + 1;
                if (used + size > MaxStateChars) break;
                used += size;
                entities.push(entity);
            }
            const size_t shown = entities.size();
            reduced.set("entities", std::move(entities));
            return reduced.dump() + "\n(stan skrócony: pokazano " + std::to_string(shown) + " z " +
                   std::to_string(state["entities"].size()) + " obiektów)";
        }

        Image downscale(const Image& source, int factor)
        {
            Image out(std::max(1, source.width / factor), std::max(1, source.height / factor));
            for (int y = 0; y < out.height; y++)
                for (int x = 0; x < out.width; x++)
                    out.pixels[size_t(y) * out.width + x] =
                        source.pixels[size_t(std::min(y * factor, source.height - 1)) * source.width +
                                      std::min(x * factor, source.width - 1)];
            return out;
        }

        Json runTool(const Options& options, const Json& args)
        {
            const std::string dir = projectDirectory(options, args);
            checkTree(options, dir);
            const long long requested = integerArgument(args["frames"], "frames", 120);
            if (requested < 1) throw ToolError("\"frames\" musi być co najmniej 1.");
            const int frames = int(std::min<long long>(requested, MaxFrames));
            const std::vector<runtime::HeadlessInput> inputs = parseInputs(args["inputs"]);
            const long long seed = integerArgument(args["seed"], "seed", 1);
            const bool screenshot = boolArgument(args["screenshot"], "screenshot", true);
            std::string scene;
            if (!args["scene"].isNull())
            {
                std::string error, full;
                if (!sp::normalizeRelativePath(requiredString(args, "scene"), scene, error)) throw ToolError(error);
                if (!sp::resolveInside(dir, scene.empty() ? "." : scene, full, error)) throw ToolError(error);
            }
            runtime::ProjectConfig config;
            std::string configError;
            if (!runtime::loadProjectConfig(dir, config, configError)) throw ToolError(configError);
            if (config.width < 1 || config.height < 1 || config.width > MaxScreenSide || config.height > MaxScreenSide)
                throw ToolError("Rozmiar ekranu w project.json musi mieścić się w zakresie 1-4096.");

            const runtime::HeadlessResult result =
                runtime::runHeadless(dir, frames, inputs, scene, static_cast<unsigned>(seed));

            std::string summary = result.ok ? "Gra uruchomiona."
                : (result.framesRun > 0 ? "Gra działała z błędami: " : "Uruchomienie nieudane: ") + result.error;
            summary += "\nWykonane klatki: " + std::to_string(result.framesRun) + " z " + std::to_string(frames);
            if (requested > MaxFrames) summary += " (ograniczono do " + std::to_string(MaxFrames) + ")";
            size_t errors = 0;
            for (const auto& line : result.log) errors += line.isError ? 1 : 0;
            summary += "\nBłędy w logu: " + std::to_string(errors);

            Json content = single(summary);
            content.push(textContent("Log:\n" + logText(result.log)));
            if (!result.state.isNull()) content.push(textContent("Końcowy stan sceny:\n" + stateText(result.state)));
            const Image& screen = result.screen;
            if (screenshot && !screen.empty() && screen.pixels.size() == size_t(screen.width) * screen.height)
            {
                int factor = 1;
                while (screen.width / factor > 1280 || screen.height / factor > 960) factor++;
                Bytes png = encodePng(factor == 1 ? screen : downscale(screen, factor));
                while (png.size() > MaxImageBytes && factor < 64) png = encodePng(downscale(screen, factor *= 2));
                if (factor > 1) content.push(textContent("Zrzut ekranu pomniejszony " + std::to_string(factor) + " razy."));
                content.push(imageContent(png));
            }
            if (!result.ok)
            {
                // sygnalizowane wyjątkiem nie byłoby logu, więc oznaczamy wynik osobno
                Json marker = Json::object();
                marker.set("failed", true).set("content", std::move(content));
                return marker;
            }
            return content;
        }

        Json exportTool(const Options& options, const Json& args)
        {
            const std::string dir = projectDirectory(options, args);
            checkTree(options, dir);
            const std::string outName = requiredString(args, "out");
            std::string outRelative, projectRelative, error;
            if (!sp::normalizeRelativePath(outName, outRelative, error)) throw ToolError(error);
            if (!sp::normalizeRelativePath(requiredString(args, "project"), projectRelative, error)) throw ToolError(error);
            if (outRelative.empty()) throw ToolError("\"out\" nie może być katalogiem głównym - podaj podkatalog, np. \"export/gra\".");
            const std::string out = insideRoot(options, outRelative);
            if (fileExists(out) && !isDirectory(out)) throw ToolError("\"out\" wskazuje na plik.");

            std::error_code ec;
            // 'out' nie może być projektem ani katalogiem zawierającym projekt
            for (fs::path p = fs::u8path(dir); !p.empty() && p != p.parent_path(); p = p.parent_path())
                if (fs::equivalent(p, fs::u8path(out), ec)) throw ToolError("\"out\" nie może być katalogiem projektu ani katalogiem nadrzędnym.");
            // wewnątrz projektu tylko export/ i build/ (są pomijane przy pakowaniu)
            const std::string prefix = projectRelative.empty() ? "" : projectRelative + "/";
            if (outRelative.compare(0, prefix.size(), prefix) == 0)
            {
                const std::string inner = outRelative.substr(prefix.size());
                const std::string first = inner.substr(0, inner.find('/'));
                if (first != "export" && first != "build")
                    throw ToolError("Wewnątrz projektu można eksportować tylko do \"export/\" lub \"build/\".");
            }
            if (isDirectory(out) && !fs::is_empty(fs::u8path(out), ec) && !fileExists(joinPath(out, "game.wnpack")))
                throw ToolError("Katalog wyjściowy nie jest pusty i nie wygląda na poprzedni eksport: " + outName);
            checkTree(options, out);
            if (options.webPlayer.empty() || !fileExists(joinPath(options.webPlayer, "waternelo-player.wasm")))
                throw ToolError("Brak odtwarzacza WWW (waternelo-player.js/.wasm, player.html) w: " + options.webPlayer +
                                ". Zbuduj go poleceniem build.ps1 -Web.");
            if (!runtime::exportWeb(dir, out, options.webPlayer, error)) throw ToolError("Eksport nieudany: " + error);
            std::string files;
            for (const std::string& file : listFiles(out)) files += "- " + file + "\n";
            return single("Wyeksportowano do \"" + outRelative + "\":\n" + files +
                          "Uruchom przez serwer HTTP (np. \"waternelo serve\") - otwarcie pliku z dysku nie zadziała.");
        }

        Json exportWindowsTool(const Options& options, const Json& args)
        {
            const std::string dir = projectDirectory(options, args);
            checkTree(options, dir);
            const std::string outName = requiredString(args, "out");
            std::string outRelative, projectRelative, error;
            if (!sp::normalizeRelativePath(outName, outRelative, error)) throw ToolError(error);
            if (!sp::normalizeRelativePath(requiredString(args, "project"), projectRelative, error)) throw ToolError(error);
            if (!endsWithIgnoreCase(outRelative, ".exe"))
            {
                runtime::ProjectConfig project;
                if (!runtime::loadProjectConfig(dir, project, error)) throw ToolError(error);
                outRelative = (outRelative.empty() ? "" : outRelative + "/") + safeGameName(project.name) + ".exe";
            }
            // wewnątrz projektu tylko export/ i build/ (są pomijane przy pakowaniu)
            const std::string prefix = projectRelative.empty() ? "" : projectRelative + "/";
            if (outRelative.compare(0, prefix.size(), prefix) == 0)
            {
                const std::string inner = outRelative.substr(prefix.size());
                const std::string first = inner.substr(0, inner.find('/'));
                if (first != "export" && first != "build")
                    throw ToolError("Wewnątrz projektu można eksportować tylko do \"export/\" lub \"build/\".");
            }
            // oba zapisywane pliki muszą zostać wewnątrz katalogu głównego (także przez dowiązania)
            const std::string licenses = outRelative.substr(0, outRelative.size() - 4) + "-licencje.txt";
            const std::string out = insideRoot(options, outRelative);
            insideRoot(options, licenses);
            const std::string player = sp::windowsPlayer();
            if (!fileExists(player))
                throw ToolError("Brak odtwarzacza gier Windows (waternelo-game.exe): " + player + ". Zbuduj go poleceniem build.ps1.");
            if (!runtime::exportWindows(dir, out, player, error)) throw ToolError("Eksport nieudany: " + error);
            return single("Wyeksportowano grę do \"" + outRelative + "\" (jeden samodzielny plik) oraz \"" + licenses + "\".");
        }

        using ToolFunction = Json (*)(const Options&, const Json&);
        struct ToolEntry { const char* name; ToolFunction function; };
        const ToolEntry Tools[] = {
            { "waternelo_docs", docsTool },
            { "waternelo_list_projects", listProjectsTool },
            { "waternelo_create_project", createProjectTool },
            { "waternelo_list_files", listFilesTool },
            { "waternelo_read_file", readFileTool },
            { "waternelo_write_file", writeFileTool },
            { "waternelo_delete_file", deleteFileTool },
            { "waternelo_check", checkTool },
            { "waternelo_run", runTool },
            { "waternelo_export_web", exportTool },
            { "waternelo_export_windows", exportWindowsTool },
        };

        // --- JSON-RPC ---

        Json errorReply(const Json& id, int code, const std::string& message)
        {
            Json e = Json::object();
            e.set("code", code).set("message", sp::sanitizeUtf8(message));
            Json r = Json::object();
            r.set("jsonrpc", "2.0").set("id", id).set("error", std::move(e));
            return r;
        }

        Json resultReply(const Json& id, Json result)
        {
            Json r = Json::object();
            r.set("jsonrpc", "2.0").set("id", id).set("result", std::move(result));
            return r;
        }

        // Czyta linię z ograniczeniem długości; false na końcu wejścia
        bool readLine(std::istream& in, std::string& line, bool& tooLong)
        {
            line.clear();
            tooLong = false;
            std::streambuf* buffer = in.rdbuf();
            bool any = false;
            for (;;)
            {
                const int c = buffer->sbumpc();
                if (c == std::char_traits<char>::eof()) return any;
                any = true;
                if (c == '\n') return true;
                if (line.size() < MaxMessageBytes) line += char(c);
                else tooLong = true;
            }
        }
    }

    Server::Server(Options options) : m_options(std::move(options))
    {
        m_options.root = sp::absolutePath(m_options.root);
        if (!m_options.webPlayer.empty()) m_options.webPlayer = sp::absolutePath(m_options.webPlayer);
    }

    Json Server::handle(const Json& message)
    {
        // paczki żądań (JSON-RPC batch, wersja 2025-03-26)
        if (message.isArray())
        {
            if (message.size() == 0 || message.size() > 100) return errorReply(Json(), -32600, "Invalid Request: batch");
            Json replies = Json::array();
            for (const Json& item : message.items())
            {
                Json reply = item.isArray() ? errorReply(Json(), -32600, "Invalid Request") : handle(item);
                if (!reply.isNull()) replies.push(std::move(reply));
            }
            return replies.size() > 0 ? replies : Json();
        }
        if (!message.isObject()) return errorReply(Json(), -32600, "Invalid Request");

        const bool hasId = message.has("id");
        const Json id = message["id"];
        const bool validId = id.isString() || id.isNumber();
        if (!message["method"].isString())
        {
            // odpowiedzi klienta ignorujemy
            if (message.has("result") || message.has("error")) return Json();
            return errorReply(validId ? id : Json(), -32600, "Invalid Request: brak \"method\"");
        }
        if (message["jsonrpc"].asString() != "2.0")
            return errorReply(validId ? id : Json(), -32600, "Invalid Request: wymagane \"jsonrpc\": \"2.0\"");
        if (!hasId) return Json(); // notyfikacja (np. notifications/initialized)
        if (!validId) return errorReply(Json(), -32600, "Invalid Request: \"id\" musi być liczbą lub tekstem");

        const std::string method = message["method"].asString();
        const Json& params = message["params"];
        if (!params.isNull() && !params.isObject()) return errorReply(id, -32602, "Invalid params: oczekiwano obiektu");

        try
        {
            if (method == "initialize")
            {
                const std::string wanted = params["protocolVersion"].asString();
                std::string version = LatestProtocol;
                for (const char* supported : ProtocolVersions)
                    if (wanted == supported) version = wanted;
                Json toolsCapability = Json::object();
                toolsCapability.set("listChanged", false);
                Json capabilities = Json::object();
                capabilities.set("tools", std::move(toolsCapability));
                Json info = Json::object();
                info.set("name", "waternelo").set("title", "Waternelo").set("version", "1.0.0");
                Json result = Json::object();
                result.set("protocolVersion", version).set("capabilities", std::move(capabilities))
                      .set("serverInfo", std::move(info))
                      .set("instructions", "Silnik gier 2D Waternelo. Zacznij od waternelo_docs (overview, format, script). "
                                           "Wszystkie ścieżki są względne wobec katalogu: " + sp::sanitizeUtf8(m_options.root) +
                                           ". Po zmianach testuj grę narzędziem waternelo_run.");
                return resultReply(id, std::move(result));
            }
            if (method == "ping") return resultReply(id, Json::object());
            if (method == "tools/list")
            {
                Json result = Json::object();
                result.set("tools", toolList());
                return resultReply(id, std::move(result));
            }
            if (method == "tools/call")
            {
                if (!params["name"].isString()) return errorReply(id, -32602, "Invalid params: brak nazwy narzędzia");
                const std::string name = params["name"].asString();
                const ToolEntry* entry = nullptr;
                for (const ToolEntry& t : Tools)
                    if (name == t.name) entry = &t;
                if (!entry) return errorReply(id, -32602, "Unknown tool: " + name);
                const Json& arguments = params["arguments"];
                if (!arguments.isNull() && !arguments.isObject())
                    return errorReply(id, -32602, "Invalid params: \"arguments\" musi być obiektem");

                Json content;
                bool failed = false;
                try
                {
                    content = entry->function(m_options, arguments);
                    if (content.isObject())
                    {
                        failed = content["failed"].asBool();
                        const Json inner = content["content"];
                        content = inner;
                    }
                }
                catch (const std::exception& e)
                {
                    content = single(std::string("Błąd: ") + e.what());
                    failed = true;
                }
                Json result = Json::object();
                result.set("content", std::move(content)).set("isError", failed);
                return resultReply(id, std::move(result));
            }
            return errorReply(id, -32601, "Method not found: " + method);
        }
        catch (const std::exception& e)
        {
            return errorReply(id, -32603, std::string("Internal error: ") + e.what());
        }
    }

    int Server::run(std::istream& in, std::ostream& out)
    {
        std::string line;
        bool tooLong = false;
        while (readLine(in, line, tooLong))
        {
            Json reply;
            try
            {
                if (line.compare(0, 3, "\xEF\xBB\xBF") == 0) line.erase(0, 3);
                while (!line.empty() && (line.back() == '\r' || line.back() == ' ' || line.back() == '\t')) line.pop_back();
                if (tooLong) reply = errorReply(Json(), -32600, "Invalid Request: wiadomość zbyt duża");
                else if (line.empty()) continue;
                else
                {
                    Json message;
                    std::string error;
                    if (Json::parse(line, message, error)) reply = handle(message);
                    else reply = errorReply(Json(), -32700, "Parse error: " + error);
                }
            }
            catch (const std::exception& e)
            {
                reply = errorReply(Json(), -32603, std::string("Internal error: ") + e.what());
            }
            if (reply.isNull()) continue;
            out << reply.dump() << '\n';
            out.flush();
            if (!out) return 1;
        }
        return 0;
    }
}
