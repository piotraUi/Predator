// Akcje: projekty, zapis, eksport, przeglądarka oraz operacje na obiektach i historii.
#include "app.h"
#include "import.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    constexpr const char* kRecentKey = "wn.editor.recent";
#if defined(__EMSCRIPTEN__)
    constexpr const char* kLastKey = "wn.editor.last";
    // Wszystko, co przeglądarka przechowuje, musi dać się otworzyć z listy
    constexpr size_t kRecentLimit = 200;
#else
    constexpr size_t kRecentLimit = 12;
#endif
}

// ---------------------------------------------------------------- projekty

void EditorApp::Impl::start(const std::string& projectDir)
{
    templates = runtime::templateNames();
    for (size_t i = 0; i < templates.size(); i++)
        if (templates[i] == "platformer") templateIndex = int(i);
    newLocation = projectsDirectory();
    host = hostActive();
    if (!host) loadRecent();
    if (!projectDir.empty()) openProject(projectDir);
    else if (!host) restoreWeb();
}

// Spakowany bieżący stan projektu (także niezapisane zmiany) - do pobrania albo wysłania do strony-gospodarza
bool EditorApp::Impl::packCurrent(std::string& pack, std::string& error)
{
    if (!doc) return false;
    std::string source = doc->directory(), preview;
    doc->refresh();
    if (doc->dirty())
    {
        preview = joinPath(tempDirectory(), "waternelo-paczka-" + uniqueSuffix());
        removeDirectoryTree(preview);
        if (!doc->writePreview(preview, error)) return false;
        source = preview;
    }
    const bool packed = packDirectory(source, pack, error);
    removeDirectoryTree(preview);
    return packed;
}

// Wiadomości od strony-gospodarza: open (treść = paczka projektu), new (treść = proponowana nazwa), get-pack (treść = id)
void EditorApp::Impl::pollHost()
{
    if (!host) return;
    if (!hostDirtySent)
    {
        hostDirtySent = true;
        hostSend("ready", "");
    }
    std::string type, payload;
    while (hostTakeMessage(type, payload))
    {
        if (type == "open")
        {
            std::string directory, error;
            if (!installPack(payload, "gra.wnpack", projectsDirectory(), directory, error) || !openProject(directory))
            {
                startError = error.empty() ? startError : error;
                hostSend("error", "Nie można otworzyć projektu: " + startError);
            }
            else
            {
                hostNew = false;
                hostSend("opened", doc->name());
            }
        }
        else if (type == "new")
        {
            hostDefaultName = payload;
            if (!payload.empty()) newName = payload;
            hostNew = true;
            stopPlay();
            doc.reset();
            ui.clearFocus();
            if (!payload.empty()) newName = payload;
        }
        else if (type == "get-pack")
        {
            std::string pack, error;
            if (packCurrent(pack, error)) hostSend("pack", payload + "\n" + pack);
            else hostSend("pack-error", payload + "\n" + error);
        }
    }
    const bool dirtyNow = doc && doc->dirty();
    static bool lastDirty = false;
    if (dirtyNow != lastDirty)
    {
        lastDirty = dirtyNow;
        hostSend("dirty", dirtyNow ? "1" : "0");
    }
}

bool EditorApp::Impl::openProject(const std::string& directory)
{
    auto next = std::make_unique<Document>();
    std::string error;
    if (!next->open(directory, error))
    {
        startError = error;
        if (doc) log(error, LogKind::Error);
        return false;
    }
    stopPlay();
    doc = std::move(next);
    startError.clear();
    openPath.clear();
    tab = CenterTab::Scene;
    activeScript.clear();
    selectedFile.clear();
    selected = -1; multi.clear();
    generation++;
    views.clear();
    images.clear();
    fonts.clear();
    console.clear();
    problems.clear();
    undoOrder.clear();
    redoOrder.clear();
    runtimeErrorFile.clear();
    checkedPath.clear();
    drag = ViewDrag{};
    hierarchyScroll = 0;
    hierarchyPressed = hierarchyDragging = false;
    ui.clearFocus();
    log("Otwarto projekt: " + doc->directory(), LogKind::Success);
    if (!doc->scene().editable()) log(doc->scene().loadError, LogKind::Error);
    if (!host) remember(doc->directory());
    checkProblems();
    persistWeb();
    return true;
}

void EditorApp::Impl::guardUnsaved(const std::string& question, std::function<void()> then)
{
    if (doc) doc->refresh();
    if (!doc || !doc->dirty())
    {
        then();
        return;
    }
    ask("Niezapisane zmiany", question,
        { { "save", "Zapisz", [this, then] { save(then); } },
          { "discard", "Odrzuć zmiany", then },
          { "cancel", "Anuluj", {} } });
}

void EditorApp::Impl::requestOpenProject(const std::string& directory)
{
    guardUnsaved("Zapisać zmiany przed otwarciem innego projektu?", [this, directory] { openProject(directory); });
}

void EditorApp::Impl::closeProject()
{
    guardUnsaved("Zapisać zmiany przed zamknięciem projektu?", [this] {
        stopPlay();
        doc.reset();
        ui.clearFocus();
        refreshLists(true);
    });
}

void EditorApp::Impl::createNewProject()
{
    startError.clear();
    const std::string name = trim(newName);
    const std::string folder = sanitizeFileName(name);
    if (folder.empty())
    {
        startError = "Podaj nazwę gry.";
        return;
    }
    if (trim(newLocation).empty())
    {
        startError = "Podaj folder, w którym ma powstać projekt.";
        return;
    }
    const std::string dir = absolutePath(joinPath(normalizePath(trim(newLocation)), folder));
    std::string stored;
    if (!directoryIsEmptyOrMissing(dir) || storageLoad(storedProjectKey(dir), stored))
    {
        startError = "Ten folder już istnieje i nie jest pusty. Wybierz inną nazwę: " + dir;
        return;
    }
    const std::string chosen = templates.empty() ? std::string("empty")
        : templates[size_t(std::clamp(templateIndex, 0, int(templates.size()) - 1))];
    std::string error;
    if (!runtime::createProject(dir, chosen, error))
    {
        startError = error;
        return;
    }
    // Nazwa wpisana przez użytkownika (z zachowaniem pozostałych pól)
    std::string text;
    Json config;
    if (readText(joinPath(dir, "project.json"), text) && Json::parse(text, config, error) && config.isObject())
    {
        config.set("name", name);
        writeText(joinPath(dir, "project.json"), config.dump(2) + "\n");
    }
    openProject(dir);
}

bool EditorApp::Impl::writeAll()
{
    if (!doc) return false;
    std::vector<std::string> written, errors;
    const bool ok = doc->saveAll(written, errors);
    for (auto& e : errors) log(e, LogKind::Error);
    if (!ok) status("Błąd zapisu - zobacz konsolę", LogKind::Error);
    else if (written.empty()) status("Wszystko jest już zapisane", LogKind::Info);
    else
    {
        std::string list;
        for (auto& f : written) list += (list.empty() ? "" : ", ") + f;
        log("Zapisano: " + list, LogKind::Success);
        status("Zapisano", LogKind::Success);
        checkProblems();
    }
    // Zapis, który zniknąłby po odświeżeniu strony, nie liczy się jako udany
    const bool persisted = persistWeb();
    return ok && persisted;
}

void EditorApp::Impl::save(std::function<void()> then)
{
    if (!doc) return;
    const std::vector<std::string> conflicting = doc->conflicts();
    if (conflicting.empty())
    {
        if (writeAll())
        {
            if (host) hostSend("save-now", ""); // strona-gospodarz zapisuje projekt na serwerze od razu
            if (then) then();
        }
        return;
    }
    std::string list;
    for (auto& f : conflicting) list += "\n  " + f;
    ask("Plik zmieniony na dysku",
        "Inny program zmienił pliki, które masz też zmienione w edytorze:" + list + "\n\nCo zrobić?",
        { { "overwrite", "Nadpisz moimi", [this, then] { if (writeAll() && then) then(); } },
          { "reload", "Weź z dysku", [this, conflicting, then] {
               for (auto& f : conflicting) doc->discardChanges(f);
               selected = -1;
               generation++;
               undoOrder.clear();
               redoOrder.clear();
               if (writeAll() && then) then();
           } },
          { "cancel", "Anuluj", {} } });
}

void EditorApp::Impl::checkProblems()
{
    if (!doc) return;
    // Wypisujemy tylko to, czego nie było przy poprzednim sprawdzeniu
    std::vector<std::string> found_;
    for (auto& p : runtime::checkProject(doc->directory()))
    {
        std::string where = p.file;
        if (p.line > 0) where += ":" + std::to_string(p.line);
        const std::string line = (where.empty() ? "" : where + ": ") + p.message;
        if (std::find(problems.begin(), problems.end(), line) == problems.end())
            log(line, p.isError ? LogKind::Error : LogKind::Info);
        found_.push_back(line);
    }
    if (found_.empty() && !problems.empty()) log("Wszystkie wcześniejsze problemy rozwiązane.", LogKind::Success);
    problems = std::move(found_);
}

void EditorApp::Impl::exportDialog()
{
    if (!doc) return;
    openModal(Modal::Export);
    dialogField = joinPath(doc->directory(), "export/web");
}

void EditorApp::Impl::runExport(const std::string& outDirInput)
{
    if (!doc) return;
    const std::string trimmed = trim(outDirInput);
    if (trimmed.empty())
    {
        dialogError = "Podaj folder wyjściowy.";
        return;
    }
    const std::string outDir = absolutePath(normalizePath(trimmed));
    auto run = [this, outDir] {
        save([this, outDir] {
            std::string error;
            const std::string player = joinPath(normalizePath(executableDirectory()), "web");
            if (!runtime::exportWeb(doc->directory(), outDir, player, error))
            {
                log("Eksport nieudany: " + error, LogKind::Error);
                ask("Eksport nieudany", error, { { "ok", "OK", {} } });
                return;
            }
            log("Wyeksportowano grę do: " + outDir, LogKind::Success);
            ask("Gotowe!",
                "Gra jest w folderze:\n" + outDir + "\n\nWgraj zawartość tego folderu na serwer WWW "
                "(np. itch.io) albo uruchom ją przez lokalny serwer, np. poleceniem \"waternelo serve\".",
                { { "ok", "OK", {} } });
        });
    };
    closeModal();
    // Nie nadpisujemy cudzej strony bez pytania
    if (fileExists(joinPath(outDir, "index.html")) && !fileExists(joinPath(outDir, "game.wnpack")))
        ask("Nadpisać pliki?", "W folderze " + outDir + " jest już plik index.html, który nie wygląda na wcześniejszy eksport. Zastąpić go?",
            { { "overwrite", "Zastąp", run }, { "cancel", "Anuluj", {} } });
    else
        run();
}

void EditorApp::Impl::downloadProject()
{
    if (!doc) return;
    std::string pack, error;
    std::string source = doc->directory(), preview;
    if (doc->dirty())
    {
        preview = joinPath(tempDirectory(), "waternelo-paczka-" + uniqueSuffix());
        removeDirectoryTree(preview);
        if (!doc->writePreview(preview, error))
        {
            log(error, LogKind::Error);
            return;
        }
        source = preview;
    }
    const bool packed = packDirectory(source, pack, error);
    removeDirectoryTree(preview);
    if (!packed)
    {
        log("Nie udało się spakować projektu: " + error, LogKind::Error);
        return;
    }
    std::string name = sanitizeFileName(doc->name());
    if (name.empty()) name = "gra";
    if (downloadFile(name + ".wnpack", pack))
    {
        unpersisted.erase(doc->directory()); // użytkownik ma kopię u siebie
        log("Pobrano " + name + ".wnpack", LogKind::Success);
        status("Pobrano projekt", LogKind::Success);
    }
    else log("Pobieranie działa tylko w przeglądarce.", LogKind::Error);
}

void EditorApp::Impl::importFile(const std::string& sourceInput, bool overwrite)
{
    if (!doc) return;
    std::string source = trim(sourceInput);
    // "Kopiuj jako ścieżkę" w Windows dodaje cudzysłowy
    if (source.size() >= 2 && source.front() == '"' && source.back() == '"') source = source.substr(1, source.size() - 2);
    source = normalizePath(source);
    Bytes data;
    if (source.empty() || isDirectory(source) || !readFile(source, data))
    {
        openModal(Modal::Import);
        dialogField = sourceInput;
        dialogError = "Nie można odczytać pliku.";
        return;
    }
    const std::string name = fileName(source);
    const std::string target = (endsWith(name, ".wl") ? "scripts/" : "assets/") + name;
    const std::string full = joinPath(doc->directory(), target);
    if (fileExists(full) && !overwrite)
    {
        ask("Plik już istnieje", "W projekcie jest już " + target + ". Zastąpić go?",
            { { "overwrite", "Zastąp", [this, source] { importFile(source, true); } }, { "cancel", "Anuluj", {} } });
        return;
    }
    if (!writeFile(full, data))
    {
        log("Nie udało się skopiować pliku do " + target, LogKind::Error);
        return;
    }
    doc->rescan();
    images.erase(target);
    fonts.erase(target);
    selectedFile = target;
    log("Zaimportowano " + target, LogKind::Success);
    persistWeb();
}

// Przeglądarka: wybór pliku z dysku użytkownika. Natywnie pickFile zwraca false i pytamy o ścieżkę.
void EditorApp::Impl::importDialog()
{
    if (!doc) return;
    const std::string directory = doc->directory();
    const bool picking = pickFile(".png,.wav,.ogg,.mp3,.wl,.ttf", "Importuj obraz PNG, dźwięk (WAV, OGG, MP3), czcionkę TTF lub skrypt .wl", kMaxImportBytes,
        [this, directory](const PickedFile& file) {
            if (!doc || doc->directory() != directory || file.status == PickStatus::Cancelled) return;
            if (file.status == PickStatus::Ok) importData(file.name, file.data, false);
            else
            {
                const std::string error = file.status == PickStatus::TooLarge
                    ? "Plik " + file.name + " jest za duży (najwyżej 2 MB). Zmniejsz go i spróbuj ponownie."
                    : "Nie można odczytać pliku " + file.name + ".";
                log(error, LogKind::Error);
                ask("Nie można zaimportować", error, { { "ok", "OK", {} } });
            }
        });
    if (!picking) openModal(Modal::Import);
}

void EditorApp::Impl::importData(const std::string& name, const std::string& data, bool overwrite)
{
    if (!doc) return;
    std::string target, error;
    if (!prepareImport(name, data, target, error))
    {
        log(name + ": " + error, LogKind::Error);
        ask("Nie można zaimportować", name + "\n\n" + error, { { "ok", "OK", {} } });
        return;
    }
    const std::string full = joinPath(doc->directory(), target);
    const std::vector<std::string> files = doc->files(); // także nowe, jeszcze niezapisane
    if (!overwrite && (fileExists(full) || std::find(files.begin(), files.end(), target) != files.end()))
    {
        ask("Plik już istnieje", "W projekcie jest już " + target + ". Zastąpić go?",
            { { "overwrite", "Zastąp", [this, name, data] { importData(name, data, true); } }, { "cancel", "Anuluj", {} } });
        return;
    }
    if (!writeFile(full, Bytes(data.begin(), data.end())))
    {
        log("Nie udało się zapisać pliku " + target, LogKind::Error);
        return;
    }
    doc->rescan();
    doc->discardChanges(target); // otwarty skrypt o tej nazwie pokazuje nową treść
    images.erase(target);
    fonts.erase(target);
    checkedPath.clear();
    selectedFile = target;
    log("Zaimportowano " + target, LogKind::Success);
    status("Zaimportowano " + fileName(target), LogKind::Success);
    checkProblems();
    persistWeb();
}

void EditorApp::Impl::loadPackDialog()
{
    startError.clear();
    const bool picking = pickFile(".wnpack", "Wczytaj paczkę projektu (.wnpack)", kMaxPackFileBytes,
        [this](const PickedFile& file) {
            if (doc || file.status == PickStatus::Cancelled) return;
            if (file.status == PickStatus::TooLarge) startError = "Paczka " + file.name + " jest za duża (najwyżej 32 MB).";
            else if (file.status != PickStatus::Ok) startError = "Nie można odczytać pliku " + file.name + ".";
            else
            {
                std::string directory, error;
                if (!installPack(file.data, file.name, projectsDirectory(), directory, error))
                    startError = "Nie można wczytać " + file.name + ". " + error;
                else
                {
                    openProject(directory);
                    refreshLists(true);
                }
            }
        });
    if (!picking) startError = "Wybór pliku działa tylko w przeglądarce.";
}

// ---------------------------------------------------------------- przeglądarka i lista projektów

bool EditorApp::Impl::persistWeb()
{
#if defined(__EMSCRIPTEN__)
    if (!doc) return true;
    if (host)
    {
        hostSend("changed", ""); // strona-gospodarz sama zapisze projekt na serwerze
        return true;
    }
    std::string pack, error;
    const bool packed = packDirectory(doc->directory(), pack, error);
    // Bez wpisu na liście projektów po odświeżeniu strony nie byłoby jak go otworzyć
    if (packed && storageSave(storedProjectKey(doc->directory()), pack) && storageSave(kLastKey, doc->directory())
        && saveRecent())
    {
        unpersisted.erase(doc->directory());
        return true;
    }
    unpersisted.insert(doc->directory());
    const std::string reason = packed ? std::string("Zabrakło miejsca w pamięci przeglądarki albo jest ona zablokowana.")
                                      : "Nie udało się spakować projektu: " + error;
    log("Przeglądarka NIE zapisała projektu. " + reason + " Użyj \"Pobierz projekt\".", LogKind::Error);
    status("NIE zapisano - pobierz projekt!", LogKind::Error);
    ask("Projekt NIE został zapisany",
        reason + "\n\nPo zamknięciu lub odświeżeniu karty ostatnie zmiany przepadną. Pobierz projekt na dysk, "
        "aby ich nie stracić.",
        { { "download", "Pobierz projekt", [this] { downloadProject(); } }, { "ok", "Rozumiem", {} } });
    return false;
#else
    return true;
#endif
}

void EditorApp::Impl::restoreWeb()
{
#if defined(__EMSCRIPTEN__)
    for (const std::string& dir : recent)
    {
        std::string pack, error;
        if (!fileExists(joinPath(dir, "project.json")) && storageLoad(storedProjectKey(dir), pack) && !pack.empty())
            if (!unpackToDirectory(pack, dir, error)) startError = error;
    }
    std::string last, pack, error;
    if (!storageLoad(kLastKey, last) || last.empty()) return;
    if (!fileExists(joinPath(last, "project.json")))
    {
        if (!storageLoad(storedProjectKey(last), pack) || !unpackToDirectory(pack, last, error)) return;
    }
    openProject(last);
#endif
}

void EditorApp::Impl::loadRecent()
{
    recent.clear();
    std::string text, error;
#if defined(__EMSCRIPTEN__)
    if (!storageLoad(kRecentKey, text)) return;
#else
    (void)kRecentKey;
    if (!readText(joinPath(settingsDirectory(), "recent.json"), text)) return;
#endif
    Json j;
    if (!Json::parse(text, j, error)) return;
    for (const Json& item : j["recent"].items())
        if (item.isString() && recent.size() < kRecentLimit) recent.push_back(item.asString());
}

bool EditorApp::Impl::saveRecent()
{
    Json list = Json::array();
    for (auto& r : recent) list.push(r);
    Json j = Json::object();
    j.set("recent", std::move(list));
#if defined(__EMSCRIPTEN__)
    return storageSave(kRecentKey, j.dump());
#else
    return writeText(joinPath(settingsDirectory(), "recent.json"), j.dump(2) + "\n");
#endif
}

void EditorApp::Impl::remember(const std::string& dir)
{
    recent.erase(std::remove(recent.begin(), recent.end(), dir), recent.end());
    recent.insert(recent.begin(), dir);
    if (recent.size() > kRecentLimit) recent.resize(kRecentLimit);
    saveRecent();
}

void EditorApp::Impl::refreshLists(bool force)
{
    if (!force && time - listsCheckedAt < 2.0) return;
    listsCheckedAt = time;
    found.clear();
    std::vector<std::string> all = recent;
    for (const std::string& dir : subdirectories(projectsDirectory()))
        if (std::find(all.begin(), all.end(), absolutePath(dir)) == all.end()) all.push_back(absolutePath(dir));
    for (const std::string& dir : all)
        if (fileExists(joinPath(dir, "project.json"))) found.push_back(dir);
}

void EditorApp::Impl::pollDisk()
{
    const std::vector<std::string> reloaded = doc->pollDisk();
    if (reloaded.empty()) return;
    for (auto& path : reloaded)
    {
        log("Wczytano zmiany z dysku: " + path);
        if (path == doc->scenePath() || path == "project.json")
        {
            undoOrder.push_back(path);
            redoOrder.clear();
        }
    }
    if (selected >= doc->entityCount()) selected = -1;
    generation++;
}

// ---------------------------------------------------------------- edycja

void EditorApp::Impl::select(int index)
{
    if (!doc || index >= doc->entityCount()) index = -1;
    if (index == selected && multi.empty()) return;
    multi.clear();
    selected = index;
    hierarchyReveal = index;
}

float EditorApp::Impl::gridSize() const
{
    static const float sizes[] = { 4, 8, 16, 32, 64 };
    return sizes[std::clamp(gridIndex, 0, 4)];
}

SceneView& EditorApp::Impl::view() { return views[doc->scenePath()]; }

void EditorApp::Impl::addPreset(const std::string& id)
{
    if (!doc) return;
    if (!doc->scene().editable())
    {
        log("Tej sceny nie można edytować: " + doc->scene().loadError, LogKind::Error);
        return;
    }
    if (playing()) stopPlay();
    if (startsWith(id, "ui.") || startsWith(id, "kit."))
    {
        addUi(id);
        return;
    }
    SceneView& v = view();
    float x = std::round(v.center.x), y = std::round(v.center.y);
    if (!v.initialized)
    {
        x = float(doc->viewWidth() / 2);
        y = float(doc->viewHeight() / 2);
    }
    Json e = makePreset(*doc, id, x, y);
    if (snap)
    {
        const float g = gridSize();
        const EntityBox b = boxOf(e);
        e.set("x", double(std::round((b.x - b.w / 2) / g) * g + b.w / 2));
        e.set("y", double(std::round((b.y - b.h / 2) / g) * g + b.h / 2));
    }
    // Nie kładziemy nowego obiektu dokładnie na poprzednim
    for (int guard = 0; guard < 20; guard++)
    {
        const EntityBox b = boxOf(e);
        bool taken = false;
        for (int i = 0; i < doc->entityCount(); i++)
        {
            const EntityBox o = boxOf(doc->entityAt(i));
            if (o.x == b.x && o.y == b.y) taken = true;
        }
        if (!taken) break;
        e.set("x", double(b.x + gridSize()));
        e.set("y", double(b.y + gridSize()));
    }
    const std::string name = e["name"].asString();
    const int index = doc->addEntity(std::move(e));
    tab = CenterTab::Scene;
    select(index);
    status("Dodano: " + name, LogKind::Success);
}

void EditorApp::Impl::addUi(const std::string& id)
{
    showUi = true;
    std::vector<Json> elements;
    if (startsWith(id, "kit.")) elements = makeKit(*doc, id);
    else
    {
        // Zaznaczony panel zostaje rodzicem nowego elementu
        std::string parent;
        const Json& current = doc->entityAt(selected);
        if (isUi(current))
            parent = current["ui"]["type"].asString() == "panel" ? current["name"].asString() : current["ui"]["parent"].asString();
        Json e = makeUiElement(*doc, id.substr(3), parent);
        // Nie kładziemy nowego elementu dokładnie na poprzednim
        for (int guard = 0; guard < 20; guard++)
        {
            bool taken = false;
            for (int i = 0; i < doc->entityCount(); i++)
            {
                const Json& o = doc->entityAt(i);
                if (isUi(o) && o["ui"]["anchor"].asString() == "center" && o["ui"]["parent"].asString() == parent &&
                    o["x"].asNumber() == e["x"].asNumber() && o["y"].asNumber() == e["y"].asNumber())
                    taken = true;
            }
            if (!taken) break;
            e.set("x", e["x"].asNumber() + 16);
            e.set("y", e["y"].asNumber() + 16);
        }
        // Dziecko rysuje się nad swoim panelem; element bez rodzica nad innymi
        int top = 0;
        for (int i = 0; i < doc->entityCount(); i++)
            if (isUi(doc->entityAt(i))) top = std::max(top, doc->entityAt(i)["layer"].asInt(0));
        if (top > 0) e.set("layer", top);
        elements.push_back(std::move(e));
    }
    if (elements.empty()) return;
    int first = -1;
    const std::string label = elements.front()["name"].asString();
    for (Json& e : elements)
    {
        const int index = doc->addEntity(std::move(e));
        if (first < 0) first = index;
    }
    if ((id == "kit.mainmenu" || id == "kit.settings") && linkSettingsMenu(*doc) >= 0)
        log("Menu główne dostało przycisk \"Ustawienia\", który otwiera ukryty panel ustawień.");
    tab = CenterTab::Scene;
    selected = -1;
    select(first);
    if (startsWith(id, "kit."))
    {
        for (const Preset& p : kitPresets())
            if (id == p.id) log(std::string("Dodano zestaw \"") + p.label + "\" (elementy: " + std::to_string(elements.size()) +
                "; skrypty w scripts/). Zapisz i kliknij Graj.", LogKind::Success);
        status("Dodano zestaw: " + label, LogKind::Success);
    }
    else status("Dodano: " + label, LogKind::Success);
}

void EditorApp::Impl::duplicateSelected()
{
    if (!doc || playing() || selection().empty()) return;
    if (selection().size() > 1)
    {
        // Wiele obiektów: kopie lądują na końcu listy, przesunięte o oczko siatki
        std::vector<Json> copies;
        for (int i : withChildren(selection())) copies.push_back(doc->entityAt(i));
        const float step = isUi(copies.front()) ? 16.0f : gridSize();
        const size_t n = copies.size();
        insertCopies(std::move(copies), step, step, true);
        status("Zduplikowano: " + std::to_string(n) + " obiektów (Ctrl+Z cofa)", LogKind::Success);
        return;
    }
    if (selected < 0) selected = selection().front();
    // Panel powielamy razem z zawartością
    const std::vector<int> children = uiDescendants(*doc, selected);
    std::vector<Json> copies;
    for (int i : children) copies.push_back(doc->entityAt(i));
    const std::string oldName = doc->entityAt(selected)["name"].asString();
    const float step = isUi(doc->entityAt(selected)) ? 16.0f : gridSize();
    const int index = doc->duplicateEntity(selected, step, step);
    if (index >= 0)
    {
        std::map<std::string, std::string> renamed{ { oldName, doc->entityAt(index)["name"].asString() } };
        for (Json& child : copies)
        {
            const std::string name = child["name"].asString();
            const std::string next = doc->uniqueName(name);
            renamed[name] = next;
            child.set("name", next);
            const std::string parent = child["ui"]["parent"].asString();
            if (renamed.count(parent)) setNested(child, "ui", "parent", renamed[parent]);
            // Skrypty zestawów wskazują elementy przez props
            const Json props = child["props"];
            for (const auto& member : props.members())
                if (member.second.isString() && renamed.count(member.second.asString()))
                    setNested(child, "props", member.first, renamed[member.second.asString()]);
            doc->addEntity(std::move(child));
        }
        selected = -1;
        select(index);
        generation++;
    }
}

void EditorApp::Impl::deleteSelected()
{
    if (!doc || playing() || selection().empty()) return;
    const std::vector<int> picked = selection();
    const std::string name = doc->entityAt(picked.front())["name"].asString();
    // Elementy panelu znikają razem z nim
    std::vector<int> doomed = withChildren(picked);
    const size_t extra = doomed.size() - picked.size();
    std::sort(doomed.rbegin(), doomed.rend());
    bool removed = false;
    for (int i : doomed) removed |= doc->removeEntity(i);
    if (removed)
    {
        selected = -1;
        multi.clear();
        generation++;
        if (picked.size() > 1) status("Usunięto: " + std::to_string(picked.size()) + " obiektów (Ctrl+Z cofa)");
        else status("Usunięto: " + name + (extra ? " i " + std::to_string(extra) + " w środku" : std::string()) + " (Ctrl+Z cofa)");
    }
}

static void historyStep(std::vector<std::string>& from, std::vector<std::string>& to, Document& doc, bool back)
{
    for (size_t i = from.size(); i-- > 0;)
    {
        const std::string path = from[i];
        if (path != doc.scenePath() && path != "project.json") continue;
        JsonDoc& d = path == "project.json" ? doc.project() : doc.scene();
        from.erase(from.begin() + i);
        if (back ? d.undoStep() : d.redoStep())
        {
            to.push_back(path);
            return;
        }
    }
}

void EditorApp::Impl::undo()
{
    if (!doc || playing()) return;
    for (JsonDoc* d : { &doc->scene(), &doc->project() })
        if (d->commit())
        {
            undoOrder.push_back(d->path);
            redoOrder.clear();
        }
    const std::string name = doc->entityAt(selected)["name"].asString();
    multi.clear();
    historyStep(undoOrder, redoOrder, *doc, true);
    if (selected >= 0 && doc->entityAt(selected)["name"].asString() != name)
    {
        selected = -1;
        for (int i = 0; i < doc->entityCount(); i++)
            if (doc->entityAt(i)["name"].asString() == name) selected = i;
    }
    ui.clearFocus();
    generation++;
}

void EditorApp::Impl::redo()
{
    if (!doc || playing()) return;
    const std::string name = doc->entityAt(selected)["name"].asString();
    multi.clear();
    historyStep(redoOrder, undoOrder, *doc, false);
    if (selected >= 0 && doc->entityAt(selected)["name"].asString() != name)
    {
        selected = -1;
        for (int i = 0; i < doc->entityCount(); i++)
            if (doc->entityAt(i)["name"].asString() == name) selected = i;
    }
    ui.clearFocus();
    generation++;
}

void EditorApp::Impl::showScene(const std::string& path)
{
    if (!doc) return;
    std::string error;
    const bool changed = path != doc->scenePath();
    if (changed) stopPlay();
    if (!doc->openScene(path, error))
    {
        log(error, LogKind::Error);
        return;
    }
    tab = CenterTab::Scene;
    if (changed)
    {
        selected = -1; multi.clear();
        generation++;
        drag = ViewDrag{};
        hierarchyScroll = 0;
        if (!doc->scene().editable()) log(doc->scene().loadError, LogKind::Error);
    }
}

void EditorApp::Impl::showScript(const std::string& path)
{
    if (!doc) return;
    if (!doc->script(path))
    {
        log("Nie ma skryptu " + path, LogKind::Error);
        return;
    }
    activeScript = path;
    tab = CenterTab::Script;
}

void EditorApp::Impl::createScriptFile(const std::string& name, bool attachToSelected, bool attachToScene)
{
    if (!doc) return;
    std::string base = sanitizeFileName(name);
    if (endsWith(base, ".wl")) base.resize(base.size() - 3);
    if (base.empty())
    {
        dialogError = "Podaj nazwę skryptu.";
        return;
    }
    const std::string path = "scripts/" + base + ".wl";
    const bool existed = doc->script(path) != nullptr;
    const Json& owner = doc->entityAt(selected);
    const std::string text = attachToSelected && isUi(owner) ? newUiScriptText(owner["ui"]["type"].asString("button"))
                                                             : newScriptText(attachToScene);
    if (!doc->createScript(path, text))
    {
        dialogError = "Nie można utworzyć skryptu o tej nazwie.";
        return;
    }
    if (attachToSelected)
    {
        if (Json* e = doc->entity(selected))
        {
            e->set("script", path);
            doc->scene().touch();
        }
    }
    else if (attachToScene && doc->scene().editable())
    {
        doc->scene().data.set("script", path);
        doc->scene().touch();
    }
    if (existed) log("Skrypt " + path + " już istniał - otwieram go bez zmian.");
    closeModal();
    showScript(path);
}

Image* EditorApp::Impl::image(const std::string& path)
{
    if (!doc || path.empty() || !isSafeRelativePath(path)) return nullptr;
    CachedImage& c = images[path];
    if (time - c.checkedAt > 2.0)
    {
        c.checkedAt = time;
        Bytes data;
        if (!readFile(joinPath(doc->directory(), path), data))
        {
            c.ok = false;
            c.bytes.clear();
        }
        else
        {
            std::string bytes(data.begin(), data.end());
            if (bytes != c.bytes)
            {
                c.bytes = std::move(bytes);
                std::string error;
                c.ok = decodePng(data, c.image, error);
                if (!c.ok) log(path + ": " + error, LogKind::Error);
            }
        }
    }
    return c.ok && !c.image.empty() ? &c.image : nullptr;
}
