#pragma once
// WaterScript: własny język skryptowy. Specyfikacja: docs/SCRIPT.md. Implementacja: src/script.
#include <functional>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <variant>
#include <vector>

namespace wn::script
{
    class Value;
    using List = std::vector<Value>;
    using Map = std::map<std::string, Value>;
    using ListPtr = std::shared_ptr<List>;
    using MapPtr = std::shared_ptr<Map>;

    // Rzucany przez funkcje natywne; VM dodaje plik i linię
    struct ScriptError : std::runtime_error { using std::runtime_error::runtime_error; };

    // Obiekt gry widoczny w skrypcie (np. self)
    class HostObject
    {
    public:
        virtual ~HostObject() = default;
        virtual std::string typeName() const = 0;
        virtual Value get(const std::string& name) = 0;                      // nieznane pole: rzuć ScriptError
        virtual void set(const std::string& name, const Value& value) = 0;   // jw.
    };
    using HostPtr = std::shared_ptr<HostObject>;

    // Funkcja ze skryptu; szczegóły należą do implementacji VM
    class Callable { public: virtual ~Callable() = default; };
    using CallablePtr = std::shared_ptr<Callable>;

    using NativeFn = std::function<Value(std::vector<Value>& args)>;
    struct Native { std::string name; NativeFn fn; };
    using NativePtr = std::shared_ptr<Native>;

    enum class Type { Nil, Bool, Number, String, List, Map, Function, Native, Host };

    class Value
    {
    public:
        Value() = default;
        Value(std::nullptr_t) {}
        Value(bool v) : m_data(v) {}
        Value(int v) : m_data(double(v)) {}
        Value(double v) : m_data(v) {}
        Value(const char* v) : m_data(std::make_shared<const std::string>(v)) {}
        Value(std::string v) : m_data(std::make_shared<const std::string>(std::move(v))) {}
        Value(ListPtr v) : m_data(std::move(v)) {}
        Value(MapPtr v) : m_data(std::move(v)) {}
        Value(CallablePtr v) : m_data(std::move(v)) {}
        Value(NativePtr v) : m_data(std::move(v)) {}
        Value(HostPtr v) : m_data(std::move(v)) {}
        static Value native(std::string name, NativeFn fn) { return Value(std::make_shared<Native>(Native{ std::move(name), std::move(fn) })); }
        static Value list(List items = {}) { return Value(std::make_shared<List>(std::move(items))); }
        static Value map(Map items = {}) { return Value(std::make_shared<Map>(std::move(items))); }

        Type type() const { return Type(m_data.index()); }
        bool isNil() const { return type() == Type::Nil; }
        bool isBool() const { return type() == Type::Bool; }
        bool isNumber() const { return type() == Type::Number; }
        bool isString() const { return type() == Type::String; }
        bool isList() const { return type() == Type::List; }
        bool isMap() const { return type() == Type::Map; }
        bool isCallable() const { return type() == Type::Function || type() == Type::Native; }
        bool isHost() const { return type() == Type::Host; }

        // Fałszywe są tylko nil i false
        bool truthy() const { return !isNil() && !(isBool() && !std::get<bool>(m_data)); }
        // Metody as* wymagają właściwego typu (inaczej std::bad_variant_access)
        bool asBool() const { return std::get<bool>(m_data); }
        double asNumber() const { return std::get<double>(m_data); }
        const std::string& asString() const { return *std::get<std::shared_ptr<const std::string>>(m_data); }
        const ListPtr& asList() const { return std::get<ListPtr>(m_data); }
        const MapPtr& asMap() const { return std::get<MapPtr>(m_data); }
        const CallablePtr& asFunction() const { return std::get<CallablePtr>(m_data); }
        const NativePtr& asNative() const { return std::get<NativePtr>(m_data); }
        const HostPtr& asHost() const { return std::get<HostPtr>(m_data); }

        // Zaimplementowane w src/script
        std::string toString() const;        // tak jak print
        const char* typeName() const;        // "nil","bool","number","string","list","map","function","object"
        bool equals(const Value& other) const; // liczby/napisy po wartości, reszta po tożsamości

    private:
        std::variant<std::monostate, bool, double, std::shared_ptr<const std::string>,
                     ListPtr, MapPtr, CallablePtr, NativePtr, HostPtr> m_data;
    };

    struct Error
    {
        std::string file;
        int line = 0; // od 1; 0 = nieznana
        std::string message;
        std::string toString() const { return file + ":" + std::to_string(line) + ": " + message; }
    };

    class Program;  // skompilowany skrypt (niezmienny)
    class Instance; // jedna instancja programu z własnymi zmiennymi globalnymi

    class Engine
    {
    public:
        Engine(); // rejestruje wbudowane funkcje języka (lista w docs/SCRIPT.md)
        ~Engine();
        Engine(const Engine&) = delete;
        Engine& operator=(const Engine&) = delete;

        // Globalne widoczne dla wszystkich instancji (funkcje silnika gry)
        void define(const std::string& name, Value value);
        void setPrint(std::function<void(const std::string&)> sink);
        void setInstructionLimit(long long limit); // na jedno wywołanie; ochrona przed pętlą bez końca

        // nullptr przy błędzie składni
        std::shared_ptr<const Program> compile(const std::string& source, const std::string& file, Error& error);
        // Tworzy instancję: ustawia 'globals' (np. self), potem wykonuje kod na najwyższym poziomie
        std::shared_ptr<Instance> instantiate(std::shared_ptr<const Program> program, const Map& globals, Error& error);

        // Nazwy użyte w skrypcie, których nie ma ani w skrypcie (var/func na najwyższym poziomie), ani wśród globalnych
        // silnika (define) i 'extra' (np. self). Każda taka nazwa zakończyłaby się błędem wykonania.
        std::vector<Error> undefinedNames(const Program& program, const std::vector<std::string>& extra = {}) const;

        bool has(const Instance& instance, const std::string& function) const;
        // Liczba parametrów funkcji ze skryptu; gdy to nie jest funkcja skryptu: największa wartość size_t
        std::size_t parameterCount(const Instance& instance, const std::string& function) const;
        // false przy błędzie wykonania; brak funkcji to błąd
        bool call(Instance& instance, const std::string& function, std::vector<Value> args, Value& result, Error& error);
        // Wywołanie wartości funkcyjnej (np. callback przekazany do funkcji natywnej)
        bool callValue(const Value& function, std::vector<Value> args, Value& result, Error& error);

        Value getGlobal(const Instance& instance, const std::string& name) const; // nil gdy brak
        void setGlobal(Instance& instance, const std::string& name, Value value);

    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };
}
