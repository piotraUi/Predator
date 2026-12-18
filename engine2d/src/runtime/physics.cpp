// Fizyka: osobno oś X i Y, z przemiataniem (brak przenikania przy dużych prędkościach).
#include "internal.h"
#include <algorithm>
#include <cmath>
#include <unordered_map>

namespace wn::runtime
{
    namespace
    {
        constexpr double Eps = 1e-6;
        constexpr double GroundGap = 0.05;

        double left(const Entity& e) { return e.x - e.w / 2; }
        double right(const Entity& e) { return e.x + e.w / 2; }
        double top(const Entity& e) { return e.y - e.h / 2; }
        double bottom(const Entity& e) { return e.y + e.h / 2; }

        double overlapX(const Entity& a, const Entity& b) { return std::min(right(a), right(b)) - std::max(left(a), left(b)); }
        double overlapY(const Entity& a, const Entity& b) { return std::min(bottom(a), bottom(b)) - std::max(top(a), top(b)); }

        bool blocks(const Entity& e) { return e.alive && e.solid && (e.body == BodyType::Static || e.body == BodyType::Kinematic); }

        // Przesuwa ciało wzdłuż osi do pierwszej przeszkody. Zwraca przeszkodę, która je zatrzymała.
        // Platforma jednokierunkowa blokuje tylko ruch "w dół" (zgodnie z grawitacją) ciała, które było nad nią
        bool oneWayIgnores(const Entity& e, const Entity& s, double delta, bool horizontal, double down)
        {
            if (!s.oneWay) return false;
            if (horizontal || delta * down <= 0) return true;
            return down > 0 ? bottom(e) > top(s) + 1e-4 : top(e) < bottom(s) - 1e-4;
        }

        Entity* sweep(Entity& e, double delta, bool horizontal, const std::vector<Entity*>& solids, const Entity* ignore = nullptr,
                      double down = 1)
        {
            if (delta == 0) return nullptr;
            Entity* hit = nullptr;
            double allowed = delta;
            for (Entity* s : solids)
            {
                if (s == ignore || s == &e) continue;
                if (oneWayIgnores(e, *s, delta, horizontal, down)) continue;
                if ((horizontal ? overlapY(e, *s) : overlapX(e, *s)) <= Eps) continue;
                double gap;
                if (delta > 0)
                {
                    gap = horizontal ? left(*s) - right(e) : top(*s) - bottom(e);
                    if (gap >= -1e-4 && gap < allowed) { allowed = std::max(gap, 0.0); hit = s; }
                    else if (gap >= -1e-4 && gap <= allowed && !hit) hit = s;
                }
                else
                {
                    gap = horizontal ? right(*s) - left(e) : bottom(*s) - top(e);
                    if (gap <= 1e-4 && gap > allowed) { allowed = std::min(gap, 0.0); hit = s; }
                    else if (gap <= 1e-4 && gap >= allowed && !hit) hit = s;
                }
            }
            if (!hit)
            {
                (horizontal ? e.x : e.y) += delta;
                return nullptr;
            }
            // Ustawienie dokładnie przy krawędzi (bez narastania błędów zaokrągleń)
            if (horizontal) e.x = delta > 0 ? left(*hit) - e.w / 2 : right(*hit) + e.w / 2;
            else e.y = delta > 0 ? top(*hit) - e.h / 2 : bottom(*hit) + e.h / 2;
            return hit;
        }

        // Wypycha ciało, które już tkwi w przeszkodzie (teleport, pojawienie się, ruchoma platforma)
        void depenetrate(Entity& e, const std::vector<Entity*>& solids)
        {
            for (int pass = 0; pass < 4; pass++)
            {
                bool moved = false;
                for (Entity* s : solids)
                {
                    if (s == &e || s->oneWay) continue;
                    const double ox = overlapX(e, *s), oy = overlapY(e, *s);
                    if (ox <= 1e-4 || oy <= 1e-4) continue;
                    if (ox < oy)
                    {
                        const double dir = e.x < s->x ? -1 : 1;
                        e.x += dir * ox;
                        if (e.vx * dir < 0) e.vx = 0;
                    }
                    else
                    {
                        const double dir = e.y < s->y ? -1 : 1;
                        e.y += dir * oy;
                        if (e.vy * dir < 0) e.vy = 0;
                    }
                    moved = true;
                }
                if (!moved) break;
            }
        }

        double rebound(double velocity, double bounce, double threshold)
        {
            const double v = -velocity * bounce;
            return std::abs(v) <= threshold ? 0 : v;
        }
    }

    bool touchingEntities(const Entity& a, const Entity& b)
    {
        constexpr double Tolerance = 0.5;
        const double ox = overlapX(a, b), oy = overlapY(a, b);
        // Styk krawędziami się liczy, styk samymi rogami nie
        return ox > -Tolerance && oy > -Tolerance && (std::min(ox, oy) > 0 || std::max(ox, oy) > Tolerance);
    }

    namespace
    {
        // Kafelki pełne i jednokierunkowe w pobliżu ciała jako tymczasowe, nieruchome prostokąty
        void collectTiles(const std::vector<Tilemap>& maps, const Entity& e, double reachX, double reachY, std::vector<Entity>& out)
        {
            const double x0 = left(e) - reachX - 1, x1 = right(e) + reachX + 1, y0 = top(e) - reachY - 1, y1 = bottom(e) + reachY + 1;
            for (const Tilemap& m : maps)
            {
                if (m.cols <= 0 || m.rows <= 0 || (m.solid.empty() && m.oneWay.empty())) continue;
                const int cx0 = std::max(0, int(std::floor((x0 - m.x) / m.tileW))), cx1 = std::min(m.cols - 1, int(std::floor((x1 - m.x) / m.tileW)));
                const int cy0 = std::max(0, int(std::floor((y0 - m.y) / m.tileH))), cy1 = std::min(m.rows - 1, int(std::floor((y1 - m.y) / m.tileH)));
                for (int cy = cy0; cy <= cy1; cy++)
                    for (int cx = cx0; cx <= cx1; cx++)
                    {
                        const bool full = m.isSolid(cx, cy), thin = !full && m.isOneWay(cx, cy);
                        if (!full && !thin) continue;
                        if (out.size() > 4096) return;
                        Entity t;
                        t.body = BodyType::Static;
                        t.solid = true;
                        t.oneWay = thin;
                        t.x = m.x + (cx + 0.5) * m.tileW;
                        t.y = m.y + (cy + 0.5) * m.tileH;
                        t.w = m.tileW;
                        t.h = m.tileH;
                        out.push_back(std::move(t));
                    }
            }
        }

        // Ruch z popychaniem: ciało 'hard' wpychające się w inne ciało 'hard' przesuwa je (skrzynie)
        Entity* moveAxis(Entity& e, double delta, bool horizontal, const std::vector<Entity*>& solids, double down, int depth)
        {
            const double before = horizontal ? e.x : e.y;
            Entity* hit = sweep(e, delta, horizontal, solids, nullptr, down);
            if (!hit || !horizontal || !e.hard || !hit->hard || hit->body != BodyType::Dynamic || depth >= 3) return hit;
            const double rest = delta - ((horizontal ? e.x : e.y) - before);
            if (std::abs(rest) < 1e-9) return hit;
            // inne ciało odpycha się od tego samego otoczenia, ale nie od nas
            moveAxis(*hit, rest, horizontal, solids, down, depth + 1);
            return sweep(e, rest, horizontal, solids, nullptr, down); // idziemy dalej o tyle, o ile ustąpiło
        }
    }

    void stepPhysics(std::vector<EntityPtr>& entities, const std::vector<Tilemap>& tilemaps, double gravityX, double gravityY, double dt)
    {
        std::vector<Entity*> solids, hardBodies, ladders;
        std::unordered_map<uint64_t, Entity*> carriers;
        for (auto& ptr : entities)
        {
            Entity& e = *ptr;
            if (!e.alive) continue;
            if (e.body == BodyType::Kinematic)
            {
                e.x += e.vx * dt;
                e.y += e.vy * dt;
            }
            if (e.body == BodyType::Static || e.body == BodyType::Kinematic)
            {
                // Obejmuje też przesunięcia wykonane przez skrypt (np. self.x += ...)
                e.moveX = e.x - e.lastX;
                e.moveY = e.y - e.lastY;
                if (blocks(e))
                {
                    solids.push_back(&e);
                    carriers[e.id] = &e;
                }
                if (e.ladder) ladders.push_back(&e);
            }
            else if (e.body == BodyType::Dynamic && e.hard && e.solid) hardBodies.push_back(&e);
        }

        const double down = gravityY < 0 ? -1 : 1;
        std::vector<Entity> tiles;
        for (auto& ptr : entities)
        {
            Entity& e = *ptr;
            if (!e.alive || e.body != BodyType::Dynamic) continue;
            const bool falls = e.gravity;

            // Ruchoma platforma zabiera to, co na niej stoi
            if (e.solid && e.onGround && e.vy * (gravityY < 0 ? -1 : 1) >= 0)
            {
                const auto found = carriers.find(e.groundId);
                if (found != carriers.end())
                {
                    const Entity* carrier = found->second;
                    // Duży skok to teleport, nie ruch platformy
                    if (std::abs(carrier->moveX) < 64 && std::abs(carrier->moveY) < 64)
                    {
                        sweep(e, carrier->moveX, true, solids, carrier, down);
                        sweep(e, carrier->moveY, false, solids, carrier, down);
                    }
                }
            }

            // Drabina: ciało w jej obrębie nie spada (skrypt steruje wspinaczką przez self.vy)
            e.onLadder = false;
            for (const Entity* l : ladders)
                if (overlapX(e, *l) > 0 && overlapY(e, *l) > 0) { e.onLadder = true; break; }

            if (falls && !e.onLadder)
            {
                e.vx += gravityX * dt;
                e.vy += gravityY * dt;
            }
            else if (e.onLadder) e.vy *= std::max(0.0, 1.0 - 12.0 * dt);
            e.vx = std::clamp(e.vx, -100000.0, 100000.0);
            e.vy = std::clamp(e.vy, -100000.0, 100000.0);

            if (!e.solid)
            {
                e.x += e.vx * dt;
                e.y += e.vy * dt;
                e.onGround = false;
                e.groundId = 0;
                continue;
            }

            // Przeszkody dla tego ciała: bloki, kafelki w zasięgu ruchu i inne ciała 'hard'
            std::vector<Entity*> obstacles = solids;
            tiles.clear();
            if (!tilemaps.empty())
            {
                tiles.reserve(256);
                collectTiles(tilemaps, e, std::abs(e.vx * dt) + 2, std::abs(e.vy * dt) + 2, tiles);
                for (Entity& t : tiles) obstacles.push_back(&t);
            }
            if (e.hard)
                for (Entity* other : hardBodies)
                    if (other != &e) obstacles.push_back(other);

            depenetrate(e, obstacles);

            if (Entity* s = moveAxis(e, e.vx * dt, true, obstacles, down, 0))
                e.vx = rebound(e.vx, std::max(e.bounce, s->bounce), falls ? std::abs(gravityX) * dt * 1.5 : 0);
            if (Entity* s = moveAxis(e, e.vy * dt, false, obstacles, down, 0))
            {
                const bool landed = e.vy * down > 0;
                if (landed && s->spring > 0) e.vy = -s->spring * down; // sprężyna
                else e.vy = rebound(e.vy, std::max(e.bounce, s->bounce), falls ? std::abs(gravityY) * dt * 1.5 : 0);
            }

            // Czy coś jest tuż pod stopami (w kierunku grawitacji)
            e.onGround = false;
            e.groundId = 0;
            if (e.vy * down <= 1e-6)
            {
                for (Entity* s : obstacles)
                {
                    if (s == &e || overlapX(e, *s) <= Eps) continue;
                    const double gap = down > 0 ? top(*s) - bottom(e) : top(e) - bottom(*s);
                    if (gap >= -1e-4 && gap <= GroundGap)
                    {
                        e.onGround = true;
                        e.groundId = s->id;
                        // Preferuj platformę pod środkiem obiektu
                        if (e.x >= left(*s) && e.x <= right(*s)) break;
                    }
                }
            }
        }

        for (auto& ptr : entities)
        {
            ptr->lastX = ptr->x;
            ptr->lastY = ptr->y;
        }
    }
}
