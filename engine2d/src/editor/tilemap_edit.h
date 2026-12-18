#pragma once
// Edycja map kafelków w JSON-ie sceny: malowanie, wypełnianie, prostokąty, zmiana rozmiaru, flagi kolizji.
// Mapa zapisana jako "rows"+"legend" jest przy pierwszej edycji zamieniana na "data"+"cols" (to samo znaczenie).
// Funkcje działają na pojedynczym obiekcie mapy (element tablicy "tilemaps" sceny) i są niezależne od interfejsu.
#include "wn/json.h"
#include <string>
#include <vector>

namespace wn::editor
{
    constexpr int MaxTileCells = 1 << 20;
    constexpr int MaxTileSide = 4096;

    struct TileInfo
    {
        int cols = 0, rows = 0;
        double x = 0, y = 0, tileW = 16, tileH = 16;
    };

    // Nowa pusta mapa
    Json newTilemap(const std::string& name, double x, double y, double tileW, double tileH, int cols, int rows, int layer,
        const std::string& image);
    // Zamienia "rows"/"legend" na "data"/"cols" (bez zmiany znaczenia); false i komunikat, gdy mapa jest błędna
    bool tilemapNormalize(Json& map, std::string& error);
    TileInfo tilemapInfo(const Json& map);
    int tileAt(const Json& map, int col, int row);                       // 0 poza mapą
    // Ustawia kafelek. grow: mapa rośnie, gdy komórka jest poza nią (także w lewo i w górę - przesuwa x,y). false: odmowa
    bool tilePut(Json& map, int col, int row, int id, bool grow);
    // Wypełnia obszar tego samego kafelka (jak wiadro); zwraca liczbę zmienionych komórek. Nie wychodzi poza mapę.
    int tileFill(Json& map, int col, int row, int id);
    int tileRect(Json& map, int col0, int row0, int col1, int row1, int id, bool grow);
    // Zmienia rozmiar (obcina albo dopisuje puste komórki z prawej i z dołu)
    bool tilemapResize(Json& map, int cols, int rows);
    // Komórka mapy pod punktem świata (może być poza mapą: wtedy ujemna albo >= rozmiar)
    void tileCellAt(const Json& map, double worldX, double worldY, int& col, int& row);
    // Flagi kolizji kafelka: "solid" (pełny) albo "oneWay" (platforma jednokierunkowa)
    bool tileFlag(const Json& map, const char* key, int id);
    void tileSetFlag(Json& map, const char* key, int id, bool on);
    // Pochylnie: nazwy kształtów (puste = zwykły kafelek) i ich wysokości na lewej i prawej krawędzi kafelka
    const std::vector<std::string>& slopeNames();   // ramp-right, ramp-left, ramp-right-low, ramp-right-high, ramp-left-high, ramp-left-low
    const std::vector<std::string>& slopeLabels();  // opisy po polsku w tej samej kolejności
    bool slopeFractions(const Json& shape, double& left, double& right);
    bool tileSlopeShape(const Json& map, int id, double& left, double& right);
    std::string tileSlopeName(const Json& map, int id);
    void tileSetSlope(Json& map, int id, const std::string& name); // pusty napis zdejmuje pochylnię
    // Największy identyfikator użyty w mapie
    int tileMaxId(const Json& map);
}
