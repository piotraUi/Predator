// Testy sterowania ekranowego (joystick i przyciski).
#include "wn/test.h"
#include "wn/touch.h"
#include "wn/runtime.h"
#include <cmath>

using namespace wn;
using namespace wn::runtime;

namespace
{
    InputState touchFrame(std::initializer_list<TouchPoint> points, bool mouse = false, float mx = 0, float my = 0)
    {
        InputState in;
        in.touchDevice = true;
        for (const TouchPoint& p : points) in.touches[in.touchCount++] = p;
        in.mouseDown[0] = mouse;
        in.mousePressed[0] = mouse;
        in.mouseX = mx;
        in.mouseY = my;
        return in;
    }
    TouchPoint finger(int id, float x, float y, bool pressed = false, bool released = false)
    {
        TouchPoint p;
        p.id = id; p.x = x; p.y = y; p.down = !released; p.pressed = pressed; p.released = released;
        return p;
    }
}

WN_TEST(touch_hidden_on_desktop_in_auto_mode)
{
    TouchControls t;
    t.configure(Json());
    InputState in;
    CHECK(!t.visible(in));
    in.touchDevice = true;
    CHECK(t.visible(in));
    Json on = Json::object();
    on.set("mode", "on");
    t.configure(on);
    CHECK(t.visible(InputState()));
    Json off = Json::object();
    off.set("mode", "off");
    t.configure(off);
    CHECK(!t.visible(in));
}

WN_TEST(touch_stick_maps_to_arrow_keys)
{
    TouchControls t;
    t.configure(Json());
    // ekran 640x360: promień joysticka 0.2*360 = 72, środek (margin+r, h-margin-r) = (97.2, 237.6)
    InputState a = t.process(touchFrame({ finger(1, 100, 238, true) }, true, 100, 238), 640, 360);
    CHECK(!a.isDown(Key::Left) && !a.isDown(Key::Right)); // środek: martwa strefa
    InputState b = t.process(touchFrame({ finger(1, 40, 238) }, true, 40, 238), 640, 360);
    CHECK(b.isDown(Key::Left));
    CHECK(b.wasPressed(Key::Left));
    CHECK(!b.isDown(Key::Right));
    CHECK(!b.mouseDown[0]); // palec na kontrolce nie klika
    InputState c = t.process(touchFrame({ finger(1, 150, 190) }, true, 150, 190), 640, 360);
    CHECK(c.isDown(Key::Right) && c.isDown(Key::Up));
    CHECK(!c.isDown(Key::Left));
    InputState d = t.process(touchFrame({ finger(1, 150, 190, false, true) }), 640, 360);
    CHECK(!d.isDown(Key::Right) && !d.isDown(Key::Up));
    CHECK(d.wasReleased(Key::Right));
}

WN_TEST(touch_button_presses_key)
{
    TouchControls t;
    Json cfg = Json::object();
    Json button = Json::object();
    button.set("label", "Skok").set("key", "space").set("x", 0.9).set("y", 0.8).set("radius", 0.1);
    Json list = Json::array();
    list.push(button);
    cfg.set("buttons", list).set("stick", false).set("mode", "on");
    t.configure(cfg);
    CHECK(!t.hasStick());
    CHECK(t.buttons().size() == 1);
    InputState a = t.process(touchFrame({ finger(3, 0.9f * 640, 0.8f * 360, true) }, true, 0.9f * 640, 0.8f * 360), 640, 360);
    CHECK(a.isDown(Key::Space) && a.wasPressed(Key::Space));
    CHECK(!a.mouseDown[0] && !a.mousePressed[0]);
    InputState b = t.process(touchFrame({ finger(3, 0.9f * 640, 0.8f * 360) }), 640, 360);
    CHECK(b.isDown(Key::Space) && !b.wasPressed(Key::Space));
    InputState c = t.process(touchFrame({ finger(3, 0.9f * 640, 0.8f * 360, false, true) }), 640, 360);
    CHECK(!c.isDown(Key::Space) && c.wasReleased(Key::Space));
}

WN_TEST(touch_outside_controls_still_clicks)
{
    TouchControls t;
    t.configure(Json());
    InputState a = t.process(touchFrame({ finger(1, 320, 60, true) }, true, 320, 60), 640, 360);
    CHECK(a.mouseDown[0] && a.mousePressed[0]);
    CHECK(!a.isDown(Key::Left));
}

WN_TEST(touch_two_fingers_stick_and_button)
{
    TouchControls t;
    t.configure(Json());
    // lewy kciuk na joysticku, prawy na pierwszym przycisku (Skok)
    const InputState a = t.process(touchFrame({ finger(1, 40, 238, true), finger(2, 640 - 31.2f - 46.8f, 360 - 23.4f - 46.8f, true) }), 640, 360);
    CHECK(a.isDown(Key::Left));
    CHECK(a.isDown(Key::Space));
}

WN_TEST(touch_config_round_trips_in_project_config)
{
    wn::Json j;
    std::string err;
    CHECK(wn::Json::parse("{\"name\":\"G\",\"touch\":{\"mode\":\"on\",\"stick\":false}}", j, err));
    const auto cfg = wn::runtime::ProjectConfig::fromJson(j);
    CHECK(cfg.touch["mode"].asString() == "on");
    CHECK(cfg.toJson()["touch"]["mode"].asString() == "on");
}
