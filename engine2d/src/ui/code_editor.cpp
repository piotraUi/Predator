// Edytor kodu: obsługa wejścia i rysowanie. Model tekstu jest w code_doc.cpp.
#include "ui_internal.h"
#include "syntax.h"
#include "text_util.h"
#include <cstring>

namespace wn::ui
{
    using namespace detail;

    namespace
    {
        constexpr float LineH = 19;
        constexpr float TopPad = 4;
        constexpr float LeftPad = 6;
        constexpr float BarSize = 10;
        constexpr size_t BracketSearchLines = 600;

        struct Layout
        {
            Rect area, gutter, text, vbar, hbar;
            float contentW = 0, contentH = 0;
            bool hasV = false, hasH = false;
            int visibleLines = 1;
            float originX(float scrollX) const { return std::floor(text.x + LeftPad - scrollX); }
            float lineY(size_t line, float scrollY) const { return std::floor(text.y + TopPad + float(line) * LineH - scrollY); }
        };

        Layout makeLayout(Rect r, const CodeDoc& doc)
        {
            const float CharW = codeAdvance();
            Layout l;
            l.area = inset(r, 1);
            const int digits = std::max(3, int(std::to_string(doc.lineCount()).size()));
            const float gutter = std::ceil(float(digits) * CharW) + 20;
            l.contentH = float(doc.lineCount()) * LineH + TopPad * 2;
            l.contentW = float(doc.maxColumns()) * CharW + LeftPad + 32;
            const float w = l.area.w - gutter;
            l.hasV = l.contentH > l.area.h;
            l.hasH = l.contentW > w - (l.hasV ? BarSize : 0);
            if (l.hasH && l.contentH > l.area.h - BarSize) l.hasV = true;
            const float vw = l.hasV ? BarSize : 0, hh = l.hasH ? BarSize : 0;
            l.gutter = { l.area.x, l.area.y, gutter, l.area.h - hh };
            l.text = { l.area.x + gutter, l.area.y, std::max(1.0f, w - vw), std::max(1.0f, l.area.h - hh) };
            l.vbar = { l.area.x + l.area.w - BarSize, l.area.y, vw, l.text.h };
            l.hbar = { l.text.x, l.area.y + l.area.h - BarSize, l.text.w, hh };
            l.visibleLines = std::max(1, int((l.text.h - TopPad) / LineH));
            return l;
        }

        Color tokenColor(Token token, const Theme& theme)
        {
            switch (token)
            {
            case Token::Keyword: return { 199, 146, 234, 255 };
            case Token::Constant: return { 255, 150, 120, 255 };
            case Token::Special: return { 240, 130, 170, 255 };
            case Token::Function: return { 130, 175, 255, 255 };
            case Token::Builtin: return { 90, 215, 215, 255 };
            case Token::Number: return { 247, 190, 115, 255 };
            case Token::String: return { 165, 220, 145, 255 };
            case Token::Comment: return { 105, 132, 158, 255 };
            case Token::Operator: return { 140, 185, 215, 255 };
            case Token::Text: break;
            }
            return theme.text;
        }

        bool isCodeChar(const std::vector<Span>& spans, size_t offset)
        {
            for (const Span& s : spans)
                if (offset >= s.begin && offset < s.end) return s.token == Token::Operator;
            return false;
        }

        // Para nawiasów przy kursorze (komentarze i napisy są pomijane)
        bool findBrackets(const CodeDoc& doc, size_t& first, size_t& second)
        {
            const std::string& text = doc.text();
            auto isBracket = [](char c) { return c != '\0' && std::strchr("()[]{}", c) != nullptr; };
            std::vector<Span> spans;
            auto tokenize = [&](size_t line)
            {
                spans.clear();
                const size_t begin = doc.lineStart(line);
                tokenizeLine(text.data() + begin, doc.lineEnd(line) - begin, doc.startsInComment(line), &spans);
            };
            size_t at = std::string::npos;
            if (doc.cursor > 0 && isBracket(text[doc.cursor - 1])) at = doc.cursor - 1;
            else if (doc.cursor < text.size() && isBracket(text[doc.cursor])) at = doc.cursor;
            if (at == std::string::npos) return false;
            size_t line = doc.lineOf(at);
            tokenize(line);
            if (!isCodeChar(spans, at - doc.lineStart(line))) return false;
            const char* const brackets = "()[]{}";
            const int index = int(std::strchr(brackets, text[at]) - brackets);
            const char self = text[at], other = brackets[index ^ 1];
            const bool forward = (index & 1) == 0;
            int depth = 0;
            for (size_t scanned = 0; scanned < BracketSearchLines; scanned++)
            {
                const size_t begin = doc.lineStart(line);
                for (size_t k = 0; k < spans.size(); k++)
                {
                    const Span& s = spans[forward ? k : spans.size() - 1 - k];
                    if (s.token != Token::Operator) continue;
                    const size_t pos = begin + s.begin;
                    if (forward ? pos < at : pos > at) continue;
                    if (text[pos] == self) depth++;
                    else if (text[pos] == other && --depth == 0)
                    {
                        first = at;
                        second = pos;
                        return true;
                    }
                }
                if (forward ? line + 1 >= doc.lineCount() : line == 0) break;
                line = forward ? line + 1 : line - 1;
                tokenize(line);
            }
            return false;
        }
    }

    bool Context::codeEditor(const std::string& id, Rect r, std::string& text, int errorLine)
    {
        Impl& m = *m_impl;
        const float CharW = codeAdvance();
        auto& slot = m.codes[id];
        if (!slot) slot = std::make_unique<Impl::Code>();
        Impl::Code& code = *slot;
        CodeDoc& doc = code.doc;
        doc.sync(text);
        const unsigned revision = doc.revision();
        Layout l = makeLayout(r, doc);
        const InputState& in = m.in;

        auto clampScroll = [&]
        {
            code.scrollX = std::max(0.0f, std::min(code.scrollX, l.contentW - l.text.w));
            code.scrollY = std::max(0.0f, std::min(code.scrollY, l.contentH - l.text.h));
        };

        // Nowa linia błędu: pokaż ją, o ile użytkownik akurat nie pisze
        if (errorLine != code.errorLine)
        {
            code.errorLine = errorLine;
            if (errorLine > 0 && m.focus != id)
            {
                const float y = float(std::min(size_t(errorLine), doc.lineCount()) - 1) * LineH;
                if (y < code.scrollY || y + LineH * 2 > code.scrollY + l.text.h) code.scrollY = y - l.text.h / 3;
            }
        }
        clampScroll();

        // Kółko myszy
        if (m.in.wheel != 0 && m.hovered(r))
        {
            const float oldX = code.scrollX, oldY = code.scrollY;
            if (in.isDown(Key::Shift)) code.scrollX -= m.in.wheel * CharW * 6;
            else code.scrollY -= m.in.wheel * LineH * 3;
            clampScroll();
            if (oldX != code.scrollX || oldY != code.scrollY) m.in.wheel = 0;
        }

        // Paski przewijania
        if (l.hasV) m.scrollbar(theme, id + "#v", l.vbar, true, l.text.h, l.contentH, code.scrollY, code.grab, true, false);
        if (l.hasH) m.scrollbar(theme, id + "#h", l.hbar, false, l.text.w, l.contentW, code.scrollX, code.grab, true, false);

        // Mysz w tekście i na numerach linii
        const bool overText = m.hovered(l.text), overGutter = m.hovered(l.gutter);
        auto lineAt = [&](float y)
        {
            const float line = std::floor((y - l.text.y - TopPad + code.scrollY) / LineH);
            return size_t(std::max(0.0f, std::min(line, float(doc.lineCount() - 1))));
        };
        auto positionAtMouse = [&](bool nearest)
        {
            const float column = (in.mouseX - l.originX(code.scrollX)) / CharW;
            return doc.positionAt(lineAt(in.mouseY), std::max(0, int(std::floor(column + (nearest ? 0.5f : 0.0f)))), nearest);
        };
        auto lineAfter = [&](size_t line) { return line + 1 < doc.lineCount() ? doc.lineStart(line + 1) : doc.text().size(); };

        if ((overText || overGutter) && m.active.empty() && in.mousePressed[0])
        {
            m.takeFocus(id);
            m.active = id;
            code.activity = m.time;
            const int clicks = m.countClick(id);
            doc.wantColumn = -1;
            if (overGutter || clicks >= 3)
            {
                const size_t line = lineAt(in.mouseY);
                code.dragMode = 3;
                code.dragBegin = doc.lineStart(line);
                code.dragEnd = lineAfter(line);
                doc.anchor = code.dragBegin;
                doc.cursor = code.dragEnd;
            }
            else if (clicks == 2)
            {
                code.dragMode = 2;
                wordAt(doc.text(), positionAtMouse(false), code.dragBegin, code.dragEnd);
                doc.anchor = code.dragBegin;
                doc.cursor = code.dragEnd;
            }
            else
            {
                code.dragMode = 1;
                doc.moveTo(positionAtMouse(true), in.isDown(Key::Shift));
            }
        }
        else if (m.active == id && code.dragMode != 0 && (in.mouseDown[0] || in.mouseReleased[0]))
        {
            // Przeciąganie poza widok przewija go
            auto overshoot = [](float p, float begin, float size) { return p < begin ? p - begin - 8 : p > begin + size ? p - begin - size + 8 : 0.0f; };
            code.scrollX += overshoot(in.mouseX, l.text.x, l.text.w) * std::min(1.0f, m.dt * 12);
            code.scrollY += overshoot(in.mouseY, l.text.y, l.text.h) * std::min(1.0f, m.dt * 12);
            clampScroll();
            if (code.dragMode == 1) doc.cursor = positionAtMouse(true);
            else if (code.dragMode == 2)
            {
                size_t begin, end;
                wordAt(doc.text(), positionAtMouse(false), begin, end);
                if (begin < code.dragBegin) { doc.anchor = code.dragEnd; doc.cursor = begin; }
                else { doc.anchor = code.dragBegin; doc.cursor = std::max(end, code.dragEnd); }
            }
            else
            {
                const size_t line = lineAt(in.mouseY);
                if (doc.lineStart(line) < code.dragBegin) { doc.anchor = code.dragEnd; doc.cursor = doc.lineStart(line); }
                else { doc.anchor = code.dragBegin; doc.cursor = lineAfter(line); }
            }
            code.activity = m.time;
        }
        if (m.active == id)
        {
            m.activeSeen = true;
            if (!in.mouseDown[0]) m.active.clear();
        }

        // Klawiatura
        bool follow = false; // czy przewinąć do kursora
        if (m.focus == id)
        {
            m.focusSeen = true;
            m.focusRect = m.visible(r);
            const bool ctrl = shortcutDown(in);
            const bool shift = in.isDown(Key::Shift);
            auto hit = [&](Key k)
            {
                if (!keyHit(in, k)) return false;
                follow = true;
                return true;
            };

            if (!ctrl && !in.text.empty())
            {
                const std::string typed = sanitize(in.text, false);
                for (size_t i = 0; i < typed.size(); i = nextChar(typed, i))
                    doc.typeText(typed.substr(i, nextChar(typed, i) - i), m.time);
                follow = true;
            }

            const std::string& s = doc.text();
            // Para CR+LF to jeden koniec linii: kursor nie staje w środku
            auto insideBreak = [&](size_t pos) { return pos > 0 && pos < s.size() && s[pos] == '\n' && s[pos - 1] == '\r'; };
            if (hit(Key::Left))
            {
                if (!shift && doc.hasSelection()) doc.moveTo(doc.selBegin(), false);
                else
                {
                    size_t pos = ctrl ? wordLeft(s, doc.cursor) : prevChar(s, doc.cursor);
                    if (insideBreak(pos)) pos--;
                    doc.moveTo(pos, shift);
                }
            }
            if (hit(Key::Right))
            {
                if (!shift && doc.hasSelection()) doc.moveTo(doc.selEnd(), false);
                else
                {
                    size_t pos = ctrl ? wordRight(s, doc.cursor) : nextChar(s, doc.cursor);
                    if (insideBreak(pos)) pos++;
                    doc.moveTo(pos, shift);
                }
            }
            auto vertical = [&](long long delta)
            {
                const size_t line = doc.lineOf(doc.cursor);
                const int column = doc.wantColumn >= 0 ? doc.wantColumn : doc.column(doc.cursor);
                const long long target = static_cast<long long>(line) + delta;
                size_t pos;
                if (target < 0 && line == 0) pos = 0;
                else if (target >= static_cast<long long>(doc.lineCount()) && line + 1 == doc.lineCount()) pos = s.size();
                else pos = doc.positionAt(size_t(std::max(0LL, target)), column);
                doc.moveTo(pos, shift);
                doc.wantColumn = column;
            };
            for (const Key k : { Key::Up, Key::Down })
            {
                if (!keyHit(in, k)) continue;
                const int direction = k == Key::Up ? -1 : 1;
                if (ctrl) code.scrollY += float(direction) * LineH;
                else { vertical(direction); follow = true; }
            }
            const int page = std::max(1, l.visibleLines - 1);
            if (hit(Key::PageUp)) { code.scrollY -= float(page) * LineH; vertical(-page); }
            if (hit(Key::PageDown)) { code.scrollY += float(page) * LineH; vertical(page); }
            if (hit(Key::Home))
            {
                if (ctrl) doc.moveTo(0, shift);
                else
                {
                    // Najpierw do początku kodu, przy drugim naciśnięciu do początku linii
                    const size_t line = doc.lineOf(doc.cursor), begin = doc.lineStart(line);
                    size_t first = begin;
                    while (first < doc.lineEnd(line) && (s[first] == ' ' || s[first] == '\t')) first++;
                    doc.moveTo(doc.cursor == first ? begin : first, shift);
                }
            }
            if (hit(Key::End))
            {
                if (ctrl) doc.moveTo(s.size(), shift);
                else
                {
                    size_t end = doc.lineEnd(doc.lineOf(doc.cursor));
                    if (end > 0 && end < s.size() && s[end - 1] == '\r') end--;
                    doc.moveTo(end, shift);
                }
            }
            if (hit(Key::Backspace)) doc.backspace(ctrl, m.time);
            if (hit(Key::Delete)) doc.deleteForward(ctrl, m.time);
            // Ctrl+Enter zostaje dla aplikacji
            if (!ctrl && hit(Key::Enter)) { doc.newLine(m.time); m.consumeKey(Key::Enter); }
            if (!in.isDown(Key::Ctrl) && !in.isDown(Key::Alt) && hit(Key::Tab)) { doc.indent(shift, m.time); m.consumeKey(Key::Tab); }
            if (hit(Key::Escape)) { doc.moveTo(doc.cursor, false); m.consumeKey(Key::Escape); }
            if (ctrl)
            {
                if (keyHit(in, Key::A)) { doc.anchor = 0; doc.cursor = s.size(); }
                if (keyHit(in, Key::C)) clipboardSet(doc.copy());
                if (hit(Key::X)) clipboardSet(doc.cut(m.time));
                if (hit(Key::V))
                {
                    const std::string pasted = sanitize(clipboardGet(), true);
                    if (!pasted.empty()) doc.insertText(pasted, m.time);
                }
                if (hit(Key::Z)) { if (shift) doc.redo(); else doc.undo(); }
                if (hit(Key::Y)) doc.redo();
                if (hit(Key::Slash)) doc.toggleComment();
            }
            if (follow) code.activity = m.time;
        }

        const bool changed = doc.revision() != revision;
        if (changed)
        {
            text = doc.text();
            l = makeLayout(r, doc);
        }
        if (follow)
        {
            const float y = float(doc.lineOf(doc.cursor)) * LineH;
            code.scrollY = std::min(code.scrollY, y);
            code.scrollY = std::max(code.scrollY, y + LineH + TopPad * 2 - l.text.h);
            const float x = float(doc.column(doc.cursor)) * CharW;
            if (x < code.scrollX + CharW) code.scrollX = x - CharW * 8;
            if (x + CharW * 3 > code.scrollX + l.text.w - LeftPad) code.scrollX = x + CharW * 3 - (l.text.w - LeftPad);
        }
        clampScroll();

        // ------------------------------------------------------------ rysowanie
        Canvas& c = *m.canvas;
        const bool focused = m.focus == id;
        const std::string& s = doc.text();
        const Color background = mix(theme.background, Color{ 0, 0, 0, 255 }, 0.12f);
        c.pushClip(r);
        c.fillRect(r, background);
        c.fillRect(l.gutter, mix(background, theme.panel, 0.55f));
        c.fillRect({ l.gutter.x + l.gutter.w - 1, l.gutter.y, 1, l.gutter.h }, mix(theme.border, background, 0.4f));

        const size_t first = size_t(std::max(0.0f, std::floor((code.scrollY - TopPad) / LineH)));
        const size_t last = std::min(doc.lineCount(), first + size_t(l.text.h / LineH) + 3);
        const size_t cursorLine = doc.lineOf(doc.cursor);
        const float originX = l.originX(code.scrollX);

        // Tła linii i numery
        c.pushClip({ l.area.x, l.area.y, l.gutter.w + l.text.w, l.text.h });
        for (size_t line = first; line < last; line++)
        {
            const float y = l.lineY(line, code.scrollY);
            const bool error = errorLine > 0 && line == size_t(errorLine - 1);
            const bool current = focused && line == cursorLine;
            if (error)
            {
                c.fillRect({ l.area.x, y, l.gutter.w + l.text.w, LineH }, withAlpha(theme.error, 50));
                c.fillRect({ l.area.x, y, 3, LineH }, theme.error);
            }
            else if (current && !doc.hasSelection())
                c.fillRect({ l.text.x, y, l.text.w, LineH }, withAlpha(theme.widgetHover, 55));
            const std::string number = std::to_string(line + 1);
            drawText(c, l.gutter.x + l.gutter.w - 9 - float(number.size()) * CharW, y + 1.5f, number,
                     error ? theme.error : current ? theme.text : mix(theme.textDim, background, 0.3f), codeFont(), CodeSize);
        }
        c.popClip();

        c.pushClip(l.text);
        auto xOf = [&](size_t pos) { return originX + float(doc.column(pos)) * CharW; };
        if (doc.hasSelection())
        {
            const Color selection = withAlpha(theme.widgetActive, focused ? 130 : 75);
            for (size_t line = first; line < last; line++)
            {
                const size_t begin = doc.lineStart(line), end = doc.lineEnd(line);
                if (doc.selEnd() <= begin || doc.selBegin() > end) continue;
                const float a = xOf(std::max(doc.selBegin(), begin));
                float b = xOf(std::min(doc.selEnd(), end));
                if (doc.selEnd() > end) b += CharW * 0.75f; // zaznaczony koniec linii
                c.fillRect({ a, l.lineY(line, code.scrollY), b - a, LineH }, selection);
            }
        }
        size_t open = 0, close = 0;
        if (focused && !doc.hasSelection() && findBrackets(doc, open, close))
        {
            for (const size_t pos : { open, close })
            {
                const size_t line = doc.lineOf(pos);
                if (line < first || line >= last) continue;
                const Rect mark{ xOf(pos) - 1, l.lineY(line, code.scrollY), CharW + 2, LineH };
                c.fillRect(mark, withAlpha(theme.accent, 40));
                c.strokeRect(mark, withAlpha(theme.accent, 150));
            }
        }

        const int firstColumn = std::max(0, int((code.scrollX - LeftPad) / CharW) - 1);
        const int lastColumn = firstColumn + int(l.text.w / CharW) + 3;
        std::vector<Span> spans;
        std::string run;
        for (size_t line = first; line < last; line++)
        {
            const size_t begin = doc.lineStart(line), end = doc.lineEnd(line);
            const float y = l.lineY(line, code.scrollY) + 1.5f;
            spans.clear();
            tokenizeLine(s.data() + begin, end - begin, doc.startsInComment(line), &spans);
            // Rysuj ciągami o jednym kolorze, tylko widoczne kolumny
            size_t span = 0;
            int column = 0, runColumn = 0;
            Token runToken = Token::Text;
            run.clear();
            auto flush = [&]
            {
                if (!run.empty()) drawText(c, originX + float(runColumn) * CharW, y, run, tokenColor(runToken, theme), codeFont(), CodeSize);
                run.clear();
            };
            for (size_t i = begin; i < end && column <= lastColumn;)
            {
                const size_t next = nextChar(s, i);
                const char ch = s[i];
                if (ch == '\r') { i = next; continue; }
                const int width = ch == '\t' ? 2 : 1;
                if (column >= firstColumn)
                {
                    if (ch == ' ' || ch == '\t')
                    {
                        if (!run.empty()) run.append(size_t(width), ' ');
                    }
                    else
                    {
                        while (span < spans.size() && spans[span].end <= i - begin) span++;
                        const Token token = span < spans.size() && spans[span].begin <= i - begin ? spans[span].token : Token::Text;
                        // Znaki spoza ASCII rysujemy osobno: czcionka zapasowa mogłaby zepsuć siatkę
                        const bool wide = static_cast<unsigned char>(ch) >= 0x80;
                        if (token != runToken || wide) flush();
                        if (run.empty()) { runColumn = column; runToken = token; }
                        run.append(s, i, next - i);
                        if (wide) flush();
                    }
                }
                column += width;
                i = next;
            }
            flush();
        }
        if (focused && std::fmod(m.time - code.activity, 1.0) < 0.55)
            c.fillRect({ xOf(doc.cursor), l.lineY(cursorLine, code.scrollY), 2, LineH }, theme.accent);
        c.popClip();

        if (l.hasV) m.scrollbar(theme, id + "#v", l.vbar, true, l.text.h, l.contentH, code.scrollY, code.grab, false, true);
        if (l.hasH)
        {
            c.fillRect({ l.area.x, l.hbar.y, l.gutter.w, BarSize }, mix(background, theme.panel, 0.55f));
            m.scrollbar(theme, id + "#h", l.hbar, false, l.text.w, l.contentW, code.scrollX, code.grab, false, true);
        }
        c.strokeRect(r, focused ? mix(theme.accent, theme.border, 0.25f) : theme.border);
        c.popClip();
        return changed;
    }
}
