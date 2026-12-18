#pragma once
// Model otwartego projektu: project.json, sceny i skrypty trzymane w pamięci do czasu zapisu.
// Sceny edytowane są bezpośrednio jako Json, więc nieznane pola przetrwają zapis.
#include "wn/json.h"
#include "wn/runtime.h"
#include <map>
#include <string>
#include <vector>

namespace wn::editor
{
    struct EntityBox
    {
        float x = 0, y = 0, w = 32, h = 32, rotation = 0;
        int layer = 0;
        bool visible = true;
    };
    EntityBox boxOf(const Json& entity);

    // Zmiana pól z zachowaniem pozostałych
    void setNested(Json& object, const std::string& group, const std::string& key, Json value);

    struct JsonDoc
    {
        std::string path;     // względem projektu
        Json data;
        std::string diskText; // ostatnio widziana zawartość pliku
        bool onDisk = false;
        std::string loadError; // niepusty: pliku nie wolno nadpisać
        bool conflict = false; // plik zmienił się na dysku, a mamy własne zmiany
        std::vector<Json> undo, redo;

        bool dirty() const { return m_dirty; }
        bool editable() const { return loadError.empty(); }
        void touch() { m_changed = true; }  // po każdej modyfikacji 'data'
        bool pending() const { return m_changed; }
        void refresh();                     // przelicza 'dirty'
        bool commit();                      // zapisuje krok historii, gdy coś się zmieniło
        bool undoStep();
        bool redoStep();
        void reset(Json value, bool saved); // nowa zawartość bez historii
        void markSaved(const std::string& text);

    private:
        Json m_committed;
        std::string m_committedDump, m_savedDump;
        bool m_changed = false, m_dirty = false;
    };

    struct ScriptDoc
    {
        std::string path;
        std::string text, savedText, diskText;
        bool onDisk = false;
        bool conflict = false;
        bool dirty() const { return !onDisk || text != savedText; }
    };

    class Document
    {
    public:
        bool open(const std::string& directory, std::string& error);

        const std::string& directory() const { return m_dir; }
        std::string name() const;
        int viewWidth() const;
        int viewHeight() const;
        std::string mainScene() const;

        JsonDoc& project() { return m_project; }
        JsonDoc& scene() { return m_scenes.at(m_current); }
        const std::string& scenePath() const { return m_current; }
        bool openScene(const std::string& path, std::string& error);
        bool newScene(const std::string& name, std::string& error);
        std::vector<std::string> files() const;       // dysk + nowe, niezapisane
        std::vector<std::string> scenePaths() const;
        std::vector<std::string> scriptPaths() const;
        std::vector<std::string> imagePaths() const;
        bool isDirtyFile(const std::string& path) const;
        void rescan();

        ScriptDoc* script(const std::string& path);   // wczytuje w razie potrzeby; nullptr gdy brak pliku
        ScriptDoc* createScript(const std::string& path, const std::string& text); // istniejącego nie zmienia

        // Obiekty bieżącej sceny
        int entityCount() const;
        const Json& entityAt(int index) const;
        Json* entity(int index); // nullptr poza zakresem; po zmianie wywołaj scene().touch()
        int addEntity(Json entity);
        int duplicateEntity(int index, float dx, float dy);
        bool removeEntity(int index);
        int moveEntity(int from, int to);
        std::string uniqueName(const std::string& base) const;

        bool dirty() const;
        // Odcisk niezapisanych skryptów (zmienia się przy każdej edycji): strona-gospodarz zapisuje wtedy projekt na serwerze
        size_t scriptRevision() const;
        void refresh();
        // Pliki, które zmieniły się na dysku od ostatniego odczytu, a mają niezapisane zmiany
        std::vector<std::string> conflicts();
        // Zapisuje wszystko, co zmienione. Zwraca false, gdy któregoś pliku nie udało się zapisać.
        bool saveAll(std::vector<std::string>& written, std::vector<std::string>& errors);
        // Przeładowuje czyste dokumenty zmienione na dysku (np. przez inny program)
        std::vector<std::string> pollDisk();
        // Porzuca własne zmiany w pliku i bierze wersję z dysku
        void discardChanges(const std::string& path);
        // Kopia projektu z niezapisanymi zmianami (do uruchomienia gry bez zapisywania)
        bool writePreview(const std::string& targetDir, std::string& error) const;

    private:
        std::string full(const std::string& relative) const;
        void loadJson(JsonDoc& doc, const std::string& path);

        std::string m_dir, m_current;
        JsonDoc m_project;
        std::map<std::string, JsonDoc> m_scenes;
        std::map<std::string, ScriptDoc> m_scripts;
        std::vector<std::string> m_diskFiles;
    };

    Json emptySceneJson(int width, int height);
}
