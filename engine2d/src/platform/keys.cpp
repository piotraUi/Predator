#include "wn/platform.h"

namespace wn
{
    namespace
    {
        // Kolejność zgodna z enum Key
        const char* const keyNames[] = {
            "",
            "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
            "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
            "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
            "left", "right", "up", "down",
            "space", "enter", "escape", "tab", "backspace", "delete", "insert",
            "home", "end", "pageup", "pagedown",
            "shift", "ctrl", "alt",
            "-", "=", ",", ".", "/", "\\", ";", "'", "[", "]", "`",
            "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"
        };
        static_assert(sizeof(keyNames) / sizeof(keyNames[0]) == int(Key::Count), "keyNames != Key");
    }

    Key keyFromName(const std::string& name)
    {
        std::string lower = name;
        for (char& c : lower) if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
        for (int i = 1; i < int(Key::Count); i++) if (lower == keyNames[i]) return Key(i);
        return Key::Unknown;
    }

    const char* keyName(Key key)
    {
        const int i = int(key);
        return i > 0 && i < int(Key::Count) ? keyNames[i] : "";
    }
}
