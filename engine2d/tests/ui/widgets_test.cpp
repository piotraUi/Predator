#define WN_TEST_MAIN
#include "wn/test.h"
#include "test_support.h"

using namespace wn;
using uitest::Sim;

WN_TEST(button_click_on_release)
{
    Sim s;
    int clicks = 0, disabled = 0;
    s.widgets = [&]
    {
        if (s.ui.button("a", { 10, 10, 80, 24 }, "A")) clicks++;
        if (s.ui.button("off", { 10, 50, 80, 24 }, "B", false)) disabled++;
    };
    s.press(20, 20);
    CHECK(clicks == 0);
    s.release();
    CHECK(clicks == 1);
    // zwolnienie poza przyciskiem anuluje
    s.press(20, 20);
    s.move(300, 300);
    s.release();
    CHECK(clicks == 1);
    // przeciągnięcie na przycisk z zewnątrz nie klika
    s.press(300, 300);
    s.move(20, 20);
    s.release();
    CHECK(clicks == 1);
    // naciśnięcie i zwolnienie w jednej klatce
    s.in.mouseX = 20;
    s.in.mouseY = 20;
    s.in.mousePressed[0] = s.in.mouseReleased[0] = true;
    s.frame();
    CHECK(clicks == 2);
    s.click(20, 60);
    CHECK(disabled == 0);
}

WN_TEST(checkbox_toggle_and_list_item)
{
    Sim s;
    bool value = false;
    int changes = 0, toggles = 0, items = 0;
    s.widgets = [&]
    {
        if (s.ui.checkbox("c", { 10, 10, 150, 24 }, "Zażółć", value)) changes++;
        if (s.ui.toggleButton("t", { 10, 40, 80, 24 }, "T", value)) toggles++;
        if (s.ui.listItem("l", { 10, 70, 150, 24 }, "bardzo długa nazwa elementu listy która się nie mieści", true)) items++;
    };
    s.click(100, 20);
    CHECK(value);
    CHECK(changes == 1);
    s.click(15, 20);
    CHECK(!value);
    s.click(20, 50);
    s.click(20, 80);
    CHECK(toggles == 1);
    CHECK(items == 1);
}

WN_TEST(text_field_commit_enter_and_escape)
{
    Sim s;
    std::string value = "abc";
    int commits = 0;
    s.widgets = [&] { if (s.ui.textField("f", { 10, 10, 200, 24 }, value)) commits++; };
    s.frame();
    CHECK(!s.ui.wantsKeyboard());
    s.click(50, 20);
    CHECK(s.ui.wantsKeyboard());
    s.type("Zażółć gęślą"); // pierwsze kliknięcie zaznacza całość
    CHECK(value == "abc");
    CHECK(commits == 0);
    s.key(Key::Enter);
    CHECK(value == "Zażółć gęślą");
    CHECK(commits == 1);
    CHECK(!s.ui.wantsKeyboard());

    s.click(50, 20);
    s.type("inne");
    s.key(Key::Escape);
    CHECK(value == "Zażółć gęślą");
    CHECK(commits == 1);
    CHECK(!s.ui.wantsKeyboard());

    // Enter bez zmian nie zgłasza zatwierdzenia
    s.click(50, 20);
    s.key(Key::Enter);
    CHECK(commits == 1);
}

WN_TEST(text_field_focus_loss_in_both_orders)
{
    for (int order = 0; order < 2; order++)
    {
        Sim s;
        std::string a = "a", b = "b";
        int commitsA = 0, commitsB = 0;
        s.widgets = [&]
        {
            auto first = [&] { if (s.ui.textField("a", { 10, 10, 100, 24 }, a)) commitsA++; };
            auto second = [&] { if (s.ui.textField("b", { 10, 50, 100, 24 }, b)) commitsB++; };
            if (order == 0) { first(); second(); }
            else { second(); first(); }
        };
        s.click(20, 20);
        s.type("nowe");
        s.click(20, 60); // fokus przechodzi do drugiego pola
        CHECK(a == "nowe");
        CHECK(commitsA == 1);
        CHECK(s.ui.wantsKeyboard());
        s.type("B2");
        s.click(400, 400); // kliknięcie w pustkę
        CHECK(b == "B2");
        CHECK(commitsB == 1);
        CHECK(commitsA == 1);
        CHECK(!s.ui.wantsKeyboard());
    }
}

WN_TEST(text_field_clear_focus_and_external_change)
{
    Sim s;
    std::string value = "x";
    int commits = 0;
    bool visible = true;
    s.widgets = [&] { if (visible && s.ui.textField("f", { 10, 10, 200, 24 }, value)) commits++; };
    s.click(20, 20);
    s.type("y");
    s.ui.clearFocus();
    s.frame();
    CHECK(value == "y");
    CHECK(commits == 1);

    // wartość zmieniona z zewnątrz podczas edycji: porzucona edycja jej nie nadpisuje
    s.click(20, 20);
    s.type("moje");
    value = "z zewnątrz";
    s.click(500, 500);
    CHECK(value == "z zewnątrz");

    // niewywołane pole traci fokus
    s.click(20, 20);
    CHECK(s.ui.wantsKeyboard());
    visible = false;
    s.frame();
    CHECK(!s.ui.wantsKeyboard());
}

WN_TEST(text_field_editing_keys)
{
    Sim s;
    std::string value = "ala ma kota";
    s.widgets = [&] { s.ui.textField("f", { 10, 10, 200, 24 }, value); };
    s.click(20, 20);
    s.key(Key::End);
    s.ctrl(Key::Backspace);
    s.type("psa");
    s.key(Key::Home);
    s.key(Key::Delete);
    s.type("O");
    s.key(Key::Enter);
    CHECK(value == "Ola ma psa");

    s.click(20, 20); // zaznacza wszystko
    s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "Ola ma psa");
    s.key(Key::End);
    s.shift(Key::Left);
    s.shift(Key::Left);
    s.shift(Key::Left);
    s.ctrl(Key::X);
    CHECK(uitest::clipboard() == "psa");
    s.key(Key::Home);
    uitest::clipboard() = "ż\r\nźdźbło\t!\n";
    s.ctrl(Key::V);
    s.key(Key::Enter);
    CHECK(value == "ż źdźbło !Ola ma ");

    // AltGr (Ctrl+Alt) wpisuje polskie litery, nie uruchamia skrótów
    s.click(20, 20);
    s.key(Key::End);
    uitest::clipboard() = "STARE";
    s.in.down[int(Key::Ctrl)] = s.in.down[int(Key::Alt)] = true;
    s.in.down[int(Key::A)] = s.in.pressed[int(Key::A)] = s.in.repeated[int(Key::A)] = true;
    s.in.text = "ą";
    s.frame();
    s.in.down[int(Key::A)] = false;
    s.in.down[int(Key::C)] = s.in.pressed[int(Key::C)] = true;
    s.in.text = "ć";
    s.frame();
    s.in = InputState();
    s.key(Key::Enter);
    CHECK(value == "ż źdźbło !Ola ma ąć");
    CHECK(uitest::clipboard() == "STARE");
}

WN_TEST(text_field_mouse_selection)
{
    Sim s;
    std::string value = "jeden dwa trzy";
    s.widgets = [&] { s.ui.textField("f", { 10, 10, 300, 24 }, value); };
    // przeciągnięcie myszą zaznacza zakres: tekst zaczyna się w x=16; pozycje z metryk czcionki
    auto at = [](const std::string& prefix) { return 16 + wn::ui::interfaceFont().width(prefix, wn::ui::TextSize); };
    s.drag(16, 20, at("jeden"), 20);
    s.type("1");
    s.key(Key::Enter);
    CHECK(value == "1 dwa trzy");
    // dwuklik zaznacza słowo
    s.click(at("1 d"), 20);
    s.quickClick(at("1 d"), 20);
    s.type("2");
    s.key(Key::Enter);
    CHECK(value == "1 2 trzy");
    // drugie pojedyncze kliknięcie stawia kursor
    s.click(100, 20);
    s.click(at("1"), 20);
    s.type("_");
    s.key(Key::Enter);
    CHECK(value == "1_ 2 trzy");
}

WN_TEST(number_field_drag_and_type)
{
    Sim s;
    double value = 10;
    int changes = 0;
    s.widgets = [&] { if (s.ui.numberField("n", { 10, 10, 120, 24 }, value, 0.5)) changes++; };
    s.wait(0.1);
    s.press(40, 20);
    s.move(60, 20);
    CHECK(value == 20);
    s.move(500, 300); // przeciąganie działa także poza polem
    CHECK(value == 240);
    s.move(30, 20);
    s.release();
    CHECK(value == 5);
    CHECK(changes == 3);
    CHECK(!s.ui.wantsKeyboard());

    s.click(40, 20);
    CHECK(s.ui.wantsKeyboard());
    s.type("2,75");
    CHECK(value == 5);
    s.key(Key::Enter);
    CHECK(value == 2.75);
    CHECK(changes == 4);

    s.click(40, 20);
    s.type("abc");
    s.key(Key::Enter);
    CHECK(value == 2.75);
    CHECK(changes == 4);

    s.click(40, 20);
    s.type("-7");
    s.click(400, 400);
    CHECK(value == -7);
    CHECK(changes == 5);

    s.click(40, 20);
    s.type("99");
    s.key(Key::Escape);
    CHECK(value == -7);

    s.wait(0.5);
    s.press(40, 20);
    s.in.down[int(Key::Shift)] = true;
    s.move(50, 20);
    s.release();
    s.in.down[int(Key::Shift)] = false;
    CHECK(value == -6.5);
}

WN_TEST(color_field_type_and_palette)
{
    Sim s;
    std::string value = "#102030";
    int changes = 0, below = 0;
    s.widgets = [&]
    {
        if (s.ui.button("below", { 10, 60, 200, 100 }, "pod spodem")) below++;
        if (s.ui.colorField("c", { 10, 10, 160, 24 }, value)) changes++;
    };
    s.click(80, 20);
    s.type("#ff0000");
    s.key(Key::Enter);
    CHECK(value == "#ff0000");
    s.click(80, 20);
    s.type("nie-kolor");
    s.key(Key::Enter);
    CHECK(value == "#ff0000");
    s.click(80, 20);
    s.type("00ff00");
    s.key(Key::Enter);
    CHECK(value == "#00ff00");
    CHECK(changes == 2);

    // paleta: pierwsza próbka to biały; leży nad przyciskiem
    s.click(20, 20);
    CHECK(!s.ui.hovered({ 0, 0, 800, 600 }));
    const float cellX = 10 + 8 + 10, cellY = 10 + 24 + 3 + 8 + 10;
    s.click(cellX + 24, cellY + 48); // trzeci wiersz, druga kolumna
    CHECK(value == "#f97316");
    CHECK(changes == 3);
    CHECK(below == 0);
    CHECK(s.ui.hovered({ 0, 0, 800, 600 }));
    s.click(cellX, 100); // popup zamknięty: kliknięcie trafia w przycisk
    CHECK(below == 1);
}

WN_TEST(dropdown_blocks_widgets_beneath)
{
    Sim s;
    int index = 0, changes = 0, before = 0, after = 0;
    const std::vector<std::string> items{ "zero", "jeden", "dwa", "trzy" };
    s.widgets = [&]
    {
        // przyciski pod listą, jeden rysowany przed nią, drugi po niej
        if (s.ui.button("before", { 10, 40, 60, 100 }, "A")) before++;
        if (s.ui.dropdown("d", { 10, 10, 150, 24 }, index, items)) changes++;
        if (s.ui.button("after", { 80, 40, 60, 100 }, "B")) after++;
    };
    auto itemY = [](int i) { return 10.0f + 24 + 3 + 4 + 26 * float(i) + 13; };
    s.click(20, 20);
    CHECK(!s.ui.hovered({ 0, 0, 800, 600 }));
    s.click(30, itemY(2));
    CHECK(index == 2);
    CHECK(changes == 1);
    CHECK(before == 0 && after == 0);
    s.click(20, 20);
    s.click(100, itemY(1));
    CHECK(index == 1);
    CHECK(before == 0 && after == 0);

    // kliknięcie poza listą tylko ją zamyka
    s.click(20, 20);
    s.click(400, 300);
    CHECK(index == 1);
    CHECK(s.ui.hovered({ 0, 0, 800, 600 }));
    s.click(20, 20);
    s.click(30, 20); // ponowne kliknięcie w nagłówek zamyka
    CHECK(s.ui.hovered({ 0, 0, 800, 600 }));

    s.click(20, 20);
    s.key(Key::Escape);
    CHECK(s.ui.hovered({ 0, 0, 800, 600 }));

    s.click(20, 20);
    s.key(Key::Down);
    s.key(Key::Down);
    s.key(Key::Enter);
    CHECK(index == 3);
    CHECK(changes == 3);
    s.click(20, 50);
    CHECK(before == 1);
}

WN_TEST(dropdown_long_list_scrolls_and_flips)
{
    Sim s(400, 300);
    int index = 0;
    std::vector<std::string> items;
    for (int i = 0; i < 40; i++) items.push_back("pozycja " + std::to_string(i));
    s.widgets = [&] { s.ui.dropdown("d", { 10, 260, 150, 24 }, index, items); };
    s.click(20, 270);
    // lista otwiera się nad polem
    s.wheel(30, 150, -10);
    s.frame();
    s.click(30, 245);
    CHECK(index > 15);
}

WN_TEST(popup_closes_when_owner_disappears)
{
    Sim s;
    int index = 0;
    bool visible = true;
    s.widgets = [&] { if (visible) s.ui.dropdown("d", { 10, 10, 150, 24 }, index, { "a", "b" }); };
    s.click(20, 20);
    visible = false;
    s.frame();
    CHECK(s.ui.hovered({ 0, 0, 800, 600 }));
}

WN_TEST(scroll_wheel_and_clip)
{
    Sim s;
    float offset = 0;
    int clicked = -1;
    s.widgets = [&]
    {
        offset = s.ui.beginScroll("s", { 10, 10, 200, 100 }, 400);
        for (int i = 0; i < 16; i++)
            if (s.ui.button("b" + std::to_string(i), { 10, 10 + float(i) * 25 - offset, 200, 24 }, "x")) clicked = i;
        s.ui.endScroll();
    };
    s.click(50, 150); // przycisk 5 jest poza obszarem przewijania
    CHECK(clicked == -1);
    s.click(50, 40);
    CHECK(clicked == 1);
    s.wheel(50, 50, -1);
    s.frame();
    CHECK(offset == 48);
    s.click(50, 20);
    CHECK(clicked == 2);
    s.wheel(50, 50, -100);
    s.frame();
    CHECK(offset == 300);
    s.wheel(500, 500, 100); // kółko poza obszarem nic nie robi
    s.frame();
    CHECK(offset == 300);
    // pasek przewijania zasłania widżety i da się go przeciągać
    clicked = -1;
    s.drag(205, 100, 205, 0);
    CHECK(offset == 0);
    CHECK(clicked == -1);
}

WN_TEST(nested_scroll_inner_first)
{
    Sim s;
    float outer = 0, inner = 0;
    s.widgets = [&]
    {
        outer = s.ui.beginScroll("outer", { 0, 0, 300, 200 }, 600);
        inner = s.ui.beginScroll("inner", { 10, 10 - outer, 150, 80 }, 120);
        s.ui.endScroll();
        s.ui.endScroll();
    };
    s.wheel(50, 40, -1);
    s.frame();
    CHECK(inner == 40);
    CHECK(outer == 0);
    s.wheel(50, 40, -1); // wewnętrzny na końcu, więc przewija zewnętrzny
    s.frame();
    CHECK(outer == 48);
}

WN_TEST(panel_label_tooltip)
{
    Sim s;
    s.widgets = [&]
    {
        s.ui.panel({ 0, 0, 200, 200 }, "Panel");
        s.ui.label(10, 40, "tekst");
        s.ui.tooltip({ 10, 40, 40, 16 }, "podpowiedź\ndruga linia");
    };
    s.move(20, 45);
    const Color before = Color::unpack(s.image.pixels[size_t(72 * 800 + 40)]);
    s.wait(1.0);
    const Color after = Color::unpack(s.image.pixels[size_t(72 * 800 + 40)]);
    CHECK(before.pack() != after.pack()); // dymek pojawił się pod kursorem
}
