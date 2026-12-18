// Zaznaczanie wielu obiektów (ramka, Shift, tryb dotykowy), kopiuj/wytnij/wklej (także między scenami),
// wyrównywanie i pasek narzędzi nad widokiem sceny.
#include "app.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

std::vector<int> EditorApp::Impl::selection() const
{
    std::vector<int> out;
    if (!doc) return out;
    const int count = doc->entityCount();
    if (!multi.empty())
    {
        for (int i : multi)
            if (i >= 0 && i < count) out.push_back(i);
    }
    else if (selected >= 0 && selected < count) out.push_back(selected);
    return out;
}

bool EditorApp::Impl::isSelected(int index) const
{
    if (index < 0) return false;
    return multi.empty() ? index == selected : multi.count(index) != 0;
}

void EditorApp::Impl::toggleSelected(int index)
{
    if (!doc || index < 0 || index >= doc->entityCount()) return;
    if (multi.empty() && selected >= 0) multi.insert(selected);
    if (multi.count(index))
    {
        multi.erase(index);
        if (selected == index) selected = multi.empty() ? -1 : *multi.rbegin();
    }
    else
    {
        multi.insert(index);
        selected = index;
    }
    // Jeden obiekt to zwykłe zaznaczenie
    if (multi.size() <= 1)
    {
        selected = multi.empty() ? -1 : *multi.begin();
        multi.clear();
    }
    hierarchyReveal = selected;
}

void EditorApp::Impl::selectMany(const std::vector<int>& indices, int primary)
{
    multi.clear();
    for (int i : indices)
        if (doc && i >= 0 && i < doc->entityCount()) multi.insert(i);
    if (multi.empty()) { selected = -1; return; }
    selected = primary >= 0 && multi.count(primary) ? primary : *multi.rbegin();
    if (multi.size() == 1) multi.clear();
    hierarchyReveal = selected;
}

void EditorApp::Impl::selectAll()
{
    if (!doc) return;
    std::vector<int> all;
    for (int i = 0; i < doc->entityCount(); i++)
        if (!isUi(doc->entityAt(i))) all.push_back(i);
    selectMany(all);
}

std::vector<int> EditorApp::Impl::withChildren(const std::vector<int>& indices) const
{
    std::set<int> all(indices.begin(), indices.end());
    for (int i : indices)
        for (int child : uiDescendants(*doc, i)) all.insert(child);
    return std::vector<int>(all.begin(), all.end());
}

// Wstawia kopie obiektów z nowymi, niepowtarzalnymi nazwami; panele interfejsu zachowują swoje dzieci.
void EditorApp::Impl::insertCopies(std::vector<Json> copies, float dx, float dy, bool selectThem)
{
    std::map<std::string, std::string> renamed;
    // Najpierw nazwy (żeby dzieci mogły wskazać nowego rodzica, nawet gdy stoją w liście przed nim)
    std::set<std::string> taken;
    for (int i = 0; i < doc->entityCount(); i++) taken.insert(doc->entityAt(i)["name"].asString());
    for (const Json& c : copies)
    {
        const std::string name = c["name"].asString("Obiekt");
        std::string stem = name;
        const size_t space = stem.find_last_of(' ');
        if (space != std::string::npos && space + 1 < stem.size() && stem.find_first_not_of("0123456789", space + 1) == std::string::npos)
            stem.resize(space);
        std::string candidate = name;
        for (int n = 2; taken.count(candidate); n++) candidate = stem + " " + std::to_string(n);
        taken.insert(candidate);
        renamed[name] = candidate;
    }
    std::vector<int> added;
    for (Json& c : copies)
    {
        const std::string name = c["name"].asString("Obiekt");
        c.set("name", renamed[name]);
        const EntityBox b = boxOf(c);
        c.set("x", double(b.x + dx));
        c.set("y", double(b.y + dy));
        if (c["ui"].isObject())
        {
            const std::string parent = c["ui"]["parent"].asString();
            if (renamed.count(parent)) setNested(c, "ui", "parent", renamed[parent]);
        }
        // Skrypty zestawów wskazują elementy przez props
        const Json props = c["props"];
        for (const auto& member : props.members())
            if (member.second.isString() && renamed.count(member.second.asString()))
                setNested(c, "props", member.first, renamed[member.second.asString()]);
        added.push_back(doc->addEntity(std::move(c)));
    }
    if (selectThem && !added.empty()) selectMany(added, added.front());
    generation++;
}

void EditorApp::Impl::copySelected(bool cut)
{
    if (!doc || selection().empty()) return;
    clipboard.clear();
    for (int i : withChildren(selection())) clipboard.push_back(doc->entityAt(i));
    clipboardScene = doc->scenePath();
    pasteCounts.clear();
    // Do schowka systemowego trafia też tekst, żeby dało się przenieść obiekty do innej karty
    Json list = Json::array();
    for (const Json& e : clipboard) list.push(e);
    Json payload = Json::object();
    payload.set("waternelo-entities", list);
    clipboardSet(payload.dump());
    const size_t n = clipboard.size();
    if (cut) deleteSelected();
    status((cut ? "Wycięto: " : "Skopiowano: ") + std::to_string(n) + (n == 1 ? " obiekt" : " obiektów"), LogKind::Success);
}

void EditorApp::Impl::pasteClipboard()
{
    if (!doc || playing() || !doc->scene().editable()) return;
    std::vector<Json> copies = clipboard;
    if (copies.empty())
    {
        // Przeglądarka i system: tekst skopiowany wcześniej w tym albo innym edytorze
        Json parsed;
        std::string error;
        if (Json::parse(clipboardGet(), parsed, error) && parsed["waternelo-entities"].isArray())
            for (const Json& e : parsed["waternelo-entities"].items())
                if (e.isObject() && copies.size() < 500) copies.push_back(e);
    }
    if (copies.empty())
    {
        status("Schowek jest pusty. Zaznacz obiekty i kliknij Kopiuj (Ctrl+C).");
        return;
    }
    // Pierwsze wklejenie do innej sceny trafia w to samo miejsce; wklejenie do sceny źródłowej i każde kolejne
    // do tej samej sceny przesuwa kopie o kolejne oczko siatki
    const bool source = clipboardScene == doc->scenePath() || clipboardScene.empty();
    int& pasted = pasteCounts[doc->scenePath()];
    const int steps = pasted + (source ? 1 : 0);
    pasted++;
    const float offset = float(steps) * (isUi(copies.front()) ? 16.0f : gridSize());
    insertCopies(std::move(copies), offset, offset, true);
    tab = CenterTab::Scene;
    status("Wklejono: " + std::to_string(selection().size()) + " obiektów (Ctrl+Z cofa)", LogKind::Success);
}

void EditorApp::Impl::alignSelected(int mode)
{
    if (!doc || playing() || !doc->scene().editable()) return;
    std::vector<int> items;
    for (int i : selection())
        if (!isUi(doc->entityAt(i))) items.push_back(i);
    if (items.size() < 2) return;
    float minL = 1e30f, maxR = -1e30f, minT = 1e30f, maxB = -1e30f;
    for (int i : items)
    {
        const EntityBox b = boxOf(doc->entityAt(i));
        minL = std::min(minL, b.x - b.w / 2);
        maxR = std::max(maxR, b.x + b.w / 2);
        minT = std::min(minT, b.y - b.h / 2);
        maxB = std::max(maxB, b.y + b.h / 2);
    }
    if (mode >= 6)
    {
        // Równe odstępy między obiektami (skrajne zostają)
        const bool horizontal = mode == 6;
        std::sort(items.begin(), items.end(), [&](int a, int b) {
            const EntityBox x = boxOf(doc->entityAt(a)), y = boxOf(doc->entityAt(b));
            return horizontal ? x.x < y.x : x.y < y.y;
        });
        float total = 0;
        for (int i : items)
        {
            const EntityBox b = boxOf(doc->entityAt(i));
            total += horizontal ? b.w : b.h;
        }
        const float span = horizontal ? maxR - minL : maxB - minT;
        const float gap = (span - total) / float(items.size() - 1);
        float cursor = horizontal ? minL : minT;
        for (int i : items)
        {
            Json* e = doc->entity(i);
            const EntityBox b = boxOf(*e);
            const float size = horizontal ? b.w : b.h;
            e->set(horizontal ? "x" : "y", double(std::round((cursor + size / 2) * 2) / 2));
            cursor += size + gap;
        }
    }
    else
        for (int i : items)
        {
            Json* e = doc->entity(i);
            const EntityBox b = boxOf(*e);
            switch (mode)
            {
            case 0: e->set("x", double(minL + b.w / 2)); break;
            case 1: e->set("x", double(std::round((minL + maxR) / 2 * 2) / 2)); break;
            case 2: e->set("x", double(maxR - b.w / 2)); break;
            case 3: e->set("y", double(minT + b.h / 2)); break;
            case 4: e->set("y", double(std::round((minT + maxB) / 2 * 2) / 2)); break;
            default: e->set("y", double(maxB - b.h / 2)); break;
            }
        }
    doc->scene().touch();
}

void EditorApp::Impl::drawSelectionBar(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panel);
    c.fillRect({ r.x, r.y + r.h - 1, r.w, 1 }, ui.theme.border);
    const bool editable = doc->scene().editable() && !playing();
    const std::vector<int> sel = selection();
    const bool has = editable && !sel.empty();
    const bool narrow = r.w < 520;
    struct Item { const char* id; const char* label; const char* tip; bool enabled; int kind; };
    const Item items[] = {
        { "sel.multi", "Wiele", "Zaznaczanie wielu: stuknięcie dodaje i odejmuje obiekty, przeciągnięcie po pustym miejscu rysuje ramkę (Shift robi to samo na komputerze)", editable, 0 },
        { "sel.copy", "Kopiuj", "Kopiuj zaznaczone (Ctrl+C)", has, 1 },
        { "sel.cut", "Wytnij", "Wytnij zaznaczone (Ctrl+X)", has, 2 },
        { "sel.paste", "Wklej", "Wklej skopiowane obiekty, także do innej sceny (Ctrl+V)", editable && (!clipboard.empty() || true), 3 },
        { "sel.dup", narrow ? "Powiel" : "Duplikuj", "Duplikuj zaznaczone (Ctrl+D)", has, 4 },
        { "sel.del", "Usuń", "Usuń zaznaczone (Delete)", has, 5 },
    };
    const float gap = 3, pad = 4;
    const float w = std::floor((r.w - pad * 2 - gap * 5) / 6);
    float x = r.x + pad;
    for (const Item& it : items)
    {
        const Rect b{ x, r.y + 3, w, r.h - 7 };
        bool hit = false;
        if (it.kind == 0) hit = toggle(ui, it.id, b, it.label, multiMode);
        else hit = button(ui, it.id, b, it.label, it.enabled);
        ui.tooltip(b, it.tip);
        if (hit)
        {
            if (it.kind == 0) multiMode = !multiMode;
            else if (it.kind == 1) copySelected(false);
            else if (it.kind == 2) copySelected(true);
            else if (it.kind == 3) pasteClipboard();
            else if (it.kind == 4) duplicateSelected();
            else deleteSelected();
        }
        x += w + gap;
    }
}

// Pasek zaznaczenia (i wyrównania przy wielu obiektach) nad widokiem sceny
void EditorApp::Impl::drawSceneTab(Rect r)
{
    const std::vector<int> sel = selection();
    const bool align = sel.size() > 1 && !playing();
    const float barH = 30;
    drawSelectionBar({ r.x, r.y, r.w, barH });
    float top = barH;
    if (align)
    {
        Canvas& c = *canvas;
        const Rect row{ r.x, r.y + top, r.w, barH };
        c.fillRect(row, ui.theme.panel);
        c.fillRect({ row.x, row.y + row.h - 1, row.w, 1 }, ui.theme.border);
        static const char* labels[8] = { "Lewo", "ŚrX", "Prawo", "Góra", "ŚrY", "Dół", "RozX", "RozY" };
        static const char* tips[8] = { "Wyrównaj do lewej krawędzi", "Wyśrodkuj poziomo", "Wyrównaj do prawej krawędzi", "Wyrównaj do góry",
            "Wyśrodkuj pionowo", "Wyrównaj do dołu", "Rozmieść w równych odstępach poziomo", "Rozmieść w równych odstępach pionowo" };
        const float gap = 3, pad = 4;
        const float w = std::floor((r.w - pad * 2 - gap * 7) / 8);
        for (int i = 0; i < 8; i++)
        {
            const Rect b{ row.x + pad + i * (w + gap), row.y + 3, w, row.h - 7 };
            if (button(ui, "sel.align." + std::to_string(i), b, labels[i])) alignSelected(i);
            ui.tooltip(b, tips[i]);
        }
        top += barH;
    }
    drawViewport({ r.x, r.y + top, r.w, r.h - top });
}
