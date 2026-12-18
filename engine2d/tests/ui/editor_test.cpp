#include "wn/test.h"
#include "test_support.h"
#include "../../src/ui/code_doc.h"
#include <chrono>
#include <random>

using namespace wn;
using uitest::Sim;

namespace
{
    // Edytor w prostokącie (0,0,600,400): tekst zaczyna się w x=51, linia n w y=5+18n
    struct Editor
    {
        Sim s;
        std::string text;
        int changes = 0;
        int errorLine = 0;
        explicit Editor(const std::string& initial = "") : text(initial)
        {
            s.widgets = [this] { if (s.ui.codeEditor("code", { 0, 0, 600, 400 }, text, errorLine)) changes++; };
            s.frame();
        }
        // kolumna siatki czcionki o stałej szerokości (3 cyfry numerów linii)
        static float x(int column)
        {
            const float adv = wn::ui::codeAdvance();
            return std::floor(1 + std::ceil(3 * adv) + 20 + 6) + float(column) * adv;
        }
        static float y(int line) { return 5.0f + float(line) * 19 + 9; }
        void click(int line, int column) { s.click(x(column), y(line)); }
        // Kursor na początek dokumentu
        void focus()
        {
            click(0, 0);
            s.ctrl(Key::Home);
        }
        void lines(std::initializer_list<const char*> parts)
        {
            bool first = true;
            for (const char* part : parts)
            {
                if (!first) s.key(Key::Enter);
                first = false;
                s.type(part);
            }
        }
    };
}

WN_TEST(editor_typing_and_polish_letters)
{
    Editor e;
    e.s.type("x");
    CHECK(e.text.empty()); // bez fokusu nie pisze
    e.focus();
    CHECK(e.s.ui.wantsKeyboard());
    e.s.type("var żółw = \"ĄĘ\"");
    CHECK(e.text == "var żółw = \"ĄĘ\"");
    CHECK(e.changes == 1);
    e.s.key(Key::Backspace);
    e.s.key(Key::Backspace);
    CHECK(e.text == "var żółw = \"Ą");
    e.s.key(Key::Left);
    e.s.key(Key::Left);
    e.s.type("ź");
    CHECK(e.text == "var żółw = ź\"Ą");
    e.s.frame();
    CHECK(e.changes == 4);
    e.s.click(700, 500);
    CHECK(!e.s.ui.wantsKeyboard());
}

WN_TEST(editor_auto_indent)
{
    Editor e;
    e.focus();
    e.lines({ "func start() {", "var a = 1", "if a {", "a = 2" });
    CHECK(e.text == "func start() {\n  var a = 1\n  if a {\n    a = 2");
    e.s.key(Key::Enter);
    e.s.type("}");
    e.s.key(Key::Enter);
    e.s.type("}");
    CHECK(e.text == "func start() {\n  var a = 1\n  if a {\n    a = 2\n  }\n}");
}

WN_TEST(editor_enter_between_braces_and_comments)
{
    Editor e("x {}");
    e.focus();
    e.s.key(Key::End);
    e.s.key(Key::Left);
    e.s.key(Key::Enter);
    e.s.type("y");
    CHECK(e.text == "x {\n  y\n}");

    Editor c("a // {");
    c.focus();
    c.s.key(Key::End);
    c.s.key(Key::Enter);
    c.s.type("b");
    CHECK(c.text == "a // {\nb");

    Editor d("  linia");
    d.focus(); // Enter na początku linii zachowuje jej wcięcie
    d.s.key(Key::Enter);
    CHECK(d.text == "\n  linia");
}

WN_TEST(editor_tab_indent_outdent)
{
    Editor e("a\nb\nc");
    e.focus();
    e.s.key(Key::Tab);
    CHECK(e.text == "  a\nb\nc");
    e.s.shift(Key::Tab);
    CHECK(e.text == "a\nb\nc");
    e.s.shift(Key::Down);
    e.s.shift(Key::Down);
    e.s.key(Key::Tab); // zaznaczenie kończy się na początku trzeciej linii
    CHECK(e.text == "  a\n  b\nc");
    e.s.shift(Key::Tab);
    CHECK(e.text == "a\nb\nc");
    e.s.ctrl(Key::A);
    e.s.ctrl(Key::Slash);
    CHECK(e.text == "// a\n// b\n// c");
    e.s.ctrl(Key::Slash);
    CHECK(e.text == "a\nb\nc");

    Editor b("    x");
    b.focus();
    b.s.key(Key::End);
    b.s.key(Key::Left);
    b.s.key(Key::Backspace); // we wcięciu kasuje cały poziom
    CHECK(b.text == "  x");
}

WN_TEST(editor_navigation)
{
    Editor e("  alfa beta\nkrótka\n\n  gamma delta epsilon");
    e.focus();
    e.s.key(Key::End);
    e.s.type("1");
    CHECK(e.text.find("beta1\n") != std::string::npos);
    e.s.key(Key::Home); // najpierw do kodu
    e.s.type("2");
    CHECK(e.text.rfind("  2alfa", 0) == 0);
    e.s.key(Key::Home);
    e.s.key(Key::Home); // potem do kolumny 0
    e.s.type("3");
    CHECK(e.text.rfind("3  2alfa", 0) == 0);
    e.s.ctrl(Key::Right);
    e.s.type("4");
    CHECK(e.text.rfind("3  2alfa4 ", 0) == 0);
    e.s.ctrl(Key::End);
    e.s.ctrl(Key::Left);
    e.s.type("5");
    CHECK(e.text.find("delta 5epsilon") != std::string::npos);
    e.s.ctrl(Key::Backspace);
    CHECK(e.text.find("delta epsilon") != std::string::npos);
    e.s.ctrl(Key::Delete);
    CHECK(e.text.find("delta ") == e.text.size() - 6);

    // kolumna jest pamiętana przy przejściu przez krótsze linie
    Editor v("0123456789\nab\n\n0123456789");
    v.focus();
    v.click(0, 7);
    v.s.key(Key::Down);
    v.s.key(Key::Down);
    v.s.key(Key::Down);
    v.s.type("|");
    CHECK(v.text == "0123456789\nab\n\n0123456|789");
    v.s.key(Key::Up);
    v.s.key(Key::Up);
    v.s.type("^");
    CHECK(v.text == "0123456789\nab^\n\n0123456|789");
}

WN_TEST(editor_page_up_down)
{
    std::string text;
    for (int i = 0; i < 200; i++) text += "l" + std::to_string(i) + "\n";
    Editor e(text);
    e.focus();
    e.s.key(Key::PageDown);
    e.s.key(Key::PageDown);
    e.s.type("#");
    const size_t at = e.text.find('#');
    const int line = int(std::count(e.text.begin(), e.text.begin() + long(at), '\n'));
    CHECK(line >= 36 && line <= 44);
    e.s.key(Key::PageUp);
    e.s.key(Key::PageUp);
    e.s.key(Key::PageUp);
    e.s.type("@");
    CHECK(e.text.find('@') < 5);
}

WN_TEST(editor_clipboard)
{
    Editor e("jeden\ndwa\ntrzy");
    e.focus();
    e.s.shift(Key::End);
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "jeden");
    CHECK(e.changes == 0);
    e.s.ctrl(Key::End);
    e.s.ctrl(Key::V);
    CHECK(e.text == "jeden\ndwa\ntrzyjeden");
    // bez zaznaczenia Ctrl+X wycina całą linię
    e.s.ctrl(Key::Home);
    e.s.ctrl(Key::X);
    CHECK(uitest::clipboard() == "jeden\n");
    CHECK(e.text == "dwa\ntrzyjeden");
    uitest::clipboard() = "a\r\n\tb\r\n";
    e.s.ctrl(Key::V);
    CHECK(e.text == "a\n  b\ndwa\ntrzyjeden");
    e.s.ctrl(Key::A);
    e.s.ctrl(Key::X);
    CHECK(e.text.empty());
}

WN_TEST(editor_undo_redo)
{
    Editor e("start ");
    e.focus();
    e.s.key(Key::End);
    for (const char* ch : { "a", "b", "c", " ", "d", "e" }) e.s.type(ch);
    CHECK(e.text == "start abc de");
    e.s.ctrl(Key::Z); // cofa po słowie
    CHECK(e.text == "start abc ");
    e.s.ctrl(Key::Z);
    CHECK(e.text == "start ");
    e.s.ctrl(Key::Z);
    CHECK(e.text == "start ");
    e.s.ctrl(Key::Y);
    CHECK(e.text == "start abc ");
    e.s.key(Key::Z, { Key::Ctrl, Key::Shift });
    CHECK(e.text == "start abc de");
    e.s.key(Key::Backspace);
    e.s.key(Key::Backspace);
    e.s.key(Key::Backspace);
    e.s.ctrl(Key::Z);
    CHECK(e.text == "start abc de");
    e.s.wait(1.5);
    e.s.type("1");
    e.s.wait(1.5);
    e.s.type("2");
    e.s.ctrl(Key::Z);
    CHECK(e.text == "start abc de1");
    e.s.type("X"); // nowa edycja kasuje ponawianie
    e.s.ctrl(Key::Y);
    CHECK(e.text == "start abc de1X");
    // AltGr+Z to "ż", nie cofnięcie
    e.s.in.down[int(Key::Ctrl)] = e.s.in.down[int(Key::Alt)] = true;
    e.s.in.pressed[int(Key::Z)] = e.s.in.repeated[int(Key::Z)] = true;
    e.s.in.text = "ż";
    e.s.frame();
    e.s.in = InputState();
    CHECK(e.text == "start abc de1Xż");
}

WN_TEST(editor_external_change_resets_history)
{
    Editor e("a");
    e.focus();
    e.s.key(Key::End);
    e.s.type("b");
    e.text = "inny plik";
    e.s.frame();
    e.s.ctrl(Key::Z);
    CHECK(e.text == "inny plik");
    e.text = "";
    e.s.frame();
    e.s.type("ok");
    CHECK(e.text == "ok");
}

WN_TEST(editor_key_repeat)
{
    Editor e("abcdef");
    e.focus();
    e.s.key(Key::End);
    e.s.in.down[int(Key::Backspace)] = e.s.in.pressed[int(Key::Backspace)] = e.s.in.repeated[int(Key::Backspace)] = true;
    e.s.frame();
    e.s.frame(); // trzymany bez autopowtórzenia nic nie robi
    CHECK(e.text == "abcde");
    e.s.in.repeated[int(Key::Backspace)] = true;
    e.s.frame();
    e.s.in.repeated[int(Key::Backspace)] = true;
    e.s.frame();
    CHECK(e.text == "abc");
}

WN_TEST(editor_mouse_selection)
{
    Editor e("var licznik = 10\ndruga linia\ntrzecia");
    e.click(0, 4);
    e.s.type("_");
    CHECK(e.text.rfind("var _licznik", 0) == 0);
    // dwuklik: słowo
    e.click(0, 7);
    e.s.quickClick(Editor::x(7), Editor::y(0));
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "_licznik");
    // trzyklik: linia
    e.click(1, 2);
    e.s.quickClick(Editor::x(2), Editor::y(1));
    e.s.quickClick(Editor::x(2), Editor::y(1));
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "druga linia\n");
    // przeciąganie
    e.s.drag(Editor::x(6), Editor::y(1), Editor::x(3), Editor::y(2));
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "linia\ntrz");
    // Shift+klik rozszerza
    e.click(2, 0);
    e.s.wait(0.5);
    e.s.in.down[int(Key::Shift)] = true;
    e.s.press(Editor::x(7), Editor::y(2));
    e.s.release();
    e.s.in.down[int(Key::Shift)] = false;
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "trzecia");
    // klik w numer linii zaznacza ją
    e.s.click(20, Editor::y(1));
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard() == "druga linia\n");
    // klik za końcem tekstu stawia kursor na końcu ostatniej linii
    e.s.click(500, 300);
    e.s.type("!");
    CHECK(e.text.substr(e.text.size() - 8) == "trzecia!");
}

WN_TEST(editor_scrolling_both_ways)
{
    std::string text = std::string(300, 'a') + "\n";
    for (int i = 0; i < 100; i++) text += "linia " + std::to_string(i) + "\n";
    Editor e(text);
    e.focus();
    // End przewija w poziomie; klik przy lewej krawędzi trafia w dalszą kolumnę
    e.s.key(Key::End);
    e.click(0, 0);
    e.s.type("|");
    CHECK(e.text.find('|') > 200);
    e.s.ctrl(Key::Z);
    e.s.ctrl(Key::Home);
    // kółko przewija w pionie (3 linie na ząbek)
    e.s.wheel(300, 200, -5);
    e.click(1, 0);
    e.s.type("|");
    CHECK(e.text.find("|linia 15\n") != std::string::npos);
    e.s.ctrl(Key::Z);
    // Shift+kółko przewija w poziomie
    e.s.wheel(300, 200, 100);
    e.s.in.down[int(Key::Shift)] = true;
    e.s.wheel(300, 200, -2);
    e.s.in.down[int(Key::Shift)] = false;
    e.click(0, 0);
    e.s.type("|");
    CHECK(e.text.find('|') >= 10 && e.text.find('|') <= 14);
    e.s.ctrl(Key::Z);
    // pionowy pasek przewijania
    e.s.drag(595, 10, 595, 395);
    e.click(0, 0);
    e.s.type("|");
    CHECK(e.text.find('|') > e.text.find("linia 70"));
    e.s.ctrl(Key::Z);
    // przeciąganie zaznaczenia poniżej widoku przewija
    e.s.ctrl(Key::Home);
    e.s.wait(0.5);
    e.s.press(Editor::x(0), Editor::y(1));
    e.s.move(100, 480);
    e.s.wait(1.0);
    e.s.release();
    e.s.ctrl(Key::C);
    CHECK(uitest::clipboard().find("linia 40") != std::string::npos);
}

WN_TEST(editor_error_line_scrolls_into_view)
{
    std::string text;
    for (int i = 0; i < 300; i++) text += "x\n";
    Editor e(text);
    e.errorLine = 200;
    e.s.frame();
    e.click(7, 0);
    e.s.type("|");
    const size_t at = e.text.find('|');
    const int line = int(std::count(e.text.begin(), e.text.begin() + long(at), '\n')) + 1;
    CHECK(line > 180 && line <= 200);
    e.errorLine = 100000; // poza zakresem nie może zaszkodzić
    e.s.frame();
}

WN_TEST(editor_popup_blocks_editor)
{
    Sim s;
    std::string text = "abc";
    int index = 0;
    s.widgets = [&]
    {
        s.ui.codeEditor("code", { 0, 40, 600, 300 }, text);
        s.ui.dropdown("d", { 0, 0, 200, 24 }, index, { "a", "b", "c" });
    };
    s.click(20, 10);
    s.click(100, 27 + 4 + 24 + 12);
    CHECK(index == 1);
    CHECK(!s.ui.wantsKeyboard());
}

WN_TEST(editor_crlf_and_app_shortcuts)
{
    Editor e("ab\r\ncd");
    e.focus();
    e.s.key(Key::End);
    e.s.key(Key::Right);
    e.s.type("1");
    CHECK(e.text == "ab\r\n1cd");
    e.s.key(Key::Left);
    e.s.key(Key::Left);
    e.s.type("2");
    CHECK(e.text == "ab2\r\n1cd");
    e.s.ctrl(Key::Enter); // skrót aplikacji, nie nowa linia
    CHECK(e.text == "ab2\r\n1cd");
}

WN_TEST(editor_document_incremental_matches_full_rebuild)
{
    std::mt19937 rng(1234);
    const char* pieces[] = { "a", " ", "\n", "/*", "*/", "//", "\"", "ż", "{\n}", "\n\n\n", "xyz\n/* q" };
    ui::detail::CodeDoc doc;
    std::string reference = "var a = 1\n/* b\n c */\nd\n";
    doc.sync(reference);
    int mismatches = 0;
    auto compare = [&]
    {
        ui::detail::CodeDoc fresh;
        fresh.sync(doc.text());
        if (fresh.lineCount() != doc.lineCount() || fresh.maxColumns() != doc.maxColumns()) { mismatches++; return; }
        for (size_t i = 0; i < fresh.lineCount(); i++)
            if (fresh.lineStart(i) != doc.lineStart(i) || fresh.startsInComment(i) != doc.startsInComment(i)) { mismatches++; return; }
    };
    for (int step = 0; step < 3000; step++)
    {
        const std::string& t = doc.text();
        auto snap = [&](size_t p) { while (p > 0 && p < t.size() && (static_cast<unsigned char>(t[p]) & 0xC0) == 0x80) p--; return p; };
        size_t a = snap(t.empty() ? 0 : rng() % (t.size() + 1));
        size_t b = snap(std::min(t.size(), a + (rng() % 3 == 0 ? rng() % 12 : 0)));
        std::string expected = t;
        const std::string insert = rng() % 4 == 0 ? "" : pieces[rng() % (sizeof pieces / sizeof *pieces)];
        expected.replace(a, b - a, insert);
        doc.replace(a, b, insert, ui::detail::EditKind::Other, 0);
        if (doc.text() != expected) mismatches++;
        compare();
        if (step % 17 == 0) { doc.undo(); compare(); }
        if (step % 51 == 0) { doc.redo(); compare(); }
    }
    while (doc.undo()) {}
    compare();
    CHECK(mismatches == 0);
}

WN_TEST(editor_large_file_is_fast)
{
    std::string text;
    for (int i = 0; i < 50000; i++) text += "  var wartość_" + std::to_string(i) + " = " + std::to_string(i) + " // komentarz\n";
    Editor e(text);
    e.focus();
    using clock = std::chrono::steady_clock;
    auto start = clock::now();
    for (int i = 0; i < 100; i++) e.s.frame();
    const double idle = std::chrono::duration<double, std::milli>(clock::now() - start).count() / 100;
    start = clock::now();
    for (int i = 0; i < 100; i++) e.s.type("a");
    const double typing = std::chrono::duration<double, std::milli>(clock::now() - start).count() / 100;
    std::printf("  50k linii (%zu KB): klatka %.2f ms, pisanie %.2f ms\n", e.text.size() / 1024, idle, typing);
    CHECK(idle < 16);
    CHECK(typing < 25);
    CHECK(e.text.size() == text.size() + 100);
}
