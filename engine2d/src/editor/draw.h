#pragma once
// Rysunki edytora: logo, ikony, tło.
#include "wn/canvas.h"
#include <string>

namespace wn::editor
{
    // Kropla z falami; (x, y) to lewy górny róg kwadratu o boku 'size'
    void drawLogo(Canvas& canvas, float x, float y, float size);
    // Ekran startowy: gradient i delikatne fale; 'time' w sekundach
    void drawBackdrop(Canvas& canvas, float time);

    enum class Icon
    {
        Play, Stop, Restart, Save, Undo, Redo, Plus, Trash, Copy, Up, Down, Export,
        Help, Folder, Scene, Script, Image, File, Home, Download, Upload, Star, Eye, Window
    };
    // Ikona w kwadracie 14x14 o środku (cx, cy)
    void drawIcon(Canvas& canvas, Icon icon, float cx, float cy, Color color);

    Color mix(Color a, Color b, float t);
    Color withAlpha(Color c, int alpha);
}
