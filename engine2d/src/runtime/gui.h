#pragma once
// Geometria widżetów wspólna dla obsługi wejścia (gui.cpp) i rysowania (gui_draw.cpp).
#include "world.h"

namespace wn::runtime::gui
{
    // Czcionka elementu: własna, potem domyślna gry, potem motywu
    std::string fontOf(World& world, const Entity& e);

    struct Track { float x0 = 0, x1 = 0, labelWidth = 0, knob = 0; };
    Track sliderTrack(World& world, const UiItem& item);

    float rowHeight(const Entity& e);   // wiersz listy i rozwijanego menu
    int listRows(const UiItem& item);   // liczba widocznych wierszy listy

    struct Popup { Rect r; float row = 0; int rows = 0; };
    Popup popupOf(World& world, const UiItem& item);

    constexpr float ListPad = 5;
    constexpr float InputPad = 12;
    // Przesunięcie tekstu pola input w lewo, tak by kursor był widoczny
    float inputScroll(World& world, const UiItem& item, size_t caret);

    double fraction(const UiData& u);   // położenie value w zakresie 0..1
}
