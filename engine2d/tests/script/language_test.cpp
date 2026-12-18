#define WN_TEST_MAIN
#include "script_helpers.h"

WN_TEST(literals_and_printing)
{
    OUT("print(1, 2.5, -3, 1e3, .5, 0.1+0.2)", "1 2.5 -3 1000 0.5 0.30000000000000004");
    OUT("print(true, false, nil)", "true false nil");
    OUT(R"(print("a\tb\n\\\"\'", 'x"y'))", "a\tb\n\\\"' x\"y");
    OUT("print('zażółć gęślą jaźń')", "zażółć gęślą jaźń");
    OUT(R"(print([1, "a", [true, nil]], {b: 2, a: "x", "max hp": 5}, [], {}))",
        R"([1, "a", [true, nil]] {a: "x", b: 2, "max hp": 5} [] {})");
    OUT("print()", "");
    OUT("func f() {}\nprint(f, func(){}, print)", "<funkcja f> <funkcja> <funkcja print>");
    OUT("var l = [1]\npush(l, l)\nprint(l)", "[1, [...]]");
    OUT("var m = {}\nm.me = m\nprint(m)", "{me: {...}}");
    OUT("\xEF\xBB\xBFprint(1)\r\nprint(2)\r", "1\n2");
    OUT("var życie = 3\nprint(życie)", "3");
}

WN_TEST(operators_and_precedence)
{
    OUT("print(1 + 2 * 3 - 4 / 2, (1 + 2) * 3, 7 % 3, -7 % 3, 2 - 3 - 4)", "5 9 1 -1 -5");
    OUT("print(- - 2, -(1+1), not true, not nil, not 0)", "2 -2 false true false");
    OUT("print(1 < 2, 2 <= 2, 3 > 4, 4 >= 5, 'a' < 'b', 'b' <= 'a')", "true true false false true false");
    OUT("print(1 == 1, 1 != 1, 'a' == 'a', 1 == '1', nil == false, nil == nil)", "true false true false false true");
    OUT("var a = [1]\nprint(a == a, a == [1], {} == {}, print == print)", "true false false true");
    OUT("print(1 + 1 == 2 and 2 < 3 or false)", "true");
    OUT("print('a' + 1, 1 + 'a', 'x' + nil, 'l=' + [1, 'a'], '' + 1.5, 'b' + true)", "a1 1a xnil l=[1, \"a\"] 1.5 btrue");
    OUT("print(nil or 'd', false or nil, 0 and 'z', nil and 1, 1 or 2)", "d nil z nil 1");
}

WN_TEST(short_circuit)
{
    OUT("var n = 0\nfunc hit() { n += 1\n return true }\nfunc go() {\n var a = false and hit()\n var b = true or hit()\n var c = true and hit()\n print(n) }\ngo()", "1");
}

WN_TEST(variables_and_scopes)
{
    OUT("var x = 1\nif true { var x = 2\n print(x) }\nprint(x)", "2\n1");
    OUT("var x = 1\n{ var x = x + 1\n print(x) }\nprint(x)", "2\n1");
    OUT("var x\nprint(x)", "nil");
    OUT("var x = 1\nfunc f() { x = 5 }\nf()\nprint(x)", "5");
    OUT("var x = 1\nvar x = 2\nprint(x)", "2");
    OUT("var x = 1\nx += 4\nx -= 1\nx *= 3\nx /= 2\nprint(x)", "6");
    OUT("var s = 'a'\ns += 'b'\ns += 1\nprint(s)", "ab1");
    OUT("func f() { var x = 10\n x += 5\n x *= 2\n return x }\nprint(f())", "30");
    OUT("func f(a) { a += 1\n return a }\nprint(f(1))", "2");
    RERR("func f() { var y = 1 }\nf()\nprint(y)", 3, "nieznana nazwa 'y'");
    RERR("x = 1", 1, "niezadeklarowanej zmiennej 'x'");
    RERR("print = 1", 1, "wbudowanej nazwy 'print'");
    RERR("PI += 1", 1, "wbudowanej nazwy 'PI'");
    RERR("var a = 1\nfunc f() {\n b = a }\nf()", 3, "'b'");
    OUT("var len = 5\nprint(len)", "5");
}

WN_TEST(control_flow)
{
    OUT("func f(n) { if n < 0 { return 'neg' } else if n == 0 { return 'zero' } else if n < 10 { return 'small' } else { return 'big' } }\nprint(f(-1), f(0), f(5), f(50))",
        "neg zero small big");
    OUT("if (1 > 0) { print('a') }\nelse { print('b') }", "a");
    OUT("if false {}\n\nelse\n{ print('c') }", "c");
    OUT("var i = 0\nvar s = 0\nwhile i < 10 { i += 1\n if i % 2 == 0 { continue }\n if i > 7 { break }\n s += i }\nprint(s, i)", "16 9");
    OUT("var s = ''\nfor i in range(3) { for j in range(3) { if j == 1 { continue }\n if i == 2 { break }\n s += str(i) + str(j) + ' ' } }\nprint(s)", "00 02 10 12 ");
    OUT("for c in 'zaż' { print(c) }", "z\na\nż");
    OUT("for k in {b: 1, a: 2} { print(k) }", "a\nb");
    OUT("for x in [] { print(x) }\nprint('ok')", "ok");
    OUT("var l = [1, 2, 3]\nfor x in l { push(l, x) }\nprint(len(l))", "6");
    OUT("var l = [1, 2, 3, 4]\nfor x in l { remove(l, 0) }\nprint(len(l))", "0");
    OUT("func f() { for i in range(10) { for j in range(10) { if i * j > 6 { return [i, j] } } } }\nprint(f())", "[1, 7]");
    OUT("var n = 0\nwhile true { n += 1\n if n == 3 { break } }\nprint(n)", "3");
    RERR("for x in 5 {}", 1, "pętla 'for'");
}

WN_TEST(functions)
{
    OUT("func fact(n) { if n <= 1 { return 1 }\n return n * fact(n - 1) }\nprint(fact(10))", "3628800");
    OUT("print(f())\nfunc f() { return 7 }", "7");
    OUT("func even(n) { if n == 0 { return true }\n return odd(n - 1) }\nfunc odd(n) { if n == 0 { return false }\n return even(n - 1) }\nprint(even(10), odd(7))", "true true");
    OUT("func f(a, b) { return [a, b] }\nprint(f(), f(1), f(1, 2))", "[nil, nil] [1, nil] [1, 2]");
    OUT("func f() { return }\nfunc g() {}\nprint(f(), g())", "nil nil");
    OUT("var twice = func(v) { return v * 2 }\nprint(twice(21), func(a) { return a }(3))", "42 3");
    OUT("func outer() { func inner(n) { if n == 0 { return 0 }\n return n + inner(n - 1) }\n return inner(4) }\nprint(outer())", "10");
    OUT("func outer() { var f = func(n) { if n == 0 { return 'k' }\n return f(n - 1) }\n return f(3) }\nprint(outer())", "k");
    OUT("var ops = {add: func(a, b) { return a + b }}\nprint(ops.add(1, 2), ops['add'](3, 4))", "3 7");
    OUT("func f() { return func() { return func() { return 5 } } }\nprint(f()()())", "5");
    RERR("func f(a) {}\n\nf(1, 2)", 3, "za dużo argumentów");
    RERR("var x = 1\nx()", 2, "nie można wywołać wartości typu: liczba ('x')");
    RERR("var m = {}\nm.go()", 2, "('go')");
    RERR("nothing()", 1, "nieznana nazwa 'nothing'");
}

WN_TEST(closures_by_reference)
{
    OUT("func counter() { var n = 0\n return func() { n += 1\n return n } }\nvar a = counter()\nvar b = counter()\nprint(a(), a(), a(), b())", "1 2 3 1");
    OUT("func f() { var x = 1\n var get = func() { return x }\n x = 2\n var r = get()\n x += 10\n return [r, get(), x] }\nprint(f())", "[2, 12, 12]");
    OUT("func f() { var x = 1\n var set = func(v) { x = v }\n set(9)\n return x }\nprint(f())", "9");
    // parametr przechwycony
    OUT("func mk(a, b) { var g = func() { a += 1\n return a + b }\n g()\n return [a, g()] }\nprint(mk(1, 10))", "[2, 13]");
    // zmienna przechwycona przez dwa poziomy
    OUT("func f() { var x = 0\n var g = func() { return func() { x += 1\n return x } }\n g()()\n g()()\n return x }\nprint(f())", "2");
    // nowa zmienna w każdym obiegu pętli
    OUT("var fs = []\nfor i in range(3) { push(fs, func() { return i }) }\nfor f in fs { print(f()) }", "0\n1\n2");
    OUT("var fs = []\nvar i = 0\nwhile i < 3 { var j = i * 10\n push(fs, func() { j += 1\n return j })\n i += 1 }\nprint(fs[0](), fs[1](), fs[2](), fs[0]())", "1 11 21 2");
    // przechwycenie po wcześniejszym użyciu w pętli
    OUT("func f() { var s = 0\n var g\n for i in range(4) { s += i\n g = func() { return s } }\n s += 100\n return g() }\nprint(f())", "106");
    OUT("var g\n{ var hidden = 'h'\n g = func() { return hidden } }\n{ var other = 'o'\n print(other, g()) }", "o h");
    // przypisanie złożone na zmiennej przechwyconej, prawa strona tworzy domknięcie
    OUT("func f() { var x = 1\n x += func() { return x + 1 }()\n return x }\nprint(f())", "3");
}

WN_TEST(lists_and_maps)
{
    OUT("var a = [1, 2, 3]\nprint(a[0], a[2], a[-1], a[-3])", "1 3 3 1");
    OUT("var a = [1, [2, 3]]\na[0] = 9\na[1][-1] += 10\na[-1][0] = 'x'\nprint(a)", "[9, [\"x\", 13]]");
    OUT("var m = {a: 1, 'b c': 2}\nm.d = 3\nm['e'] = 4\nm.a += 10\nm['b c'] *= 5\nprint(m.a, m['b c'], m.d, m.e, m.none, m['none'])", "11 10 3 4 nil nil");
    OUT("var m = {in: 1, if: 2}\nprint(m.in + m.if)", "3");
    OUT("var s = {pos: {x: 1}}\ns.pos.x -= 5\nprint(s.pos.x)", "-4");
    OUT("print([1, 2, 3,], {a: 1,}, max(1, 2,))", "[1, 2, 3] {a: 1} 2");
    OUT("print('zażółć'[2], 'abc'[-1], [[1, 2]][0][1])", "ż c 2");
    RERR("var a = [1, 2]\nprint(a[2])", 2, "indeks 2 poza zakresem");
    RERR("var a = [1, 2]\na[-3] = 1", 2, "poza zakresem");
    RERR("var a = []\nvar b = a[0]", 2, "poza zakresem");
    RERR("var a = [1]\na[0.5] = 1", 2, "całkowitą");
    RERR("var a = [1]\nprint(a['0'])", 2, "indeks musi być liczbą");
    RERR("var m = {}\nm[1] = 2", 2, "klucz mapy musi być napisem");
    RERR("var s = 'ab'\ns[0] = 'c'", 2, "napisów nie można");
    RERR("var m = {}\n\nprint(m.a.b)", 3, "pola 'b'");
    RERR("var n\nn.x = 1", 2, "zapisu pola 'x'");
    RERR("var n = 5\nprint(n[0])", 2, "indeksować");
    RERR("var m = {}\nm.hp += 1", 2, "nie można dodać");
}

WN_TEST(compound_assignment_single_evaluation)
{
    OUT("var n = 0\nvar a = [10, 20]\nfunc list() { n += 1\n return a }\nfunc idx() { n += 100\n return 1 }\nlist()[idx()] += 5\nprint(a, n)", "[10, 25] 101");
    OUT("var n = 0\nvar m = {v: 1}\nfunc obj() { n += 1\n return m }\nobj().v += 5\nobj().v *= 2\nprint(m.v, n)", "12 2");
    OUT("func f() { var a = [[1]]\n var i = 0\n a[i][i] += 1\n return a }\nprint(f())", "[[2]]");
}

WN_TEST(newline_rules)
{
    // nawias w nowej linii to nowa instrukcja
    OUT("var x = 1\nvar f = func() { return 2 }\nvar y = f\n(func() { print('osobno') })()\nprint(type(y))", "osobno\nfunction");
    OUT("var a = [1, 2]\nvar b = a\n(a)[0] = 9\nprint(b)", "[9, 2]");
    CERR("var a = 1\nvar b = a\n[0]", 3, "nic nie robi");
    CERR("var f = print\nf\n(1)", 2, "nic nie robi");
    // po operatorze i wewnątrz nawiasów można łamać
    OUT("var x = 1 +\n 2 *\n 3\nprint(x)", "7");
    OUT("var x = 1\n + 2\nprint(x)", "3");
    OUT("var a = [\n 1,\n 2\n]\nvar m = {\n k: 'v',\n}\nprint(\n a,\n m\n)", "[1, 2] {k: \"v\"}");
    OUT("var a = [[5]]\nprint((a\n[0]\n[0]))", "5");
    OUT("print([print\n('w')])", "w\n[nil]");
    OUT("var m = {f: func() { return {g: func() { return 3 }} }}\nprint(m\n.f()\n.g())", "3");
    // wewnątrz bloku funkcji w nawiasach nowa linia znów kończy instrukcję
    OUT("func call(f) { f() }\ncall(func() {\n var p = print\n var q = p\n (q)('ok')\n})", "ok");
    CERR("print(func() {\n var a = print\n a\n (1)\n})", 3, "nic nie robi");
    // średniki i wiele instrukcji w linii
    OUT("var a = 1; var b = 2;; print(a + b);", "3");
    OUT("var a = 1 var b = 2 print(a, b)", "1 2");
    // return bez wartości przed nową linią
    OUT("func f() {\n return\n print('nie') }\nprint(f())", "nil");
    OUT("func f() { return; }\nfunc g() { return }\nprint(f(), g())", "nil nil");
    OUT("var i = 0\nif i == 0\n{\n print('x')\n}", "x");
    OUT("/* a\n b */ print(1) // koniec\n// tylko komentarz\n/**/", "1");
}

WN_TEST(compile_errors)
{
    CERR("var", 1, "nazwy zmiennej");
    CERR("var 1 = 2", 1, "nazwy zmiennej");
    CERR("var x = ", 1, "oczekiwano wyrażenia, a jest koniec pliku");
    CERR("\n\nprint(1", 3, "')' lub ','");
    CERR("var a = [1, 2\nvar b = 1", 2, "']' lub ','");
    CERR("var m = {a 1}", 1, "':'");
    CERR("var m = {1: 2}", 1, "klucza mapy");
    CERR("if true {\n print(1)\n", 3, "brak '}'");
    CERR("if true print(1)", 1, "'{'");
    CERR("}", 1, "nadmiarowy");
    CERR("else {}", 1, "bez pasującego");
    CERR("if 1 {} else print(1)", 1, "po 'else'");
    CERR("var s = 'abc\nvar t = 1", 1, "niezamknięty napis");
    CERR("var s = \"\\q\"", 1, "nieznana sekwencja");
    CERR("\n/* abc", 2, "niezamknięty komentarz");
    CERR("var x = 12abc", 1, "błędna liczba");
    CERR("var x = 1e999", 1, "zbyt duża");
    CERR("var x = 1 ! 2", 1, "użyj 'not'");
    CERR("var x = 1 && 2", 1, "użyj 'and'");
    CERR("var x = 1 || 2", 1, "użyj 'or'");
    CERR("var x = @", 1, "nieoczekiwany znak '@'");
    CERR("var i = 0\ni++", 2, "+= 1");
    CERR("break", 1, "poza pętlą");
    CERR("while true { var f = func() { continue } }", 1, "poza pętlą");
    CERR("return 1", 1, "poza funkcją");
    CERR("var a = 1\na + 1", 2, "nic nie robi");
    CERR("1 + 1", 1, "nic nie robi");
    CERR("var a\n'x'", 2, "nic nie robi");
    CERR("var a = 1\n(a) = 2", 2, "nie można przypisać");
    CERR("print() = 2", 1, "nie można przypisać");
    CERR("5 = 2", 1, "nie można przypisać");
    CERR("var a\nvar b\na = b = 1", 3, "przypisanie nie jest wyrażeniem");
    CERR("var a\nif a = 1 {}", 2, "'{'");
    CERR("var a\nprint(a = 1)", 2, "')'");
    CERR("func f() {}\nfunc f() {}", 2, "już zdefiniowana");
    CERR("func f(a, a) {}", 1, "już zadeklarowana");
    CERR("func f() {\n var x\n var x }", 3, "już zadeklarowana");
    CERR("func f(1) {}", 1, "nazwy parametru");
    CERR("var f = func g() {}", 1, "nie może mieć nazwy");
    CERR("for 1 in x {}", 1, "nazwy zmiennej po 'for'");
    CERR("for i x {}", 1, "'in'");
    CERR("var a\na.1 = 2", 2, "nic nie robi");
    CERR("var a\nvar b = a.+", 2, "nazwy pola");
    CERR("var if = 1", 1, "nazwy zmiennej");
}

WN_TEST(runtime_errors_and_lines)
{
    RERR("var a = 1\nvar b = 0\nprint(a / b)", 3, "dzielenie przez zero");
    RERR("print(1 % 0)", 1, "modulo przez zero");
    RERR("var a = 1\na /= 0", 2, "dzielenie przez zero");
    RERR("print(1 - 'a')", 1, "wymaga liczb");
    RERR("print(nil * 2)", 1, "wymaga liczb");
    RERR("print([1] + [2])", 1, "nie można dodać: lista + lista");
    RERR("print(-'a')", 1, "minus wymaga liczby");
    RERR("print(1 < 'a')", 1, "nie można porównać");
    RERR("var x = 1 +\n nil", 1, "nie można dodać");
    RERR("func a() {\n b() }\nfunc b() {\n var l = []\n l[0] = 1 }\na()", 5, "poza zakresem");
    RERR("func a(x) { return x.y }\n\na(nil)", 1, "pola 'y'");
    RERR("\n\nsqrt('a')", 3, "funkcja 'sqrt': argument 1 musi być liczbą, a jest: napis");
    OUT("print(0.0 == -0.0, 1e308 * 10, -1e308 * 10)", "true inf -inf");
}

WN_TEST(limits)
{
    RERR("while true {}", 1, "limit instrukcji");
    RERR("var i = 0\nwhile true {\n i += 1 }", 2, "limit instrukcji");
    RERR("func f() { f() }\nf()", 1, "zbyt głęboka rekurencja");
    RERR("func f(n) { return 1 + f(n + 1) }\nf(0)", 1, "zbyt głęboka rekurencja");
    OUT("func f(n) { if n == 0 { return 0 }\n return f(n - 1) }\nprint(f(900))", "0");
    RERR("var s = 'x'\nwhile true { s += s }", 2, "zbyt długi");
    RERR("var l = []\nwhile true { push(l, 1) }", 2, "");
    RERR("var r = range(100000000)", 1, "zakres jest zbyt duży");
    RERR("var l = range(1000000)\npush(l, 1)", 2, "zbyt duża");
    RERR("var l = range(1000000)\nwhile true { for x in l { break } }", 2, "limit instrukcji");
    RERR("var l = range(1000000)\nwhile true { sort(l) }", 2, "limit instrukcji");
    RERR("var l = range(1000000)\nwhile true { contains(l, -1) }", 2, "limit instrukcji");
    RERR("var s = 'x'\nfor i in range(22) { s += s }\nwhile true { var u = upper(s) }", 3, "limit instrukcji");
    RERR("var s = 'x'\nfor i in range(22) { s += s }\nvar l = []\nwhile true { push(l, s + 'y') }", 4, "limit instrukcji");
    RERR("var a = [1]\nfor i in range(40) { a = [a, a] }\nwhile true { var s = str(a) }", 3, "limit instrukcji");
    RERR("var s = 'x'\nfor i in range(20) { s += s }\nvar l = []\nfor i in range(100) { push(l, s) }\njoin(l)", 5, "zbyt długi");
}

WN_TEST(deep_nesting_in_parser)
{
    const std::string deep(5000, '(');
    CERR("var x = " + deep + "1", 1, "zbyt głębokie zagnieżdżenie");
    CERR("var x = " + std::string(5000, '[') + "1", 1, "zbyt głębokie");
    std::string text = "var x = ";
    for (int i = 0; i < 5000; ++i) text += "- ";
    CERR(text + "1", 1, "zbyt głębokie");
    text = "var x = ";
    for (int i = 0; i < 5000; ++i) text += "not ";
    CERR(text + "1", 1, "zbyt głębokie");
    CERR(std::string(5000, '{'), 1, "zbyt głębokie");
    text.clear();
    for (int i = 0; i < 5000; ++i) text += "if 1 { ";
    CERR(text, 1, "zbyt głębokie");
    text.clear();
    for (int i = 0; i < 5000; ++i) text += "func f() { ";
    CERR(text, 1, "zbyt głębokie");
    text = "var x = ";
    for (int i = 0; i < 5000; ++i) text += "{a: func() { return ";
    CERR(text, 1, "zbyt głębokie");
    // umiarkowane zagnieżdżenie działa
    OUT("print(" + std::string(100, '(') + "1" + std::string(100, ')') + ")", "1");
}

WN_TEST(long_chains_do_not_recurse)
{
    std::string sum = "var x = 0";
    for (int i = 0; i < 50000; ++i) sum += "+1";
    OUT(sum + "\nprint(x)", "50000");
    std::string chain = "var m = {}\nm.m = m\nprint(type(m";
    for (int i = 0; i < 50000; ++i) chain += ".m";
    OUT(chain + "))", "map");
    std::string elses = "var v = 20000\nif v == 0 {}";
    for (int i = 1; i <= 20000; ++i) elses += " else if v == " + std::to_string(i) + " { print(v) }";
    OUT(elses, "20000");
    std::string logic = "print(false";
    for (int i = 0; i < 20000; ++i) logic += " or false";
    OUT(logic + " or 'end')", "end");
}

WN_TEST(deep_data_does_not_crash)
{
    OUT("var a = []\nfor i in range(200000) { a = [a] }\nprint(len(a))\na = nil\nfor i in range(100000) { var t = [i] }\nprint('ok')", "1\nok");
    OUT("var a = {}\nfor i in range(200000) { a = {n: a} }\nprint(len(str(a)) > 0, a == a)", "true true");
    OUT("var f = func() { return 0 }\nfunc wrap(g) { return func() { return g } }\nfor i in range(200000) { f = wrap(f) }\nprint(type(f))\nf = nil", "function");
    OUT("func go() { var a = []\n for i in range(200000) { a = [a] } }\ngo()\ngo()\nprint('ok')", "ok");
    OUT("var a = []\nfor i in range(100000) { var b = range(1)\n b[0] = a\n a = b }\nprint('ok')", "ok");
}

WN_TEST(builtins_basic)
{
    OUT("print(len('zażółć'), len([1, 2]), len({a: 1}), len(''))", "6 2 1 0");
    OUT("print(type(nil), type(true), type(1), type(''), type([]), type({}), type(print), type(func(){}))",
        "nil bool number string list map function function");
    OUT("print(str(12) + str([1]), str('a'))", "12[1] a");
    OUT("print(num('12.5'), num(' -3 '), num('1e2'), num('abc'), num(''), num('1x'), num('inf'), num(7), num(nil))",
        "12.5 -3 100 nil nil nil nil 7 nil");
    OUT("print(int(3.9), int(-3.9), int('4.5'), int('x'), int(nil))", "3 -3 4 nil nil");
    OUT("print(abs(-2), floor(2.7), floor(-2.5), ceil(2.1), round(2.5), round(-2.5), sqrt(16))", "2 2 -3 3 3 -3 4");
    OUT("print(sin(0), cos(0), round(sin(PI / 2)), pow(2, 10), atan2(0, 1), round(atan2(1, 0) * 1000))", "0 1 1 1024 0 1571");
    OUT("print(min(3, 1, 2), max(3, 1, 2), min(5), clamp(5, 0, 3), clamp(-1, 0, 3), clamp(2, 0, 3))", "1 3 5 3 0 2");
    OUT("print(lerp(0, 10, 0.5), sign(-4), sign(0), sign(0.1))", "5 -1 0 1");
    OUT("print(range(4), range(2, 5), range(0, 10, 3), range(5, 0, -2), range(5, 2), range(0), range(0, 1, 0.25))",
        "[0, 1, 2, 3] [2, 3, 4] [0, 3, 6, 9] [5, 3, 1] [] [] [0, 0.25, 0.5, 0.75]");
}

WN_TEST(builtins_collections)
{
    OUT("var l = [1]\npush(l, 2)\nprint(pop(l), l)\ninsert(l, 0, 'a')\ninsert(l, 2, 'z')\ninsert(l, -1, 'm')\nprint(l)",
        "2 [1]\n[\"a\", 1, \"m\", \"z\"]");
    OUT("var l = [1, 2, 3]\nprint(remove(l, 1), remove(l, -1), l)", "2 3 [1]");
    OUT("var m = {a: 1, b: 2}\nprint(remove(m, 'a'), remove(m, 'zz'), m)", "1 nil {b: 2}");
    OUT("print(contains([1, 'a'], 'a'), contains([1], 2), contains({k: 1}, 'k'), contains({}, 'k'), contains('abc', 'bc'), contains('abc', 'x'))",
        "true false true false true false");
    OUT("print(index_of([5, 6, 7], 7), index_of([5], 9))", "2 -1");
    OUT("var l = [3, 1, 2]\nsort(l)\nprint(l, sort(['b', 'a', 'c']), sort([]))", "[1, 2, 3] [\"a\", \"b\", \"c\"] []");
    OUT("print(keys({z: 1, a: 2}))", "[\"a\", \"z\"]");
    OUT("print(join([1, 'a', true], ', '), join(['x', 'y'], ''), join([], ','), join(['a', 'b']))", "1, a, true xy  ab");
    OUT("print(split('a,b,,c', ','), split('abc', ''), split('', ','), split('a--b', '--'), split('żó', ''))",
        "[\"a\", \"b\", \"\", \"c\"] [\"a\", \"b\", \"c\"] [\"\"] [\"a\", \"b\"] [\"ż\", \"ó\"]");
    OUT("print(upper('abc żółć é'), lower('ABC ŻÓŁĆ ĄĘŃŚŹ É'))", "ABC ŻÓŁĆ É abc żółć ąęńśź é");
    OUT("print(substr('zażółć', 2, 3), substr('abc', 1), substr('abc', -2, 1), substr('abc', 10, 2), substr('abc', 0, 99), substr('abc', 1, -1))",
        "żół bc b  abc ");
}

WN_TEST(builtins_errors)
{
    RERR("len(1)", 1, "funkcja 'len'");
    RERR("len()", 1, "zła liczba argumentów");
    RERR("abs(1, 2)", 1, "zła liczba argumentów");
    RERR("min()", 1, "co najmniej 1");
    RERR("push(1, 2)", 1, "musi być listą");
    RERR("pop([])", 1, "lista jest pusta");
    RERR("insert([], 1, 0)", 1, "poza zakresem");
    RERR("remove([1], 1)", 1, "poza zakresem");
    RERR("remove('a', 0)", 1, "listą lub mapą");
    RERR("sort([1, 'a'])", 1, "sortować");
    RERR("sort([[1]])", 1, "sortować");
    RERR("range(0, 1, 0)", 1, "krok");
    RERR("range(1 / 1e-320 * 10)", 1, "skończone");
    RERR("sqrt(-1)", 1, "ujemnej");
    RERR("clamp(1, 3, 2)", 1, "granica");
    RERR("keys([])", 1, "mapą");
    RERR("split('a', 1)", 1, "napisem");
    RERR("substr('a', 0.5)", 1, "całkowitą");
    RERR("join('a', ',')", 1, "listą");
}

WN_TEST(spec_example)
{
    OUT(R"(
// komentarz liniowy      /* komentarz blokowy */
var speed = 120
var names = ["a", "b"]
var stats = { hp: 3, "max hp": 5 }
var self = { x: 0 }
func key(k) { return k == "left" }

func start() {
  self.x = 100
}

func update(dt) {
  if key("right") { self.x += speed * dt }
  else if key("left") { self.x -= speed * dt }
  else { }
  for i in range(3) { print(i) }
  while stats.hp > 3 { stats.hp -= 1 }
  var twice = func(v) { return v * 2 }
}
start()
update(0.5)
print(self.x)
)",
        "0\n1\n2\n40");
}

WN_TEST(hints_for_foreign_syntax)
{
    CERR("function f() { }", 1, "słowem 'func'");
    CERR("let a = 1", 1, "słowem 'var'");
    CERR("if true { }\nelseif false { }", 2, "else if");
    CERR("if true then print(1)", 1, "po warunku");
    CERR("var a\nif a = 1 { }", 2, "'=='");
    CERR("-- komentarz", 1, "'//'");
    CERR("# komentarz", 1, "'//'");
    CERR("for (i = 0) { }", 1, "range(10)");
    CERR("var a = \"x\" .. \"y\"", 1, "'+'");
    RERR("var a = null", 1, "'nil'");
}
