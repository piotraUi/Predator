// Podmienia schowek z wn_platform na zmienną w pamięci.
#include "test_support.h"

namespace uitest
{
    std::string& clipboard()
    {
        static std::string value;
        return value;
    }
}

namespace wn
{
    std::string clipboardGet() { return uitest::clipboard(); }
    void clipboardSet(const std::string& text) { uitest::clipboard() = text; }
}
