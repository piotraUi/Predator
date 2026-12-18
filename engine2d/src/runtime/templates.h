#pragma once
// Szablony projektów wbudowane w program (działają też w przeglądarce).
#include "wn/image.h"
#include "wn/json.h"
#include "wn/util.h"
#include <initializer_list>
#include <string>
#include <utility>
#include <vector>

namespace wn::runtime
{
    struct TemplateFiles
    {
        int width = 640, height = 360;
        std::string mainScene = "scenes/main.scene.json";
        std::string font; // domyślna czcionka gry
        Json net, badges; // gra wieloosobowa: project.json "net" i "badges" (patrz docs/engine2d-net.md); null = brak
        std::vector<std::pair<std::string, Bytes>> files;

        void text(const std::string& path, const std::string& content);
        void json(const std::string& path, const Json& content);
        // Obraz z "pikselartu": klatki obok siebie, każdy znak to piksel z palety ('.' = przezroczysty)
        void sprite(const std::string& path, std::initializer_list<std::vector<const char*>> frames,
                    std::initializer_list<std::pair<char, uint32_t>> palette);
    };

    // Wygodne budowanie opisu obiektu sceny
    class Node
    {
    public:
        Node(const std::string& name, double x, double y, double w, double h);
        Node& tag(const std::string& value);
        Node& layer(int value);
        Node& visible(bool value);
        Node& rect(const std::string& color);
        Node& circle(const std::string& color);
        Node& image(const std::string& path, int frameWidth = 0, int frameHeight = 0, int frame = 0);
        Node& label(const std::string& value, const std::string& color = "#ffffff", int size = 1);
        Node& body(const std::string& type, bool gravity = true, bool solid = true, double bounce = 0);
        Node& script(const std::string& path);
        Node& prop(const std::string& name, const Json& value);
        // Element interfejsu oraz czcionka jego tekstu (pusty kolor: z motywu)
        Node& ui(const std::string& type, const std::string& anchor = "center", const Json& more = Json::object());
        Node& font(const std::string& id, double size = 1, const std::string& color = "");
        operator const Json&() const { return m_json; }
    private:
        Json m_json = Json::object();
        Json m_tags = Json::array();
        Json m_props = Json::object();
    };

    Json makeScene(const std::string& background, double gravityY, const std::string& script, const Json& entities);

    struct TemplateInfo
    {
        const char* name;
        TemplateFiles (*build)();
    };
    const std::vector<TemplateInfo>& templateList();

    TemplateFiles buildEmptyTemplate();
    TemplateFiles buildPlatformerTemplate();
    TemplateFiles buildTopdownTemplate();
    TemplateFiles buildShooterTemplate();
    TemplateFiles buildMenuTemplate();
    TemplateFiles buildCoopTemplate();
    TemplateFiles buildMineTemplate();
}
