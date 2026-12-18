// Parser i kompilator w jednym przebiegu: od razu generuje bajtkod.
// Łańcuchy (a+b+c, a.b.c(), else if) są parsowane pętlami, więc rekurencja C++
// rośnie tylko z zagnieżdżeniem, ograniczonym przez kMaxSyntaxDepth.
#include "internal.h"
#include "lexer.h"

#include <algorithm>
#include <deque>
#include <set>

namespace wn::script
{
    namespace
    {
        struct Local
        {
            std::string name;
            int depth;
            int slot;
            int cell = -1;           // >= 0 gdy przechwycona
            std::vector<int> uses;   // instrukcje do poprawienia, gdy zmienna jest przechwycona
        };

        struct Loop
        {
            int start;
            std::vector<int> breaks;
        };

        struct FuncState
        {
            std::shared_ptr<Proto> proto;
            FuncState* parent = nullptr;
            std::vector<Local> locals;
            std::vector<Loop> loops;
            std::unordered_map<std::string, int> stringConstants;
            int depth = 0; // głębokość bloków; 0 = najwyższy poziom funkcji
        };

        enum class Target { None, Local, Upvalue, Global, Member, Index };

        // Ostatni element łańcucha wyrażenia (potrzebny przy przypisaniu)
        struct Suffix
        {
            Target target = Target::None;
            bool call = false;
        };

        class Compiler
        {
        public:
            Compiler(std::vector<Token> tokens, std::string file) : m_tokens(std::move(tokens)), m_file(std::move(file)) {}

            std::shared_ptr<const Program> run()
            {
                auto program = std::make_shared<Program>();
                m_program = program.get();
                FuncState state;
                state.proto = std::make_shared<Proto>();
                state.proto->file = m_file;
                state.proto->line = 1;
                m_func = &state;
                while (!check(Tok::End)) statement();
                emit(Op::Nil, last().line);
                emit(Op::Return, last().line);
                program->main = state.proto;
                return program;
            }

        private:
            std::vector<Token> m_tokens;
            std::string m_file;
            std::size_t m_pos = 0;
            FuncState* m_func = nullptr;
            Program* m_program = nullptr;
            std::set<std::string> m_topFunctions;
            int m_depth = 0;
            int m_brackets = 0; // otwarte nawiasy; wewnątrz nich nowa linia nie kończy wyrażenia

            struct Nesting
            {
                Compiler& c;
                explicit Nesting(Compiler& compiler) : c(compiler)
                {
                    if (++c.m_depth > kMaxSyntaxDepth) c.fail("zbyt głębokie zagnieżdżenie kodu");
                }
                ~Nesting() { --c.m_depth; }
            };

            // --- tokeny ---
            const Token& peek() const { return m_tokens[m_pos]; }
            const Token& last() const { return m_tokens[m_pos ? m_pos - 1 : 0]; }
            bool check(Tok t) const { return peek().type == t; }
            const Token& advance()
            {
                const Token& t = m_tokens[m_pos];
                if (t.type != Tok::End) ++m_pos;
                return t;
            }
            bool match(Tok t)
            {
                if (!check(t)) return false;
                advance();
                return true;
            }
            static std::string describe(const Token& t)
            {
                if (t.type == Tok::End) return "koniec pliku";
                if (t.type == Tok::String) return "napis";
                if (isKeyword(t.type)) return "słowo kluczowe '" + t.text + "'";
                return "'" + t.text + "'";
            }
            [[noreturn]] void fail(const std::string& message) const { throw CompileError{ peek().line, message }; }
            [[noreturn]] void failAt(int line, const std::string& message) const { throw CompileError{ line, message }; }
            const Token& expect(Tok t, const std::string& what)
            {
                if (!check(t)) fail("oczekiwano " + what + ", a jest " + describe(peek()));
                return advance();
            }
            // Podpowiedź dla składni przeniesionej z JavaScript, Lua lub Pythona
            static std::string foreignHint(const std::string& word)
            {
                if (word == "function" || word == "def" || word == "fn") return "funkcję definiuje się słowem 'func'";
                if (word == "let" || word == "local" || word == "const") return "zmienną deklaruje się słowem 'var'";
                if (word == "elseif" || word == "elif" || word == "elsif") return "pisz 'else if'";
                if (word == "end") return "bloki zamyka się klamrą '}'";
                if (word == "switch" || word == "class" || word == "try" || word == "import")
                    return "w WaterScript nie ma '" + word + "'";
                return {};
            }

            void closeBracket(Tok t, const char* what, int openLine)
            {
                if (!check(t))
                    fail(std::string("oczekiwano ") + what + " (nawias otwarty w linii " + std::to_string(openLine) + "), a jest " + describe(peek()));
                --m_brackets;
                advance();
            }

            // --- generowanie kodu ---
            Proto& proto() { return *m_func->proto; }
            int here() { return static_cast<int>(proto().code.size()); }
            int emit(Op op, int line, int a = 0, int b = 0)
            {
                proto().code.push_back(Instr{ op, a, b, line });
                return here() - 1;
            }
            void patch(int at) { proto().code[at].a = here(); }
            int constant(Value v)
            {
                proto().constants.push_back(std::move(v));
                return static_cast<int>(proto().constants.size()) - 1;
            }
            int stringConstant(const std::string& s)
            {
                const auto it = m_func->stringConstants.find(s);
                if (it != m_func->stringConstants.end()) return it->second;
                const int index = constant(Value(s));
                m_func->stringConstants.emplace(s, index);
                return index;
            }

            // --- zmienne ---
            bool atGlobalScope() const { return !m_func->parent && m_func->depth == 0; }

            int addLocal(const std::string& name, int line)
            {
                if (!name.empty())
                    for (auto it = m_func->locals.rbegin(); it != m_func->locals.rend() && it->depth == m_func->depth; ++it)
                        if (it->name == name) failAt(line, "zmienna '" + name + "' jest już zadeklarowana w tym bloku");
                if (m_func->locals.size() >= 1000) failAt(line, "zbyt wiele zmiennych lokalnych w jednej funkcji");
                const int slot = static_cast<int>(m_func->locals.size());
                m_func->locals.push_back(Local{ name, m_func->depth, slot, -1, {} });
                proto().numSlots = std::max(proto().numSlots, slot + 1);
                return slot;
            }

            // zdejmuje wartość ze stosu i zapisuje w nowej zmiennej lokalnej
            void defineLocal(int slot, int line)
            {
                m_func->locals[slot].uses.push_back(emit(Op::StoreLocal, line, slot, 1));
            }

            static void finishLocal(FuncState& f, const Local& local)
            {
                if (local.cell < 0) return;
                for (int at : local.uses)
                {
                    Instr& in = f.proto->code[at];
                    if (in.op == Op::Nop) { in.op = Op::BoxParam; in.a = local.slot; in.b = local.cell; }
                    else
                    {
                        if (in.op == Op::LoadLocal) in.op = Op::LoadCell;
                        else in.op = in.b ? Op::DefCell : Op::StoreCell; // b == 1: deklaracja
                        in.a = local.cell;
                    }
                }
            }

            void beginScope() { ++m_func->depth; }
            void endScope()
            {
                --m_func->depth;
                while (!m_func->locals.empty() && m_func->locals.back().depth > m_func->depth)
                {
                    finishLocal(*m_func, m_func->locals.back());
                    m_func->locals.pop_back();
                }
            }

            static int findLocal(const FuncState& f, const std::string& name)
            {
                for (int i = static_cast<int>(f.locals.size()) - 1; i >= 0; --i)
                    if (f.locals[i].name == name) return i;
                return -1;
            }

            static int addCapture(FuncState& f, bool fromLocal, int index)
            {
                auto& list = f.proto->captures;
                for (std::size_t i = 0; i < list.size(); ++i)
                    if (list[i].fromLocal == fromLocal && list[i].index == index) return static_cast<int>(i);
                list.push_back({ fromLocal, index });
                return static_cast<int>(list.size()) - 1;
            }

            // rekurencja ograniczona zagnieżdżeniem funkcji (kMaxSyntaxDepth)
            static int resolveUpvalue(FuncState& f, const std::string& name)
            {
                if (!f.parent) return -1;
                const int index = findLocal(*f.parent, name);
                if (index >= 0)
                {
                    Local& local = f.parent->locals[index];
                    if (local.cell < 0) local.cell = f.parent->proto->numCells++;
                    return addCapture(f, true, local.cell);
                }
                const int up = resolveUpvalue(*f.parent, name);
                return up < 0 ? -1 : addCapture(f, false, up);
            }

            Target emitLoad(const std::string& name, int line, int& operand)
            {
                const int local = findLocal(*m_func, name);
                if (local >= 0)
                {
                    operand = local;
                    m_func->locals[local].uses.push_back(emit(Op::LoadLocal, line, local));
                    return Target::Local;
                }
                const int up = resolveUpvalue(*m_func, name);
                if (up >= 0)
                {
                    operand = up;
                    emit(Op::LoadUp, line, up);
                    return Target::Upvalue;
                }
                operand = stringConstant(name);
                emit(Op::LoadGlobal, line, operand);
                m_program->globalRefs.emplace_back(name, line);
                return Target::Global;
            }

            // --- instrukcje ---
            void statement()
            {
                Nesting nesting(*this);
                switch (peek().type)
                {
                case Tok::Semicolon: advance(); break;
                case Tok::Var: varStatement(); break;
                case Tok::Func:
                    if (m_tokens[m_pos + 1].type == Tok::Name) funcStatement();
                    else expressionStatement();
                    break;
                case Tok::If: ifStatement(); break;
                case Tok::While: whileStatement(); break;
                case Tok::For: forStatement(); break;
                case Tok::Return: returnStatement(); break;
                case Tok::Break:
                case Tok::Continue: jumpStatement(); break;
                case Tok::LBrace: block(); break;
                case Tok::Else: fail("'else' bez pasującego 'if'");
                case Tok::RBrace: fail("nadmiarowy znak '}'");
                default: expressionStatement(); break;
                }
            }

            // wymaga '{ ... }'; nie otwiera nowego zakresu
            void blockBody(int& openLine)
            {
                if (check(Tok::Assign)) fail("oczekiwano '{', a jest '=' (do porównania służy '==')");
                if (check(Tok::Name) && (peek().text == "then" || peek().text == "do"))
                    fail("oczekiwano '{', a jest '" + peek().text + "' (po warunku od razu otwiera się blok '{ }')");
                openLine = expect(Tok::LBrace, "'{'").line;
                const int brackets = m_brackets;
                m_brackets = 0;
                while (!check(Tok::RBrace))
                {
                    if (check(Tok::End)) fail("brak '}' zamykającego blok otwarty w linii " + std::to_string(openLine));
                    statement();
                }
                m_brackets = brackets;
                advance();
            }

            void block()
            {
                int line = 0;
                beginScope();
                blockBody(line);
                endScope();
            }

            void varStatement()
            {
                advance();
                const Token name = expect(Tok::Name, "nazwy zmiennej po 'var'");
                if (atGlobalScope())
                {
                    if (match(Tok::Assign)) expression();
                    else emit(Op::Nil, name.line);
                    emit(Op::DefGlobal, name.line, stringConstant(name.text));
                    m_program->topNames.insert(name.text);
                    return;
                }
                if (check(Tok::Assign) && m_tokens[m_pos + 1].type == Tok::Func)
                {
                    // var f = func() ... : funkcja widzi własną nazwę (rekurencja)
                    advance();
                    const int slot = addLocal(name.text, name.line);
                    emit(Op::Nil, name.line);
                    defineLocal(slot, name.line);
                    expression();
                    m_func->locals[slot].uses.push_back(emit(Op::StoreLocal, name.line, slot, 0));
                    return;
                }
                if (match(Tok::Assign)) expression();
                else emit(Op::Nil, name.line);
                const int slot = addLocal(name.text, name.line); // po wyrażeniu: var x = x
                defineLocal(slot, name.line);
            }

            void funcStatement()
            {
                const int line = advance().line;
                const Token name = advance();
                if (atGlobalScope())
                {
                    if (!m_topFunctions.insert(name.text).second)
                        failAt(name.line, "funkcja '" + name.text + "' jest już zdefiniowana");
                    m_program->topNames.insert(name.text);
                    m_program->functions.push_back(functionBody(name.text, line));
                    return;
                }
                const int slot = addLocal(name.text, name.line);
                emit(Op::Nil, line);
                defineLocal(slot, line);
                emitClosure(functionBody(name.text, line), line);
                m_func->locals[slot].uses.push_back(emit(Op::StoreLocal, line, slot, 0));
            }

            void emitClosure(std::shared_ptr<const Proto> p, int line)
            {
                proto().protos.push_back(std::move(p));
                emit(Op::Closure, line, static_cast<int>(proto().protos.size()) - 1);
            }

            std::shared_ptr<const Proto> functionBody(const std::string& name, int line)
            {
                Nesting nesting(*this);
                FuncState state;
                state.proto = std::make_shared<Proto>();
                state.proto->name = name;
                state.proto->file = m_file;
                state.proto->line = line;
                state.parent = m_func;
                m_func = &state;

                const int open = expect(Tok::LParen, "'(' z listą parametrów").line;
                ++m_brackets;
                while (!check(Tok::RParen))
                {
                    const Token param = expect(Tok::Name, "nazwy parametru");
                    const int slot = addLocal(param.text, param.line);
                    state.locals[slot].uses.push_back(emit(Op::Nop, param.line));
                    ++state.proto->numParams;
                    if (!match(Tok::Comma)) break;
                }
                closeBracket(Tok::RParen, "')'", open);

                int braceLine = 0;
                blockBody(braceLine);
                emit(Op::Nil, last().line);
                emit(Op::Return, last().line);
                for (const Local& local : state.locals) finishLocal(state, local);
                m_func = state.parent;
                return state.proto;
            }

            void ifStatement()
            {
                advance();
                std::vector<int> ends;
                while (true)
                {
                    const int line = peek().line;
                    expression();
                    const int skip = emit(Op::JumpIfFalse, line);
                    block();
                    if (!check(Tok::Else))
                    {
                        patch(skip);
                        break;
                    }
                    const int elseLine = advance().line;
                    ends.push_back(emit(Op::Jump, elseLine));
                    patch(skip);
                    if (match(Tok::If)) continue;
                    if (!check(Tok::LBrace)) fail("oczekiwano '{' lub 'if' po 'else', a jest " + describe(peek()));
                    block();
                    break;
                }
                for (int at : ends) patch(at);
            }

            void loopBody(int start, int line)
            {
                m_func->loops.push_back(Loop{ start, {} });
                block();
                emit(Op::Jump, line, start);
            }

            void endLoop()
            {
                for (int at : m_func->loops.back().breaks) patch(at);
                m_func->loops.pop_back();
            }

            void whileStatement()
            {
                const int line = advance().line;
                const int start = here();
                expression();
                const int exit = emit(Op::JumpIfFalse, line);
                loopBody(start, line);
                patch(exit);
                endLoop();
            }

            void forStatement()
            {
                const int line = advance().line;
                if (check(Tok::LParen)) fail("pętlę 'for' pisze się tak: for i in range(10) { }");
                const Token name = expect(Tok::Name, "nazwy zmiennej po 'for'");
                expect(Tok::In, "'in'");
                beginScope();
                expression();
                const int items = addLocal("", line);
                addLocal("", line); // licznik
                emit(Op::IterPrep, line, items);
                const int start = here();
                const int next = emit(Op::IterNext, line, items);
                m_func->loops.push_back(Loop{ start, {} });
                beginScope(); // nowa zmienna w każdym obiegu
                const int variable = addLocal(name.text, name.line);
                defineLocal(variable, line);
                block();
                endScope();
                emit(Op::Jump, line, start);
                proto().code[next].b = here();
                endLoop();
                endScope();
            }

            void returnStatement()
            {
                const Token& keyword = advance();
                const int line = keyword.line;
                if (!m_func->parent) failAt(line, "'return' poza funkcją");
                if (check(Tok::RBrace) || check(Tok::Semicolon) || check(Tok::End) || peek().newlineBefore)
                    emit(Op::Nil, line);
                else
                    expression();
                emit(Op::Return, line);
            }

            void jumpStatement()
            {
                const Token keyword = advance();
                if (m_func->loops.empty()) failAt(keyword.line, "'" + keyword.text + "' poza pętlą");
                Loop& loop = m_func->loops.back();
                if (keyword.type == Tok::Break) loop.breaks.push_back(emit(Op::Jump, keyword.line));
                else emit(Op::Jump, keyword.line, loop.start);
            }

            static bool isAssign(Tok t) { return t >= Tok::Assign && t <= Tok::SlashAssign; }

            void expressionStatement()
            {
                const int line = peek().line;
                const std::size_t first = m_pos;
                const Tok t = peek().type;
                if (t != Tok::Name && t != Tok::LParen && t != Tok::Func)
                {
                    // zwykłe wyrażenie: sparsuj, aby zgłosić trafny błąd
                    if (t == Tok::Minus && m_tokens[first + 1].type == Tok::Minus)
                        failAt(line, "to wyrażenie nic nie robi (komentarz zaczyna się od '//')");
                    expression();
                    if (isAssign(peek().type)) fail("nie można przypisać do tego wyrażenia");
                    failAt(line, "to wyrażenie nic nie robi (brakuje przypisania lub wywołania?)");
                }
                const Suffix suffix = postfix();
                if (isAssign(peek().type))
                {
                    assignment(suffix);
                    return;
                }
                if (!suffix.call)
                {
                    // być może dalej jest operator, np. 'a + 1'
                    std::string hint = t == Tok::Name ? foreignHint(m_tokens[first].text) : std::string();
                    if (check(Tok::Colon)) hint = "pola i metody oddziela się kropką, np. self.destroy()";
                    if (hint.empty()) hint = "brakuje przypisania lub wywołania?";
                    m_pos = first;
                    failAt(line, "to wyrażenie nic nie robi (" + hint + ")");
                }
                emit(Op::Pop, line);
            }

            void assignment(const Suffix& suffix)
            {
                if (suffix.target == Target::None) fail("nie można przypisać do tego wyrażenia");
                const Token op = advance();
                Op math = Op::Nop;
                if (op.type == Tok::PlusAssign) math = Op::Add;
                else if (op.type == Tok::MinusAssign) math = Op::Sub;
                else if (op.type == Tok::StarAssign) math = Op::Mul;
                else if (op.type == Tok::SlashAssign) math = Op::Div;

                // ostatnia instrukcja to odczyt celu; zamieniamy go na zapis
                const Instr read = proto().code.back();
                proto().code.pop_back();
                if (suffix.target == Target::Local) m_func->locals[read.a].uses.pop_back();

                if (math != Op::Nop)
                {
                    // obiekt (i indeks) są już na stosie: powiel je, by obliczyć tylko raz
                    if (suffix.target == Target::Member) emit(Op::Dup, op.line);
                    if (suffix.target == Target::Index) emit(Op::Dup2, op.line);
                    const int at = emit(read.op, read.line, read.a, read.b);
                    if (suffix.target == Target::Local) m_func->locals[read.a].uses.push_back(at);
                }
                expression();
                if (math != Op::Nop) emit(math, op.line);

                switch (suffix.target)
                {
                case Target::Local: m_func->locals[read.a].uses.push_back(emit(Op::StoreLocal, op.line, read.a, 0)); break;
                case Target::Upvalue: emit(Op::StoreUp, op.line, read.a); break;
                case Target::Global: emit(Op::StoreGlobal, op.line, read.a); break;
                case Target::Member: emit(Op::SetMember, op.line, read.a); break;
                case Target::Index: emit(Op::SetIndex, op.line); break;
                case Target::None: break;
                }
                if (isAssign(peek().type)) fail("przypisanie nie jest wyrażeniem i nie można go łączyć");
            }

            // --- wyrażenia ---
            static int precedence(Tok t)
            {
                switch (t)
                {
                case Tok::Or: return 1;
                case Tok::And: return 2;
                case Tok::Eq:
                case Tok::Ne: return 3;
                case Tok::Lt:
                case Tok::Le:
                case Tok::Gt:
                case Tok::Ge: return 4;
                case Tok::Plus:
                case Tok::Minus: return 5;
                case Tok::Star:
                case Tok::Slash:
                case Tok::Percent: return 6;
                default: return 0;
                }
            }

            static Op binaryOp(Tok t)
            {
                switch (t)
                {
                case Tok::Eq: return Op::Eq;
                case Tok::Ne: return Op::Ne;
                case Tok::Lt: return Op::Lt;
                case Tok::Le: return Op::Le;
                case Tok::Gt: return Op::Gt;
                case Tok::Ge: return Op::Ge;
                case Tok::Plus: return Op::Add;
                case Tok::Minus: return Op::Sub;
                case Tok::Star: return Op::Mul;
                case Tok::Slash: return Op::Div;
                default: return Op::Mod;
                }
            }

            void expression() { binary(1); }

            void binary(int minimum)
            {
                unary();
                while (true)
                {
                    const int level = precedence(peek().type);
                    if (level < minimum) break;
                    const Token op = advance();
                    if (op.type == Tok::And || op.type == Tok::Or)
                    {
                        const int jump = emit(op.type == Tok::And ? Op::AndJump : Op::OrJump, op.line);
                        binary(level + 1);
                        patch(jump);
                    }
                    else
                    {
                        binary(level + 1);
                        emit(binaryOp(op.type), op.line);
                    }
                }
            }

            void unary()
            {
                Nesting nesting(*this);
                if (check(Tok::Minus) || check(Tok::Not))
                {
                    const Token op = advance();
                    unary();
                    emit(op.type == Tok::Minus ? Op::Neg : Op::Not, op.line);
                    return;
                }
                postfix();
            }

            // czy '(' / '[' należy do poprzedniego wyrażenia
            bool continues() const { return m_brackets > 0 || !peek().newlineBefore; }

            Suffix postfix()
            {
                Suffix suffix;
                int nameConstant = -1; // nazwa wywoływanej funkcji (do komunikatów)
                primary(suffix, nameConstant);
                while (true)
                {
                    if (check(Tok::Dot))
                    {
                        advance();
                        if (check(Tok::Dot)) fail("nieoczekiwane '..' (napisy łączy się znakiem '+')");
                        if (!check(Tok::Name) && !isKeyword(peek().type)) fail("oczekiwano nazwy pola po '.', a jest " + describe(peek()));
                        const Token name = advance();
                        nameConstant = stringConstant(name.text);
                        emit(Op::GetMember, name.line, nameConstant);
                        suffix = { Target::Member, false };
                    }
                    else if (check(Tok::LBracket) && continues())
                    {
                        const int line = advance().line;
                        ++m_brackets;
                        expression();
                        closeBracket(Tok::RBracket, "']'", line);
                        emit(Op::GetIndex, line);
                        nameConstant = -1;
                        suffix = { Target::Index, false };
                    }
                    else if (check(Tok::LParen) && continues())
                    {
                        const int line = advance().line;
                        ++m_brackets;
                        int count = 0;
                        while (!check(Tok::RParen))
                        {
                            expression();
                            ++count;
                            if (!match(Tok::Comma)) break;
                        }
                        closeBracket(Tok::RParen, "')' lub ','", line);
                        emit(Op::Call, line, count, nameConstant);
                        nameConstant = -1;
                        suffix = { Target::None, true };
                    }
                    else break;
                }
                return suffix;
            }

            void primary(Suffix& suffix, int& nameConstant)
            {
                const Token& t = peek();
                const int line = t.line;
                switch (t.type)
                {
                case Tok::Number: emit(Op::Const, line, constant(Value(t.number))); advance(); break;
                case Tok::String: emit(Op::Const, line, stringConstant(t.text)); advance(); break;
                case Tok::True: emit(Op::True, line); advance(); break;
                case Tok::False: emit(Op::False, line); advance(); break;
                case Tok::Nil: emit(Op::Nil, line); advance(); break;
                case Tok::Name:
                {
                    const std::string name = advance().text;
                    int operand = 0;
                    suffix.target = emitLoad(name, line, operand);
                    nameConstant = stringConstant(name);
                    break;
                }
                case Tok::LParen:
                    advance();
                    ++m_brackets;
                    expression();
                    closeBracket(Tok::RParen, "')'", line);
                    break;
                case Tok::LBracket:
                {
                    advance();
                    ++m_brackets;
                    int count = 0;
                    while (!check(Tok::RBracket))
                    {
                        expression();
                        ++count;
                        if (!match(Tok::Comma)) break;
                    }
                    closeBracket(Tok::RBracket, "']' lub ','", line);
                    emit(Op::MakeList, line, count);
                    break;
                }
                case Tok::LBrace:
                {
                    advance();
                    ++m_brackets;
                    int count = 0;
                    while (!check(Tok::RBrace))
                    {
                        if (!check(Tok::Name) && !check(Tok::String) && !isKeyword(peek().type))
                            fail("oczekiwano klucza mapy (nazwy lub napisu), a jest " + describe(peek()));
                        const Token key = advance();
                        emit(Op::Const, key.line, stringConstant(key.text));
                        expect(Tok::Colon, "':' po kluczu mapy");
                        expression();
                        ++count;
                        if (!match(Tok::Comma)) break;
                    }
                    closeBracket(Tok::RBrace, "'}' lub ','", line);
                    emit(Op::MakeMap, line, count);
                    break;
                }
                case Tok::Func:
                    advance();
                    if (check(Tok::Name)) fail("funkcja w wyrażeniu nie może mieć nazwy");
                    emitClosure(functionBody("", line), line);
                    break;
                default:
                    fail("oczekiwano wyrażenia, a jest " + describe(t));
                }
            }
        };
    }

    std::shared_ptr<const Program> compileProgram(const std::string& source, const std::string& file, Error& error)
    {
        try
        {
            Compiler compiler(tokenize(source), file);
            return compiler.run();
        }
        catch (const CompileError& e)
        {
            error = Error{ file, e.line, e.message };
        }
        catch (const std::exception& e)
        {
            error = Error{ file, 0, std::string("nie można skompilować skryptu: ") + e.what() };
        }
        return nullptr;
    }
}
