// Lista obiektów sceny: dodawanie, powielanie, usuwanie, kolejność (też przeciąganiem).
#include "app.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

void EditorApp::Impl::drawHierarchy(Rect r)
{
    Canvas& c = *canvas;
    const int count = doc->entityCount();
    ui.panel(r, "Obiekty (" + std::to_string(count) + ")");
    const InputState& in = ui.input();
    const bool editable = doc->scene().editable() && !playing();

    const float bx = r.x + 6, by = r.y + 29;
    const float small = r.w < 200 ? 23.0f : 26.0f, sp = r.w < 200 ? 2.0f : 3.0f;
    const float addW = r.w - 12 - 4 * (small + sp);
    const Rect add{ bx, by, addW, 28 };
    if (iconButton(ui, "tree.add", add, Icon::Plus, "Dodaj", "Dodaj nowy obiekt do sceny", editable))
    {
        openModal(Modal::AddMenu);
        menuAnchor = add;
    }
    float x = bx + addW + sp;
    const bool has = editable && !selection().empty();
    if (iconButton(ui, "tree.duplicate", { x, by, small, 28 }, Icon::Copy, "", "Duplikuj (Ctrl+D)", has)) duplicateSelected();
    x += small + sp;
    if (iconButton(ui, "tree.delete", { x, by, small, 28 }, Icon::Trash, "", "Usuń (Delete)", has)) deleteSelected();
    x += small + sp;
    const bool single = has && selection().size() == 1 && selected >= 0;
    if (iconButton(ui, "tree.up", { x, by, small, 28 }, Icon::Up, "", "Wyżej na liście (rysowany wcześniej)", single && selected > 0))
        selected = doc->moveEntity(selected, selected - 1);
    x += small + sp;
    if (iconButton(ui, "tree.down", { x, by, small, 28 }, Icon::Down, "", "Niżej na liście (rysowany na wierzchu)", single && selected < count - 1))
        selected = doc->moveEntity(selected, selected + 1);

    // Wiersz sceny: ustawienia sceny i projektu
    const float row = 24;
    const Rect sceneRow{ r.x + 4, by + 34, r.w - 8, row };
    hooks::record("tree.scene", sceneRow);
    if (ui.listItem("tree.scene", sceneRow, "", selected < 0))
    {
        selected = -1;
        tab = CenterTab::Scene;
    }
    drawIcon(c, Icon::Scene, sceneRow.x + 14, sceneRow.y + 12, ui.theme.accent);
    ui::drawText(c, sceneRow.x + 28, sceneRow.y + 4, fitText("Scena i projekt", sceneRow.w - 32), ui.theme.text);
    c.fillRect({ r.x + 8, sceneRow.y + row + 2, r.w - 16, 1 }, ui.theme.border);

    const Rect list{ r.x + 4, sceneRow.y + row + 5, r.w - 8, std::max(0.0f, r.y + r.h - (sceneRow.y + row + 5) - 3) };
    hooks::record("tree.list", list);
    const float content = count * row;
    const float maxScroll = std::max(0.0f, content - list.h);
    if (ui.hovered(list) && in.wheel != 0) hierarchyScroll -= in.wheel * row * 2;
    if (hierarchyReveal >= 0 && hierarchyReveal < count)
    {
        const float y = hierarchyReveal * row;
        if (y < hierarchyScroll) hierarchyScroll = y;
        if (y + row > hierarchyScroll + list.h) hierarchyScroll = y + row - list.h;
    }
    hierarchyReveal = -1;
    hierarchyScroll = std::floor(std::clamp(hierarchyScroll, 0.0f, maxScroll));

    if (count == 0)
    {
        ui::drawText(c, list.x + 8, list.y + 8, fitText("Pusto. Kliknij \"Dodaj\".", list.w - 12), ui.theme.textDim);
        return;
    }

    const bool overList = ui.hovered(list);
    // Elementy interfejsu są wcięte pod swoimi panelami
    std::map<int, int> depth;
    for (const UiBox& b : uiLayout(*doc)) depth[b.index] = b.depth;
    c.pushClip(list);
    int clicked = -1;
    for (int i = 0; i < count; i++)
    {
        const Rect item{ list.x, list.y + i * row - hierarchyScroll, list.w - (maxScroll > 0 ? 7 : 0), row };
        if (item.y + item.h <= list.y || item.y >= list.y + list.h) continue;
        const Json& e = doc->entityAt(i);
        const std::string id = "tree.item." + std::to_string(i);
        const bool visibleRow = item.y >= list.y - row / 2 && item.y + item.h <= list.y + list.h + row / 2;
        if (visibleRow) hooks::record(id, item);
        // Poza widoczną częścią listy elementu nie da się kliknąć
        if (overList || !ui.hovered(item))
        {
            if (ui.listItem(id, item, "", isSelected(i))) clicked = i;
        }
        else if (isSelected(i))
            c.fillRoundRect(item, 4, mix(ui.theme.panel, ui.theme.widgetActive, 0.55f));

        // Ikona wyglądu obiektu
        const float indent = depth.count(i) ? std::min(4, depth[i]) * 12.0f : 0.0f;
        const float cx = item.x + 15 + indent, cy = item.y + 12;
        const Json& sprite = e["sprite"];
        Color color{ 128, 150, 172, 255 };
        if (isUi(e))
        {
            const Color k{ 251, 191, 36, 255 };
            if (e["ui"]["type"].asString() == "panel") c.strokeRect({ cx - 7, cy - 6, 14, 12 }, k, 2);
            else
            {
                c.fillRoundRect({ cx - 7, cy - 4, 14, 9 }, 3, k);
                c.fillRect({ cx - 3, cy, 6, 1 }, ui.theme.panel);
            }
        }
        else if (sprite.isObject())
        {
            parseColor(sprite["color"].asString("#ffffff"), color);
            if (!sprite["image"].asString().empty()) drawIcon(c, Icon::Image, cx, cy, ui.theme.accent);
            else if (sprite["shape"].asString() == "circle") c.fillCircle(cx, cy, 6, color);
            else c.fillRect({ cx - 6, cy - 6, 12, 12 }, color);
        }
        else if (e["text"].isObject()) ui::drawText(c, cx - 4, cy - 8, "T", ui.theme.text);
        else c.strokeRect({ cx - 6, cy - 6, 12, 12 }, color);

        const bool hasScript = !e["script"].asString().empty();
        const bool shown = e["visible"].asBool(true);
        std::string name = e["name"].asString("(bez nazwy)");
        ui::drawText(c, item.x + 28 + indent, item.y + 4, fitText(name, item.w - 32 - indent - (hasScript ? 18 : 0)),
            shown ? ui.theme.text : ui.theme.textDim);
        if (hasScript) drawIcon(c, Icon::Script, item.x + item.w - 12, cy, ui.theme.textDim);
    }

    // Przeciąganie zmienia kolejność
    if (overList && in.mousePressed[0])
    {
        const int at = int((in.mouseY - list.y + hierarchyScroll) / row);
        if (at >= 0 && at < count)
        {
            hierarchyPressed = true;
            hierarchyDragging = false;
            hierarchyDragFrom = at;
            hierarchyPressY = in.mouseY;
            hierarchyScrollStart = hierarchyScroll;
            hierarchyTouchScroll = false;
        }
    }
    if (in.touchDevice)
    {
        // Ekran dotykowy: przeciągnięcie przewija listę (kolejność zmienia się przyciskami góra/dół)
        if (hierarchyPressed && !hierarchyTouchScroll && std::fabs(in.mouseY - hierarchyPressY) > 8)
        {
            hierarchyTouchScroll = true;
            ui.cancelPress();
        }
        if (hierarchyPressed && hierarchyTouchScroll && in.mouseDown[0])
            hierarchyScroll = std::clamp(hierarchyScrollStart - (in.mouseY - hierarchyPressY), 0.0f, maxScroll);
    }
    else if (hierarchyPressed && std::fabs(in.mouseY - hierarchyPressY) > 6 && editable) hierarchyDragging = true;
    if (hierarchyDragging)
    {
        hierarchyDropAt = std::clamp(int((in.mouseY - list.y + hierarchyScroll + row / 2) / row), 0, count);
        const float y = list.y + hierarchyDropAt * row - hierarchyScroll;
        c.fillRect({ list.x + 4, y - 1, list.w - 12, 3 }, ui.theme.accent);
        if (in.mouseY < list.y + 8) hierarchyScroll -= 4;
        if (in.mouseY > list.y + list.h - 8) hierarchyScroll += 4;
    }
    c.popClip();

    if (maxScroll > 0)
    {
        const float thumb = std::max(20.0f, list.h * list.h / content);
        const float ty = list.y + (list.h - thumb) * hierarchyScroll / maxScroll;
        c.fillRoundRect({ list.x + list.w - 5, ty, 4, thumb }, 2, ui.theme.widgetHover);
    }

    if (hierarchyPressed && !in.mouseDown[0])
    {
        if (hierarchyDragging && hierarchyDragFrom < count)
        {
            const int to = hierarchyDropAt > hierarchyDragFrom ? hierarchyDropAt - 1 : hierarchyDropAt;
            selected = doc->moveEntity(hierarchyDragFrom, to);
            clicked = -1;
        }
        hierarchyPressed = hierarchyDragging = false;
    }
    if (clicked >= 0 && !hierarchyDragging)
    {
        // Shift, Ctrl albo tryb "Wiele" dodają i odejmują obiekty z zaznaczenia
        if (in.isDown(Key::Shift) || in.isDown(Key::Ctrl) || multiMode) toggleSelected(clicked);
        else
        {
            multi.clear();
            selected = clicked;
        }
        tab = CenterTab::Scene;
    }
}
