#pragma once
// Wewnętrzne struktury modułu script: bajtkod, domknięcia, sterta, stan silnika.
#include <wn/script.h>

#include <cstdint>
#include <set>
#include <unordered_map>

namespace wn::script
{
    // Limity chroniące program-gospodarza
    constexpr int kMaxSyntaxDepth = 200;          // zagnieżdżenie w parserze
    constexpr int kMaxCallDepth = 1000;           // ramki wywołań skryptu (łącznie)
    constexpr int kMaxReentry = 64;               // skrypt -> funkcja natywna -> skrypt (stos C++)
    constexpr std::size_t kMaxString = 8u << 20;  // bajty
    constexpr std::size_t kMaxItems = 1000000;    // elementy listy / mapy
    constexpr std::size_t kMaxText = 1u << 20;    // tekst z toString listy / mapy
    constexpr long long kDefaultInstructionLimit = 10000000;
    constexpr std::size_t kBytesPerStep = 32;     // przeliczenie bajtów na "instrukcje"

    enum class Op : std::uint8_t
    {
        Nop, Const, Nil, True, False, Pop, Dup, Dup2,
        LoadLocal, StoreLocal, LoadCell, StoreCell, DefCell, BoxParam,
        LoadUp, StoreUp, LoadGlobal, StoreGlobal, DefGlobal,
        Add, Sub, Mul, Div, Mod, Neg, Not, Eq, Ne, Lt, Le, Gt, Ge,
        Jump, JumpIfFalse, AndJump, OrJump,
        MakeList, MakeMap, GetMember, SetMember, GetIndex, SetIndex,
        Call, Closure, Return, IterPrep, IterNext
    };

    struct Instr
    {
        Op op;
        int a = 0;
        int b = 0;
        int line = 0;
    };

    struct Capture
    {
        bool fromLocal; // true: komórka ramki rodzica, false: upvalue rodzica
        int index;
    };

    struct Proto
    {
        std::string name; // pusta dla funkcji anonimowej
        std::string file;
        int line = 0;
        int numParams = 0;
        int numSlots = 0;
        int numCells = 0;
        std::vector<Instr> code;
        std::vector<Value> constants;
        std::vector<std::shared_ptr<const Proto>> protos;
        std::vector<Capture> captures;
    };

    class Program
    {
    public:
        std::shared_ptr<const Proto> main;
        // funkcje z najwyższego poziomu, definiowane przed wykonaniem kodu
        std::vector<std::shared_ptr<const Proto>> functions;
        // odwołania do nazw spoza funkcji i bloków (zmienne globalne i funkcje silnika) z numerem linii - dla 'check'
        std::vector<std::pair<std::string, int>> globalRefs;
        std::set<std::string> topNames; // zmienne i funkcje zdefiniowane na najwyższym poziomie skryptu
    };

    // nullptr przy błędzie
    std::shared_ptr<const Program> compileProgram(const std::string& source, const std::string& file, Error& error);

    // Zmienne globalne instancji
    struct Env { std::unordered_map<std::string, Value> vars; };
    // Zmienna przechwycona przez domknięcie
    struct Cell { Value value; };

    struct Closure : Callable
    {
        std::shared_ptr<const Proto> proto;
        std::shared_ptr<Env> env;
        std::vector<std::shared_ptr<Cell>> upvalues;
    };

    // Sterta: trzyma mocne odwołania do wszystkich obiektów mogących tworzyć cykle lub głębokie łańcuchy.
    // Zwalnia je dopiero zbieracz, który najpierw opróżnia śmieci (brak rekurencji w destruktorach).
    class Heap
    {
    public:
        void adopt(const Value& value);
        void adoptCell(const std::shared_ptr<Cell>& cell);
        void adoptEnv(const std::shared_ptr<Env>& env);
        void addPressure(std::size_t units) { m_pressure += units; }
        bool wantsCollect() const { return m_pressure > m_threshold; }
        void collect();
        std::size_t size() const { return m_nodes.size(); }

    private:
        enum class Kind { List, Map, Closure, Cell, Env };
        struct Node
        {
            Kind kind;
            std::shared_ptr<void> ptr;
            long refs = 0;
            bool marked = false;
        };
        void insert(Kind kind, std::shared_ptr<void> ptr);
        template <class Visit> static void children(const Node& node, Visit&& visit);

        std::unordered_map<const void*, Node> m_nodes;
        std::vector<const void*> m_fresh; // nowo dodane podczas odkrywania
        bool m_collecting = false;
        std::size_t m_pressure = 0;
        std::size_t m_threshold = 20000;
    };

    class Instance
    {
    public:
        std::shared_ptr<Env> env;
        std::string file;
        std::weak_ptr<Heap> heap;
        ~Instance()
        {
            if (auto h = heap.lock()) h->addPressure(256);
        }
    };

    // Stan wykonania wspólny dla VM i funkcji wbudowanych
    struct Runtime
    {
        std::unordered_map<std::string, Value> globals;
        std::function<void(const std::string&)> print;
        std::shared_ptr<Heap> heap = std::make_shared<Heap>();
        long long limit = kDefaultInstructionLimit;
        long long budget = kDefaultInstructionLimit;
        int entries = 0; // zagnieżdżone wejścia z programu-gospodarza
        int frames = 0;  // ramki skryptu we wszystkich zagnieżdżeniach

        void charge(std::size_t steps);
        [[noreturn]] void limitError() const;
    };

    void registerBuiltins(Runtime& runtime);

    // Pomocnicze
    const char* polishType(const Value& value);
    std::string formatNumber(double value);
    bool parseNumber(const std::string& text, double& out);
    std::size_t utf8Length(const std::string& s);
    // długość znaku zaczynającego się na pozycji i (zawsze >= 1)
    std::size_t utf8CharSize(const std::string& s, std::size_t i);
}
