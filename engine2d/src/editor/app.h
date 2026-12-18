#pragma once
// Wnętrze edytora (EditorApp::Impl). Podział: app.cpp (pętla, układ, skróty), project.cpp (akcje),
// play.cpp, start_screen.cpp, hierarchy.cpp, viewport.cpp, inspector.cpp, panels.cpp, dialogs.cpp.
#include "common.h"
#include "document.h"
#include "draw.h"
#include "presets.h"
#include "wn/runtime.h"
#include "ui_layer.h"
#include "wn/editor.h"
#include "wn/runtime.h"
#include "wn/touch.h"
#include "wn/ui.h"
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <vector>

namespace wn::editor
{
    enum class LogKind { Info, Success, Error, Game };
    struct ConsoleLine { std::string text; LogKind kind = LogKind::Info; };

    enum class Modal { None, Confirm, Help, NewScene, NewScript, Export, Import, AddMenu, Fonts, ExportWindows };
    enum class CenterTab { Scene, Script, Tiles, Anim, Particles };

    // Narzędzie malowania map kafelków (tools_tiles.cpp)
    struct TileTools
    {
        int map = 0;            // indeks w "tilemaps" sceny
        int tool = 0;           // 0 pędzel, 1 wypełnienie, 2 prostokąt, 3 gumka, 4 ręka (przesuwanie widoku)
        int tile = 1;           // wybrany kafelek (id)
        bool stroke = false;    // trwa pociągnięcie
        int startCol = 0, startRow = 0, lastCol = 0, lastRow = 0, hoverCol = -99999, hoverRow = -99999;
        bool showCollision = true;
        float panelScroll = 0;
        std::string newName;
    };

    // Edytor klipów animacji (tools_anim.cpp)
    struct AnimTools
    {
        std::string clip;       // edytowany klip
        bool playing = true;
        double time = 0;        // czas podglądu
        int object = -1;        // obiekt, którego klipy edytujemy (-1: zaznaczony)
        std::string newName;
    };

    // Edytor cząsteczek (tools_particles.cpp)
    struct ParticleTools
    {
        Json options = Json::object();   // opis edytowanego efektu (format pola "emitter")
        std::string name = "ogien";      // nazwa zasobu przy zapisie
        std::string loadedAsset;         // zasób, z którego wczytano opcje (pusty: nowy)
        bool initialized = false;
        std::string applied, error;      // ostatnio przekazany do podglądu opis (JSON) i błąd opisu
        double sinceRestart = 0;
        bool loop = true;
    };

    struct DialogButton
    {
        std::string id, label;
        std::function<void()> action;
    };

    struct SceneView
    {
        Vec2 center;
        float zoom = 1;
        bool initialized = false;
    };

    enum class DragMode { None, Pan, Move, Resize, Camera, Box };

    struct ViewDrag
    {
        DragMode mode = DragMode::None;
        int button = 0;
        float startX = 0, startY = 0;   // mysz na ekranie
        EntityBox box;                  // obiekt na początku przeciągania
        Vec2 start;                     // środek widoku / kamera na początku
        int handleX = 0, handleY = 0;   // -1, 0, 1: który uchwyt
        bool moved = false;
    };

    struct CachedFont
    {
        FontPtr font;
        size_t size = 0;
        double checkedAt = -10;
    };

    struct CachedImage
    {
        Image image;
        std::string bytes;
        double checkedAt = -10;
        bool ok = false;
    };
}

struct wn::editor::EditorApp::Impl
{
    ui::Context ui, overlay;
    const InputState* input = nullptr; // wejście bieżącej klatki (bez wyciszania)
    Canvas* canvas = nullptr;
    int width = 1280, height = 720;
    float dt = 0;
    double time = 0;
    bool quit = false;

    std::unique_ptr<Document> doc; // pusty: ekran startowy

    // ekran startowy
    std::string newName = "Moja gra", newLocation, openPath, startError;
    int templateIndex = 0, startPane = 0;
    std::vector<std::string> templates, recent, found;
    double listsCheckedAt = -10;
    // przeglądarka: projekty, których nie udało się zapisać w jej pamięci
    std::set<std::string> unpersisted;

    // edycja
    CenterTab tab = CenterTab::Scene;
    int pane = 0;           // układ kompaktowy (telefon): 0 scena, 1 obiekty, 2 właściwości, 3 pliki, 4 konsola
    bool compact = false;   // wąski ekran: jeden panel naraz + dolny pasek kart
    std::string activeScript, selectedFile;
    int selected = -1;
    std::set<int> multi;             // zaznaczone razem (puste: tylko 'selected'); 'selected' jest wtedy głównym obiektem
    bool multiMode = false;          // dotyk: stuknięcie dodaje/odejmuje z zaznaczenia, przeciągnięcie po pustym rysuje ramkę
    bool boxSelecting = false;
    Vec2 boxStart, boxEnd;           // ramka zaznaczania w świecie
    std::vector<int> boxBase;        // zaznaczenie sprzed rysowania ramki
    std::vector<std::pair<int, EntityBox>> dragGroup; // zaznaczone obiekty na początku przeciągania
    std::vector<Json> clipboard;     // skopiowane obiekty (żyją między scenami i projektami w jednej sesji edytora)
    std::string clipboardScene;
    std::map<std::string, int> pasteCounts; // ile razy wklejono do danej sceny (kolejne wklejenia przesuwają kopie)
    TileTools tiles;
    AnimTools anim;
    ParticleTools particleTools;
    float animContent = 600, particleContent = 800;
    std::unique_ptr<runtime::ParticlePreview> particlePreview;
    int generation = 0; // zmienia się, gdy pola mają zapomnieć wpisywany tekst
    std::map<std::string, SceneView> views;
    bool showGrid = true, snap = true;
    int gridIndex = 2;
    ViewDrag drag;
    Rect viewportRect;
    bool hierarchyPressed = false, hierarchyDragging = false;
    int hierarchyDragFrom = -1, hierarchyDropAt = -1;
    float hierarchyPressY = 0, hierarchyScroll = 0, hierarchyScrollStart = 0;
    bool hierarchyTouchScroll = false;
    bool pinching = false;   // gest dwoma palcami w widoku sceny
    float pinchDist = 0, pinchX = 0, pinchY = 0;
    int hierarchyReveal = -1;
    float inspectorHeight = 600, helpHeight = 400;
    std::string newPropName;
    std::map<std::string, CachedImage> images;
    std::map<std::string, CachedFont> fonts;
    UiPreview uiPreview;
    Image* screen = nullptr; // obraz bieżącej klatki
    bool showUi = true;      // interfejs gry w widoku sceny
    int uiHover = -1;
    // wybór czcionki
    std::string fontCurrent, fontEmptyLabel;
    std::function<void(const std::string&)> fontChosen;
    int fontCategory = 0;
    double polledAt = 0;
    std::string windowTitle;
    std::vector<std::string> undoOrder, redoOrder; // który dokument zmienił się kolejno
    std::vector<std::pair<int, std::function<void()>>> later; // akcje po N klatkach

    // konsola
    std::vector<ConsoleLine> console;
    bool consoleFollow = true;
    float consoleScroll = 0, consoleTouchY = 0;
    bool consoleTouching = false;
    std::vector<std::string> problems; // wynik ostatniego sprawdzenia projektu
    std::string statusText;
    LogKind statusKind = LogKind::Info;
    double statusUntil = 0;

    // skrypty
    std::string checkedPath, checkedText;
    bool codeFocused = false; // ostatnie kliknięcie trafiło w edytor kodu
    int errorLine = 0;
    std::string errorMessage;
    std::string runtimeErrorFile, runtimeErrorMessage;
    int runtimeErrorLine = 0;

    // gra
    std::unique_ptr<runtime::Game> game;
    std::mutex gameMutex;
    Image gameImage;
    Rect gameRect;
    std::string previewDir, playScene;
    size_t logSeen = 0;
    bool gameButton[3] = {};
    int playFrames = 0;
    runtime::TouchControls playTouch; // sterowanie ekranowe w podglądzie gry (telefon)

    // okna dialogowe
    Modal modal = Modal::None;
    std::string dialogTitle, dialogText, dialogField, dialogError;
    std::vector<DialogButton> dialogButtons;
    std::function<void()> dialogCancel;
    bool dialogFlag = false;
    int helpTab = 0;
    Rect menuAnchor;

    // osadzenie w stronie-gospodarzu (Predator): projekt przychodzi i wychodzi wiadomościami, bez localStorage
    bool host = false, hostNew = false, hostDirtySent = false, hostChanged = false;
    double hostChangedAt = -10, hostScriptsAt = 0;
    size_t hostScriptRevision = 0;
    std::string hostDefaultName;
    void pollHost();
    bool packCurrent(std::string& pack, std::string& error);

    // ------------------------------------------------------------ projekt (project.cpp)
    void start(const std::string& projectDir);
    bool openProject(const std::string& directory);
    void requestOpenProject(const std::string& directory);
    void createNewProject();
    void closeProject();
    void guardUnsaved(const std::string& question, std::function<void()> then);
    void save(std::function<void()> then = {});
    bool writeAll();
    void checkProblems();
    void exportDialog();
    void runExport(const std::string& outDir);
    void downloadProject();
    void importFile(const std::string& source, bool overwrite);
    void importDialog();
    void importData(const std::string& name, const std::string& data, bool overwrite);
    void loadPackDialog();
    bool persistWeb();
    void restoreWeb();
    void loadRecent();
    bool saveRecent(); // false: nie udało się zapisać listy
    void remember(const std::string& dir);
    void refreshLists(bool force = false);
    void pollDisk();

    // ------------------------------------------------------------ edycja (project.cpp)
    void select(int index);
    // zaznaczanie wielu obiektów i schowek (tools_select.cpp)
    std::vector<int> selection() const;      // posortowane indeksy zaznaczonych (pusta lista: nic)
    bool isSelected(int index) const;
    void toggleSelected(int index);
    void selectMany(const std::vector<int>& indices, int primary = -1);
    void selectAll();
    void copySelected(bool cut);
    void pasteClipboard();
    void alignSelected(int mode);            // 0 lewo, 1 środek poziomo, 2 prawo, 3 góra, 4 środek pionowo, 5 dół, 6/7 rozmieść
    void drawSceneTab(Rect r);               // pasek zaznaczenia + widok sceny
    void drawCenter(Rect body);              // zawartość środkowego panelu według aktywnej karty
    void drawSelectionBar(Rect r);
    std::vector<int> withChildren(const std::vector<int>& indices) const; // panele interfejsu razem z zawartością
    void insertCopies(std::vector<Json> copies, float dx, float dy, bool select);
    void navigate(Rect r);                   // szczypanie i kółko myszy w widoku sceny
    // narzędzia w osobnych kartach
    void drawToolTabs(Rect r, float& x, float y, float h, bool tiny); // przyciski kart narzędzi na pasku kart
    void openTool(CenterTab tool);
    void drawTilesTab(Rect r);
    void drawAnimTab(Rect r);
    void drawParticlesTab(Rect r);
    void drawMaps(Rect r, int maxLayer, std::vector<int>& order, size_t& next); // mapy kafelków pod obiektami o warstwie >= maxLayer
    std::vector<int> sortedMapOrder();
    void addPreset(const std::string& id);
    void addUi(const std::string& id); // element interfejsu albo zestaw
    void duplicateSelected();
    void deleteSelected();
    void undo();
    void redo();
    void showScene(const std::string& path);
    void showScript(const std::string& path);
    void createScriptFile(const std::string& name, bool attachToSelected, bool attachToScene);
    SceneView& view();
    float gridSize() const;
    Image* image(const std::string& path);

    // ------------------------------------------------------------ gra (play.cpp)
    bool playing() const { return game != nullptr; }
    void startPlay();
    void stopPlay();
    void restartPlay();
    void updateGame();
    void drawGame(Rect area);
    void collectGameLog();

    // ------------------------------------------------------------ rysowanie
    void frame(const InputState& in, Image& screen, float dt);
    void shortcuts();
    void drawEditor();
    void drawToolbar(Rect r);
    void drawToolbarCompact(Rect r);
    void drawPaneBar(Rect r);
    void moreMenu();
    void drawStart();
    void drawHierarchy(Rect r);
    void drawViewport(Rect r);
    void drawViewportBar(Rect r);
    void drawScene(Rect r);
    void drawEntity(const Json& e, Rect r, bool selectedEntity);
    Vec2 toScreen(Rect r, float x, float y);
    Vec2 toWorld(Rect r, float x, float y);
    int entityUnder(float worldX, float worldY);
    void fitView(Rect r);
    void focusSelection();
    void drawInspector(Rect r);
    // inspector_ui.cpp: pola elementu interfejsu; 'view' to widoczna część inspektora, 'y' przesuwa się w dół
    void drawUiFields(Json& e, const std::string& prefix, float x, float& y, float w, float labelWidth, Rect view);
    void optionalColor(Json& e, const std::string& group, const std::string& key, const std::string& id, const std::string& hook,
        Rect field, Rect view, const std::string& initial);
    void renameEntity(int index, const std::string& name);
    void drawCenterTabs(Rect r);
    void drawScriptTab(Rect r);
    void drawFiles(Rect r);
    void drawConsole(Rect r);
    void checkScript();
    void drawModal();
    void drawPresetIcon(const std::string& id, float cx, float cy);

    // ------------------------------------------------------------ czcionki (fonts_picker.cpp)
    FontPtr font(const std::string& id); // wbudowana albo plik projektu; nullptr gdy brak
    std::string fontTitle(const std::string& id);
    bool fontButton(ui::Context& c, const std::string& id, Rect r, const std::string& current, const std::string& emptyLabel);
    void openFontPicker(const std::string& current, const std::string& emptyLabel, std::function<void(const std::string&)> chosen);
    void chooseFont(const std::string& id);
    void importFontData(const std::string& name, const std::string& data);
    void drawFontPicker(Rect box);

    // ------------------------------------------------------------ eksport Windows (export_windows.cpp)
    std::string windowsPlayer() const;
    void windowsExportDialog();
    void runWindowsExport(const std::string& out);
    void drawWindowsExport(Rect box);

    // ------------------------------------------------------------ interfejs gry w widoku (viewport.cpp)
    Rect cameraFrame(Rect view); // kadr kamery na ekranie edytora
    // Środek, rozmiar i obrót obiektu w pikselach edytora (dla elementów UI względem kadru)
    void screenBox(Rect view, int index, const std::vector<UiBox>& boxes, Vec2& center, float& w, float& h, float& rotation);
    void drawUiLayer(Rect view, const std::vector<UiBox>& boxes);
    int uiUnder(Rect view, const std::vector<UiBox>& boxes, float x, float y);
    void drawEntityText(const Json& e, Vec2 center, float zoom, int alpha);

    // ------------------------------------------------------------ pomocnicze
    bool button(ui::Context& c, const std::string& id, Rect r, const std::string& text, bool enabled = true);
    bool toggle(ui::Context& c, const std::string& id, Rect r, const std::string& text, bool active);
    bool iconButton(ui::Context& c, const std::string& id, Rect r, Icon icon, const std::string& text,
        const std::string& tip, bool enabled = true, Color iconColor = { 226, 238, 248 });
    void log(const std::string& text, LogKind kind = LogKind::Info);
    void status(const std::string& text, LogKind kind = LogKind::Info);
    void openModal(Modal kind);
    void closeModal();
    void ask(const std::string& title, const std::string& text, std::vector<DialogButton> buttons,
        std::function<void()> cancel = {});
};
