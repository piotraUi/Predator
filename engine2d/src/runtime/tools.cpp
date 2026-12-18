// Narzędzia projektu: tworzenie z szablonu, sprawdzanie, eksport WWW.
#include "world.h"
#include "templates.h"
#include <algorithm>
#include <cstdlib>
#include <filesystem>

namespace wn::runtime
{
    namespace fs = std::filesystem;

    namespace
    {
        bool endsWith(const std::string& s, const std::string& suffix)
        {
            return s.size() >= suffix.size() && s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
        }

        // Katalogi pomijane przy sprawdzaniu i pakowaniu projektu
        bool ignored(const std::string& relative)
        {
            size_t start = 0;
            bool first = true;
            while (start < relative.size())
            {
                size_t end = relative.find('/', start);
                if (end == std::string::npos) end = relative.size();
                const std::string part = relative.substr(start, end - start);
                if (!part.empty() && part[0] == '.') return true;
                if (first && end < relative.size() && (part == "build" || part == "export")) return true;
                first = false;
                start = end + 1;
            }
            return false;
        }

        // Numer linii z komunikatu parsera JSON "linia:kolumna: opis"
        void addParseError(std::vector<Diagnostic>& out, const std::string& file, const std::string& error)
        {
            const int line = std::atoi(error.c_str());
            std::string message = error;
            const size_t colon = error.find(": ");
            if (line > 0 && colon != std::string::npos) message = error.substr(colon + 2);
            out.push_back({ file, line, "błąd JSON: " + message, true });
        }
    }

    std::vector<Diagnostic> checkProject(const std::string& dir)
    {
        std::vector<Diagnostic> out;
        auto error = [&out](const std::string& file, const std::string& message) { out.push_back({ file, 0, message, true }); };

        if (!isDirectory(dir))
        {
            error("project.json", "Nie ma takiego katalogu projektu: " + dir);
            return out;
        }
        ProjectConfig config;
        std::string text;
        if (!readText(joinPath(dir, "project.json"), text))
        {
            error("project.json", "Brak pliku project.json");
            return out;
        }
        Json json;
        std::string parseError;
        if (!Json::parse(text, json, parseError)) addParseError(out, "project.json", parseError);
        else if (!json.isObject()) error("project.json", "oczekiwano obiektu JSON");
        else
        {
            for (const auto& member : json.members())
            {
                const std::string& k = member.first;
                if (k == "name" || k == "mainScene")
                {
                    if (!member.second.isString()) error("project.json", "pole '" + k + "' musi być napisem");
                }
                else if (k == "width" || k == "height")
                {
                    if (!member.second.isNumber() || member.second.asNumber() < 64 || member.second.asNumber() > 4096)
                        error("project.json", "pole '" + k + "' musi być liczbą od 64 do 4096");
                }
                else if (k == "fullscreen")
                {
                    if (!member.second.isBool()) error("project.json", "pole 'fullscreen' musi mieć wartość true lub false");
                }
                else if (k == "font" || k == "icon")
                {
                    if (!member.second.isString()) error("project.json", "pole '" + k + "' musi być napisem");
                }
                else if (k == "touch" || k == "net")
                {
                    if (!member.second.isObject()) error("project.json", "pole '" + k + "' musi być obiektem");
                }
                else if (k == "badges")
                {
                    if (!member.second.isArray()) error("project.json", "pole 'badges' musi być listą odznak");
                }
                else out.push_back({ "project.json", 0, "nieznane pole '" + k + "'", false });
            }
            config = ProjectConfig::fromJson(json);
        }

        // Czcionka: wbudowana albo plik TTF z projektu; każda sprawdzana raz
        std::set<std::string> checkedFonts;
        auto checkFont = [&](const std::string& id, const std::string& file, const std::string& owner) {
            if (id.empty() || !checkedFonts.insert(id).second) return;
            if (isFontPath(id))
            {
                Bytes bytes;
                std::string fontError;
                if (!isSafeRelativePath(id)) error(file, owner + "niedozwolona ścieżka czcionki: " + id);
                else if (!fileExists(joinPath(dir, id)) || !readFile(joinPath(dir, id), bytes))
                    error(file, owner + "brak pliku czcionki: " + id);
                else if (!Font::loadTtf(bytes, id, fontError)) error(id, "niepoprawna czcionka: " + fontError);
            }
            else if (id != "pixel" && !builtinFont(id))
                out.push_back({ file, 0, owner + "nieznana czcionka '" + id + "' (zostanie użyta 'pixel')", false });
        };
        checkFont(config.font, "project.json", "");
        if (!config.icon.empty())
        {
            Bytes bytes;
            Image image;
            std::string decodeError;
            if (!isSafeRelativePath(config.icon)) error("project.json", "niedozwolona ścieżka ikony: " + config.icon);
            else if (!fileExists(joinPath(dir, config.icon)) || !readFile(joinPath(dir, config.icon), bytes))
                error("project.json", "brak pliku ikony: " + config.icon);
            else if (!decodePng(bytes, image, decodeError)) error(config.icon, "niepoprawny plik PNG: " + decodeError);
        }

        const std::vector<std::string> files = listFiles(dir);
        std::vector<std::string> scenes;
        for (const std::string& file : files)
            if (!ignored(file) && endsWith(file, ".scene.json")) scenes.push_back(file);

        if (!isSafeRelativePath(config.mainScene))
            error("project.json", "niedozwolona ścieżka sceny startowej: " + config.mainScene);
        else if (!fileExists(joinPath(dir, config.mainScene)))
            error("project.json", "brak sceny startowej: " + config.mainScene);
        else if (std::find(scenes.begin(), scenes.end(), config.mainScene) == scenes.end())
            scenes.push_back(config.mainScene);

        std::set<std::string> reportedImages;
        for (const std::string& file : scenes)
        {
            std::string source;
            Json scene;
            if (!readText(joinPath(dir, file), source))
            {
                error(file, "nie można odczytać pliku");
                continue;
            }
            if (!Json::parse(source, scene, parseError))
            {
                addParseError(out, file, parseError);
                continue;
            }
            SceneData data;
            std::vector<EntityPtr> entities;
            std::vector<Problem> problems;
            parseScene(scene, config, data, entities, problems);
            for (const Problem& p : problems) out.push_back({ file, 0, p.message, p.isError });
            auto script = [&](const std::string& path, const std::string& owner) {
                if (!path.empty() && !fileExists(joinPath(dir, path))) error(file, owner + "brak pliku skryptu: " + path);
            };
            script(data.script, "");
            for (const EntityPtr& e : entities)
            {
                const std::string owner = "obiekt '" + e->name + "': ";
                script(e->script, owner);
                checkFont(e->font, file, owner);
                if (e->ui && !e->ui->parent.empty())
                {
                    const bool found = std::any_of(entities.begin(), entities.end(), [&](const EntityPtr& p) {
                        return p != e && p->ui && p->ui->type == UiType::Panel && p->name == e->ui->parent;
                    });
                    if (!found) error(file, owner + "'ui.parent': nie ma panelu '" + e->ui->parent + "' w tej scenie");
                }
                for (const std::string& imagePath : { e->image, e->ui ? e->ui->image : std::string() })
                {
                    if (imagePath.empty()) continue;
                    const std::string path = joinPath(dir, imagePath);
                    Bytes bytes;
                    if (!fileExists(path) || !readFile(path, bytes))
                    {
                        error(file, owner + "brak pliku obrazu: " + imagePath);
                        continue;
                    }
                    Image image;
                    std::string decodeError;
                    if (reportedImages.insert(imagePath).second && !decodePng(bytes, image, decodeError))
                        error(imagePath, "niepoprawny plik PNG: " + decodeError);
                }
            }
        }

        World world;
        world.projectDir = dir;
        world.config = config;
        world.resetEngine();
        for (const std::string& file : files)
        {
            if (ignored(file) || !endsWith(file, ".wl")) continue;
            std::string source;
            if (!readText(joinPath(dir, file), source))
            {
                error(file, "nie można odczytać pliku");
                continue;
            }
            script::Error compileError;
            const auto program = world.engine->compile(source, file, compileError);
            if (!program) out.push_back({ file, compileError.line, compileError.message, true });
            else
                // 'self' dostają skrypty obiektów; skrypt sceny go nie ma, ale nazwa jest znana (przypadkowe użycie wychodzi w grze)
                for (const script::Error& e : world.engine->undefinedNames(*program, { "self" }))
                    out.push_back({ file, e.line, e.message, true });
        }
        return out;
    }

    std::vector<std::string> templateNames()
    {
        std::vector<std::string> names;
        for (const TemplateInfo& t : templateList()) names.push_back(t.name);
        return names;
    }

    bool createProject(const std::string& dir, const std::string& templateName, std::string& error)
    {
        error.clear();
        const TemplateInfo* chosen = nullptr;
        for (const TemplateInfo& t : templateList())
            if (templateName == t.name) chosen = &t;
        if (!chosen)
        {
            error = "Nieznany szablon: " + templateName + " (dostępne: empty, platformer, topdown, shooter, menu, coop, mine)";
            return false;
        }
        if (dir.empty())
        {
            error = "Nie podano katalogu projektu";
            return false;
        }
        if (fileExists(joinPath(dir, "project.json")))
        {
            error = "W tym katalogu jest już projekt: " + dir;
            return false;
        }
        if (fileExists(dir) && !isDirectory(dir))
        {
            error = "Ścieżka wskazuje na plik, a nie katalog: " + dir;
            return false;
        }

        std::string name;
        try
        {
            std::error_code ignoredError;
            fs::path path = fs::absolute(fs::u8path(dir), ignoredError).lexically_normal();
            if (!path.has_filename()) path = path.parent_path();
            name = path.filename().u8string();
        }
        catch (const std::exception&) {}
        if (name.empty() || name == "." || name == "..") name = "Moja gra";

        TemplateFiles files = chosen->build();
        ProjectConfig config;
        config.name = name;
        config.width = files.width;
        config.height = files.height;
        config.mainScene = files.mainScene;
        config.font = files.font;
        config.net = files.net;
        config.badges = files.badges;

        // Najpierw sprawdzenie, czy nic nie zostanie nadpisane
        for (const auto& file : files.files)
            if (fileExists(joinPath(dir, file.first)))
            {
                error = "Plik już istnieje i nie zostanie nadpisany: " + joinPath(dir, file.first);
                return false;
            }
        for (const auto& file : files.files)
            if (!writeFile(joinPath(dir, file.first), file.second))
            {
                error = "Nie można zapisać pliku: " + joinPath(dir, file.first);
                return false;
            }
        // project.json na końcu: jego obecność oznacza kompletny projekt
        if (!writeText(joinPath(dir, "project.json"), config.toJson().dump(2) + "\n"))
        {
            error = "Nie można zapisać pliku project.json w: " + dir;
            return false;
        }
        return true;
    }

    bool exportWeb(const std::string& projectDir, const std::string& outDir, const std::string& playerDir, std::string& error)
    {
        error.clear();
        ProjectConfig config;
        if (!loadProjectConfig(projectDir, config, error)) return false;
        if (outDir.empty())
        {
            error = "Nie podano katalogu wyjściowego";
            return false;
        }

        // Katalog wyjściowy w projekcie musi być pomijany przy pakowaniu
        try
        {
            std::error_code code;
            const fs::path project = fs::weakly_canonical(fs::absolute(fs::u8path(projectDir)), code);
            const fs::path target = fs::weakly_canonical(fs::absolute(fs::u8path(outDir)), code);
            const std::string relative = target.lexically_relative(project).generic_u8string();
            const bool inside = !relative.empty() && relative != ".." && relative.compare(0, 3, "../") != 0;
            if (inside && (relative == "." || !ignored(relative + "/x")))
            {
                error = "Katalog eksportu wewnątrz projektu musi być w 'export' albo 'build'";
                return false;
            }
        }
        catch (const std::exception& e)
        {
            error = std::string("Niepoprawna ścieżka: ") + e.what();
            return false;
        }

        const std::pair<const char*, const char*> parts[] = {
            { "waternelo-player.js", "waternelo-player.js" },
            { "waternelo-player.wasm", "waternelo-player.wasm" },
            { "player.html", "index.html" },
        };
        std::vector<Bytes> contents;
        for (const auto& part : parts)
        {
            Bytes data;
            if (!readFile(joinPath(playerDir, part.first), data))
            {
                error = std::string("Brak pliku odtwarzacza WWW: ") + joinPath(playerDir, part.first)
                    + " (zbuduj wersję dla przeglądarki)";
                return false;
            }
            contents.push_back(std::move(data));
        }
        std::string pack;
        if (!packDirectory(projectDir, pack, error)) return false;
        for (size_t i = 0; i < contents.size(); i++)
            if (!writeFile(joinPath(outDir, parts[i].second), contents[i]))
            {
                error = std::string("Nie można zapisać pliku: ") + joinPath(outDir, parts[i].second);
                return false;
            }
        if (!writeText(joinPath(outDir, "game.wnpack"), pack))
        {
            error = "Nie można zapisać pliku: " + joinPath(outDir, "game.wnpack");
            return false;
        }
        return true;
    }
}
