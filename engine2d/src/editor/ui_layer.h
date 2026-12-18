#pragma once
// Interfejs gry w edytorze: układ elementów "ui" (jak w docs/V2.md) i obraz rysowany przez silnik gry.
#include "document.h"
#include "wn/image.h"
#include <set>
#include <string>
#include <vector>

namespace wn::editor
{
    bool isUi(const Json& entity);
    const std::vector<std::string>& uiTypes();   // "button", "label", ...
    const std::vector<std::string>& uiAnchors(); // "top-left" ... wierszami po trzy
    const std::vector<std::string>& uiThemes();

    struct UiBox
    {
        int index = -1;
        int parent = -1;     // indeks panelu nadrzędnego albo -1 (ekran)
        int depth = 0;
        Rect rect;           // w pikselach ekranu gry
        Rect base;           // prostokąt, względem którego działa kotwica
        Vec2 anchor;         // punkt kotwicy
        bool hidden = false; // niewidoczny w grze (sam albo przez panel)
    };
    // Elementy w kolejności rysowania (kolejne leżą wyżej)
    std::vector<UiBox> uiLayout(const Document& doc);
    const UiBox* findBox(const std::vector<UiBox>& boxes, int index);
    // Punkt kotwicy w prostokącie bazowym
    Vec2 anchorPoint(Rect base, const std::string& anchor);
    // Potomkowie panelu (indeksy obiektów), od najbliższych
    std::vector<int> uiDescendants(const Document& doc, int index);

    // Warstwa interfejsu narysowana prawdziwym silnikiem (kopia samych elementów w folderze tymczasowym)
    class UiPreview
    {
    public:
        ~UiPreview();
        // 'shown': elementy pokazywane mimo visible=false (zaznaczone w edytorze). nullptr: nie udało się.
        // 'scale': gęstość ekranu edytora, żeby podgląd był tak samo ostry jak reszta okna
        const Image* render(const Document& doc, const std::set<int>& shown, double time, float scale = 1);
        const std::string& error() const { return m_error; }

    private:
        std::string m_dir, m_key, m_assetStamp, m_error;
        double m_assetsAt = -10;
        Image m_layer;
        bool m_ok = false;
    };

    // Rysuje przezroczystą warstwę przeskalowaną (z wygładzaniem) w prostokąt 'dst', w granicach 'clip'
    void drawLayer(Image& screen, const Image& layer, Rect dst, Rect clip);
}
