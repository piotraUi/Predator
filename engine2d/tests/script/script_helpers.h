#pragma once
#include <wn/script.h>
#include <wn/test.h>

#include <string>
#include <vector>

namespace t
{
    using namespace wn::script;

    struct Result
    {
        bool compiled = false;
        bool ok = false;
        std::string output; // wiersze print oddzielone '\n'
        Error error;
    };

    // Silnik zbierający wyjście print
    struct Fixture
    {
        Engine engine;
        std::string output;
        Error error;
        Fixture()
        {
            engine.setPrint([this](const std::string& line) { output += line + '\n'; });
        }
        std::shared_ptr<Instance> load(const std::string& source, const Map& globals = {})
        {
            auto program = engine.compile(source, "test.wl", error);
            if (!program) return nullptr;
            return engine.instantiate(program, globals, error);
        }
        Value call(Instance& instance, const std::string& name, std::vector<Value> args = {})
        {
            Value result;
            if (!engine.call(instance, name, std::move(args), result, error))
            {
                std::printf("  call error: %s\n", error.toString().c_str());
                wn::test::failures()++;
            }
            return result;
        }
    };

    inline Result run(const std::string& source)
    {
        Fixture f;
        Result r;
        auto program = f.engine.compile(source, "test.wl", f.error);
        if (program)
        {
            r.compiled = true;
            r.ok = f.engine.instantiate(program, {}, f.error) != nullptr;
        }
        r.output = f.output;
        r.error = f.error;
        return r;
    }

    inline void expectOutput(const char* file, int line, const std::string& source, const std::string& expected)
    {
        const Result r = run(source);
        if (r.ok && r.output == expected + "\n") return;
        std::printf("  FAIL %s:%d\n    source: %s\n    expected: %s\n    got: %s\n", file, line, source.c_str(),
                    expected.c_str(), r.output.c_str());
        if (!r.ok) std::printf("    error: %s\n", r.error.toString().c_str());
        wn::test::failures()++;
    }

    // błąd (kompilacji lub wykonania) w danej linii, zawierający fragment komunikatu
    inline void expectError(const char* file, int line, const std::string& source, bool compileTime, int errorLine,
                            const std::string& fragment)
    {
        const Result r = run(source);
        if (!r.ok && r.compiled != compileTime && r.error.line == errorLine && r.error.file == "test.wl" &&
            r.error.message.find(fragment) != std::string::npos)
            return;
        std::printf("  FAIL %s:%d\n    source: %s\n    expected %s error at line %d with '%s'\n    got: %s (compiled=%d ok=%d)\n",
                    file, line, source.substr(0, 200).c_str(), compileTime ? "compile" : "runtime", errorLine,
                    fragment.c_str(), r.error.toString().c_str(), int(r.compiled), int(r.ok));
        wn::test::failures()++;
    }
}

#define OUT(source, expected) t::expectOutput(__FILE__, __LINE__, source, expected)
#define CERR(source, line, fragment) t::expectError(__FILE__, __LINE__, source, true, line, fragment)
#define RERR(source, line, fragment) t::expectError(__FILE__, __LINE__, source, false, line, fragment)
