#pragma once
// Minimalny szkielet testów. W jednym pliku .cpp każdego testu: #define WN_TEST_MAIN przed include.
#include <cstdio>
#include <exception>
#include <vector>

namespace wn::test
{
    struct Case { const char* name; void (*fn)(); };
    inline std::vector<Case>& cases() { static std::vector<Case> c; return c; }
    inline int& failures() { static int f = 0; return f; }
    struct Register { Register(const char* n, void (*f)()) { cases().push_back({ n, f }); } };
}

#define WN_TEST(name) \
    static void name(); \
    static wn::test::Register name##_reg(#name, name); \
    static void name()

#define CHECK(cond) \
    do { if (!(cond)) { std::printf("  FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); wn::test::failures()++; } } while (0)

#ifdef WN_TEST_MAIN
int main()
{
    std::setvbuf(stdout, nullptr, _IONBF, 0); // wynik widać także, gdy test się wysypie
    for (auto& c : wn::test::cases())
    {
        const int before = wn::test::failures();
        try { c.fn(); }
        catch (const std::exception& e) { std::printf("  EXCEPTION: %s\n", e.what()); wn::test::failures()++; }
        std::printf("%s %s\n", wn::test::failures() == before ? "ok  " : "FAIL", c.name);
    }
    std::printf("%zu tests, %d failures\n", wn::test::cases().size(), wn::test::failures());
    return wn::test::failures() ? 1 : 0;
}
#endif
