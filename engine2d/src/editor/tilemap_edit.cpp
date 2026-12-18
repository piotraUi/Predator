#include "tilemap_edit.h"
#include "wn/util.h"
#include <algorithm>
#include <cmath>
#include <map>

namespace wn::editor
{
    namespace
    {
        Json::Array* dataOf(Json& map)
        {
            Json* d = map.find("data");
            return d && d->isArray() ? &d->mutableItems() : nullptr;
        }

        void setDimensions(Json& map, int cols, Json::Array&& data)
        {
            map.set("cols", cols);
            map.set("data", Json(std::move(data)));
        }

        // Przepisuje dane na nowy rozmiar; (dx, dy) to przesunięcie starej zawartości w nowej siatce
        bool relayout(Json& map, int newCols, int newRows, int dx, int dy)
        {
            if (newCols < 1 || newRows < 1 || newCols > MaxTileSide || newRows > MaxTileSide) return false;
            if (int64_t(newCols) * newRows > MaxTileCells) return false;
            const TileInfo info = tilemapInfo(map);
            Json::Array fresh(size_t(newCols) * size_t(newRows), Json(0));
            const Json::Array* old = dataOf(map);
            if (old)
                for (int r = 0; r < info.rows; r++)
                    for (int c = 0; c < info.cols; c++)
                    {
                        const int nc = c + dx, nr = r + dy;
                        if (nc < 0 || nr < 0 || nc >= newCols || nr >= newRows) continue;
                        const size_t from = size_t(r) * size_t(info.cols) + size_t(c);
                        if (from < old->size()) fresh[size_t(nr) * size_t(newCols) + size_t(nc)] = (*old)[from];
                    }
            setDimensions(map, newCols, std::move(fresh));
            return true;
        }
    }

    Json newTilemap(const std::string& name, double x, double y, double tileW, double tileH, int cols, int rows, int layer,
        const std::string& image)
    {
        Json m = Json::object();
        m.set("name", name).set("x", x).set("y", y).set("tileWidth", tileW).set("tileHeight", tileH).set("layer", layer);
        if (!image.empty()) m.set("image", image);
        cols = std::clamp(cols, 1, MaxTileSide);
        rows = std::clamp(rows, 1, MaxTileSide);
        while (int64_t(cols) * rows > MaxTileCells) rows = std::max(1, rows / 2);
        setDimensions(m, cols, Json::Array(size_t(cols) * size_t(rows), Json(0)));
        m.set("solid", Json::array()).set("oneWay", Json::array());
        if (image.empty())
        {
            Json colors = Json::object();
            colors.set("1", "#8b5a2b").set("2", "#4ade80").set("3", "#94a3b8").set("4", "#38bdf8");
            m.set("colors", colors);
        }
        return m;
    }

    bool tilemapNormalize(Json& map, std::string& error)
    {
        if (!map.isObject()) { error = "mapa kafelków musi być obiektem"; return false; }
        if (map.has("data") && map["data"].isArray() && map["cols"].asInt(0) >= 1)
        {
            // Ujednolicamy długość (ostatni wiersz może być niepełny)
            const int cols = map["cols"].asInt(1);
            const size_t n = map["data"].size();
            const size_t rows = (n + size_t(cols) - 1) / size_t(cols);
            if (n != rows * size_t(cols))
            {
                Json::Array& d = *dataOf(map);
                d.resize(rows * size_t(cols), Json(0));
            }
            return true;
        }
        if (map.has("rows") && map["rows"].isArray())
        {
            std::map<std::string, int> legend;
            for (const auto& m : map["legend"].members())
                if (m.second.isNumber()) legend[m.first] = int(m.second.asNumber());
            const int rows = int(map["rows"].size());
            int cols = 0;
            std::vector<std::vector<std::string>> cells;
            for (const Json& row : map["rows"].items())
            {
                std::vector<std::string> line;
                const std::string& text = row.asString();
                size_t pos = 0;
                while (pos < text.size())
                {
                    const size_t start = pos;
                    utf8Next(text, pos);
                    line.push_back(text.substr(start, pos - start));
                }
                cols = std::max(cols, int(line.size()));
                cells.push_back(std::move(line));
            }
            if (cols < 1 || rows < 1 || cols > MaxTileSide || rows > MaxTileSide || int64_t(cols) * rows > MaxTileCells)
            {
                error = "mapa ma zły rozmiar";
                return false;
            }
            Json::Array data(size_t(cols) * size_t(rows), Json(0));
            for (int r = 0; r < rows; r++)
                for (size_t c = 0; c < cells[size_t(r)].size(); c++)
                {
                    const auto found = legend.find(cells[size_t(r)][c]);
                    if (found != legend.end()) data[size_t(r) * size_t(cols) + c] = Json(found->second);
                }
            map.erase("rows");
            map.erase("legend");
            setDimensions(map, cols, std::move(data));
            return true;
        }
        error = "mapa nie ma danych ('data' z 'cols' albo 'rows' z 'legend')";
        return false;
    }

    TileInfo tilemapInfo(const Json& map)
    {
        TileInfo i;
        i.cols = std::max(0, map["cols"].asInt(0));
        i.rows = i.cols > 0 ? int((map["data"].size() + size_t(i.cols) - 1) / size_t(i.cols)) : 0;
        i.x = map["x"].asNumber(0);
        i.y = map["y"].asNumber(0);
        i.tileW = std::max(1.0, map["tileWidth"].asNumber(16));
        i.tileH = std::max(1.0, map["tileHeight"].asNumber(16));
        return i;
    }

    int tileAt(const Json& map, int col, int row)
    {
        const TileInfo i = tilemapInfo(map);
        if (col < 0 || row < 0 || col >= i.cols || row >= i.rows) return 0;
        return map["data"].at(size_t(row) * size_t(i.cols) + size_t(col)).asInt(0);
    }

    bool tilePut(Json& map, int col, int row, int id, bool grow)
    {
        id = std::clamp(id, 0, 65535);
        TileInfo i = tilemapInfo(map);
        if (i.cols < 1) return false;
        if (col < 0 || row < 0 || col >= i.cols || row >= i.rows)
        {
            if (!grow || id == 0) return false; // gumka poza mapą nic nie robi
            const int addLeft = std::max(0, -col), addTop = std::max(0, -row);
            const int newCols = std::max(i.cols + addLeft, col + addLeft + 1), newRows = std::max(i.rows + addTop, row + addTop + 1);
            if (!relayout(map, newCols, newRows, addLeft, addTop)) return false;
            map.set("x", i.x - addLeft * i.tileW);
            map.set("y", i.y - addTop * i.tileH);
            col += addLeft;
            row += addTop;
            i = tilemapInfo(map);
        }
        Json::Array* d = dataOf(map);
        if (!d) return false;
        (*d)[size_t(row) * size_t(i.cols) + size_t(col)] = Json(id);
        return true;
    }

    int tileFill(Json& map, int col, int row, int id)
    {
        const TileInfo i = tilemapInfo(map);
        id = std::clamp(id, 0, 65535);
        if (col < 0 || row < 0 || col >= i.cols || row >= i.rows) return 0;
        Json::Array* d = dataOf(map);
        if (!d) return 0;
        const int from = (*d)[size_t(row) * size_t(i.cols) + size_t(col)].asInt(0);
        if (from == id) return 0;
        int changed = 0;
        std::vector<std::pair<int, int>> stack{ { col, row } };
        while (!stack.empty())
        {
            const auto [c, r] = stack.back();
            stack.pop_back();
            if (c < 0 || r < 0 || c >= i.cols || r >= i.rows) continue;
            Json& cell = (*d)[size_t(r) * size_t(i.cols) + size_t(c)];
            if (cell.asInt(0) != from) continue;
            cell = Json(id);
            changed++;
            stack.push_back({ c + 1, r });
            stack.push_back({ c - 1, r });
            stack.push_back({ c, r + 1 });
            stack.push_back({ c, r - 1 });
        }
        return changed;
    }

    int tileRect(Json& map, int col0, int row0, int col1, int row1, int id, bool grow)
    {
        if (col1 < col0) std::swap(col0, col1);
        if (row1 < row0) std::swap(row0, row1);
        if (int64_t(col1 - col0 + 1) * (row1 - row0 + 1) > MaxTileCells) return 0;
        int changed = 0;
        // Najpierw rośnie mapa w lewo/w górę (przesuwa współrzędne), więc liczymy od lewego górnego rogu
        int shiftCol = 0, shiftRow = 0;
        for (int r = row0; r <= row1; r++)
            for (int c = col0; c <= col1; c++)
            {
                const TileInfo before = tilemapInfo(map);
                if (tilePut(map, c + shiftCol, r + shiftRow, id, grow)) changed++;
                const TileInfo after = tilemapInfo(map);
                // wzrost w lewo/w górę przesuwa wszystkie wcześniejsze indeksy
                const int growLeft = int(std::lround((before.x - after.x) / before.tileW));
                const int growTop = int(std::lround((before.y - after.y) / before.tileH));
                shiftCol += growLeft;
                shiftRow += growTop;
            }
        return changed;
    }

    bool tilemapResize(Json& map, int cols, int rows) { return relayout(map, cols, rows, 0, 0); }

    void tileCellAt(const Json& map, double worldX, double worldY, int& col, int& row)
    {
        const TileInfo i = tilemapInfo(map);
        col = int(std::floor((worldX - i.x) / i.tileW));
        row = int(std::floor((worldY - i.y) / i.tileH));
    }

    bool tileFlag(const Json& map, const char* key, int id)
    {
        for (const Json& v : map[key].items())
            if (v.isNumber() && int(v.asNumber()) == id) return true;
        return false;
    }

    void tileSetFlag(Json& map, const char* key, int id, bool on)
    {
        std::vector<int> ids;
        for (const Json& v : map[key].items())
            if (v.isNumber() && int(v.asNumber()) != id) ids.push_back(int(v.asNumber()));
        if (on) ids.push_back(id);
        std::sort(ids.begin(), ids.end());
        Json list = Json::array();
        for (int v : ids) list.push(v);
        map.set(key, list);
    }

    const std::vector<std::string>& slopeNames()
    {
        static const std::vector<std::string> names{ "ramp-right", "ramp-left", "ramp-right-low", "ramp-right-high", "ramp-left-high", "ramp-left-low" };
        return names;
    }

    const std::vector<std::string>& slopeLabels()
    {
        static const std::vector<std::string> labels{ "45° w górę w prawo", "45° w górę w lewo", "łagodna w prawo (dolna połowa)",
            "łagodna w prawo (górna połowa)", "łagodna w lewo (górna połowa)", "łagodna w lewo (dolna połowa)" };
        return labels;
    }

    bool slopeFractions(const Json& shape, double& left, double& right)
    {
        if (shape.isString())
        {
            static const double table[6][2] = { { 0, 1 }, { 1, 0 }, { 0, 0.5 }, { 0.5, 1 }, { 1, 0.5 }, { 0.5, 0 } };
            const auto& names = slopeNames();
            for (size_t i = 0; i < names.size(); i++)
                if (names[i] == shape.asString())
                {
                    left = table[i][0];
                    right = table[i][1];
                    return true;
                }
            return false;
        }
        if (shape.isArray() && shape.size() == 2 && shape.at(0).isNumber() && shape.at(1).isNumber())
        {
            left = std::clamp(shape.at(0).asNumber(), 0.0, 1.0);
            right = std::clamp(shape.at(1).asNumber(), 0.0, 1.0);
            return true;
        }
        return false;
    }

    bool tileSlopeShape(const Json& map, int id, double& left, double& right)
    {
        const Json& v = map["slopes"][std::to_string(id)];
        return !v.isNull() && slopeFractions(v, left, right);
    }

    std::string tileSlopeName(const Json& map, int id)
    {
        const Json& v = map["slopes"][std::to_string(id)];
        return v.isString() ? v.asString() : std::string();
    }

    void tileSetSlope(Json& map, int id, const std::string& name)
    {
        Json slopes = map["slopes"].isObject() ? map["slopes"] : Json::object();
        slopes.erase(std::to_string(id));
        if (!name.empty()) slopes.set(std::to_string(id), name);
        if (slopes.members().empty()) map.erase("slopes");
        else map.set("slopes", slopes);
    }

    int tileMaxId(const Json& map)
    {
        int best = 0;
        for (const Json& v : map["data"].items()) best = std::max(best, v.asInt(0));
        return best;
    }
}
