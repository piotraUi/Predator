#define WN_TEST_MAIN
#include "wn/test.h"
#include "wn/json.h"

#include <climits>
#include <cmath>
#include <random>
#include <string>

using wn::Json;

static Json parsed(const std::string& text)
{
    Json j;
    std::string error;
    if (!Json::parse(text, j, error))
    {
        std::printf("  parse error: %s\n", error.c_str());
        wn::test::failures()++;
    }
    return j;
}

static bool fails(const std::string& text)
{
    Json j(123);
    std::string error;
    const bool ok = Json::parse(text, j, error);
    return !ok && !error.empty() && j.isNull();
}

WN_TEST(json_basic)
{
    const Json j = parsed("\xEF\xBB\xBF { \"a\" : 1, \"b\": [true, false, null, -2.5e2], \"c\": \"x\", \"d\": {} } ");
    CHECK(j.isObject());
    CHECK(j["a"].asInt() == 1);
    CHECK(j["b"].size() == 4);
    CHECK(j["b"].at(0).asBool());
    CHECK(j["b"].at(2).isNull());
    CHECK(j["b"].at(3).asNumber() == -250);
    CHECK(j["b"].at(99).isNull());
    CHECK(j["c"].asString() == "x");
    CHECK(j["d"].isObject());
    CHECK(j["missing"]["deeper"].isNull());
    CHECK(j["c"].asInt(7) == 7);
    CHECK(j["a"].asString("def") == "def");
    CHECK(j["a"].items().empty());
    CHECK(j["a"].members().empty());
    CHECK(j.dump() == "{\"a\":1,\"b\":[true,false,null,-250],\"c\":\"x\",\"d\":{}}");
}

WN_TEST(json_build_and_pretty)
{
    Json j;
    j.set("z", 1).set("a", Json::array());
    j.find("a")->push("q");
    j.set("z", 2);
    CHECK(j.dump() == "{\"z\":2,\"a\":[\"q\"]}");
    CHECK(j.dump(2) == "{\n  \"z\": 2,\n  \"a\": [\n    \"q\"\n  ]\n}");
    CHECK(j.has("a"));
    CHECK(j.erase("a"));
    CHECK(!j.erase("a"));
    CHECK(!j.has("a"));
    CHECK(j.find("a") == nullptr);
    Json list;
    list.push(1);
    list.mutableItems().push_back(2);
    CHECK(list.dump() == "[1,2]");
    CHECK(Json::array().dump(2) == "[]");
    CHECK(Json::object().dump(2) == "{}");
    Json self = Json::object();
    self.set("a", "value");
    self.set("b", self["a"]);
    CHECK(self["b"].asString() == "value");
}

WN_TEST(json_numbers)
{
    CHECK(Json(3.0).dump() == "3");
    CHECK(Json(-0.0).dump() == "0");
    CHECK(Json(0.1).dump() == "0.1");
    CHECK(Json(-1.5).dump() == "-1.5");
    CHECK(Json(std::nan("")).dump() == "null");
    CHECK(Json(INFINITY).dump() == "null");
    for (double v : { 1.0 / 3, 1e300, -2.2250738585072014e-308, 123456789012345678.0, 4294967296.0, 5e-324 })
        CHECK(parsed(Json(v).dump()).asNumber() == v);
    CHECK(Json(1e30).asInt() == INT_MAX);
    CHECK(Json(-1e30).asInt() == INT_MIN);
    CHECK(Json(std::nan("")).asInt(5) == 5);
    CHECK(fails("1e999"));
    CHECK(fails("01"));
    CHECK(fails("1."));
    CHECK(fails(".5"));
    CHECK(fails("+1"));
    CHECK(fails("-"));
    CHECK(fails("1e"));
    CHECK(fails("NaN"));
}

WN_TEST(json_strings)
{
    CHECK(parsed("\"\\u0105\\u017C\"").asString() == "\xC4\x85\xC5\xBC");
    CHECK(parsed("\"\\ud83d\\ude00\"").asString() == "\xF0\x9F\x98\x80");
    CHECK(parsed("\"\\ud800\"").asString() == "\xEF\xBF\xBD");
    CHECK(parsed("\"\\udc00x\"").asString() == "\xEF\xBF\xBD" "x");
    CHECK(parsed("\"\\ud800\\u0041\"").asString() == "\xEF\xBF\xBD" "A");
    CHECK(parsed("\"\\ud800\\ud83d\\ude00\"").asString() == "\xEF\xBF\xBD\xF0\x9F\x98\x80");
    CHECK(parsed("\"a\\u0000b\"").asString() == std::string("a\0b", 3));
    CHECK(parsed("\"\\\"\\\\\\/\\b\\f\\n\\r\\t\"").asString() == "\"\\/\b\f\n\r\t");
    const std::string s("za\xC5\xBC\xC3\xB3\xC5\x82\xC4\x87 \"\\ \n\x01\0.", 17);
    CHECK(parsed(Json(s).dump()).asString() == s);
    CHECK(Json("\xC5\xBC").dump() == "\"\xC5\xBC\"");
    CHECK(Json("\x01").dump() == "\"\\u0001\"");
    CHECK(Json("a\xFF").dump() == "\"a\xEF\xBF\xBD\"");
    CHECK(fails("\"abc"));
    CHECK(fails("\"\\x\""));
    CHECK(fails("\"\\u12\""));
    CHECK(fails("\"\\u12g4\""));
    CHECK(fails("\"a\nb\""));
    CHECK(fails("\"\\"));
}

WN_TEST(json_errors)
{
    for (const char* bad : { "", "  ", "{", "[", "}", "[1,]", "{\"a\":1,}", "{a:1}", "{\"a\" 1}", "[1 2]", "tru", "nul",
                             "{} x", "[1]]", "{\"a\":}", "// c\n1", "'a'" })
        CHECK(fails(bad));
    Json j;
    std::string error;
    CHECK(!Json::parse("{\n  \"\xC5\xBC\": ?\n}", j, error));
    CHECK(error.rfind("2:8: ", 0) == 0);
    CHECK(!Json::parse("[1,", j, error));
    CHECK(error.rfind("1:4: ", 0) == 0);
}

WN_TEST(json_duplicates_and_large_objects)
{
    const Json j = parsed("{\"a\":1,\"b\":2,\"a\":3}");
    CHECK(j.dump() == "{\"a\":3,\"b\":2}");
    std::string big = "{";
    for (int i = 0; i < 100000; ++i)
        big += (i ? ",\"k" : "\"k") + std::to_string(i) + "\":" + std::to_string(i);
    big += "}";
    const Json large = parsed(big);
    CHECK(large.size() == 100000);
    CHECK(large["k99999"].asInt() == 99999);
}

WN_TEST(json_depth)
{
    auto nested = [](int n) { return std::string(size_t(n), '[') + std::string(size_t(n), ']'); };
    const Json ok = parsed(nested(200));
    const Json copy = ok;
    CHECK(copy.dump() == nested(200));
    CHECK(parsed(copy.dump(1)).dump() == nested(200));
    CHECK(fails(nested(201)));
    CHECK(fails(std::string(1000000, '[')));
    std::string objects;
    for (int i = 0; i < 100000; ++i)
        objects += "{\"a\":";
    CHECK(fails(objects));
}

WN_TEST(json_fuzz)
{
    const std::string seed = "{\"name\":\"Gra \\ud83d\\ude00\",\"list\":[1,-2.5e3,true,null,{\"x\":[]}],\"s\":\"\\n\"}";
    std::mt19937 rng(1234);
    const char alphabet[] = "{}[]\",:\\u0123456789.eE+-truefalsn \n\xC5\xFF";
    for (int i = 0; i < 40000; ++i)
    {
        std::string text = seed;
        const int edits = 1 + int(rng() % 6);
        for (int e = 0; e < edits && !text.empty(); ++e)
        {
            const size_t at = rng() % text.size();
            switch (rng() % 4)
            {
            case 0: text[at] = alphabet[rng() % (sizeof alphabet - 1)]; break;
            case 1: text.insert(at, 1, char(rng() & 255)); break;
            case 2: text.erase(at, 1 + rng() % 4); break;
            default: text.resize(at); break;
            }
        }
        Json j;
        std::string error;
        if (Json::parse(text, j, error))
        {
            // To, co przeszło, musi dać się zapisać i wczytać bez zmian
            const std::string once = j.dump();
            Json again;
            CHECK(Json::parse(once, again, error));
            CHECK(again.dump(2) == j.dump(2));
        }
        else
            CHECK(!error.empty());
    }
}
