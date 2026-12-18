#pragma once
// Gotowe obiekty ("+ Dodaj") i szablony skryptów.
#include "document.h"
#include <string>
#include <vector>

namespace wn::editor
{
    struct Preset
    {
        const char* id;
        const char* label;
        const char* hint;
    };
    const std::vector<Preset>& presets();
    // Tworzy obiekt w punkcie (x, y); w razie potrzeby dodaje potrzebny skrypt (tylko gdy go brak)
    Json makePreset(Document& doc, const std::string& id, float x, float y);
    // Początkowa treść nowego skryptu obiektu albo sceny
    std::string newScriptText(bool forScene);

    // Interfejs gry (ui_presets.cpp): typy elementów ("ui.button"...) i gotowe zestawy ("kit.pause"...)
    const std::vector<Preset>& uiPresets();
    const std::vector<Preset>& kitPresets();
    // Element z kotwicą na środku; 'parent' to nazwa panelu albo pusty napis
    Json makeUiElement(Document& doc, const std::string& type, const std::string& parent);
    // Elementy zestawu (rodzice przed dziećmi); tworzy brakujące skrypty
    std::vector<Json> makeKit(Document& doc, const std::string& id);
    std::string newUiScriptText(const std::string& type);
    // Gdy w scenie jest menu główne i panel ustawień: chowa ustawienia i dodaje w menu przycisk, który je otwiera.
    // Zwraca indeks nowego przycisku albo -1.
    int linkSettingsMenu(Document& doc);

    struct CheatSection
    {
        const char* title;
        const char* text;
    };
    const std::vector<CheatSection>& cheatSheet();
}
