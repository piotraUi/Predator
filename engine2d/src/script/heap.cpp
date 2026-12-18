#include "internal.h"

#include <algorithm>

namespace wn::script
{
    void Heap::insert(Kind kind, std::shared_ptr<void> ptr)
    {
        const void* key = ptr.get();
        if (!key) return;
        const auto result = m_nodes.try_emplace(key, Node{ kind, std::move(ptr) });
        if (result.second)
        {
            if (m_collecting) m_fresh.push_back(key);
            else ++m_pressure;
        }
    }

    void Heap::adopt(const Value& value)
    {
        switch (value.type())
        {
        case Type::List: insert(Kind::List, value.asList()); break;
        case Type::Map: insert(Kind::Map, value.asMap()); break;
        case Type::Function:
            if (auto closure = std::dynamic_pointer_cast<Closure>(value.asFunction()))
                insert(Kind::Closure, std::move(closure));
            break;
        default: break;
        }
    }

    void Heap::adoptCell(const std::shared_ptr<Cell>& cell) { insert(Kind::Cell, cell); }
    void Heap::adoptEnv(const std::shared_ptr<Env>& env) { insert(Kind::Env, env); }

    // visit(const void* klucz, const Value* wartość) dla każdego odwołania z węzła
    template <class Visit>
    void Heap::children(const Node& node, Visit&& visit)
    {
        auto value = [&](const Value& v) {
            const void* key = nullptr;
            switch (v.type())
            {
            case Type::List: key = v.asList().get(); break;
            case Type::Map: key = v.asMap().get(); break;
            case Type::Function: key = static_cast<const void*>(v.asFunction().get()); break;
            default: return;
            }
            visit(key, &v);
        };
        switch (node.kind)
        {
        case Kind::List:
            for (const Value& v : *static_cast<const List*>(node.ptr.get())) value(v);
            break;
        case Kind::Map:
            for (const auto& entry : *static_cast<const Map*>(node.ptr.get())) value(entry.second);
            break;
        case Kind::Closure:
        {
            const auto* closure = static_cast<const Closure*>(node.ptr.get());
            if (closure->env) visit(closure->env.get(), nullptr);
            for (const auto& cell : closure->upvalues)
                if (cell) visit(cell.get(), nullptr);
            break;
        }
        case Kind::Cell: value(static_cast<const Cell*>(node.ptr.get())->value); break;
        case Kind::Env:
            for (const auto& entry : static_cast<const Env*>(node.ptr.get())->vars) value(entry.second);
            break;
        }
    }

    // Usuwanie próbne: obiekt, do którego prowadzą odwołania spoza sterty (stos VM, gospodarz,
    // instancje), jest korzeniem. Nieosiągalne z korzeni są śmieciami, także gdy tworzą cykle.
    void Heap::collect()
    {
        if (m_collecting) return;
        const struct Guard { bool& flag; ~Guard() { flag = false; } } guard{ m_collecting };
        m_collecting = true;
        std::size_t units = 0;

        // 1. odkryj obiekty osiągalne, których jeszcze nie ma na stercie
        std::vector<const void*> work;
        work.reserve(m_nodes.size());
        for (const auto& entry : m_nodes) work.push_back(entry.first);
        while (!work.empty())
        {
            const Node node = m_nodes.at(work.back()); // kopia: wstawianie może przenosić węzły
            work.pop_back();
            m_fresh.clear();
            children(node, [&](const void* key, const Value* v) {
                if (v && m_nodes.find(key) == m_nodes.end()) adopt(*v);
            });
            work.insert(work.end(), m_fresh.begin(), m_fresh.end());
        }

        // 2. policz odwołania zewnętrzne
        for (auto& [key, node] : m_nodes)
        {
            node.refs = node.ptr.use_count() - 1;
            node.marked = false;
        }
        for (auto& [key, node] : m_nodes)
            children(node, [&](const void* child, const Value*) {
                const auto it = m_nodes.find(child);
                if (it != m_nodes.end()) --it->second.refs;
            });

        // 3. oznacz wszystko osiągalne z korzeni
        std::vector<Node*> marking;
        for (auto& [key, node] : m_nodes)
            if (node.refs > 0) { node.marked = true; marking.push_back(&node); }
        while (!marking.empty())
        {
            Node* node = marking.back();
            marking.pop_back();
            ++units;
            if (node->kind == Kind::List) units += static_cast<const List*>(node->ptr.get())->size() / 4;
            if (node->kind == Kind::Map) units += static_cast<const Map*>(node->ptr.get())->size() / 4;
            children(*node, [&](const void* child, const Value*) {
                const auto it = m_nodes.find(child);
                if (it != m_nodes.end() && !it->second.marked)
                {
                    it->second.marked = true;
                    marking.push_back(&it->second);
                }
            });
        }

        // 4. opróżnij śmieci i dopiero potem je zwolnij
        std::vector<Value> graveValues;
        std::vector<std::shared_ptr<void>> graveNodes;
        std::vector<std::shared_ptr<Cell>> graveCells;
        std::vector<std::shared_ptr<Env>> graveEnvs;
        for (auto it = m_nodes.begin(); it != m_nodes.end();)
        {
            Node& node = it->second;
            if (node.marked) { ++it; continue; }
            switch (node.kind)
            {
            case Kind::List:
            {
                auto* list = static_cast<List*>(node.ptr.get());
                for (Value& v : *list) graveValues.push_back(std::move(v));
                list->clear();
                break;
            }
            case Kind::Map:
            {
                auto* map = static_cast<Map*>(node.ptr.get());
                for (auto& entry : *map) graveValues.push_back(std::move(entry.second));
                map->clear();
                break;
            }
            case Kind::Closure:
            {
                auto* closure = static_cast<Closure*>(node.ptr.get());
                for (auto& cell : closure->upvalues) graveCells.push_back(std::move(cell));
                closure->upvalues.clear();
                graveEnvs.push_back(std::move(closure->env));
                break;
            }
            case Kind::Cell:
            {
                auto* cell = static_cast<Cell*>(node.ptr.get());
                graveValues.push_back(std::move(cell->value));
                cell->value = Value();
                break;
            }
            case Kind::Env:
            {
                auto* env = static_cast<Env*>(node.ptr.get());
                for (auto& entry : env->vars) graveValues.push_back(std::move(entry.second));
                env->vars.clear();
                break;
            }
            }
            graveNodes.push_back(std::move(node.ptr));
            it = m_nodes.erase(it);
        }

        m_pressure = 0;
        m_threshold = std::max<std::size_t>(20000, units);
        // groby niszczone na końcu funkcji, gdy sterta jest już spójna
    }
}
