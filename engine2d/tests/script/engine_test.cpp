// Interfejs gospodarza: globalne, obiekty, funkcje natywne, wywołania zwrotne, pamięć.
#include "script_helpers.h"

#include <stdexcept>

using namespace wn::script;

namespace
{
    struct Thing : HostObject
    {
        static int alive;
        Map fields{ { "x", Value(1) } };
        int gets = 0, sets = 0;
        Thing() { ++alive; }
        ~Thing() override { --alive; }
        std::string typeName() const override { return "Rzecz"; }
        Value get(const std::string& name) override
        {
            ++gets;
            if (name == "boom") throw std::runtime_error("awaria");
            if (name == "double") return Value::native("double", [](std::vector<Value>& a) { return Value(a.at(0).asNumber() * 2); });
            const auto it = fields.find(name);
            if (it == fields.end()) throw ScriptError("obiekt nie ma pola '" + name + "'");
            return it->second;
        }
        void set(const std::string& name, const Value& value) override
        {
            ++sets;
            if (!fields.count(name)) throw ScriptError("nie można ustawić pola '" + name + "'");
            fields[name] = value;
        }
    };
    int Thing::alive = 0;

    bool has(const Error& e, const char* fragment) { return e.message.find(fragment) != std::string::npos; }
}

WN_TEST(host_objects)
{
    t::Fixture f;
    auto thing = std::make_shared<Thing>();
    auto instance = f.load(R"(
var n = 0
func get() { n += 1
  return self }
func go() {
  self.x = self.x + 4
  get().x += 10
  get()["x"] *= 2
  var m = self.double
  print(self, self.x, self["x"], m(21), self.double(2), n)
}
func bad() {
  self.y = 1 }
func bad2() {

  return self.nope }
func bad3() { return self.boom }
func bad4() { self.double("a") }
func bad5() { return self[0] }
)",
                           { { "self", Value(HostPtr(thing)) } });
    CHECK(instance);
    if (!instance) return;
    f.call(*instance, "go");
    CHECK(f.output == "<obiekt Rzecz> 30 30 42 4 2\n");
    CHECK(thing->fields["x"].asNumber() == 30);
    Value r;
    CHECK(!f.engine.call(*instance, "bad", {}, r, f.error));
    CHECK(f.error.line == 13 && has(f.error, "nie można ustawić pola 'y'") && f.error.file == "test.wl");
    CHECK(!f.engine.call(*instance, "bad2", {}, r, f.error));
    CHECK(f.error.line == 16 && has(f.error, "nie ma pola 'nope'"));
    CHECK(!f.engine.call(*instance, "bad3", {}, r, f.error));
    CHECK(f.error.line == 17 && has(f.error, "awaria"));
    CHECK(!f.engine.call(*instance, "bad4", {}, r, f.error));
    CHECK(f.error.line == 18 && has(f.error, "zły typ argumentu funkcji 'double'"));
    CHECK(!f.engine.call(*instance, "bad5", {}, r, f.error));
    CHECK(has(f.error, "nazwa pola"));
}

WN_TEST(natives_and_errors)
{
    t::Fixture f;
    f.engine.define("add", Value::native("add", [](std::vector<Value>& a) { return Value(a.at(0).asNumber() + a.at(1).asNumber()); }));
    f.engine.define("fail", Value::native("fail", [](std::vector<Value>&) -> Value { throw ScriptError("coś poszło źle"); }));
    f.engine.define("crash", Value::native("crash", [](std::vector<Value>&) -> Value { throw std::runtime_error("ups"); }));
    f.engine.define("odd", Value::native("odd", [](std::vector<Value>&) -> Value { throw 5; }));
    auto instance = f.load("var r = add(2, 3)\nfunc a() {\n fail() }\nfunc b() { crash() }\nfunc c() { add(1) }\nfunc d() { odd() }");
    CHECK(instance);
    if (!instance) return;
    CHECK(f.engine.getGlobal(*instance, "r").asNumber() == 5);
    Value r;
    CHECK(!f.engine.call(*instance, "a", {}, r, f.error));
    CHECK(f.error.line == 3 && f.error.message == "coś poszło źle" && f.error.toString() == "test.wl:3: coś poszło źle");
    CHECK(!f.engine.call(*instance, "b", {}, r, f.error));
    CHECK(f.error.line == 4 && has(f.error, "ups") && has(f.error, "crash"));
    CHECK(!f.engine.call(*instance, "c", {}, r, f.error));
    CHECK(f.error.line == 5);
    CHECK(!f.engine.call(*instance, "d", {}, r, f.error));
    CHECK(has(f.error, "nieznany błąd"));
    // natywna wywołana bezpośrednio przez gospodarza
    CHECK(f.engine.callValue(Value::native("n", [](std::vector<Value>&) { return Value(4); }), {}, r, f.error));
    CHECK(r.asNumber() == 4);
    CHECK(!f.engine.callValue(Value(3), {}, r, f.error));
    CHECK(has(f.error, "nie można wywołać"));
}

WN_TEST(globals_instances_and_calls)
{
    t::Fixture f;
    f.engine.define("shared", Value::map());
    Error error;
    auto program = f.engine.compile("var n = start_value\nfunc inc(by) { n += by\n shared.last = n\n return n }\nvar notfunc = 3", "a/b.wl", error);
    CHECK(program);
    auto a = f.engine.instantiate(program, { { "start_value", Value(10) } }, error);
    auto b = f.engine.instantiate(program, { { "start_value", Value(20) } }, error);
    CHECK(a && b);
    if (!a || !b) return;
    CHECK(f.call(*a, "inc", { Value(1) }).asNumber() == 11);
    CHECK(f.call(*b, "inc", { Value(2) }).asNumber() == 22);
    CHECK(f.call(*a, "inc", { Value(1) }).asNumber() == 12);
    CHECK(f.engine.getGlobal(*a, "n").asNumber() == 12);
    CHECK(f.engine.getGlobal(*b, "n").asNumber() == 22);
    CHECK(f.engine.getGlobal(*b, "zzz").isNil());
    f.engine.setGlobal(*b, "n", Value(100));
    CHECK(f.call(*b, "inc", { Value(1) }).asNumber() == 101);
    CHECK(f.engine.has(*a, "inc"));
    CHECK(!f.engine.has(*a, "notfunc"));
    CHECK(!f.engine.has(*a, "update"));
    CHECK(!f.engine.has(*a, "print"));
    Value r;
    CHECK(!f.engine.call(*a, "update", {}, r, error));
    CHECK(error.file == "a/b.wl" && has(error, "brak funkcji 'update'"));
    CHECK(!f.engine.call(*a, "inc", { Value(1), Value(2) }, r, error));
    CHECK(error.line == 2 && has(error, "za dużo argumentów"));
    CHECK(!f.engine.compile("\nvar = 1", "x.wl", error));
    CHECK(error.file == "x.wl" && error.line == 2);
    CHECK(!f.engine.instantiate(nullptr, {}, error));
    auto failing = f.engine.compile("\nvar a = 1 / 0", "z.wl", error);
    CHECK(!f.engine.instantiate(failing, {}, error));
    CHECK(error.file == "z.wl" && error.line == 2);
}

WN_TEST(error_file_follows_function)
{
    t::Fixture f;
    Error error;
    auto lib = f.engine.compile("func boom() {\n\n return 1 / 0 }", "lib.wl", error);
    auto libInstance = f.engine.instantiate(lib, {}, error);
    CHECK(libInstance);
    if (!libInstance) return;
    auto main = f.engine.compile("func go() { other() }", "main.wl", error);
    auto instance = f.engine.instantiate(main, { { "other", f.engine.getGlobal(*libInstance, "boom") } }, error);
    Value r;
    CHECK(!f.engine.call(*instance, "go", {}, r, error));
    CHECK(error.file == "lib.wl" && error.line == 3);
}

WN_TEST(reentrancy)
{
    t::Fixture f;
    Engine& engine = f.engine;
    // apply(f, x): natywna wywołuje funkcję skryptu i przekazuje błąd dalej
    engine.define("apply", Value::native("apply", [&engine](std::vector<Value>& a) {
        Value result;
        Error error;
        std::vector<Value> args(a.begin() + 1, a.end());
        if (!engine.callValue(a.at(0), args, result, error)) throw ScriptError(error.toString());
        return result;
    }));
    auto instance = f.load(R"(
var total = 0
func sum(n) {
  if n == 0 { return 0 }
  var local = n
  var add = func(v) { total += 1
    return v + local }
  return apply(add, apply(sum, n - 1))
}
func deep(n) { return apply(deep, n + 1) }
func inner() {
  return nil + 1
}
func outer() {
  apply(inner)
}
func many() {
  var s = 0
  for i in range(1000) { s += apply(func(v) { return v }, i) }
  return s
}
)");
    CHECK(instance);
    if (!instance) return;
    CHECK(f.call(*instance, "sum", { Value(20) }).asNumber() == 210);
    CHECK(f.call(*instance, "many").asNumber() == 499500);
    Value r;
    CHECK(!engine.call(*instance, "deep", { Value(0) }, r, f.error));
    CHECK(has(f.error, "zagnieżdżone wywołania zwrotne"));
    CHECK(f.error.message.size() < 20000);
    CHECK(!engine.call(*instance, "outer", {}, r, f.error));
    CHECK(f.error.line == 15 && has(f.error, "test.wl:12:"));
    // po błędach silnik działa dalej
    CHECK(f.call(*instance, "sum", { Value(3) }).asNumber() == 6);
}

WN_TEST(instruction_budget_is_shared_with_callbacks)
{
    t::Fixture f;
    Engine& engine = f.engine;
    engine.setInstructionLimit(100000);
    int failures = 0;
    // natywna połyka błędy wywołań zwrotnych
    engine.define("quiet", Value::native("quiet", [&](std::vector<Value>& a) {
        Value result;
        Error error;
        if (!engine.callValue(a.at(0), {}, result, error)) ++failures;
        return Value();
    }));
    auto instance = f.load("func spin() { while true {} }\nfunc many() { while true { quiet(spin) } }\n"
                           "func tree() { quiet(tree)\n quiet(tree) }\nfunc work() { for i in range(1000) {} }");
    CHECK(instance);
    if (!instance) return;
    Value r;
    CHECK(!engine.call(*instance, "many", {}, r, f.error));
    CHECK(has(f.error, "limit instrukcji (100000)"));
    CHECK(!engine.call(*instance, "tree", {}, r, f.error));
    CHECK(failures > 0);
    // każde nowe wywołanie dostaje pełny limit
    for (int i = 0; i < 100; ++i) CHECK(engine.call(*instance, "work", {}, r, f.error));
}

WN_TEST(stored_functions_stay_callable)
{
    t::Fixture f;
    Engine& engine = f.engine;
    std::vector<Value> timers;
    engine.define("after", Value::native("after", [&](std::vector<Value>& a) {
        timers.push_back(a.at(0));
        return Value();
    }));
    {
        auto thing = std::make_shared<Thing>();
        auto instance = f.load(R"(
var fired = 0
func helper(v) { print("helper", v, self.x) }
func setup() {
  var label = "timer"
  var data = [1, 2, 3]
  after(func() { fired += 1
    data[0] += 1
    helper(label + str(data) + str(fired)) })
  after(helper)
}
setup()
)",
                               { { "self", Value(HostPtr(thing)) } });
        CHECK(instance);
    }
    // instancja zniszczona; wymuś wielokrotne zbieranie śmieci
    auto other = f.load("func churn() { for i in range(100000) { var a = [i, {k: func() { return i }}] } }");
    CHECK(other);
    if (!other) return;
    for (int i = 0; i < 3; ++i) f.call(*other, "churn");
    CHECK(timers.size() == 2);
    if (timers.size() != 2) return;
    Value r;
    CHECK(engine.callValue(timers[0], {}, r, f.error));
    CHECK(engine.callValue(timers[0], {}, r, f.error));
    CHECK(engine.callValue(timers[1], { Value("x") }, r, f.error));
    CHECK(f.output == "helper timer[2, 2, 3]1 1\nhelper timer[3, 2, 3]2 1\nhelper x 1\n");
    timers.clear();
    for (int i = 0; i < 3; ++i) f.call(*other, "churn");
    CHECK(Thing::alive == 0);
}

WN_TEST(garbage_is_collected)
{
    {
        t::Fixture f;
        auto program = f.engine.compile(
            "var me = self\nfunc cycle() { var l = []\n push(l, l)\n var g = func() { g()\n return l }\n var m = {self: me}\n m.m = m }",
            "gc.wl", f.error);
        CHECK(program);
        std::weak_ptr<Thing> first;
        for (int i = 0; i < 3000; ++i)
        {
            auto thing = std::make_shared<Thing>();
            if (i == 0) first = thing;
            auto instance = f.engine.instantiate(program, { { "self", Value(HostPtr(thing)) } }, f.error);
            CHECK(instance);
            if (!instance) return;
            f.call(*instance, "cycle");
        }
        // zniszczone instancje i cykle zostały zwolnione bez niszczenia silnika
        CHECK(first.expired());
        CHECK(Thing::alive < 600);
    }
    CHECK(Thing::alive == 0);
}

WN_TEST(collection_keeps_live_data)
{
    t::Fixture f;
    auto shared = Value::map({ { "list", Value::list({ Value::list({ Value("deep") }) }) } });
    f.engine.define("game", shared);
    Value kept;
    {
        auto instance = f.load(R"(
var keep = []
var counters = []
func make(n) { var c = n
  return func() { c += 1
    return c } }
func run() {
  for i in range(30000) {
    var t = [i, {x: [i]}]
    t[1].self = t
    if i % 1000 == 0 { push(keep, t)
      push(counters, make(i)) }
  }
  game.result = keep
  var s = 0
  for k in keep { s += k[1].x[0] + k[1].self[0] }
  for c in counters { s += c() }
  return s
}
)");
        CHECK(instance);
        if (!instance) return;
        for (int i = 0; i < 3; ++i) CHECK(f.call(*instance, "run").asNumber() > 0);
        CHECK(f.engine.getGlobal(*instance, "keep").asList()->size() == 90);
        kept = f.engine.getGlobal(*instance, "keep");
    }
    auto other = f.load("func churn() { for i in range(200000) { var a = [i] } }\nfunc check() { return game.list[0][0] + str(game.result[1][1].x[0]) }");
    CHECK(other);
    if (!other) return;
    f.call(*other, "churn");
    CHECK(f.call(*other, "check").asString() == "deep1000");
    CHECK(kept.asList()->size() == 90);
    CHECK((*kept.asList())[2].asList()->size() == 2);
}

WN_TEST(values_from_host)
{
    CHECK(std::string(Value(1).typeName()) == "number");
    CHECK(Value(2.0).toString() == "2");
    CHECK(Value(0.1).toString() == "0.1");
    CHECK(Value(-1.5e300).toString() == "-1.5e+300");
    CHECK(Value("a").toString() == "a");
    CHECK(Value::list({ Value("a"), Value() }).toString() == "[\"a\", nil]");
    CHECK(Value("a").equals(Value(std::string("a"))));
    CHECK(!Value(1).equals(Value(true)));
    t::Fixture f;
    auto instance = f.load("func sum(l) { var s = 0\n for v in l { s += v }\n return s }");
    CHECK(instance);
    if (!instance) return;
    CHECK(f.call(*instance, "sum", { Value::list({ Value(1), Value(2) }) }).asNumber() == 3);
}

WN_TEST(engine_destroyed_before_values)
{
    Value kept;
    std::shared_ptr<Instance> instance;
    {
        t::Fixture f;
        instance = f.load("var l = [[1], {a: 2}]");
        CHECK(instance);
        if (!instance) return;
        kept = f.engine.getGlobal(*instance, "l");
    }
    CHECK(kept.toString() == "[[1], {a: 2}]");
}
