// Galeria widżetów. Gdy zmienna środowiskowa WN_UI_GALLERY wskazuje istniejący katalog,
// zapisuje tam obrazy PNG do obejrzenia; zawsze sprawdza, że rysowanie przechodzi bez błędów.
#include "wn/test.h"
#include "wn/util.h"
#include "test_support.h"
#include <cstdlib>

using namespace wn;
using uitest::Sim;

WN_TEST(widget_gallery_renders)
{
    Sim s(1000, 640);
    bool gravity = true, solid = false;
    double x = 120, y = 48.5;
    std::string name = "Gracz", color = "#38bdf8", broken = "niebieskawy", title = "Zażółć gęślą jaźń";
    int type = 1, selected = 2;
    std::string code =
        "// Sterowanie graczem: zażółć gęślą jaźń\n"
        "var speed = 220\n"
        "var jump = 480\n"
        "var stats = { hp: 3, \"max hp\": 5 }\n"
        "\n"
        "/* Komentarz\n"
        "   blokowy */\n"
        "func update(dt) {\n"
        "  if key(\"right\") { self.vx = speed }\n"
        "  else if key(\"left\") { self.vx = -speed }\n"
        "  else { self.vx = 0 }\n"
        "  if pressed(\"space\") and self.on_ground {\n"
        "    self.vy = -jump\n"
        "    sfx(\"jump\")\n"
        "  }\n"
        "  for i in range(3) { print(i, true, nil) }\n"
        "  var d = distance(self.x, self.y, 0.5, 12)\n"
        "}\n"
        "\n"
        "func on_collision(other) {\n"
        "  if other.has_tag(\"coin\") { other.destroy(); game.score += 1 }\n"
        "}\n";
    for (int i = 0; i < 20; i++) code += "// dodatkowa linia " + std::to_string(i) + "\n";

    s.widgets = [&]
    {
        auto& ui = s.ui;
        ui.canvas().clear(ui.theme.background);
        ui.panel({ 0, 0, 1000, 40 });
        ui.button("new", { 8, 8, 70, 24 }, "Nowy");
        ui.button("save", { 84, 8, 80, 24 }, "Zapisz");
        ui.button("off", { 170, 8, 80, 24 }, "Cofnij", false);
        ui.toggleButton("play", { 262, 8, 70, 24 }, "Graj", true);
        ui.toggleButton("grid", { 338, 8, 70, 24 }, "Siatka", false);
        ui.tooltip({ 84, 8, 80, 24 }, "Zapisz scenę (Ctrl+S)");
        ui.label(430, 12, "Waternelo", ui.theme.accent);
        ui.label(520, 12, "projekt: platformówka", ui.theme.textDim);

        ui.panel({ 0, 40, 200, 600 }, "Obiekty");
        const float offset = ui.beginScroll("objects", { 4, 68, 192, 240 }, 14 * 26);
        const char* names[] = { "Kamera", "Tło", "Gracz", "Moneta", "Platforma", "Wróg", "Meta" };
        for (int i = 0; i < 14; i++)
            if (ui.listItem("o" + std::to_string(i), { 6, 68 + float(i) * 26 - offset, 180, 24 }, std::string(names[i % 7]) + (i >= 7 ? " 2" : ""), i == selected))
                selected = i;
        ui.endScroll();

        ui.panel({ 730, 40, 270, 600 }, "Właściwości");
        ui.label(742, 76, "Nazwa", ui.theme.textDim);
        ui.textField("name", { 820, 72, 168, 24 }, name);
        ui.label(742, 108, "Pozycja X", ui.theme.textDim);
        ui.numberField("x", { 820, 104, 168, 24 }, x);
        ui.label(742, 140, "Pozycja Y", ui.theme.textDim);
        ui.numberField("y", { 820, 136, 168, 24 }, y);
        ui.label(742, 172, "Kolor", ui.theme.textDim);
        ui.colorField("color", { 820, 168, 168, 24 }, color);
        ui.label(742, 204, "Obrys", ui.theme.textDim);
        ui.colorField("broken", { 820, 200, 168, 24 }, broken);
        ui.label(742, 236, "Typ", ui.theme.textDim);
        ui.dropdown("type", { 820, 232, 168, 24 }, type, { "prostokąt", "koło", "obrazek", "tekst" });
        ui.checkbox("gravity", { 742, 268, 120, 24 }, "Grawitacja", gravity);
        ui.checkbox("solid", { 870, 268, 110, 24 }, "Stały", solid);
        ui.label(742, 308, "Tytuł", ui.theme.textDim);
        ui.textField("title", { 820, 304, 168, 24 }, title);
        ui.label(742, 348, "Gotowe: scena zapisana.", ui.theme.success);
        ui.label(742, 368, "Błąd w linii 13.", ui.theme.error);

        ui.codeEditor("code", { 206, 46, 518, 588 }, code, 13);
    };

    const char* directory = std::getenv("WN_UI_GALLERY");
    auto save = [&](const std::string& file)
    {
        if (!directory) return;
        CHECK(writeFile(joinPath(directory, file), encodePng(s.image)));
    };
    // 1: zaznaczenie w edytorze i podpowiedź
    s.wait(0.1);
    s.drag(206 + 53 + 6 * 8.4f, 46 + 5 + 8 * 19 + 9, 206 + 53 + 20 * 8.4f, 46 + 5 + 10 * 19 + 9);
    s.move(110, 20);
    s.wait(0.8);
    save("gallery1.png");
    // 2: kursor z dopasowaniem nawiasu, pole w edycji
    s.click(206 + 53 + 16 * 8.4f, 46 + 5 + 7 * 19 + 9);
    s.key(Key::End);
    s.move(500, 600);
    s.frame();
    save("gallery2.png");
    // 3: otwarta lista rozwijana, przycisk pod kursorem
    s.click(900, 244);
    s.move(880, 244 + 24 * 3);
    save("gallery3.png");
    s.key(Key::Escape);
    // 4: paleta i edycja liczby
    s.click(832, 180);
    s.move(832 + 48, 180 + 80);
    save("gallery4.png");
    s.key(Key::Escape);
    s.click(900, 84);
    s.key(Key::End);
    s.shift(Key::Left);
    s.shift(Key::Left);
    save("gallery5.png");
    CHECK(s.ui.wantsKeyboard());
}
