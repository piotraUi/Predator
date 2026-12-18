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
        // Pochylnia: powierzchnia od (left, bottom - hl * wysokość) do (right, bottom - hr * wysokość); pod nią jest pełno
        struct Slope
        {
            double left = 0, right = 0, top = 0, bottom = 0, hl = 0, hr = 1;
            uint64_t id = 0;
            double yAt(double x) const
            {
                const double t = right > left ? std::clamp((x - left) / (right - left), 0.0, 1.0) : 0.0;
                return bottom - (hl + (hr - hl) * t) * (bottom - top);
            }
            double grade() const { return right > left ? std::abs(hr - hl) * (bottom - top) / (right - left) : 0.0; }
        };

        // Kafelki pełne i jednokierunkowe w pobliżu ciała jako tymczasowe, nieruchome prostokąty.
        // 'slopes' != nullptr: kafelki-pochylnie trafiają tam jako powierzchnie; nullptr (grawitacja w bok, tryb z góry): pełne bloki.
        void collectTiles(const std::vector<Tilemap>& maps, const Entity& e, double reachX, double reachY, std::vector<Entity>& out,
                          std::vector<Slope>* slopes)
        {
            const double x0 = left(e) - reachX - 1, x1 = right(e) + reachX + 1, y0 = top(e) - reachY - 1, y1 = bottom(e) + reachY + 1;
            for (const Tilemap& m : maps)
            {
                if (m.cols <= 0 || m.rows <= 0 || (m.solid.empty() && m.oneWay.empty() && m.slopes.empty())) continue;
                const int cx0 = std::max(0, int(std::floor((x0 - m.x) / m.tileW))), cx1 = std::min(m.cols - 1, int(std::floor((x1 - m.x) / m.tileW)));
                const int cy0 = std::max(0, int(std::floor((y0 - m.y) / m.tileH))), cy1 = std::min(m.rows - 1, int(std::floor((y1 - m.y) / m.tileH)));
                for (int cy = cy0; cy <= cy1; cy++)
                    for (int cx = cx0; cx <= cx1; cx++)
                    {
                        const auto slope = m.slopes.empty() ? m.slopes.end() : m.slopes.find(m.at(cx, cy));
                        const bool isSlope = slope != m.slopes.end();
                        if (isSlope && slopes)
                        {
                            Slope s;
                            s.left = m.x + cx * m.tileW;
                            s.right = s.left + m.tileW;
                            s.top = m.y + cy * m.tileH;
                            s.bottom = s.top + m.tileH;
                            s.hl = slope->second.first;
                            s.hr = slope->second.second;
                            slopes->push_back(s);
                            continue;
                        }
                        const bool full = isSlope || m.isSolid(cx, cy), thin = !full && m.isOneWay(cx, cy);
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

        // Wchodzenie po schodach: ciało zatrzymane przez przeszkodę niższą niż stepHeight wchodzi na nią i idzie dalej
        bool tryStep(Entity& e, double rest, const std::vector<Entity*>& solids, double down)
        {
            if (std::abs(rest) < 1e-6) return false;
            const double x0 = e.x, y0 = e.y;
            if (sweep(e, -down * e.stepHeight, false, solids, nullptr, down)) // coś wisi nad stopniem
            {
                e.y = y0;
                return false;
            }
            sweep(e, rest, true, solids, nullptr, down);
            if (std::abs(e.x - x0) < 0.5)
            {
                e.x = x0;
                e.y = y0;
                return false;
            }
            sweep(e, down * (e.stepHeight + 1), false, solids, nullptr, down); // osiądź na stopniu
            return true;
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
        // Pochylnie działają przy zwykłej grawitacji w dół; przy grawitacji w bok, do góry albo bez niej (widok z góry) to zwykłe bloki
        const bool slopesOn = gravityX == 0 && gravityY > 0;
        std::vector<Entity*> solids, hardBodies, ladders;
        std::vector<Slope> entitySlopes;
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
                if (blocks(e) && e.hasSlope && slopesOn && e.body == BodyType::Static)
                {
                    Slope s;
                    s.left = left(e);
                    s.right = right(e);
                    s.top = top(e);
                    s.bottom = bottom(e);
                    s.hl = e.slopeL;
                    s.hr = e.slopeR;
                    s.id = e.id;
                    entitySlopes.push_back(s);
                }
                else if (blocks(e))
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
        std::vector<Slope> tileSlopes, nearSlopes;
        for (auto& ptr : entities)
        {
            Entity& e = *ptr;
            if (!e.alive || e.body != BodyType::Dynamic) continue;
            const bool falls = e.gravity;
            const bool wasGround = e.onGround;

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
            tileSlopes.clear();
            nearSlopes.clear();
            const double reachX = std::abs(e.vx * dt) + 2, reachY = std::abs(e.vy * dt) + 2;
            if (!tilemaps.empty())
            {
                tiles.reserve(256);
                collectTiles(tilemaps, e, reachX, reachY, tiles, slopesOn ? &tileSlopes : nullptr);
                for (Entity& t : tiles) obstacles.push_back(&t);
            }
            // Pochylnie w pobliżu ciała (z kafelków i obiektów)
            for (const Slope& s : tileSlopes) nearSlopes.push_back(s);
            for (const Slope& s : entitySlopes)
                if (s.right >= left(e) - reachX - 1 && s.left <= right(e) + reachX + 1 && s.bottom >= top(e) - reachY - 1 && s.top <= bottom(e) + reachY + 1)
                    nearSlopes.push_back(s);
            if (e.hard)
                for (Entity* other : hardBodies)
                    if (other != &e) obstacles.push_back(other);

            depenetrate(e, obstacles);

            const double startX = e.x, startBottom = bottom(e);
            if (Entity* s = moveAxis(e, e.vx * dt, true, obstacles, down, 0))
            {
                if (!(wasGround && e.stepHeight > 0 && tryStep(e, e.vx * dt - (e.x - startX), obstacles, down)))
                    e.vx = rebound(e.vx, std::max(e.bounce, s->bounce), falls ? std::abs(gravityX) * dt * 1.5 : 0);
            }
            // Pochylnia nie zatrzymuje ruchu poziomego, ale jej tylna (stroma) ściana tak: zbyt głębokie wejście w pochylnię z boku cofa ruch
            const Slope* under = nullptr;
            // Ciało leży na pochylni swoim dolnym rogiem od strony wyższej części powierzchni (jak prostokąt na skosie):
            // bierzemy najwyższy punkt powierzchni pod szerokością ciała
            auto surfaceUnder = [&]() {
                under = nullptr;
                double best = 1e300;
                for (const Slope& s : nearSlopes)
                {
                    const double a = std::max(left(e), s.left), b = std::min(right(e), s.right);
                    if (b - a <= 1e-3) continue;
                    const double y = std::min(s.yAt(a), s.yAt(b));
                    if (y < best)
                    {
                        best = y;
                        under = &s;
                    }
                }
                return best;
            };
            if (!nearSlopes.empty() && e.x != startX)
            {
                const double ys = surfaceUnder();
                if (under)
                {
                    const double depth = startBottom - ys;
                    if (depth > std::abs(e.x - startX) * under->grade() + 2.0 && startBottom <= under->bottom + 1e-3 && depth > 0)
                    {
                        // stoimy tuż przy ścianie pochylni
                        e.x = e.x > startX ? std::max(startX, under->left - e.w / 2) : std::min(startX, under->right + e.w / 2);
                        e.vx = 0;
                    }
                }
            }
            double dy = e.vy * dt;
            bool ceiling = false;
            if (!nearSlopes.empty() && dy * down < 0)
            {
                // spód pochylni jest płaski: skacząc od dołu, uderzamy w niego jak w zwykły blok
                for (const Slope& s : nearSlopes)
                {
                    if (std::min(right(e), s.right) - std::max(left(e), s.left) <= Eps) continue;
                    const double gap = s.bottom - top(e);
                    if (gap <= 1e-4 && gap > dy)
                    {
                        dy = std::min(0.0, gap);
                        ceiling = true;
                    }
                }
            }
            if (ceiling && e.vy * down < 0)
            {
                e.y += dy;
                e.vy = rebound(e.vy, e.bounce, falls ? std::abs(gravityY) * dt * 1.5 : 0);
            }
            else if (Entity* s = moveAxis(e, dy, false, obstacles, down, 0))
            {
                const bool landed = e.vy * down > 0;
                if (landed && s->spring > 0) e.vy = -s->spring * down; // sprężyna
                else e.vy = rebound(e.vy, std::max(e.bounce, s->bounce), falls ? std::abs(gravityY) * dt * 1.5 : 0);
            }

            // Pochylnie: stopa (środek ciała) ma leżeć na powierzchni. Wejście w pochylnię z boku podnosi ciało,
            // zejście z niej (gdy staliśmy na ziemi) przyciąga w dół, a lądowanie z góry zatrzymuje na powierzchni.
            bool slopeGround = false;
            uint64_t slopeId = 0;
            if (!nearSlopes.empty())
            {
                const double ys = surfaceUnder();
                if (under)
                {
                    const double foot = bottom(e);
                    const double snap = std::abs(e.x - startX) * under->grade() + 1.5;
                    if (foot > ys + 1e-6)
                    {
                        // w środku pochylni (albo przeszliśmy przez jej powierzchnię w tym kroku): wynieś na powierzchnię
                        if (foot <= under->bottom + 1e-3 || startBottom <= ys + 1.0)
                        {
                            e.y = ys - e.h / 2;
                            if (e.vy * down > 0) e.vy = 0;
                            slopeGround = true;
                        }
                    }
                    else
                    {
                        const double gap = ys - foot;
                        if (gap <= GroundGap && e.vy * down >= -1e-6) slopeGround = true;
                        else if (wasGround && e.vy * down >= 0 && gap <= snap)
                        {
                            e.y = ys - e.h / 2;
                            e.vy = 0;
                            slopeGround = true;
                        }
                    }
                    slopeId = under->id;
                }
                else if (e.onSlope && e.vy * down >= 0)
                {
                    // zeszliśmy z pochylni na ziemię: dosuń ciało do podłoża, żeby nie wisiało kilka klatek nad nim
                    const double y0 = e.y;
                    if (sweep(e, down * (std::abs(e.x - startX) * e.slopeGrade + 1.5), false, obstacles, nullptr, down)) e.vy = 0;
                    else e.y = y0;
                }
            }
            e.onSlope = slopeGround;
            e.slopeGrade = slopeGround && under ? under->grade() : 0;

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
            if (slopeGround)
            {
                e.onGround = true;
                e.groundId = slopeId;
            }
        }

        for (auto& ptr : entities)
        {
            ptr->lastX = ptr->x;
            ptr->lastY = ptr->y;
        }
    }
}
