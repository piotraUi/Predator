#pragma once
// Model edytora kodu: kursor, indeks linii, edycje i historia cofania. Bez rysowania.
#include <string>
#include <vector>

namespace wn::ui::detail
{
    enum class EditKind { Typing, Backspace, Delete, Other };

    // Tekst należy do wywołującego (codeEditor dostaje go co klatkę); dokument trzyma kopię,
    // żeby wykryć zmiany z zewnątrz, i wszystkie dane pochodne.
    class CodeDoc
    {
    public:
        size_t cursor = 0, anchor = 0;
        int wantColumn = -1; // kolumna pamiętana przy ruchu pionowym

        // Porównuje z kopią; przy zmianie z zewnątrz przelicza wszystko i czyści historię
        void sync(const std::string& text);

        const std::string& text() const { return m_text; }
        unsigned revision() const { return m_revision; } // rośnie przy każdej edycji (nie przy sync)
        size_t lineCount() const { return m_starts.size(); }
        size_t lineStart(size_t line) const { return m_starts[line]; }
        size_t lineEnd(size_t line) const; // pozycja '\n' lub koniec tekstu
        size_t lineOf(size_t pos) const;
        int column(size_t pos) const;
        size_t positionAt(size_t line, int column, bool nearest = true) const;
        int maxColumns() const { return m_maxColumns; }
        bool startsInComment(size_t line) const { return m_comment[line] != 0; }

        bool hasSelection() const { return cursor != anchor; }
        size_t selBegin() const { return cursor < anchor ? cursor : anchor; }
        size_t selEnd() const { return cursor < anchor ? anchor : cursor; }
        std::string selectedText() const { return m_text.substr(selBegin(), selEnd() - selBegin()); }
        void moveTo(size_t pos, bool extend);

        // Zamienia [begin, end) na 'insert', kursor ląduje za wstawionym tekstem
        void replace(size_t begin, size_t end, const std::string& insert, EditKind kind, double time);
        // Jak wyżej, ale z jawnie podanym zaznaczeniem po edycji
        void replace(size_t begin, size_t end, const std::string& insert, size_t newAnchor, size_t newCursor);
        bool undo();
        bool redo();

        // Operacje edytorskie
        void insertText(const std::string& s, double time);
        void typeText(const std::string& s, double time);
        void newLine(double time);
        void backspace(bool word, double time);
        void deleteForward(bool word, double time);
        void indent(bool outdent, double time);
        void toggleComment();
        std::string copy() const;      // bez zaznaczenia: cała linia
        std::string cut(double time);  // jak copy, i usuwa

    private:
        struct Op
        {
            size_t pos;
            std::string removed, inserted;
            size_t anchorBefore, cursorBefore, anchorAfter, cursorAfter;
            EditKind kind;
            double time;
        };

        std::string m_text;
        std::vector<size_t> m_starts{ 0 };
        std::vector<unsigned char> m_comment{ 0 };
        std::vector<int> m_columns{ 0 };
        int m_maxColumns = 0;
        std::vector<Op> m_undo, m_redo;
        unsigned m_revision = 0;

        void rebuild();
        void splice(size_t begin, size_t removed, const std::string& insert);
        bool commentAfter(size_t line) const;
        void updateMaxColumns();
        // Zakres całych linii objętych zaznaczeniem
        void selectedLines(size_t& first, size_t& last) const;
    };
}
