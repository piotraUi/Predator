#include "syntax.h"
#include "text_util.h"
#include <string_view>

namespace wn::ui::detail
{
    namespace
    {
        template <size_t N>
        bool oneOf(std::string_view word, const char* const (&list)[N])
        {
            for (const char* item : list)
                if (word == item) return true;
            return false;
        }

        const char* const keywords[] = { "var", "func", "if", "else", "while", "for", "in", "return",
            "break", "continue", "and", "or", "not" };
        const char* const constants[] = { "true", "false", "nil", "PI" };
        const char* const specials[] = { "self", "game" };
        const char* const builtins[] = {
            // język
            "print", "len", "type", "str", "num", "int", "abs", "floor", "ceil", "round", "sqrt", "sin",
            "cos", "atan2", "pow", "min", "max", "clamp", "lerp", "sign", "range", "push", "pop", "insert",
            "remove", "contains", "index_of", "sort", "keys", "join", "split", "upper", "lower", "substr",
            // API gry
            "key", "pressed", "released", "mouse_x", "mouse_y", "mouse_down", "mouse_pressed", "find",
            "find_all", "spawn", "load_scene", "restart", "quit", "camera", "camera_x", "camera_y", "shake",
            "screen_width", "screen_height", "time", "set_gravity", "after", "every", "save", "load",
            "random", "random_int", "choice", "distance", "draw_rect", "draw_circle", "draw_line",
            "draw_text", "ui_rect", "ui_text", "text_width", "fonts", "sfx", "tone", "volume",
            // interfejs gry
            "mouse_over_ui", "set_fullscreen", "is_fullscreen", "ui_focus", "ui_theme", "paused", "ui_button",
            "ui_label", "ui_panel", "ui_image", "ui_slider", "ui_checkbox", "ui_progress", "ui_input", "ui_toggle",
            "ui_dropdown", "ui_list" };

        bool isDigit(char c) { return c >= '0' && c <= '9'; }
    }

    bool tokenizeLine(const char* line, size_t length, bool inComment, std::vector<Span>* out)
    {
        size_t i = 0;
        auto add = [&](size_t begin, size_t end, Token token)
        {
            if (out && end > begin) out->push_back({ begin, end, token });
        };
        // Przesuwa za zamknięcie komentarza blokowego
        auto skipComment = [&](size_t from) -> size_t
        {
            for (size_t j = from; j + 1 < length; j++)
                if (line[j] == '*' && line[j + 1] == '/') { inComment = false; return j + 2; }
            inComment = true;
            return length;
        };

        if (inComment)
        {
            i = skipComment(0);
            add(0, i, Token::Comment);
        }
        while (i < length)
        {
            const char c = line[i];
            const size_t start = i;
            const char next = i + 1 < length ? line[i + 1] : '\0';
            if (c == '/' && next == '/')
            {
                add(i, length, Token::Comment);
                break;
            }
            if (c == '/' && next == '*')
            {
                i = skipComment(i + 2);
                add(start, i, Token::Comment);
            }
            else if (c == '"' || c == '\'')
            {
                i++;
                while (i < length && line[i] != c) i += line[i] == '\\' ? 2 : 1;
                i = i < length ? i + 1 : length;
                add(start, i, Token::String);
            }
            else if (isDigit(c) || (c == '.' && isDigit(next)))
            {
                while (i < length && (charClass(line[i]) == 1 || (line[i] == '.' && i + 1 < length && isDigit(line[i + 1])))) i++;
                add(start, i, Token::Number);
            }
            else if (charClass(c) == 1)
            {
                while (i < length && charClass(line[i]) == 1) i++;
                if (!out) continue;
                const std::string_view word(line + start, i - start);
                Token token = Token::Text;
                if (oneOf(word, keywords)) token = Token::Keyword;
                else if (oneOf(word, constants)) token = Token::Constant;
                else if (oneOf(word, specials)) token = Token::Special;
                else
                {
                    size_t j = i;
                    while (j < length && line[j] == ' ') j++;
                    if (j < length && line[j] == '(')
                    {
                        // Metoda po kropce nie jest funkcją wbudowaną
                        const bool member = start > 0 && line[start - 1] == '.';
                        token = !member && oneOf(word, builtins) ? Token::Builtin : Token::Function;
                    }
                }
                add(start, i, token);
            }
            else if (c == ' ' || c == '\t' || c == '\r') i++;
            else
            {
                i++;
                add(start, i, Token::Operator);
            }
        }
        return inComment;
    }
}
