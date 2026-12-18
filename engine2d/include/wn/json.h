#pragma once
// Własny parser i zapis JSON. Implementacja: src/core.
#include <map>
#include <string>
#include <utility>
#include <vector>

namespace wn
{
    class Json
    {
    public:
        enum class Type { Null, Bool, Number, String, Array, Object };
        using Array = std::vector<Json>;
        using Object = std::vector<std::pair<std::string, Json>>; // zachowuje kolejność kluczy

        Json() = default;
        Json(std::nullptr_t) {}
        Json(bool v) : m_type(Type::Bool), m_bool(v) {}
        Json(int v) : m_type(Type::Number), m_number(v) {}
        Json(double v) : m_type(Type::Number), m_number(v) {}
        Json(const char* v) : m_type(Type::String), m_string(v) {}
        Json(std::string v) : m_type(Type::String), m_string(std::move(v)) {}
        Json(Array v) : m_type(Type::Array), m_array(std::move(v)) {}
        static Json array() { return Json(Array{}); }
        static Json object() { Json j; j.m_type = Type::Object; return j; }

        Type type() const { return m_type; }
        bool isNull() const { return m_type == Type::Null; }
        bool isBool() const { return m_type == Type::Bool; }
        bool isNumber() const { return m_type == Type::Number; }
        bool isString() const { return m_type == Type::String; }
        bool isArray() const { return m_type == Type::Array; }
        bool isObject() const { return m_type == Type::Object; }

        // Odczyt z wartością domyślną, gdy typ się nie zgadza
        bool asBool(bool def = false) const;
        double asNumber(double def = 0) const;
        int asInt(int def = 0) const;
        std::string asString(const std::string& def = "") const;
        const Array& items() const;    // pusta dla nie-tablicy
        const Object& members() const; // pusta dla nie-obiektu

        // Obiekt: brakujący klucz zwraca statyczny null
        const Json& operator[](const std::string& key) const;
        bool has(const std::string& key) const;
        Json& set(const std::string& key, Json value); // null staje się obiektem; zwraca *this
        bool erase(const std::string& key);
        Json* find(const std::string& key); // nullptr gdy brak

        // Tablica
        void push(Json value); // null staje się tablicą
        size_t size() const;
        const Json& at(size_t index) const;
        Array& mutableItems();

        // indent < 0: jedna linia. Liczby całkowite bez ".0". UTF-8 bez escapowania.
        std::string dump(int indent = -1) const;
        // Przy błędzie zwraca false i opis "linia:kolumna: ..."
        static bool parse(const std::string& text, Json& out, std::string& error);

    private:
        Type m_type = Type::Null;
        bool m_bool = false;
        double m_number = 0;
        std::string m_string;
        Array m_array;
        Object m_object;
    };
}
