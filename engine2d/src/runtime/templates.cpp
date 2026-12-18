// Wspólne narzędzia szablonów i szablon "empty".
#include "templates.h"
#include <cstring>

namespace wn::runtime
{
    void TemplateFiles::text(const std::string& path, const std::string& content)
    {
        // Skrypty w kodzie źródłowym zaczynają się od pustej linii
        const size_t start = content.find_first_not_of('\n');
        const std::string trimmed = start == std::string::npos ? std::string() : content.substr(start);
        files.push_back({ path, Bytes(trimmed.begin(), trimmed.end()) });
    }

    void TemplateFiles::json(const std::string& path, const Json& content)
    {
        text(path, content.dump(2) + "\n");
    }

    void TemplateFiles::sprite(const std::string& path, std::initializer_list<std::vector<const char*>> frames,
                               std::initializer_list<std::pair<char, uint32_t>> palette)
    {
        int frameWidth = 0, frameHeight = 0;
        for (const auto& frame : frames)
        {
            frameHeight = std::max(frameHeight, int(frame.size()));
            for (const char* row : frame) frameWidth = std::max(frameWidth, int(std::strlen(row)));
        }
        Image sheet(frameWidth * int(frames.size()), frameHeight);
        int offset = 0;
        for (const auto& frame : frames)
        {
            for (int y = 0; y < int(frame.size()); y++)
                for (int x = 0; frame[y][x]; x++)
                    for (const auto& entry : palette)
                        if (entry.first == frame[y][x])
                        {
                            const uint32_t rgb = entry.second;
                            const Color c{ uint8_t(rgb >> 16), uint8_t(rgb >> 8), uint8_t(rgb), 255 };
                            sheet.pixels[size_t(y) * sheet.width + offset + x] = c.pack();
                        }
            offset += frameWidth;
        }
        files.push_back({ path, encodePng(sheet) });
    }

    Node::Node(const std::string& name, double x, double y, double w, double h)
    {
        m_json.set("name", name).set("x", x).set("y", y).set("w", w).set("h", h);
    }

    Node& Node::tag(const std::string& value)
    {
        m_tags.push(value);
        m_json.set("tags", m_tags);
        return *this;
    }

    Node& Node::layer(int value)
    {
        m_json.set("layer", value);
        return *this;
    }

    Node& Node::visible(bool value)
    {
        m_json.set("visible", value);
        return *this;
    }

    Node& Node::rect(const std::string& color)
    {
        Json s = Json::object();
        s.set("shape", "rect").set("color", color);
        m_json.set("sprite", s);
        return *this;
    }

    Node& Node::circle(const std::string& color)
    {
        Json s = Json::object();
        s.set("shape", "circle").set("color", color);
        m_json.set("sprite", s);
        return *this;
    }

    Node& Node::image(const std::string& path, int frameWidth, int frameHeight, int frame)
    {
        Json s = Json::object();
        s.set("image", path).set("frameWidth", frameWidth).set("frameHeight", frameHeight).set("frame", frame);
        m_json.set("sprite", s);
        return *this;
    }

    Node& Node::label(const std::string& value, const std::string& color, int size)
    {
        Json t = Json::object();
        t.set("value", value).set("color", color).set("size", size);
        m_json.set("text", t);
        return *this;
    }

    Node& Node::body(const std::string& type, bool gravity, bool solid, double bounce)
    {
        Json b = Json::object();
        b.set("type", type).set("gravity", gravity).set("bounce", bounce).set("solid", solid);
        m_json.set("body", b);
        return *this;
    }

    Node& Node::script(const std::string& path)
    {
        m_json.set("script", path);
        return *this;
    }

    Node& Node::ui(const std::string& type, const std::string& anchor, const Json& more)
    {
        Json u = Json::object();
        u.set("type", type).set("anchor", anchor);
        for (const auto& member : more.members()) u.set(member.first, member.second);
        m_json.set("ui", u);
        return *this;
    }

    Node& Node::font(const std::string& id, double size, const std::string& color)
    {
        Json t = Json::object();
        t.set("value", m_json["text"]["value"].asString()).set("font", id).set("size", size);
        if (!color.empty()) t.set("color", color);
        m_json.set("text", t);
        return *this;
    }

    Node& Node::prop(const std::string& name, const Json& value)
    {
        m_props.set(name, value);
        m_json.set("props", m_props);
        return *this;
    }

    Json makeScene(const std::string& background, double gravityY, const std::string& script, const Json& entities)
    {
        Json gravity = Json::array();
        gravity.push(0);
        gravity.push(gravityY);
        Json scene = Json::object();
        scene.set("background", background).set("gravity", gravity);
        if (!script.empty()) scene.set("script", script);
        scene.set("entities", entities);
        return scene;
    }

    const std::vector<TemplateInfo>& templateList()
    {
        static const std::vector<TemplateInfo> list = {
            { "empty", buildEmptyTemplate },
            { "platformer", buildPlatformerTemplate },
            { "topdown", buildTopdownTemplate },
            { "shooter", buildShooterTemplate },
            { "menu", buildMenuTemplate },
            { "coop", buildCoopTemplate },
            { "mine", buildMineTemplate },
        };
        return list;
    }

    // ------------------------------------------------------------------ empty

    namespace
    {
        const char* EmptyLevel = R"WL(
// Skrypt sceny: gwiazdka do zbierania, piłki po kliknięciu i napisy na ekranie.

var colors = ["#f87171", "#facc15", "#4ade80", "#c084fc", "#fb923c"]
game.stars = 0

func add_ball(x, y) {
  var balls = find_all("ball")
  if len(balls) >= 25 { balls[0].destroy() }
  spawn({
    name: "Piłka", tags: ["ball"], x: x, y: y, w: 18, h: 18,
    vx: random(-120, 120),
    sprite: { shape: "circle", color: choice(colors) },
    body: { type: "dynamic", bounce: 0.75 },
    script: "scripts/ball.wl"
  })
}

func start() {
  add_ball(480, 80)
}

func update(dt) {
  if mouse_pressed(0) {
    add_ball(mouse_x(), mouse_y())
    sfx("click")
  }
  if pressed("r") { restart() }
}

func draw() {
  ui_text("Gwiazdki: " + game.stars, 12, 10, "#facc15", 2)
  ui_text("Rekord: " + load("stars", 0), 12, 44, "#94a3b8")
  ui_text("Strzałki / A D: ruch    Spacja: skok    Klik: piłka    R: od nowa", 64, 340, "#cbd5e1")
}
)WL";

        const char* EmptyPlayer = R"WL(
// Ruch gracza: przyspieszanie, skok i drobne "sprężynowanie" przy lądowaniu.

var speed = self.props.speed or 200
var jump_power = self.props.jump or 420
var was_on_ground = true
var squash = 0

func update(dt) {
  var move = 0
  if key("left") or key("a") { move -= 1 }
  if key("right") or key("d") { move += 1 }
  self.vx = lerp(self.vx, move * speed, min(1, dt * 14))

  if self.on_ground and (pressed("space") or pressed("up") or pressed("w")) {
    self.vy = -jump_power
    squash = -0.25
    sfx("jump")
  }
  // Krótkie naciśnięcie to niższy skok
  if self.vy < -100 and (released("space") or released("up") or released("w")) {
    self.vy = self.vy * 0.5
  }
  if self.on_ground and not was_on_ground { squash = 0.3 }
  was_on_ground = self.on_ground

  squash = lerp(squash, 0, min(1, dt * 12))
  var eyes = find("Oczy")
  if eyes != nil {
    eyes.x = self.x + move * 4
    eyes.y = self.y - 5 + squash * 8
  }
  if self.y > 500 {
    self.x = 120
    self.y = 100
    self.vy = 0
  }
}
)WL";

        const char* EmptyBall = R"WL(
// Piłka: odbija się od ścian, a gracz może ją podbijać.

var cooldown = 0

func update(dt) {
  cooldown = max(0, cooldown - dt)
  if self.on_ground { self.vx = lerp(self.vx, 0, min(1, dt * 1.5)) }
  if self.y > 500 { self.destroy() }
}

func on_collision(other) {
  if other.has_tag("player") and cooldown <= 0 {
    self.vy = -380
    self.vx = (self.x - other.x) * 12 + other.vx * 0.5
    cooldown = 0.25
    tone(300 + random(200), 0.06, "triangle")
  }
}
)WL";

        const char* EmptyStar = R"WL(
// Gwiazdka: unosi się, a po zebraniu pojawia się w nowym miejscu.

var spots = [[320, 150], [110, 190], [530, 190], [320, 270], [200, 90], [450, 80], [60, 280], [580, 280]]
var base_y = self.y

func update(dt) {
  self.rotation += 90 * dt
  self.y = base_y + sin(time() * 4) * 4
}

func on_collision(other) {
  if not other.has_tag("player") { return }
  game.stars += 1
  if game.stars > load("stars", 0) { save("stars", game.stars) }
  sfx("coin")
  var spot = choice(spots)
  while distance(spot[0], spot[1], other.x, other.y) < 120 {
    spot = choice(spots)
  }
  self.x = spot[0]
  base_y = spot[1]
  self.y = base_y
}
)WL";
    }

    TemplateFiles buildEmptyTemplate()
    {
        TemplateFiles t;
        Json e = Json::array();
        e.push(Node("Tytuł", 320, 100, 400, 40).label("Moja nowa gra", "#e2e8f0", 3).layer(-1));
        e.push(Node("Podłoga", 320, 322, 640, 24).tag("wall").rect("#334155").body("static"));
        e.push(Node("Trawa", 320, 312, 640, 4).rect("#4ade80").layer(1));
        e.push(Node("Ściana lewa", -10, 100, 20, 600).tag("wall").body("static"));
        e.push(Node("Ściana prawa", 650, 100, 20, 600).tag("wall").body("static"));
        e.push(Node("Półka lewa", 120, 230, 120, 14).tag("wall").rect("#475569").body("static"));
        e.push(Node("Półka prawa", 520, 230, 120, 14).tag("wall").rect("#475569").body("static"));
        e.push(Node("Półka środkowa", 320, 180, 100, 14).tag("wall").rect("#475569").body("static"));
        e.push(Node("Gwiazdka", 530, 190, 16, 16).tag("star").rect("#facc15").layer(2).script("scripts/star.wl"));
        e.push(Node("Gracz", 120, 280, 28, 28).tag("player").rect("#38bdf8").layer(3).body("dynamic")
                   .script("scripts/player.wl").prop("speed", 200).prop("jump", 420));
        e.push(Node("Oczy", 120, 275, 20, 8).label("o o", "#0f172a", 1).layer(4));
        t.json("scenes/main.scene.json", makeScene("#0f172a", 1000, "scripts/level.wl", e));
        t.text("scripts/level.wl", EmptyLevel);
        t.text("scripts/player.wl", EmptyPlayer);
        t.text("scripts/ball.wl", EmptyBall);
        t.text("scripts/star.wl", EmptyStar);
        return t;
    }
}
