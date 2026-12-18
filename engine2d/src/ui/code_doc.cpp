#include "code_doc.h"
#include "syntax.h"
#include "text_util.h"
#include <algorithm>

namespace wn::ui::detail
{
    namespace
    {
        constexpr size_t MaxUndoSteps = 2000;
        constexpr size_t MaxUndoBytes = 32u << 20;
        constexpr double MergeSeconds = 1.0;
    }

    void CodeDoc::sync(const std::string& text)
    {
        if (text == m_text) return;
        m_text = text;
        rebuild();
        m_undo.clear();
        m_redo.clear();
        cursor = snapChar(m_text, cursor);
        anchor = cursor;
        wantColumn = -1;
    }

    void CodeDoc::rebuild()
    {
        m_starts.assign(1, 0);
        for (size_t p = m_text.find('\n'); p != std::string::npos; p = m_text.find('\n', p + 1)) m_starts.push_back(p + 1);
        m_comment.assign(m_starts.size(), 0);
        m_columns.assign(m_starts.size(), 0);
        for (size_t i = 0; i < m_starts.size(); i++)
        {
            m_columns[i] = columnsOf(m_text, m_starts[i], lineEnd(i));
            if (i + 1 < m_starts.size()) m_comment[i + 1] = commentAfter(i);
        }
        updateMaxColumns();
    }

    size_t CodeDoc::lineEnd(size_t line) const
    {
        return line + 1 < m_starts.size() ? m_starts[line + 1] - 1 : m_text.size();
    }

    size_t CodeDoc::lineOf(size_t pos) const
    {
        return size_t(std::upper_bound(m_starts.begin(), m_starts.end(), pos) - m_starts.begin()) - 1;
    }

    bool CodeDoc::commentAfter(size_t line) const
    {
        const size_t begin = m_starts[line];
        return tokenizeLine(m_text.data() + begin, lineEnd(line) - begin, m_comment[line] != 0, nullptr);
    }

    void CodeDoc::updateMaxColumns()
    {
        m_maxColumns = *std::max_element(m_columns.begin(), m_columns.end());
    }

    int CodeDoc::column(size_t pos) const { return columnsOf(m_text, m_starts[lineOf(pos)], pos); }

    size_t CodeDoc::positionAt(size_t line, int column, bool nearest) const
    {
        line = std::min(line, m_starts.size() - 1);
        const size_t end = lineEnd(line);
        size_t pos = m_starts[line];
        int col = 0;
        while (pos < end)
        {
            if (m_text[pos] == '\r' && pos + 1 == end) break;
            const int width = m_text[pos] == '\t' ? 2 : 1;
            if (col + width > column)
            {
                // Tabulator zajmuje dwie kolumny: wybierz bliższą krawędź
                if (nearest && width == 2 && column - col >= 1) pos = nextChar(m_text, pos);
                break;
            }
            col += width;
            pos = nextChar(m_text, pos);
        }
        return pos;
    }

    void CodeDoc::moveTo(size_t pos, bool extend)
    {
        cursor = std::min(pos, m_text.size());
        if (!extend) anchor = cursor;
        wantColumn = -1;
    }

    // Aktualizuje tekst i dane pochodne tylko w okolicy zmiany
    void CodeDoc::splice(size_t begin, size_t removed, const std::string& insert)
    {
        const size_t first = lineOf(begin);
        const size_t last = lineOf(begin + removed);
        m_text.replace(begin, removed, insert);
        m_revision++;

        std::vector<size_t> added;
        for (size_t p = insert.find('\n'); p != std::string::npos; p = insert.find('\n', p + 1)) added.push_back(begin + p + 1);

        // Przesuń początki linii za zmianą (arytmetyka modulo daje poprawny wynik także dla skracania)
        const size_t delta = insert.size() - removed;
        for (size_t i = last + 1; i < m_starts.size(); i++) m_starts[i] += delta;
        const ptrdiff_t from = ptrdiff_t(first + 1), to = ptrdiff_t(last + 1);
        m_starts.erase(m_starts.begin() + from, m_starts.begin() + to);
        m_starts.insert(m_starts.begin() + from, added.begin(), added.end());
        m_comment.erase(m_comment.begin() + from, m_comment.begin() + to);
        m_comment.insert(m_comment.begin() + from, added.size(), 0);
        m_columns.erase(m_columns.begin() + from, m_columns.begin() + to);
        m_columns.insert(m_columns.begin() + from, added.size(), 0);

        const size_t newLast = first + added.size();
        for (size_t i = first; i <= newLast; i++) m_columns[i] = columnsOf(m_text, m_starts[i], lineEnd(i));
        // Stan komentarza blokowego: licz dalej, dopóki się zmienia
        for (size_t i = first; i + 1 < m_starts.size(); i++)
        {
            const unsigned char state = commentAfter(i);
            if (i >= newLast && m_comment[i + 1] == state) break;
            m_comment[i + 1] = state;
        }
        updateMaxColumns();
    }

    void CodeDoc::replace(size_t begin, size_t end, const std::string& insert, EditKind kind, double time)
    {
        end = std::min(end, m_text.size());
        begin = std::min(begin, end);
        if (begin == end && insert.empty()) return;
        Op op{ begin, m_text.substr(begin, end - begin), insert, anchor, cursor, begin + insert.size(), begin + insert.size(), kind, time };
        splice(begin, end - begin, insert);
        anchor = cursor = op.cursorAfter;
        wantColumn = -1;
        m_redo.clear();

        // Kolejne drobne zmiany tego samego rodzaju łączą się w jeden krok cofania
        if (!m_undo.empty() && kind != EditKind::Other)
        {
            Op& prev = m_undo.back();
            if (prev.kind == kind && time - prev.time < MergeSeconds && prev.cursorAfter == op.cursorBefore && op.anchorBefore == op.cursorBefore)
            {
                if (kind == EditKind::Typing && op.removed.empty() && op.pos == prev.pos + prev.inserted.size()
                    && !prev.inserted.empty() && !(charClass(prev.inserted.back()) == 0 && charClass(insert[0]) != 0))
                {
                    prev.inserted += insert;
                    prev.cursorAfter = prev.anchorAfter = op.cursorAfter;
                    prev.time = time;
                    return;
                }
                if (kind == EditKind::Backspace && insert.empty() && prev.inserted.empty() && op.pos + op.removed.size() == prev.pos)
                {
                    prev.removed.insert(0, op.removed);
                    prev.pos = op.pos;
                    prev.cursorAfter = prev.anchorAfter = op.cursorAfter;
                    prev.time = time;
                    return;
                }
                if (kind == EditKind::Delete && insert.empty() && prev.inserted.empty() && op.pos == prev.pos)
                {
                    prev.removed += op.removed;
                    prev.time = time;
                    return;
                }
            }
        }
        m_undo.push_back(std::move(op));
        size_t bytes = 0;
        size_t keep = 0;
        while (keep < m_undo.size() && keep < MaxUndoSteps)
        {
            const Op& o = m_undo[m_undo.size() - 1 - keep];
            bytes += o.removed.size() + o.inserted.size();
            if (bytes > MaxUndoBytes && keep > 0) break;
            keep++;
        }
        m_undo.erase(m_undo.begin(), m_undo.end() - ptrdiff_t(keep));
    }

    void CodeDoc::replace(size_t begin, size_t end, const std::string& insert, size_t newAnchor, size_t newCursor)
    {
        if (m_text.compare(begin, end - begin, insert) == 0) return;
        replace(begin, end, insert, EditKind::Other, 0.0);
        anchor = m_undo.back().anchorAfter = std::min(newAnchor, m_text.size());
        cursor = m_undo.back().cursorAfter = std::min(newCursor, m_text.size());
    }

    bool CodeDoc::undo()
    {
        if (m_undo.empty()) return false;
        Op op = std::move(m_undo.back());
        m_undo.pop_back();
        splice(op.pos, op.inserted.size(), op.removed);
        anchor = op.anchorBefore;
        cursor = op.cursorBefore;
        wantColumn = -1;
        op.time = -1e9; // po cofnięciu nic się z tym krokiem nie łączy
        m_redo.push_back(std::move(op));
        return true;
    }

    bool CodeDoc::redo()
    {
        if (m_redo.empty()) return false;
        Op op = std::move(m_redo.back());
        m_redo.pop_back();
        splice(op.pos, op.removed.size(), op.inserted);
        anchor = op.anchorAfter;
        cursor = op.cursorAfter;
        wantColumn = -1;
        m_undo.push_back(std::move(op));
        return true;
    }

    void CodeDoc::insertText(const std::string& s, double time)
    {
        (void)time;
        replace(selBegin(), selEnd(), s, EditKind::Other, 0.0);
    }

    void CodeDoc::typeText(const std::string& s, double time)
    {
        if (s.empty()) return;
        // '}' w pustej linii cofa wcięcie o jeden poziom
        if (!hasSelection() && (s == "}" || s == "]"))
        {
            const size_t begin = m_starts[lineOf(cursor)];
            const std::string before = m_text.substr(begin, cursor - begin);
            if (before.size() >= 2 && before.find_first_not_of(' ') == std::string::npos)
            {
                replace(cursor - 2, cursor, s, EditKind::Other, time);
                return;
            }
        }
        const bool single = nextChar(s, 0) == s.size();
        replace(selBegin(), selEnd(), s, hasSelection() || !single ? EditKind::Other : EditKind::Typing, time);
    }

    void CodeDoc::newLine(double time)
    {
        (void)time;
        const size_t begin = selBegin(), end = selEnd();
        const size_t line = lineOf(begin);
        const size_t start = m_starts[line];
        size_t i = start;
        while (i < begin && (m_text[i] == ' ' || m_text[i] == '\t')) i++;
        const std::string base = m_text.substr(start, i - start);

        // Ostatni znak kodu przed kursorem (komentarze pomijane)
        std::vector<Span> spans;
        tokenizeLine(m_text.data() + start, begin - start, m_comment[line] != 0, &spans);
        char last = '\0';
        for (size_t k = spans.size(); k-- > 0;)
        {
            if (spans[k].token == Token::Comment) continue;
            if (spans[k].token == Token::Operator) last = m_text[start + spans[k].end - 1];
            break;
        }
        const bool opens = last == '{' || last == '[' || last == '(';
        std::string insert = "\n" + base + (opens ? "  " : "");
        size_t after = end;
        // Gdy przed kursorem jest samo wcięcie, spacje za nim zostają (linia przesuwa się w dół bez zmian)
        if (i < begin)
            while (after < m_text.size() && m_text[after] == ' ') after++;
        const char closing = last == '{' ? '}' : last == '[' ? ']' : ')';
        if (opens && after < m_text.size() && m_text[after] == closing)
        {
            const size_t caret = begin + insert.size();
            insert += "\n" + base;
            replace(begin, after, insert, caret, caret);
        }
        else replace(begin, after, insert, EditKind::Other, 0.0);
    }

    void CodeDoc::backspace(bool word, double time)
    {
        if (hasSelection()) { replace(selBegin(), selEnd(), "", EditKind::Other, time); return; }
        if (cursor == 0) return;
        size_t begin = prevChar(m_text, cursor);
        if (word) begin = wordLeft(m_text, cursor);
        else
        {
            // We wcięciu kasuj do poprzedniego przystanku (co 2 spacje)
            const size_t start = m_starts[lineOf(cursor)];
            const std::string before = m_text.substr(start, cursor - start);
            if (before.size() >= 2 && before.find_first_not_of(' ') == std::string::npos)
                begin = cursor - (before.size() % 2 == 0 ? 2 : 1);
            else if (m_text[begin] == '\n' && begin > 0 && m_text[begin - 1] == '\r') begin--;
        }
        replace(begin, cursor, "", word ? EditKind::Other : EditKind::Backspace, time);
    }

    void CodeDoc::deleteForward(bool word, double time)
    {
        if (hasSelection()) { replace(selBegin(), selEnd(), "", EditKind::Other, time); return; }
        if (cursor >= m_text.size()) return;
        size_t end = word ? wordRight(m_text, cursor) : nextChar(m_text, cursor);
        if (!word && m_text[cursor] == '\r' && end < m_text.size() && m_text[end] == '\n') end++;
        replace(cursor, end, "", word ? EditKind::Other : EditKind::Delete, time);
    }

    void CodeDoc::selectedLines(size_t& first, size_t& last) const
    {
        first = lineOf(selBegin());
        last = lineOf(selEnd());
        // Zaznaczenie kończące się na początku linii nie obejmuje tej linii
        if (last > first && selEnd() == m_starts[last]) last--;
    }

    void CodeDoc::indent(bool outdent, double time)
    {
        size_t first, last;
        selectedLines(first, last);
        if (!outdent && (!hasSelection() || lineOf(selBegin()) == lineOf(selEnd())))
        {
            replace(selBegin(), selEnd(), "  ", EditKind::Other, time);
            return;
        }
        const size_t begin = m_starts[first], end = lineEnd(last);
        std::string block;
        size_t newAnchor = anchor, newCursor = cursor;
        for (size_t line = first; line <= last; line++)
        {
            const size_t s = m_starts[line], e = lineEnd(line);
            size_t removed = 0, added = 0;
            if (outdent)
            {
                if (s < e && m_text[s] == '\t') removed = 1;
                else while (removed < 2 && s + removed < e && m_text[s + removed] == ' ') removed++;
            }
            else if (s < e) added = 2;
            block.append(added, ' ');
            block.append(m_text, s + removed, e - s - removed);
            if (line < last) block += '\n';
            // Przesuń końce zaznaczenia zgodnie ze zmianą w tej linii
            auto adjust = [&](size_t original, size_t& result)
            {
                if (original < s) return;
                const size_t inLine = original - s;
                if (added && (inLine > 0 || !hasSelection())) result += added;
                if (removed) result -= std::min(removed, inLine);
            };
            adjust(anchor, newAnchor);
            adjust(cursor, newCursor);
        }
        replace(begin, end, block, newAnchor, newCursor);
    }

    void CodeDoc::toggleComment()
    {
        size_t first, last;
        selectedLines(first, last);
        bool allCommented = true;
        size_t common = std::string::npos;
        for (size_t line = first; line <= last; line++)
        {
            const size_t s = m_starts[line], e = lineEnd(line);
            size_t i = s;
            while (i < e && m_text[i] == ' ') i++;
            if (i == e) continue;
            common = std::min(common, i - s);
            if (m_text.compare(i, 2, "//") != 0) allCommented = false;
        }
        if (common == std::string::npos) return;
        std::string block;
        size_t newAnchor = anchor, newCursor = cursor;
        for (size_t line = first; line <= last; line++)
        {
            const size_t s = m_starts[line], e = lineEnd(line);
            std::string content = m_text.substr(s, e - s);
            const size_t indentation = content.find_first_not_of(' ');
            size_t at = 0, removed = 0, added = 0;
            if (indentation != std::string::npos)
            {
                if (allCommented)
                {
                    at = indentation;
                    removed = content.compare(at + 2, 1, " ") == 0 ? 3 : 2;
                    content.erase(at, removed);
                }
                else
                {
                    at = common;
                    added = 3;
                    content.insert(at, "// ");
                }
            }
            block += content;
            if (line < last) block += '\n';
            auto adjust = [&](size_t original, size_t& result)
            {
                if (original < s + at) return;
                if (added && original >= s) result += added;
                if (removed) result -= std::min(removed, original - s - at);
            };
            adjust(anchor, newAnchor);
            adjust(cursor, newCursor);
        }
        replace(m_starts[first], lineEnd(last), block, newAnchor, newCursor);
    }

    std::string CodeDoc::copy() const
    {
        if (hasSelection()) return selectedText();
        const size_t line = lineOf(cursor);
        return m_text.substr(m_starts[line], lineEnd(line) - m_starts[line]) + "\n";
    }

    std::string CodeDoc::cut(double time)
    {
        const std::string result = copy();
        if (hasSelection()) replace(selBegin(), selEnd(), "", EditKind::Other, time);
        else
        {
            const size_t line = lineOf(cursor);
            size_t begin = m_starts[line], end = lineEnd(line);
            if (end < m_text.size()) end++;
            else if (begin > 0) begin--;
            replace(begin, end, "", EditKind::Other, time);
        }
        return result;
    }
}
