// Maszyna wirtualna (stosowa) i publiczny interfejs Engine.
// Wywołania skrypt -> skrypt nie używają stosu C++ (ramki są na stercie).
#include "internal.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <new>

namespace wn::script
{
    void Runtime::limitError() const
    {
        throw ScriptError("przekroczono limit instrukcji (" + std::to_string(limit) +
                          ") w jednym wywołaniu; czy pętla lub rekurencja kiedyś się kończy?");
    }

    void Runtime::charge(std::size_t steps)
    {
        budget -= static_cast<long long>(steps);
        if (budget < 0) limitError();
    }

    namespace
    {
        Value callNative(const NativePtr& native, std::vector<Value>& args)
        {
            if (!native || !native->fn) throw ScriptError("pusta funkcja natywna");
            try
            {
                return native->fn(args);
            }
            catch (const ScriptError&) { throw; }
            catch (const std::bad_alloc&) { throw ScriptError("brak pamięci"); }
            catch (const std::bad_variant_access&)
            {
                throw ScriptError("zły typ argumentu funkcji '" + native->name + "'");
            }
            catch (const std::exception& e)
            {
                throw ScriptError("błąd w funkcji '" + native->name + "': " + e.what());
            }
            catch (...) { throw ScriptError("nieznany błąd w funkcji '" + native->name + "'"); }
        }

        template <class Fn>
        auto guardHost(Fn&& fn) -> decltype(fn())
        {
            try { return fn(); }
            catch (const ScriptError&) { throw; }
            catch (const std::bad_alloc&) { throw ScriptError("brak pamięci"); }
            catch (const std::exception& e) { throw ScriptError(std::string("błąd obiektu: ") + e.what()); }
            catch (...) { throw ScriptError("nieznany błąd obiektu"); }
        }

        long long listIndex(const Value& key, std::size_t size)
        {
            if (!key.isNumber()) throw ScriptError(std::string("indeks musi być liczbą, a jest: ") + polishType(key));
            const double d = key.asNumber();
            if (d != std::floor(d)) throw ScriptError("indeks musi być liczbą całkowitą, a jest " + formatNumber(d));
            const double n = static_cast<double>(size);
            if (!(d >= -n && d < n))
                throw ScriptError("indeks " + formatNumber(d) + " poza zakresem (długość " + std::to_string(size) + ")");
            return static_cast<long long>(d < 0 ? d + n : d);
        }

        const std::string& mapKey(const Value& key)
        {
            if (!key.isString()) throw ScriptError(std::string("klucz mapy musi być napisem, a jest: ") + polishType(key));
            return key.asString();
        }

        struct Frame
        {
            std::shared_ptr<Closure> closure;
            const Proto* proto = nullptr;
            std::size_t ip = 0;
            std::size_t base = 0;
            std::vector<std::shared_ptr<Cell>> cells;
        };

        // Jedno wykonanie rozpoczęte przez gospodarza (zagnieżdżone mają własne stosy)
        class Thread
        {
        public:
            explicit Thread(Runtime& runtime) : rt(runtime), heap(*runtime.heap) {}
            ~Thread() { rt.frames -= static_cast<int>(frames.size()); }

            bool run(std::shared_ptr<Closure> closure, std::vector<Value>& args, Value& result, Error& error)
            {
                const Proto& entry = *closure->proto;
                const std::string file = entry.file;
                const int line = entry.line;
                try
                {
                    stack.reserve(64);
                    stack.emplace_back(); // miejsce wywoływanej funkcji
                    for (Value& arg : args) stack.push_back(std::move(arg));
                    enter(std::move(closure), static_cast<int>(args.size()));
                    result = loop();
                    return true;
                }
                catch (const ScriptError& e) { fail(error, file, line, e.what()); }
                catch (const std::bad_alloc&) { fail(error, file, line, "brak pamięci"); }
                catch (const std::exception& e) { fail(error, file, line, std::string("błąd wewnętrzny: ") + e.what()); }
                return false;
            }

        private:
            Runtime& rt;
            Heap& heap;
            std::vector<Value> stack;
            std::vector<Frame> frames;

            void fail(Error& error, const std::string& file, int line, const std::string& message)
            {
                if (!frames.empty())
                {
                    const Frame& f = frames.back();
                    error = Error{ f.proto->file, f.ip ? f.proto->code[f.ip - 1].line : f.proto->line, message };
                }
                else error = Error{ file, line, message };
            }

            // na stosie: funkcja, argumenty
            void enter(std::shared_ptr<Closure> closure, int argc)
            {
                const Proto* proto = closure->proto.get();
                if (argc > proto->numParams)
                    throw ScriptError("za dużo argumentów: funkcja " +
                                      (proto->name.empty() ? std::string() : "'" + proto->name + "' ") + "przyjmuje " +
                                      std::to_string(proto->numParams) + ", a dostała " + std::to_string(argc));
                if (rt.frames >= kMaxCallDepth)
                    throw ScriptError("zbyt głęboka rekurencja (limit " + std::to_string(kMaxCallDepth) + " wywołań)");
                rt.charge(static_cast<std::size_t>(proto->numSlots + proto->numCells) / 8);
                Frame frame;
                frame.proto = proto;
                frame.base = stack.size() - static_cast<std::size_t>(argc);
                frame.cells.resize(static_cast<std::size_t>(proto->numCells));
                frame.closure = std::move(closure);
                stack.resize(frame.base + static_cast<std::size_t>(proto->numSlots));
                frames.push_back(std::move(frame));
                ++rt.frames;
            }

            Value pop()
            {
                Value v = std::move(stack.back());
                stack.pop_back();
                return v;
            }

            void push(Value v) { stack.push_back(std::move(v)); }

            void pushAdopted(Value v)
            {
                heap.adopt(v);
                push(std::move(v));
            }

            std::string text(const Value& v)
            {
                std::string s = v.toString();
                rt.charge(s.size() / kBytesPerStep);
                return s;
            }

            void add()
            {
                Value b = pop();
                Value& a = stack.back();
                if (a.isNumber() && b.isNumber()) a = Value(a.asNumber() + b.asNumber());
                else if (a.isString() || b.isString())
                {
                    std::string left = text(a);
                    const std::string right = text(b);
                    if (left.size() + right.size() > kMaxString) throw ScriptError("napis jest zbyt długi");
                    left += right;
                    rt.charge(left.size() / kBytesPerStep);
                    heap.addPressure(left.size() / kBytesPerStep);
                    a = Value(std::move(left));
                }
                else
                    throw ScriptError(std::string("nie można dodać: ") + polishType(a) + " + " + polishType(b));
            }

            void arithmetic(Op op)
            {
                const Value b = pop();
                Value& a = stack.back();
                const char* sign = op == Op::Sub ? "-" : op == Op::Mul ? "*" : op == Op::Div ? "/" : "%";
                if (!a.isNumber() || !b.isNumber())
                    throw ScriptError(std::string("działanie '") + sign + "' wymaga liczb, a jest: " + polishType(a) + " " +
                                      sign + " " + polishType(b));
                const double x = a.asNumber(), y = b.asNumber();
                if (op == Op::Sub) a = Value(x - y);
                else if (op == Op::Mul) a = Value(x * y);
                else
                {
                    if (y == 0) throw ScriptError(op == Op::Div ? "dzielenie przez zero" : "modulo przez zero");
                    a = Value(op == Op::Div ? x / y : std::fmod(x, y));
                }
            }

            void compare(Op op)
            {
                const Value b = pop();
                Value& a = stack.back();
                bool r = false;
                if (a.isNumber() && b.isNumber())
                {
                    const double x = a.asNumber(), y = b.asNumber();
                    r = op == Op::Lt ? x < y : op == Op::Le ? x <= y : op == Op::Gt ? x > y : x >= y;
                }
                else if (a.isString() && b.isString())
                {
                    rt.charge(std::min(a.asString().size(), b.asString().size()) / kBytesPerStep);
                    const int c = a.asString().compare(b.asString());
                    r = op == Op::Lt ? c < 0 : op == Op::Le ? c <= 0 : op == Op::Gt ? c > 0 : c >= 0;
                }
                else
                    throw ScriptError(std::string("nie można porównać: ") + polishType(a) + " i " + polishType(b));
                a = Value(r);
            }

            Value getMember(const Value& object, const Value& key)
            {
                if (object.isMap())
                {
                    const std::string& name = mapKey(key);
                    const auto it = object.asMap()->find(name);
                    return it == object.asMap()->end() ? Value() : it->second;
                }
                if (object.isHost() && object.asHost())
                {
                    const std::string& name = hostField(key);
                    return guardHost([&] { return object.asHost()->get(name); });
                }
                if (key.isString())
                    throw ScriptError("próba odczytu pola '" + key.asString() + "' z wartości typu: " + polishType(object));
                throw ScriptError(std::string("nie można indeksować wartości typu: ") + polishType(object));
            }

            static const char* nameHint(const std::string& name)
            {
                if (name == "null" || name == "None" || name == "undefined" || name == "NULL") return " (pusta wartość to 'nil')";
                if (name == "True") return " (pisze się 'true')";
                if (name == "False") return " (pisze się 'false')";
                if (name == "this") return " (obiekt skryptu to 'self')";
                return "";
            }

            static const std::string& hostField(const Value& key)
            {
                if (!key.isString()) throw ScriptError(std::string("nazwa pola obiektu musi być napisem, a jest: ") + polishType(key));
                return key.asString();
            }

            void setMember(const Value& object, const Value& key, Value value)
            {
                if (object.isMap())
                {
                    const std::string& name = mapKey(key);
                    Map& map = *object.asMap();
                    const auto it = map.find(name);
                    if (it != map.end()) it->second = std::move(value);
                    else
                    {
                        if (map.size() >= kMaxItems) throw ScriptError("mapa jest zbyt duża");
                        map.emplace(name, std::move(value));
                        heap.addPressure(1);
                    }
                    return;
                }
                if (object.isHost() && object.asHost())
                {
                    const std::string& name = hostField(key);
                    guardHost([&] { object.asHost()->set(name, value); });
                    return;
                }
                if (key.isString())
                    throw ScriptError("próba zapisu pola '" + key.asString() + "' w wartości typu: " + polishType(object));
                throw ScriptError(std::string("nie można indeksować wartości typu: ") + polishType(object));
            }

            Value getIndex(const Value& object, const Value& key)
            {
                if (object.isList())
                {
                    const List& list = *object.asList();
                    return list[static_cast<std::size_t>(listIndex(key, list.size()))];
                }
                if (object.isString())
                {
                    const std::string& s = object.asString();
                    rt.charge(s.size() / kBytesPerStep);
                    long long index = listIndex(key, utf8Length(s));
                    std::size_t at = 0;
                    while (index-- > 0) at += utf8CharSize(s, at);
                    return Value(s.substr(at, utf8CharSize(s, at)));
                }
                return getMember(object, key);
            }

            void setIndex(const Value& object, const Value& key, Value value)
            {
                if (object.isList())
                {
                    List& list = *object.asList();
                    list[static_cast<std::size_t>(listIndex(key, list.size()))] = std::move(value);
                    return;
                }
                if (object.isString()) throw ScriptError("napisów nie można zmieniać przez indeks");
                setMember(object, key, std::move(value));
            }

            Value snapshot(const Value& source)
            {
                auto items = std::make_shared<List>();
                if (source.isList()) *items = *source.asList();
                else if (source.isMap())
                {
                    items->reserve(source.asMap()->size());
                    for (const auto& entry : *source.asMap()) items->emplace_back(entry.first);
                }
                else if (source.isString())
                {
                    const std::string& s = source.asString();
                    for (std::size_t i = 0; i < s.size();)
                    {
                        const std::size_t size = utf8CharSize(s, i);
                        rt.charge(1);
                        items->emplace_back(s.substr(i, size));
                        i += size;
                    }
                }
                else
                    throw ScriptError(std::string("pętla 'for' wymaga listy, napisu lub mapy, a jest: ") + polishType(source));
                rt.charge(items->size());
                heap.addPressure(items->size() / 4);
                return Value(std::move(items));
            }

            Value loop()
            {
                while (true)
                {
                    if (heap.wantsCollect()) heap.collect();
                    Frame& f = frames.back();
                    const Instr in = f.proto->code[f.ip++];
                    if (--rt.budget < 0) rt.limitError();
                    const std::size_t a = static_cast<std::size_t>(in.a);
                    switch (in.op)
                    {
                    case Op::Nop: break;
                    case Op::Const: push(f.proto->constants[a]); break;
                    case Op::Nil: push(Value()); break;
                    case Op::True: push(Value(true)); break;
                    case Op::False: push(Value(false)); break;
                    case Op::Pop: stack.pop_back(); break;
                    case Op::Dup: push(Value(stack.back())); break;
                    case Op::Dup2:
                    {
                        Value x = stack[stack.size() - 2];
                        Value y = stack.back();
                        push(std::move(x));
                        push(std::move(y));
                        break;
                    }
                    case Op::LoadLocal: push(Value(stack[f.base + a])); break;
                    case Op::StoreLocal: stack[f.base + a] = std::move(stack.back()); stack.pop_back(); break;
                    case Op::LoadCell: push(f.cells[a]->value); break;
                    case Op::StoreCell: f.cells[a]->value = pop(); break;
                    case Op::DefCell:
                        f.cells[a] = std::make_shared<Cell>();
                        f.cells[a]->value = pop();
                        heap.adoptCell(f.cells[a]);
                        break;
                    case Op::BoxParam:
                    {
                        auto cell = std::make_shared<Cell>();
                        cell->value = std::move(stack[f.base + a]);
                        stack[f.base + a] = Value();
                        heap.adoptCell(cell);
                        f.cells[static_cast<std::size_t>(in.b)] = std::move(cell);
                        break;
                    }
                    case Op::LoadUp: push(f.closure->upvalues[a]->value); break;
                    case Op::StoreUp: f.closure->upvalues[a]->value = pop(); break;
                    case Op::LoadGlobal:
                    {
                        const std::string& name = f.proto->constants[a].asString();
                        const auto& vars = f.closure->env->vars;
                        const auto own = vars.find(name);
                        if (own != vars.end()) { push(own->second); break; }
                        const auto shared = rt.globals.find(name);
                        if (shared == rt.globals.end()) throw ScriptError("nieznana nazwa '" + name + "'" + nameHint(name));
                        pushAdopted(shared->second);
                        break;
                    }
                    case Op::StoreGlobal:
                    {
                        const std::string& name = f.proto->constants[a].asString();
                        auto& vars = f.closure->env->vars;
                        const auto own = vars.find(name);
                        if (own == vars.end())
                        {
                            if (rt.globals.count(name))
                                throw ScriptError("nie można przypisać do wbudowanej nazwy '" + name + "'");
                            throw ScriptError("przypisanie do niezadeklarowanej zmiennej '" + name + "' (użyj 'var')");
                        }
                        own->second = pop();
                        break;
                    }
                    case Op::DefGlobal:
                        f.closure->env->vars[f.proto->constants[a].asString()] = pop();
                        break;
                    case Op::Add: add(); break;
                    case Op::Sub:
                    case Op::Mul:
                    case Op::Div:
                    case Op::Mod: arithmetic(in.op); break;
                    case Op::Neg:
                    {
                        Value& v = stack.back();
                        if (!v.isNumber()) throw ScriptError(std::string("minus wymaga liczby, a jest: ") + polishType(v));
                        v = Value(-v.asNumber());
                        break;
                    }
                    case Op::Not: stack.back() = Value(!stack.back().truthy()); break;
                    case Op::Eq:
                    case Op::Ne:
                    {
                        const Value b = pop();
                        Value& v = stack.back();
                        if (v.isString() && b.isString()) rt.charge(v.asString().size() / kBytesPerStep);
                        v = Value(v.equals(b) == (in.op == Op::Eq));
                        break;
                    }
                    case Op::Lt:
                    case Op::Le:
                    case Op::Gt:
                    case Op::Ge: compare(in.op); break;
                    case Op::Jump: f.ip = a; break;
                    case Op::JumpIfFalse:
                        if (!pop().truthy()) f.ip = a;
                        break;
                    case Op::AndJump:
                        if (!stack.back().truthy()) f.ip = a;
                        else stack.pop_back();
                        break;
                    case Op::OrJump:
                        if (stack.back().truthy()) f.ip = a;
                        else stack.pop_back();
                        break;
                    case Op::MakeList:
                    {
                        auto list = std::make_shared<List>();
                        list->reserve(a);
                        for (std::size_t i = stack.size() - a; i < stack.size(); ++i) list->push_back(std::move(stack[i]));
                        stack.resize(stack.size() - a);
                        heap.addPressure(a / 4);
                        pushAdopted(Value(std::move(list)));
                        break;
                    }
                    case Op::MakeMap:
                    {
                        auto map = std::make_shared<Map>();
                        for (std::size_t i = stack.size() - a * 2; i < stack.size(); i += 2)
                            (*map)[stack[i].asString()] = std::move(stack[i + 1]);
                        stack.resize(stack.size() - a * 2);
                        heap.addPressure(a / 4);
                        pushAdopted(Value(std::move(map)));
                        break;
                    }
                    case Op::GetMember:
                    {
                        const Value object = pop();
                        pushAdopted(getMember(object, f.proto->constants[a]));
                        break;
                    }
                    case Op::SetMember:
                    {
                        Value value = pop();
                        const Value object = pop();
                        // host.set może wywołać skrypt, ale w osobnym wątku, więc 'f' pozostaje ważne
                        setMember(object, f.proto->constants[a], std::move(value));
                        break;
                    }
                    case Op::GetIndex:
                    {
                        const Value key = pop();
                        const Value object = pop();
                        pushAdopted(getIndex(object, key));
                        break;
                    }
                    case Op::SetIndex:
                    {
                        Value value = pop();
                        const Value key = pop();
                        const Value object = pop();
                        setIndex(object, key, std::move(value));
                        break;
                    }
                    case Op::Call:
                    {
                        const std::size_t at = stack.size() - a - 1;
                        const Value& callee = stack[at];
                        if (callee.type() == Type::Function)
                        {
                            auto closure = std::dynamic_pointer_cast<Closure>(callee.asFunction());
                            if (!closure) throw ScriptError("nieprawidłowa funkcja");
                            enter(std::move(closure), in.a); // unieważnia 'f'
                        }
                        else if (callee.type() == Type::Native)
                        {
                            const NativePtr native = callee.asNative();
                            std::vector<Value> args;
                            args.reserve(a);
                            for (std::size_t i = at + 1; i < stack.size(); ++i) args.push_back(std::move(stack[i]));
                            stack.resize(at);
                            pushAdopted(callNative(native, args));
                        }
                        else
                        {
                            std::string what = "nie można wywołać wartości typu: " + std::string(polishType(callee));
                            if (in.b >= 0) what += " ('" + f.proto->constants[static_cast<std::size_t>(in.b)].asString() + "')";
                            throw ScriptError(what);
                        }
                        break;
                    }
                    case Op::Closure:
                    {
                        auto closure = std::make_shared<Closure>();
                        closure->proto = f.proto->protos[a];
                        closure->env = f.closure->env;
                        closure->upvalues.reserve(closure->proto->captures.size());
                        for (const Capture& c : closure->proto->captures)
                        {
                            const std::size_t index = static_cast<std::size_t>(c.index);
                            closure->upvalues.push_back(c.fromLocal ? f.cells[index] : f.closure->upvalues[index]);
                        }
                        rt.charge(closure->upvalues.size() / 8);
                        pushAdopted(Value(CallablePtr(std::move(closure))));
                        break;
                    }
                    case Op::Return:
                    {
                        Value result = pop();
                        stack.resize(f.base - 1);
                        frames.pop_back();
                        --rt.frames;
                        if (frames.empty()) return result;
                        push(std::move(result));
                        break;
                    }
                    case Op::IterPrep:
                    {
                        Value items = snapshot(stack.back());
                        stack.pop_back();
                        stack[f.base + a] = std::move(items);
                        stack[f.base + a + 1] = Value(0);
                        break;
                    }
                    case Op::IterNext:
                    {
                        const List& items = *stack[f.base + a].asList();
                        const std::size_t i = static_cast<std::size_t>(stack[f.base + a + 1].asNumber());
                        if (i >= items.size())
                        {
                            stack[f.base + a] = Value();
                            f.ip = static_cast<std::size_t>(in.b);
                            break;
                        }
                        stack[f.base + a + 1] = Value(static_cast<double>(i + 1));
                        Value item = items[i];
                        pushAdopted(std::move(item));
                        break;
                    }
                    }
                }
            }
        };
    }

    struct Engine::Impl
    {
        Runtime rt;

        // Wspólne wejście z programu-gospodarza; 'function' to domknięcie lub funkcja natywna
        bool invoke(const Value& function, std::vector<Value>& args, Value& result, Error& error)
        {
            result = Value();
            std::shared_ptr<Closure> closure;
            if (function.type() == Type::Function) closure = std::dynamic_pointer_cast<Closure>(function.asFunction());
            if (!closure && !(function.type() == Type::Native && function.asNative()))
            {
                error = Error{ "", 0, std::string("nie można wywołać wartości typu: ") + polishType(function) };
                return false;
            }
            const std::string file = closure ? closure->proto->file : std::string();
            const int line = closure ? closure->proto->line : 0;
            if (rt.entries >= kMaxReentry)
            {
                error = Error{ file, line, "zbyt głęboko zagnieżdżone wywołania zwrotne (skrypt i silnik wywołują się nawzajem)" };
                return false;
            }
            if (rt.entries == 0) rt.budget = rt.limit;
            struct Entry
            {
                int& count;
                explicit Entry(int& c) : count(c) { ++count; }
                ~Entry() { --count; }
            } entry(rt.entries);

            try
            {
                for (const Value& arg : args) rt.heap->adopt(arg);
                if (rt.heap->wantsCollect()) rt.heap->collect();
                if (closure)
                {
                    Thread thread(rt);
                    return thread.run(std::move(closure), args, result, error);
                }
                const NativePtr native = function.asNative();
                rt.charge(1);
                result = callNative(native, args);
                rt.heap->adopt(result);
                return true;
            }
            catch (const std::exception& e)
            {
                error = Error{ file, line, e.what() };
                return false;
            }
        }
    };

    Engine::Engine() : m_impl(std::make_unique<Impl>())
    {
        m_impl->rt.print = [](const std::string& text) {
            std::fwrite(text.data(), 1, text.size(), stdout);
            std::fputc('\n', stdout);
            std::fflush(stdout);
        };
        registerBuiltins(m_impl->rt);
    }

    Engine::~Engine()
    {
        m_impl->rt.globals.clear();
        m_impl->rt.heap->collect();
    }

    void Engine::define(const std::string& name, Value value)
    {
        m_impl->rt.heap->adopt(value);
        m_impl->rt.globals[name] = std::move(value);
    }

    std::vector<Error> Engine::undefinedNames(const Program& program, const std::vector<std::string>& extra) const
    {
        std::vector<Error> out;
        std::set<std::string> reported;
        for (const auto& ref : program.globalRefs)
        {
            const std::string& name = ref.first;
            if (program.topNames.count(name) || m_impl->rt.globals.count(name)) continue;
            if (std::find(extra.begin(), extra.end(), name) != extra.end()) continue;
            if (!reported.insert(name).second) continue;
            out.push_back(Error{ program.main ? program.main->file : std::string(), ref.second, "użyto nazwy '" + name + "', której nigdzie nie zdefiniowano (literówka? brakuje 'var'?)" });
        }
        return out;
    }

    void Engine::setPrint(std::function<void(const std::string&)> sink) { m_impl->rt.print = std::move(sink); }

    void Engine::setInstructionLimit(long long limit)
    {
        m_impl->rt.limit = limit > 0 ? limit : kDefaultInstructionLimit;
    }

    std::shared_ptr<const Program> Engine::compile(const std::string& source, const std::string& file, Error& error)
    {
        return compileProgram(source, file, error);
    }

    std::shared_ptr<Instance> Engine::instantiate(std::shared_ptr<const Program> program, const Map& globals, Error& error)
    {
        if (!program)
        {
            error = Error{ "", 0, "brak skompilowanego programu" };
            return nullptr;
        }
        Heap& heap = *m_impl->rt.heap;
        auto instance = std::make_shared<Instance>();
        instance->env = std::make_shared<Env>();
        instance->file = program->main->file;
        instance->heap = m_impl->rt.heap;
        heap.adoptEnv(instance->env);
        for (const auto& [name, value] : globals)
        {
            heap.adopt(value);
            instance->env->vars[name] = value;
        }
        auto makeClosure = [&](const std::shared_ptr<const Proto>& proto) {
            auto closure = std::make_shared<Closure>();
            closure->proto = proto;
            closure->env = instance->env;
            Value value{ CallablePtr(std::move(closure)) };
            heap.adopt(value);
            return value;
        };
        for (const auto& proto : program->functions) instance->env->vars[proto->name] = makeClosure(proto);
        std::vector<Value> args;
        Value result;
        if (!m_impl->invoke(makeClosure(program->main), args, result, error)) return nullptr;
        return instance;
    }

    bool Engine::has(const Instance& instance, const std::string& function) const
    {
        const auto it = instance.env->vars.find(function);
        return it != instance.env->vars.end() && it->second.isCallable();
    }

    std::size_t Engine::parameterCount(const Instance& instance, const std::string& function) const
    {
        const auto it = instance.env->vars.find(function);
        if (it != instance.env->vars.end() && it->second.type() == Type::Function)
            if (const auto* closure = dynamic_cast<const Closure*>(it->second.asFunction().get()))
                return static_cast<std::size_t>(closure->proto->numParams);
        return static_cast<std::size_t>(-1);
    }

    bool Engine::call(Instance& instance, const std::string& function, std::vector<Value> args, Value& result, Error& error)
    {
        const auto it = instance.env->vars.find(function);
        if (it == instance.env->vars.end() || !it->second.isCallable())
        {
            result = Value();
            error = Error{ instance.file, 0, "brak funkcji '" + function + "' w skrypcie" };
            return false;
        }
        const Value target = it->second; // skrypt może nadpisać zmienną podczas wywołania
        return m_impl->invoke(target, args, result, error);
    }

    bool Engine::callValue(const Value& function, std::vector<Value> args, Value& result, Error& error)
    {
        const Value target = function; // 'function' może wskazywać na 'result' lub element modyfikowany przez skrypt
        return m_impl->invoke(target, args, result, error);
    }

    Value Engine::getGlobal(const Instance& instance, const std::string& name) const
    {
        const auto it = instance.env->vars.find(name);
        return it == instance.env->vars.end() ? Value() : it->second;
    }

    void Engine::setGlobal(Instance& instance, const std::string& name, Value value)
    {
        m_impl->rt.heap->adopt(value);
        instance.env->vars[name] = std::move(value);
    }
}
