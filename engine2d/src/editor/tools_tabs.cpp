// Karty narzędzi środkowego panelu: wybór (lista rozwijana na pasku kart) i rozdzielanie rysowania.
#include "app.h"

using namespace wn;
using namespace wn::editor;

void EditorApp::Impl::drawCenter(Rect body)
{
    switch (tab)
    {
    case CenterTab::Script: drawScriptTab(body); break;
    case CenterTab::Tiles: drawTilesTab(body); break;
    case CenterTab::Anim: drawAnimTab(body); break;
    case CenterTab::Particles: drawParticlesTab(body); break;
    default: drawSceneTab(body); break;
    }
}

void EditorApp::Impl::openTool(CenterTab tool)
{
    if (!doc) return;
    if (playing()) stopPlay();
    ui.clearFocus();
    tab = tool;
    drag = ViewDrag{};
    if (tool == CenterTab::Tiles)
    {
        selected = -1;
        multi.clear();
    }
    generation++;
}

void EditorApp::Impl::drawToolTabs(Rect r, float& x, float y, float h, bool tiny)
{
    (void)r;
    static const char* names[3] = { "Kafelki", "Animacje", "Cząsteczki" };
    const int active = tab == CenterTab::Tiles ? 0 : tab == CenterTab::Anim ? 1 : tab == CenterTab::Particles ? 2 : -1;
    if (tiny)
    {
        if (active >= 0)
        {
            toggle(ui, "tab.tool", { x, y, 84, h }, names[active], true);
            x += 88;
        }
        return;
    }
    const std::vector<std::string> items{ active >= 0 ? names[active] : "Narzędzia", "Kafelki", "Animacje", "Cząsteczki" };
    int index = 0; // pozycja 0 to podpis; wybór zmienia kartę
    const Rect field{ x, y, 116, h };
    hooks::record("tab.tools", field);
    if (ui.dropdown("tab.tools", field, index, items) && index >= 1)
        later.push_back({ 1, [this, index] { openTool(index == 1 ? CenterTab::Tiles : index == 2 ? CenterTab::Anim : CenterTab::Particles); } });
    ui.tooltip(field, "Narzędzia: malowanie kafelków, klipy animacji, emitery cząsteczek");
    x += 120;
}
