#include "document.h"
#include "common.h"
#include "wn/util.h"
#include <algorithm>
#include <set>

namespace wn::editor
{
    namespace
    {
        constexpr size_t kHistoryLimit = 200;

        bool skippedInPack(const std::string& path)
        {
            size_t start = 0;
            bool first = true;
            while (start < path.size())
            {
                size_t end = path.find('/', start);
                const std::string part = path.substr(start, end == std::string::npos ? std::string::npos : end - start);
                if (!part.empty() && part[0] == '.') return true;
                if (first && end != std::string::npos && (part == "build" || part == "export")) return true;
                first = false;
                if (end == std::string::npos) break;
                start = end + 1;
            }
            return false;
        }

        std::string serialize(const Json& j) { return j.dump(2) + "\n"; }
    }

    EntityBox boxOf(const Json& e)
    {
        EntityBox b;
        b.x = float(e["x"].asNumber(0));
        b.y = float(e["y"].asNumber(0));
        b.w = float(e["w"].asNumber(32));
        b.h = float(e["h"].asNumber(32));
        b.rotation = float(e["rotation"].asNumber(0));
        b.layer = e["layer"].asInt(0);
        b.visible = e["visible"].asBool(true);
        return b;
    }

    void setNested(Json& object, const std::string& group, const std::string& key, Json value)
    {
        Json* sub = object.find(group);
        if (!sub || !sub->isObject())
        {
            object.set(group, Json::object());
            sub = object.find(group);
        }
        sub->set(key, std::move(value));
    }

    Json emptySceneJson(int width, int height)
    {
        Json s = Json::object();
        s.set("background", "#1d2b3a");
        s.set("gravity", Json(Json::Array{ Json(0), Json(900) }));
        s.set("camera", Json(Json::Array{ Json(width / 2), Json(height / 2) }));
        s.set("entities", Json::array());
        return s;
    }

    // ---------------------------------------------------------------- JsonDoc

    void JsonDoc::refresh()
    {
        if (!m_changed && !m_committedDump.empty())
            m_dirty = !onDisk || m_committedDump != m_savedDump;
        else
            m_dirty = !onDisk || data.dump() != m_savedDump;
        if (!editable()) m_dirty = false;
    }

    bool JsonDoc::commit()
    {
        if (!m_changed) return false;
        m_changed = false;
        std::string now = data.dump();
        if (now == m_committedDump)
        {
            refresh();
            return false;
        }
        undo.push_back(std::move(m_committed));
        if (undo.size() > kHistoryLimit) undo.erase(undo.begin());
        redo.clear();
        m_committed = data;
        m_committedDump = std::move(now);
        refresh();
        return true;
    }

    bool JsonDoc::undoStep()
    {
        commit();
        if (undo.empty()) return false;
        redo.push_back(std::move(m_committed));
        data = std::move(undo.back());
        undo.pop_back();
        m_committed = data;
        m_committedDump = data.dump();
        refresh();
        return true;
    }

    bool JsonDoc::redoStep()
    {
        commit();
        if (redo.empty()) return false;
        undo.push_back(std::move(m_committed));
        data = std::move(redo.back());
        redo.pop_back();
        m_committed = data;
        m_committedDump = data.dump();
        refresh();
        return true;
    }

    void JsonDoc::reset(Json value, bool saved)
    {
        data = std::move(value);
        m_committed = data;
        m_committedDump = data.dump();
        m_savedDump = saved ? m_committedDump : std::string();
        m_changed = false;
        undo.clear();
        redo.clear();
        refresh();
    }

    void JsonDoc::markSaved(const std::string& text)
    {
        diskText = text;
        onDisk = true;
        conflict = false;
        m_savedDump = data.dump();
        refresh();
    }

    // ---------------------------------------------------------------- Document

    std::string Document::full(const std::string& relative) const { return joinPath(m_dir, relative); }

    void Document::loadJson(JsonDoc& doc, const std::string& path)
    {
        doc = JsonDoc{};
        doc.path = path;
        std::string text;
        if (!readText(full(path), text))
        {
            doc.loadError = "Nie można odczytać pliku " + path;
            doc.reset(Json::object(), false);
            return;
        }
        doc.diskText = text;
        doc.onDisk = true;
        Json j;
        std::string error;
        if (!Json::parse(text, j, error)) doc.loadError = path + ":" + error;
        else if (!j.isObject()) doc.loadError = path + ": oczekiwano obiektu JSON";
        if (!doc.loadError.empty()) j = Json::object();
        doc.reset(std::move(j), true);
    }

    bool Document::open(const std::string& directory, std::string& error)
    {
        const std::string dir = absolutePath(directory);
        if (!isDirectory(dir))
        {
            error = "Nie ma takiego folderu: " + directory;
            return false;
        }
        if (!fileExists(joinPath(dir, "project.json")))
        {
            error = "W tym folderze nie ma pliku project.json: " + directory;
            return false;
        }
        m_dir = dir;
        m_scenes.clear();
        m_scripts.clear();
        loadJson(m_project, "project.json");
        if (!m_project.loadError.empty())
        {
            error = m_project.loadError;
            return false;
        }
        rescan();

        std::string first = mainScene();
        if (!isSafeRelativePath(first)) first = "scenes/main.scene.json";
        std::string sceneError;
        if (!openScene(first, sceneError))
        {
            const std::vector<std::string> scenes = scenePaths();
            if (!scenes.empty()) openScene(scenes.front(), sceneError);
            else
            {
                JsonDoc doc;
                doc.path = first;
                doc.reset(emptySceneJson(viewWidth(), viewHeight()), false);
                m_scenes[first] = std::move(doc);
                m_current = first;
            }
        }
        return true;
    }

    std::string Document::name() const
    {
        const std::string n = m_project.data["name"].asString();
        return n.empty() ? fileName(m_dir) : n;
    }
    int Document::viewWidth() const { return std::clamp(m_project.data["width"].asInt(640), 1, 8192); }
    int Document::viewHeight() const { return std::clamp(m_project.data["height"].asInt(360), 1, 8192); }
    std::string Document::mainScene() const { return m_project.data["mainScene"].asString("scenes/main.scene.json"); }

    bool Document::openScene(const std::string& path, std::string& error)
    {
        if (m_scenes.count(path))
        {
            m_current = path;
            return true;
        }
        if (!isSafeRelativePath(path) || !fileExists(full(path)))
        {
            error = "Nie ma sceny " + path;
            return false;
        }
        JsonDoc doc;
        loadJson(doc, path);
        m_scenes[path] = std::move(doc);
        m_current = path;
        return true;
    }

    bool Document::newScene(const std::string& name, std::string& error)
    {
        std::string base = sanitizeFileName(name);
        if (endsWith(base, ".scene.json")) base.resize(base.size() - 11);
        if (base.empty())
        {
            error = "Podaj nazwę sceny.";
            return false;
        }
        const std::string path = "scenes/" + base + ".scene.json";
        if (m_scenes.count(path) || fileExists(full(path)))
        {
            error = "Taka scena już istnieje.";
            return false;
        }
        JsonDoc doc;
        doc.path = path;
        doc.reset(emptySceneJson(viewWidth(), viewHeight()), false);
        m_scenes[path] = std::move(doc);
        m_current = path;
        return true;
    }

    void Document::rescan()
    {
        m_diskFiles.clear();
        for (std::string& f : listFiles(m_dir))
            if (!skippedInPack(f)) m_diskFiles.push_back(std::move(f));
    }

    std::vector<std::string> Document::files() const
    {
        std::set<std::string> all(m_diskFiles.begin(), m_diskFiles.end());
        for (auto& s : m_scenes) all.insert(s.first);
        for (auto& s : m_scripts) all.insert(s.first);
        return std::vector<std::string>(all.begin(), all.end());
    }

    static std::vector<std::string> filtered(const std::vector<std::string>& all, const std::string& suffix)
    {
        std::vector<std::string> out;
        for (auto& f : all)
            if (endsWith(f, suffix)) out.push_back(f);
        return out;
    }

    std::vector<std::string> Document::scenePaths() const { return filtered(files(), ".scene.json"); }
    std::vector<std::string> Document::scriptPaths() const { return filtered(files(), ".wl"); }
    std::vector<std::string> Document::imagePaths() const { return filtered(files(), ".png"); }

    bool Document::isDirtyFile(const std::string& path) const
    {
        if (path == "project.json") return m_project.dirty();
        auto s = m_scenes.find(path);
        if (s != m_scenes.end()) return s->second.dirty();
        auto c = m_scripts.find(path);
        if (c != m_scripts.end()) return c->second.dirty();
        return false;
    }

    ScriptDoc* Document::script(const std::string& path)
    {
        auto it = m_scripts.find(path);
        if (it != m_scripts.end()) return &it->second;
        if (!isSafeRelativePath(path)) return nullptr;
        std::string text;
        if (!readText(full(path), text)) return nullptr;
        ScriptDoc doc;
        doc.path = path;
        doc.diskText = text;
        std::string clean;
        for (char c : text)
            if (c != '\r') clean += c;
        doc.text = doc.savedText = clean;
        doc.onDisk = true;
        return &(m_scripts[path] = std::move(doc));
    }

    ScriptDoc* Document::createScript(const std::string& path, const std::string& text)
    {
        if (ScriptDoc* existing = script(path)) return existing;
        if (!isSafeRelativePath(path) || fileExists(full(path))) return nullptr;
        ScriptDoc doc;
        doc.path = path;
        doc.text = text;
        return &(m_scripts[path] = std::move(doc));
    }

    int Document::entityCount() const
    {
        auto it = m_scenes.find(m_current);
        return it == m_scenes.end() ? 0 : int(it->second.data["entities"].size());
    }

    const Json& Document::entityAt(int index) const
    {
        static const Json null;
        if (index < 0 || index >= entityCount()) return null;
        return m_scenes.at(m_current).data["entities"].at(size_t(index));
    }

    Json* Document::entity(int index)
    {
        if (index < 0 || index >= entityCount()) return nullptr;
        return &scene().data.find("entities")->mutableItems()[size_t(index)];
    }

    int Document::addEntity(Json e)
    {
        if (!scene().editable()) return -1;
        Json* list = scene().data.find("entities");
        if (!list || !list->isArray())
        {
            scene().data.set("entities", Json::array());
            list = scene().data.find("entities");
        }
        list->push(std::move(e));
        scene().touch();
        return int(list->size()) - 1;
    }

    std::string Document::uniqueName(const std::string& base) const
    {
        std::set<std::string> used;
        for (int i = 0; i < entityCount(); i++) used.insert(entityAt(i)["name"].asString());
        if (!used.count(base)) return base;
        // "Moneta 3" duplikowana daje "Moneta 4", nie "Moneta 3 2"
        std::string stem = base;
        const size_t space = stem.find_last_of(' ');
        if (space != std::string::npos && space + 1 < stem.size() &&
            stem.find_first_not_of("0123456789", space + 1) == std::string::npos)
            stem.resize(space);
        for (int n = 2;; n++)
        {
            const std::string candidate = stem + " " + std::to_string(n);
            if (!used.count(candidate)) return candidate;
        }
    }

    int Document::duplicateEntity(int index, float dx, float dy)
    {
        if (index < 0 || index >= entityCount() || !scene().editable()) return -1;
        Json copy = entityAt(index);
        const EntityBox b = boxOf(copy);
        copy.set("name", uniqueName(copy["name"].asString("Obiekt")));
        copy.set("x", double(b.x + dx));
        copy.set("y", double(b.y + dy));
        Json::Array& items = scene().data.find("entities")->mutableItems();
        items.insert(items.begin() + index + 1, std::move(copy));
        scene().touch();
        return index + 1;
    }

    bool Document::removeEntity(int index)
    {
        if (index < 0 || index >= entityCount() || !scene().editable()) return false;
        Json::Array& items = scene().data.find("entities")->mutableItems();
        items.erase(items.begin() + index);
        scene().touch();
        return true;
    }

    int Document::moveEntity(int from, int to)
    {
        const int n = entityCount();
        if (from < 0 || from >= n || !scene().editable()) return from;
        to = std::clamp(to, 0, n - 1);
        if (to == from) return from;
        Json::Array& items = scene().data.find("entities")->mutableItems();
        Json moved = std::move(items[size_t(from)]);
        items.erase(items.begin() + from);
        items.insert(items.begin() + to, std::move(moved));
        scene().touch();
        return to;
    }

    bool Document::dirty() const
    {
        if (m_project.dirty()) return true;
        for (auto& s : m_scenes)
            if (s.second.dirty()) return true;
        for (auto& s : m_scripts)
            if (s.second.dirty()) return true;
        return false;
    }

    size_t Document::scriptRevision() const
    {
        size_t revision = 0;
        for (const auto& s : m_scripts)
            if (s.second.dirty()) revision = revision * 1000003u + std::hash<std::string>()(s.first) + std::hash<std::string>()(s.second.text);
        return revision;
    }

    void Document::refresh()
    {
        m_project.refresh();
        if (m_scenes.count(m_current)) scene().refresh();
    }

    std::vector<std::string> Document::conflicts()
    {
        std::vector<std::string> out;
        auto check = [&](const std::string& path, const std::string& known, bool onDisk) {
            std::string text;
            if (!readText(full(path), text)) return;
            if (!onDisk || text != known) out.push_back(path);
        };
        m_project.refresh();
        if (m_project.dirty()) check("project.json", m_project.diskText, m_project.onDisk);
        for (auto& s : m_scenes)
        {
            s.second.refresh();
            if (s.second.dirty()) check(s.first, s.second.diskText, s.second.onDisk);
        }
        for (auto& s : m_scripts)
            if (s.second.dirty()) check(s.first, s.second.diskText, s.second.onDisk);
        return out;
    }

    bool Document::saveAll(std::vector<std::string>& written, std::vector<std::string>& errors)
    {
        auto saveJson = [&](JsonDoc& doc) {
            doc.commit();
            doc.refresh();
            if (!doc.dirty()) return;
            const std::string text = serialize(doc.data);
            if (writeText(full(doc.path), text))
            {
                doc.markSaved(text);
                written.push_back(doc.path);
            }
            else errors.push_back("Nie udało się zapisać " + doc.path);
        };
        for (auto& s : m_scripts)
        {
            ScriptDoc& doc = s.second;
            if (!doc.dirty()) continue;
            if (writeText(full(doc.path), doc.text))
            {
                doc.savedText = doc.diskText = doc.text;
                doc.onDisk = true;
                doc.conflict = false;
                written.push_back(doc.path);
            }
            else errors.push_back("Nie udało się zapisać " + doc.path);
        }
        for (auto& s : m_scenes) saveJson(s.second);
        saveJson(m_project);
        rescan();
        return errors.empty();
    }

    std::vector<std::string> Document::pollDisk()
    {
        std::vector<std::string> reloaded;
        rescan();
        auto pollJson = [&](JsonDoc& doc) {
            std::string text;
            if (!readText(full(doc.path), text) || (doc.onDisk && text == doc.diskText)) return;
            doc.refresh();
            if (doc.dirty() || doc.pending())
            {
                doc.conflict = true;
                return;
            }
            Json j;
            std::string error;
            if (!Json::parse(text, j, error) || !j.isObject())
            {
                // Plik może być w trakcie zapisu; błąd pokazujemy, ale nie niszczymy tego, co mamy
                if (!doc.editable()) doc.diskText = text;
                return;
            }
            doc.diskText = text;
            doc.onDisk = true;
            doc.loadError.clear();
            doc.data = std::move(j);
            doc.touch();
            doc.commit(); // zmianę z zewnątrz można cofnąć
            doc.markSaved(text);
            reloaded.push_back(doc.path);
        };
        // Czyste dokumenty, których pliki ktoś usunął, znikają z listy
        auto gone = [&](const std::string& path, bool onDisk, bool dirty) { return onDisk && !dirty && !fileExists(full(path)); };
        bool removed = false;
        for (auto it = m_scripts.begin(); it != m_scripts.end();)
        {
            if (gone(it->first, it->second.onDisk, it->second.dirty())) it = m_scripts.erase(it), removed = true;
            else ++it;
        }
        for (auto it = m_scenes.begin(); it != m_scenes.end();)
        {
            it->second.refresh();
            if (it->first != m_current && gone(it->first, it->second.onDisk, it->second.dirty()))
                it = m_scenes.erase(it), removed = true;
            else ++it;
        }
        if (removed) rescan();
        pollJson(m_project);
        for (auto& s : m_scenes) pollJson(s.second);
        for (auto& s : m_scripts)
        {
            ScriptDoc& doc = s.second;
            std::string text;
            if (!readText(full(doc.path), text) || (doc.onDisk && text == doc.diskText)) continue;
            if (doc.dirty())
            {
                doc.conflict = true;
                continue;
            }
            doc.diskText = text;
            std::string clean;
            for (char c : text)
                if (c != '\r') clean += c;
            doc.text = doc.savedText = clean;
            reloaded.push_back(doc.path);
        }
        return reloaded;
    }

    void Document::discardChanges(const std::string& path)
    {
        if (path == "project.json") loadJson(m_project, path);
        else if (m_scenes.count(path)) loadJson(m_scenes[path], path);
        else if (m_scripts.count(path))
        {
            m_scripts.erase(path);
            script(path);
        }
    }

    bool Document::writePreview(const std::string& targetDir, std::string& error) const
    {
        for (const std::string& f : m_diskFiles)
        {
            Bytes data;
            if (!readFile(full(f), data)) continue;
            if (!writeFile(joinPath(targetDir, f), data))
            {
                error = "Nie można przygotować podglądu: " + f;
                return false;
            }
        }
        auto put = [&](const std::string& path, const std::string& text) {
            if (writeText(joinPath(targetDir, path), text)) return true;
            error = "Nie można przygotować podglądu: " + path;
            return false;
        };
        if (m_project.dirty() && !put("project.json", serialize(m_project.data))) return false;
        for (auto& s : m_scenes)
            if (s.second.editable() && !put(s.first, serialize(s.second.data))) return false;
        for (auto& s : m_scripts)
            if (!put(s.first, s.second.text)) return false;
        return true;
    }
}
