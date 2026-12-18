// Parser TrueType i wygładzający rasteryzator obrysów (pokrycie liczone dokładnie z pól).
#include "ttf.h"

#include <algorithm>
#include <cmath>

namespace wn::gfx
{
    namespace
    {
        constexpr int MaxBitmap = 1024;    // większe glify są pomijane
        constexpr int MaxDepth = 6;        // zagnieżdżenie glifów złożonych
        constexpr int MaxComponents = 256; // łącznie na jeden glif
        constexpr size_t MaxEdges = 100000;
        constexpr size_t MaxPairSubtables = 128;

        constexpr uint32_t tag(const char* t)
        {
            return uint32_t(uint8_t(t[0])) << 24 | uint32_t(uint8_t(t[1])) << 16 |
                   uint32_t(uint8_t(t[2])) << 8 | uint32_t(uint8_t(t[3]));
        }

        struct Point { double x, y; };

        size_t bits(uint32_t v)
        {
            size_t n = 0;
            for (; v; v &= v - 1) n++;
            return n;
        }

        // Dodaje do bufora pole pod odcinkiem; suma prefiksowa wiersza daje pokrycie.
        // Współrzędne w [0, width] x [0, height], wiersz bufora ma width + 2 komórki.
        void accumulate(std::vector<float>& area, int stride, int height, Point a, Point b)
        {
            if (a.y == b.y) return;
            double direction = 1;
            if (a.y > b.y) { std::swap(a, b); direction = -1; }
            const double slope = (b.x - a.x) / (b.y - a.y);
            const int last = std::min(height, int(std::ceil(b.y)));
            const double limit = stride - 2;
            double x = a.x;
            for (int row = int(a.y); row < last; row++)
            {
                const double dy = std::min(double(row + 1), b.y) - std::max(double(row), a.y);
                const double next = x + slope * dy;
                const double d = dy * direction;
                const double x0 = std::max(0.0, std::min(std::min(x, next), limit));
                const double x1 = std::max(0.0, std::min(std::max(x, next), limit));
                const int i0 = int(x0), i1 = int(std::ceil(x1));
                float* line = area.data() + size_t(row) * size_t(stride);
                if (i1 <= i0 + 1)
                {
                    const double mid = (x0 + x1) / 2 - i0;
                    line[i0] += float(d * (1 - mid));
                    line[i0 + 1] += float(d * mid);
                }
                else
                {
                    const double inv = 1 / (x1 - x0), f0 = x0 - i0, f1 = x1 - (i1 - 1);
                    const double first = 0.5 * inv * (1 - f0) * (1 - f0), tail = 0.5 * inv * f1 * f1;
                    line[i0] += float(d * first);
                    if (i1 == i0 + 2) line[i0 + 1] += float(d * (1 - first - tail));
                    else
                    {
                        const double second = inv * (1.5 - f0);
                        line[i0 + 1] += float(d * (second - first));
                        for (int i = i0 + 2; i < i1 - 1; i++) line[i] += float(d * inv);
                        const double before = second + (i1 - i0 - 3) * inv;
                        line[i1 - 1] += float(d * (1 - before - tail));
                    }
                    line[i1] += float(d * tail);
                }
                x = next;
            }
        }
    }

    // Obrys w pikselach jako lista odcinków
    struct Face::Outline
    {
        struct Edge { Point a, b; };
        std::vector<Edge> edges;
        int components = 0;

        void line(Point a, Point b)
        {
            if (edges.size() < MaxEdges) edges.push_back({ a, b });
        }

        // Krzywa kwadratowa dzielona na odcinki z błędem poniżej ~0.1 piksela
        void curve(Point a, Point c, Point b)
        {
            const double dx = a.x - 2 * c.x + b.x, dy = a.y - 2 * c.y + b.y;
            const double deviation = std::sqrt(dx * dx + dy * dy);
            int steps = 1;
            if (deviation > 0.4) steps = int(std::min(64.0, std::ceil(std::sqrt(deviation * 2.5))));
            Point previous = a;
            for (int i = 1; i <= steps; i++)
            {
                const double t = double(i) / steps, u = 1 - t;
                const Point p{ u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y };
                line(previous, p);
                previous = p;
            }
        }
    };

    bool Face::load(Bytes data, std::string& error)
    {
        m_data = std::move(data);
        const size_t size = m_data.size();
        if (size < 12) { error = "Plik czcionki jest pusty lub za krótki"; return false; }
        const uint32_t version = u32(0);
        if (version == tag("OTTO")) { error = "Czcionki OpenType z obrysami CFF nie są obsługiwane; użyj pliku TTF"; return false; }
        if (version == tag("ttcf")) { error = "Kolekcje czcionek (TTC) nie są obsługiwane; użyj pliku TTF"; return false; }
        if (version == tag("wOFF") || version == tag("wOF2")) { error = "Format WOFF nie jest obsługiwany; użyj pliku TTF"; return false; }
        if (version != 0x00010000u && version != tag("true")) { error = "To nie jest plik czcionki TrueType"; return false; }

        Table head, maxp, hhea, cmap, os2;
        const uint32_t count = u16(4);
        if (12 + size_t(count) * 16 > size) { error = "Uszkodzony spis tabel czcionki"; return false; }
        for (uint32_t i = 0; i < count; i++)
        {
            const size_t record = 12 + size_t(i) * 16;
            const Table t{ u32(record + 8), u32(record + 12) };
            if (t.offset > size || t.length > size - t.offset) { error = "Uszkodzona czcionka: tabela wychodzi poza plik"; return false; }
            switch (u32(record))
            {
            case tag("head"): head = t; break;
            case tag("maxp"): maxp = t; break;
            case tag("hhea"): hhea = t; break;
            case tag("hmtx"): m_hmtx = t; break;
            case tag("loca"): m_loca = t; break;
            case tag("glyf"): m_glyf = t; break;
            case tag("cmap"): cmap = t; break;
            case tag("kern"): m_kern = t; break;
            case tag("GPOS"): m_gpos = t; break;
            case tag("OS/2"): os2 = t; break;
            default: break;
            }
        }
        if (head.length < 54 || maxp.length < 6 || hhea.length < 36 || !m_hmtx.length || !m_loca.length || !m_glyf.length || cmap.length < 4)
        {
            error = "Czcionce brakuje wymaganych tabel (head, maxp, hhea, hmtx, loca, glyf, cmap)";
            return false;
        }

        m_unitsPerEm = int(u16(head.offset + 18));
        if (m_unitsPerEm < 16 || m_unitsPerEm > 16384) { error = "Uszkodzona czcionka: błędna liczba jednostek na em"; return false; }
        m_longLoca = u16(head.offset + 50) != 0;
        const size_t entry = m_longLoca ? 4 : 2;
        if (m_loca.length / entry < 2) { error = "Uszkodzona czcionka: pusta tabela loca"; return false; }
        m_numGlyphs = uint32_t(std::min<size_t>(u16(maxp.offset + 4), m_loca.length / entry - 1));
        if (m_numGlyphs == 0) { error = "Czcionka nie zawiera glifów"; return false; }

        m_ascender = s16(hhea.offset + 4);
        m_descender = s16(hhea.offset + 6);
        m_lineGap = std::max(0, s16(hhea.offset + 8));
        m_numMetrics = uint32_t(std::min<size_t>(u16(hhea.offset + 34), m_hmtx.length / 4));
        if (m_numMetrics == 0) { error = "Uszkodzona czcionka: brak szerokości znaków"; return false; }
        if (m_ascender <= m_descender || m_ascender - m_descender > 4 * m_unitsPerEm)
        {
            m_ascender = m_unitsPerEm * 4 / 5;
            m_descender = -m_unitsPerEm / 5;
        }
        m_lineGap = std::min(m_lineGap, m_unitsPerEm);
        if (os2.length >= 88 && u16(os2.offset) >= 2)
        {
            const int x = s16(os2.offset + 86);
            if (x > 0 && x <= m_unitsPerEm) m_xHeight = x;
        }

        // wybór podtabeli cmap: pełny Unicode (format 12) przed podstawowym (format 4)
        const uint32_t tables = u16(cmap.offset + 2);
        int best = 0;
        for (uint32_t i = 0; i < tables && 4 + size_t(i + 1) * 8 <= cmap.length; i++)
        {
            const size_t record = cmap.offset + 4 + size_t(i) * 8;
            const uint32_t platform = u16(record), encoding = u16(record + 2);
            const size_t offset = u32(record + 4);
            if (!(platform == 0 || (platform == 3 && (encoding == 1 || encoding == 10)))) continue;
            if (offset >= cmap.length || cmap.length - offset < 16) continue;
            const int format = int(u16(cmap.offset + offset));
            const int rank = format == 12 ? 2 : format == 4 ? 1 : 0;
            if (rank > best)
            {
                best = rank;
                m_cmap = cmap.offset + offset;
                m_cmapEnd = cmap.offset + cmap.length;
                m_cmapFormat = format;
            }
        }
        if (!best) { error = "Czcionka nie ma obsługiwanej tablicy znaków Unicode (cmap 4 lub 12)"; return false; }

        findPairLookups();
        return true;
    }

    uint32_t Face::glyphIndex(uint32_t cp) const
    {
        uint32_t glyph = 0;
        if (m_cmapFormat == 12)
        {
            size_t lo = 0, hi = std::min<size_t>(u32(m_cmap + 12), (m_cmapEnd - m_cmap - 16) / 12);
            while (lo < hi)
            {
                const size_t mid = (lo + hi) / 2, group = m_cmap + 16 + mid * 12;
                if (cp > u32(group + 4)) lo = mid + 1;
                else if (cp < u32(group)) hi = mid;
                else { glyph = u32(group + 8) + (cp - u32(group)); break; }
            }
        }
        else if (m_cmapFormat == 4 && cp <= 0xFFFF)
        {
            const size_t segments = u16(m_cmap + 6) / 2;
            if (16 + segments * 8 > m_cmapEnd - m_cmap) return 0;
            const size_t ends = m_cmap + 14, starts = ends + segments * 2 + 2;
            const size_t deltas = starts + segments * 2, ranges = deltas + segments * 2;
            size_t lo = 0, hi = segments;
            while (lo < hi)
            {
                const size_t mid = (lo + hi) / 2;
                if (cp > u16(ends + mid * 2)) lo = mid + 1;
                else hi = mid;
            }
            if (lo >= segments) return 0;
            const uint32_t start = u16(starts + lo * 2);
            if (cp < start) return 0;
            const uint32_t delta = u16(deltas + lo * 2), range = u16(ranges + lo * 2);
            if (range == 0) glyph = (cp + delta) & 0xFFFF;
            else
            {
                const size_t at = ranges + lo * 2 + range + size_t(cp - start) * 2;
                if (at + 2 > m_cmapEnd) return 0;
                glyph = u16(at);
                if (glyph) glyph = (glyph + delta) & 0xFFFF;
            }
        }
        return glyph < m_numGlyphs ? glyph : 0;
    }

    int Face::advance(uint32_t glyph) const
    {
        if (!m_numMetrics) return 0;
        return int(u16(m_hmtx.offset + size_t(std::min(glyph, m_numMetrics - 1)) * 4));
    }

    // --- kerning: GPOS (funkcja "kern"), a gdy go brak, klasyczna tabela "kern" ---

    void Face::findPairLookups()
    {
        if (m_gpos.length < 10) return;
        const size_t base = m_gpos.offset;
        const size_t features = base + u16(base + 6), lookups = base + u16(base + 8);
        std::vector<uint32_t> indices;
        const uint32_t featureCount = std::min(u16(features), 512u);
        for (uint32_t i = 0; i < featureCount; i++)
        {
            const size_t record = features + 2 + size_t(i) * 6;
            if (u32(record) != tag("kern")) continue;
            const size_t feature = features + u16(record + 4);
            const uint32_t n = std::min(u16(feature + 2), 64u);
            for (uint32_t k = 0; k < n; k++) indices.push_back(u16(feature + 4 + size_t(k) * 2));
        }
        std::sort(indices.begin(), indices.end());
        indices.erase(std::unique(indices.begin(), indices.end()), indices.end());
        const uint32_t lookupCount = u16(lookups);
        size_t total = 0;
        for (uint32_t index : indices)
        {
            if (index >= lookupCount) continue;
            const size_t lookup = lookups + u16(lookups + 2 + size_t(index) * 2);
            const uint32_t type = u16(lookup), n = u16(lookup + 4);
            std::vector<size_t> subtables;
            for (uint32_t k = 0; k < n && total < MaxPairSubtables; k++)
            {
                size_t sub = lookup + u16(lookup + 6 + size_t(k) * 2);
                uint32_t subType = type;
                if (type == 9) // rozszerzenie z 32-bitowym przesunięciem
                {
                    subType = u16(sub + 2);
                    sub += u32(sub + 4);
                }
                if (subType == 2 && sub < base + m_gpos.length) { subtables.push_back(sub); total++; }
            }
            if (!subtables.empty()) m_pairLookups.push_back(std::move(subtables));
        }
    }

    int Face::coverageIndex(size_t table, uint32_t glyph) const
    {
        const uint32_t format = u16(table);
        size_t lo = 0, hi = u16(table + 2);
        while (lo < hi)
        {
            const size_t mid = (lo + hi) / 2;
            if (format == 1)
            {
                const uint32_t g = u16(table + 4 + mid * 2);
                if (glyph > g) lo = mid + 1;
                else if (glyph < g) hi = mid;
                else return int(mid);
            }
            else if (format == 2)
            {
                const size_t range = table + 4 + mid * 6;
                if (glyph > u16(range + 2)) lo = mid + 1;
                else if (glyph < u16(range)) hi = mid;
                else return int(u16(range + 4) + glyph - u16(range));
            }
            else break;
        }
        return -1;
    }

    uint32_t Face::classOf(size_t table, uint32_t glyph) const
    {
        const uint32_t format = u16(table);
        if (format == 1)
        {
            const uint32_t first = u16(table + 2), n = u16(table + 4);
            return glyph >= first && glyph - first < n ? u16(table + 6 + size_t(glyph - first) * 2) : 0;
        }
        if (format != 2) return 0;
        size_t lo = 0, hi = u16(table + 2);
        while (lo < hi)
        {
            const size_t mid = (lo + hi) / 2, range = table + 4 + mid * 6;
            if (glyph > u16(range + 2)) lo = mid + 1;
            else if (glyph < u16(range)) hi = mid;
            else return u16(range + 4);
        }
        return 0;
    }

    bool Face::pairAdjust(size_t sub, uint32_t left, uint32_t right, int& value) const
    {
        const uint32_t format = u16(sub);
        const int index = coverageIndex(sub + u16(sub + 2), left);
        if (index < 0) return false;
        const uint32_t format1 = u16(sub + 4), format2 = u16(sub + 6);
        const size_t size1 = bits(format1) * 2, size2 = bits(format2) * 2;
        const size_t advanceAt = bits(format1 & 3) * 2;
        if (format == 1)
        {
            if (uint32_t(index) >= u16(sub + 8)) return false;
            const size_t set = sub + u16(sub + 10 + size_t(index) * 2);
            const size_t step = 2 + size1 + size2;
            size_t lo = 0, hi = u16(set);
            while (lo < hi)
            {
                const size_t mid = (lo + hi) / 2, record = set + 2 + mid * step;
                const uint32_t g = u16(record);
                if (right > g) lo = mid + 1;
                else if (right < g) hi = mid;
                else { value = format1 & 4 ? s16(record + 2 + advanceAt) : 0; return true; }
            }
            return false;
        }
        if (format != 2) return false;
        const uint32_t c1 = classOf(sub + u16(sub + 8), left), c2 = classOf(sub + u16(sub + 10), right);
        const uint32_t n1 = u16(sub + 12), n2 = u16(sub + 14);
        if (c1 >= n1 || c2 >= n2) return false;
        const size_t record = sub + 16 + (size_t(c1) * n2 + c2) * (size1 + size2);
        value = format1 & 4 ? s16(record + advanceAt) : 0;
        return true;
    }

    int Face::kerning(uint32_t left, uint32_t right) const
    {
        int total = 0;
        if (!m_pairLookups.empty())
        {
            for (const auto& lookup : m_pairLookups)
                for (size_t sub : lookup)
                {
                    int value = 0;
                    if (pairAdjust(sub, left, right, value)) { total += value; break; }
                }
        }
        else if (m_kern.length >= 18 && u16(m_kern.offset) == 0 && u16(m_kern.offset + 2) > 0)
        {
            const size_t sub = m_kern.offset + 4;
            if ((u16(sub + 4) & 0xFF07) != 1) return 0; // tylko format 0, poziomy
            const uint32_t key = left << 16 | right;
            size_t lo = 0, hi = std::min<size_t>(u16(sub + 6), (m_kern.length - 18) / 6);
            while (lo < hi)
            {
                const size_t mid = (lo + hi) / 2, record = sub + 14 + mid * 6;
                const uint32_t k = u32(record);
                if (key > k) lo = mid + 1;
                else if (key < k) hi = mid;
                else { total = s16(record + 4); break; }
            }
        }
        return std::max(-m_unitsPerEm, std::min(total, m_unitsPerEm));
    }

    // --- obrysy ---

    bool Face::glyphData(uint32_t glyph, size_t& begin, size_t& end) const
    {
        if (glyph >= m_numGlyphs) return false;
        size_t a, b;
        if (m_longLoca)
        {
            a = u32(m_loca.offset + size_t(glyph) * 4);
            b = u32(m_loca.offset + size_t(glyph) * 4 + 4);
        }
        else
        {
            a = size_t(u16(m_loca.offset + size_t(glyph) * 2)) * 2;
            b = size_t(u16(m_loca.offset + size_t(glyph) * 2 + 2)) * 2;
        }
        if (b <= a || b > m_glyf.length || b - a < 10) return false;
        begin = m_glyf.offset + a;
        end = m_glyf.offset + b;
        return true;
    }

    // matrix: {xx, yx, xy, yy, dx, dy}: x' = xx*x + xy*y + dx, y' = yx*x + yy*y + dy
    void Face::addSimple(size_t begin, size_t end, int contours, const double* m, Outline& out) const
    {
        size_t at = begin + 10;
        if (at + size_t(contours) * 2 + 2 > end) return;
        std::vector<uint32_t> ends(static_cast<size_t>(contours));
        uint32_t points = 0;
        for (uint32_t& last : ends)
        {
            last = u16(at);
            at += 2;
            if (last + 1 < points) return;
            points = last + 1;
        }
        at += 2 + u16(at); // instrukcje hintingu
        // każdy punkt zajmuje co najmniej 1/256 bajtu flag: odrzuca absurdalne liczby
        if (at >= end || points > (end - at) * 256) return;
        std::vector<uint8_t> flags(points);
        for (uint32_t i = 0; i < points;)
        {
            if (at >= end) return;
            const uint8_t f = uint8_t(u8(at++));
            uint32_t repeat = 1;
            if (f & 8) repeat += u8(at++);
            for (; repeat && i < points; repeat--) flags[i++] = f;
        }
        std::vector<Point> raw(points);
        for (int axis = 0; axis < 2; axis++)
        {
            const uint8_t shortBit = axis ? 4 : 2, sameBit = axis ? 32 : 16;
            double value = 0;
            for (uint32_t i = 0; i < points; i++)
            {
                const uint8_t f = flags[i];
                if (f & shortBit)
                {
                    if (at >= end) return;
                    const double d = u8(at++);
                    value += f & sameBit ? d : -d;
                }
                else if (!(f & sameBit))
                {
                    if (at + 2 > end) return;
                    value += s16(at);
                    at += 2;
                }
                (axis ? raw[i].y : raw[i].x) = value;
            }
        }
        for (Point& p : raw) p = { m[0] * p.x + m[2] * p.y + m[4], m[1] * p.x + m[3] * p.y + m[5] };

        auto middle = [](Point a, Point b) { return Point{ (a.x + b.x) / 2, (a.y + b.y) / 2 }; };
        uint32_t first = 0;
        for (uint32_t lastPoint : ends)
        {
            const uint32_t next = lastPoint + 1;
            if (next <= first) continue;
            const uint32_t n = next - first;
            const Point* p = raw.data() + first;
            const uint8_t* f = flags.data() + first;
            first = next;
            if (n < 2) continue;

            uint32_t from = 0, to = n;
            Point start;
            if (f[0] & 1) { start = p[0]; from = 1; }
            else if (f[n - 1] & 1) { start = p[n - 1]; to = n - 1; }
            else start = middle(p[0], p[n - 1]);

            Point current = start, control{ 0, 0 };
            bool pending = false;
            for (uint32_t i = from; i < to; i++)
            {
                if (f[i] & 1)
                {
                    if (pending) out.curve(current, control, p[i]);
                    else out.line(current, p[i]);
                    current = p[i];
                    pending = false;
                }
                else
                {
                    if (pending)
                    {
                        const Point mid = middle(control, p[i]);
                        out.curve(current, control, mid);
                        current = mid;
                    }
                    control = p[i];
                    pending = true;
                }
            }
            if (pending) out.curve(current, control, start);
            else out.line(current, start);
        }
    }

    void Face::addGlyph(uint32_t glyph, const double* m, int depth, Outline& out) const
    {
        size_t begin = 0, end = 0;
        if (!glyphData(glyph, begin, end)) return;
        const int contours = s16(begin);
        if (contours >= 0)
        {
            if (contours > 0) addSimple(begin, end, contours, m, out);
            return;
        }
        if (depth >= MaxDepth) return;
        size_t at = begin + 10;
        uint32_t flags = 0;
        do
        {
            if (at + 4 > end || ++out.components > MaxComponents) return;
            flags = u16(at);
            const uint32_t child = u16(at + 2);
            at += 4;
            double dx = 0, dy = 0;
            if (flags & 1) // argumenty 16-bitowe
            {
                if (flags & 2) { dx = s16(at); dy = s16(at + 2); }
                at += 4;
            }
            else
            {
                if (flags & 2) { dx = int8_t(u8(at)); dy = int8_t(u8(at + 1)); }
                at += 2;
            }
            double a = 1, b = 0, c = 0, d = 1;
            auto fixed = [this](size_t o) { return s16(o) / 16384.0; };
            if (flags & 8) { a = d = fixed(at); at += 2; }
            else if (flags & 64) { a = fixed(at); d = fixed(at + 2); at += 4; }
            else if (flags & 128) { a = fixed(at); b = fixed(at + 2); c = fixed(at + 4); d = fixed(at + 6); at += 8; }
            if (at > end) return;
            const double combined[6] = {
                m[0] * a + m[2] * b, m[1] * a + m[3] * b,
                m[0] * c + m[2] * d, m[1] * c + m[3] * d,
                m[0] * dx + m[2] * dy + m[4], m[1] * dx + m[3] * dy + m[5] };
            addGlyph(child, combined, depth + 1, out);
        } while (flags & 32);
    }

    GlyphBitmap Face::rasterize(uint32_t glyph, double scaleX, double scaleY, double shiftX) const
    {
        GlyphBitmap bitmap;
        Outline outline;
        const double matrix[6] = { scaleX, 0, 0, -scaleY, shiftX, 0 };
        addGlyph(glyph, matrix, 0, outline);
        if (outline.edges.empty()) return bitmap;

        double minX = 1e30, minY = 1e30, maxX = -1e30, maxY = -1e30;
        for (const auto& e : outline.edges)
            for (const Point& p : { e.a, e.b })
            {
                minX = std::min(minX, p.x); maxX = std::max(maxX, p.x);
                minY = std::min(minY, p.y); maxY = std::max(maxY, p.y);
            }
        if (!(minX > -4 * MaxBitmap && maxX < 4 * MaxBitmap && minY > -4 * MaxBitmap && maxY < 4 * MaxBitmap)) return bitmap;
        const int left = int(std::floor(minX)), top = int(std::floor(minY));
        const int width = int(std::ceil(maxX)) - left, height = int(std::ceil(maxY)) - top;
        if (width <= 0 || height <= 0 || width > MaxBitmap || height > MaxBitmap) return bitmap;

        const int stride = width + 2;
        std::vector<float> area(size_t(stride) * size_t(height), 0.0f);
        for (const auto& e : outline.edges)
        {
            auto local = [&](Point p) { return Point{ p.x - left, p.y - top }; };
            accumulate(area, stride, height, local(e.a), local(e.b));
        }

        bitmap.left = left;
        bitmap.top = top;
        bitmap.width = width;
        bitmap.height = height;
        bitmap.coverage.resize(size_t(width) * size_t(height));
        for (int y = 0; y < height; y++)
        {
            float sum = 0;
            for (int x = 0; x < width; x++)
            {
                sum += area[size_t(y) * size_t(stride) + size_t(x)];
                const float c = std::min(std::fabs(sum), 1.0f);
                bitmap.coverage[size_t(y) * size_t(width) + size_t(x)] = uint8_t(c * 255 + 0.5f);
            }
        }
        return bitmap;
    }
}
