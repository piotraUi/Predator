// Własny DEFLATE (RFC 1951) w opakowaniu zlib (RFC 1950) oraz CRC-32
#include "deflate.h"

#include <algorithm>
#include <cstring>

namespace wn::detail
{
    namespace
    {
        const uint16_t kLengthBase[29] = { 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59,
                                           67, 83, 99, 115, 131, 163, 195, 227, 258 };
        const uint8_t kLengthExtra[29] = { 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0 };
        const uint16_t kDistBase[30] = { 1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
                                         1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577 };
        const uint8_t kDistExtra[30] = { 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13 };

        uint32_t reverseBits(uint32_t value, int count)
        {
            uint32_t result = 0;
            for (int i = 0; i < count; ++i)
                result |= ((value >> i) & 1u) << (count - 1 - i);
            return result;
        }

        // ---------------------------------------------------------------- dekompresja

        struct BitReader
        {
            const uint8_t* data;
            size_t size;
            size_t pos = 0;
            uint64_t buffer = 0;
            int count = 0;

            void refill()
            {
                while (count <= 56 && pos < size)
                {
                    buffer |= uint64_t(data[pos++]) << count;
                    count += 8;
                }
            }
            void consume(int n)
            {
                buffer >>= n;
                count -= n;
            }
            bool bits(int n, uint32_t& value) // n <= 32
            {
                if (count < n)
                    refill();
                if (count < n)
                    return false;
                value = uint32_t(buffer & ((uint64_t(1) << n) - 1));
                consume(n);
                return true;
            }
        };

        constexpr int kFastBits = 9;

        struct Huffman
        {
            uint16_t counts[16];
            uint16_t symbols[288];
            uint16_t fast[1 << kFastBits]; // symbol << 4 | długość; 0 = ścieżka wolna

            // false dla nadmiarowego albo niepełnego zestawu kodów.
            // Niepełny jest dozwolony (jak w zlib) tylko bez kodów lub z jednym kodem długości 1.
            bool build(const uint8_t* lengths, int n, bool requireComplete)
            {
                std::memset(counts, 0, sizeof counts);
                std::memset(fast, 0, sizeof fast);
                for (int i = 0; i < n; ++i)
                    ++counts[lengths[i]];
                const int used = n - counts[0];
                counts[0] = 0;
                int left = 1;
                for (int len = 1; len <= 15; ++len)
                {
                    left <<= 1;
                    left -= counts[len];
                    if (left < 0)
                        return false;
                }
                if (left > 0 && (requireComplete || !(used == 0 || (used == 1 && counts[1] == 1))))
                    return false;

                uint16_t offsets[16];
                uint32_t nextCode[16];
                offsets[1] = 0;
                nextCode[0] = 0;
                uint32_t code = 0;
                for (int len = 1; len <= 15; ++len)
                {
                    if (len < 15)
                        offsets[len + 1] = uint16_t(offsets[len] + counts[len]);
                    code = (code + counts[len - 1]) << 1;
                    nextCode[len] = code;
                }
                for (int i = 0; i < n; ++i)
                {
                    const int len = lengths[i];
                    if (!len)
                        continue;
                    symbols[offsets[len]++] = uint16_t(i);
                    const uint32_t c = nextCode[len]++;
                    if (len <= kFastBits)
                        for (uint32_t j = reverseBits(c, len); j < (1u << kFastBits); j += 1u << len)
                            fast[j] = uint16_t(i << 4 | len);
                }
                return true;
            }

            // -1 przy błędzie
            int decode(BitReader& in) const
            {
                if (in.count < 15)
                    in.refill();
                const uint16_t entry = fast[in.buffer & ((1u << kFastBits) - 1)];
                if (entry && (entry & 15) <= in.count)
                {
                    in.consume(entry & 15);
                    return entry >> 4;
                }
                int code = 0, first = 0, index = 0;
                for (int len = 1; len <= 15 && len <= in.count; ++len)
                {
                    code |= int((in.buffer >> (len - 1)) & 1);
                    const int n = counts[len];
                    if (code - first < n)
                    {
                        in.consume(len);
                        return symbols[index + code - first];
                    }
                    index += n;
                    first = (first + n) << 1;
                    code <<= 1;
                }
                return -1;
            }
        };

        void fixedLengths(uint8_t* literal)
        {
            for (int i = 0; i < 288; ++i)
                literal[i] = uint8_t(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
        }

        const char* inflateBlock(BitReader& in, const Huffman& literal, const Huffman& distance, Bytes& out, size_t limit)
        {
            for (;;)
            {
                const int symbol = literal.decode(in);
                if (symbol < 0)
                    return "uszkodzone dane skompresowane";
                if (symbol < 256)
                {
                    if (out.size() >= limit)
                        return "za dużo danych po dekompresji";
                    out.push_back(uint8_t(symbol));
                    continue;
                }
                if (symbol == 256)
                    return nullptr;
                const int li = symbol - 257;
                if (li >= 29)
                    return "niepoprawny kod długości";
                uint32_t extra = 0;
                if (!in.bits(kLengthExtra[li], extra))
                    return "ucięte dane skompresowane";
                const size_t length = kLengthBase[li] + extra;
                const int di = distance.decode(in);
                if (di < 0 || di >= 30)
                    return "niepoprawny kod odległości";
                if (!in.bits(kDistExtra[di], extra))
                    return "ucięte dane skompresowane";
                const size_t back = kDistBase[di] + extra;
                if (back > out.size())
                    return "odwołanie przed początek danych";
                if (length > limit - out.size())
                    return "za dużo danych po dekompresji";
                size_t from = out.size() - back;
                for (size_t i = 0; i < length; ++i)
                    out.push_back(out[from + i]);
            }
        }

        const char* readDynamicTables(BitReader& in, Huffman& literal, Huffman& distance)
        {
            static const uint8_t order[19] = { 16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15 };
            uint32_t hlit, hdist, hclen;
            if (!in.bits(5, hlit) || !in.bits(5, hdist) || !in.bits(4, hclen))
                return "ucięty nagłówek bloku";
            hlit += 257;
            hdist += 1;
            hclen += 4;
            if (hlit > 286 || hdist > 30)
                return "niepoprawna liczba kodów";
            uint8_t codeLengths[19] = {};
            for (uint32_t i = 0; i < hclen; ++i)
            {
                uint32_t v;
                if (!in.bits(3, v))
                    return "ucięty nagłówek bloku";
                codeLengths[order[i]] = uint8_t(v);
            }
            Huffman lengthCode;
            if (!lengthCode.build(codeLengths, 19, true))
                return "niepoprawne kody Huffmana";
            uint8_t lengths[286 + 30] = {};
            const uint32_t total = hlit + hdist;
            for (uint32_t i = 0; i < total;)
            {
                const int symbol = lengthCode.decode(in);
                if (symbol < 0)
                    return "uszkodzony nagłówek bloku";
                if (symbol < 16)
                {
                    lengths[i++] = uint8_t(symbol);
                    continue;
                }
                uint8_t value = 0;
                uint32_t repeat;
                if (symbol == 16)
                {
                    if (i == 0 || !in.bits(2, repeat))
                        return "uszkodzony nagłówek bloku";
                    value = lengths[i - 1];
                    repeat += 3;
                }
                else if (symbol == 17)
                {
                    if (!in.bits(3, repeat))
                        return "ucięty nagłówek bloku";
                    repeat += 3;
                }
                else
                {
                    if (!in.bits(7, repeat))
                        return "ucięty nagłówek bloku";
                    repeat += 11;
                }
                if (repeat > total - i)
                    return "uszkodzony nagłówek bloku";
                while (repeat--)
                    lengths[i++] = value;
            }
            if (lengths[256] == 0)
                return "brak kodu końca bloku";
            if (!literal.build(lengths, int(hlit), false) || !distance.build(lengths + hlit, int(hdist), false))
                return "niepoprawne kody Huffmana";
            return nullptr;
        }

        const char* inflate(BitReader& in, Bytes& out, size_t limit)
        {
            for (;;)
            {
                uint32_t final, type;
                if (!in.bits(1, final) || !in.bits(2, type))
                    return "ucięte dane skompresowane";
                if (type == 0)
                {
                    in.consume(in.count & 7);
                    uint32_t length, check;
                    if (!in.bits(16, length) || !in.bits(16, check))
                        return "ucięte dane skompresowane";
                    if ((length ^ 0xFFFFu) != check)
                        return "uszkodzony blok nieskompresowany";
                    if (length > limit - out.size())
                        return "za dużo danych po dekompresji";
                    while (length && in.count >= 8)
                    {
                        out.push_back(uint8_t(in.buffer));
                        in.consume(8);
                        --length;
                    }
                    if (length > in.size - in.pos)
                        return "ucięte dane skompresowane";
                    out.insert(out.end(), in.data + in.pos, in.data + in.pos + length);
                    in.pos += length;
                }
                else if (type == 1 || type == 2)
                {
                    Huffman literal, distance;
                    if (type == 1)
                    {
                        uint8_t lengths[288];
                        fixedLengths(lengths);
                        literal.build(lengths, 288, false);
                        // 32 kody długości 5 (pełny zestaw); symbole 30 i 31 są odrzucane przy odczycie
                        uint8_t distLengths[32];
                        std::memset(distLengths, 5, sizeof distLengths);
                        distance.build(distLengths, 32, false);
                    }
                    else if (const char* e = readDynamicTables(in, literal, distance))
                        return e;
                    if (const char* e = inflateBlock(in, literal, distance, out, limit))
                        return e;
                }
                else
                    return "nieznany typ bloku";
                if (final)
                    return nullptr;
            }
        }

        // ---------------------------------------------------------------- kompresja

        struct BitWriter
        {
            Bytes& out;
            uint32_t buffer = 0;
            int count = 0;

            void put(uint32_t value, int n) // n <= 16
            {
                buffer |= value << count;
                count += n;
                while (count >= 8)
                {
                    out.push_back(uint8_t(buffer));
                    buffer >>= 8;
                    count -= 8;
                }
            }
            void flush()
            {
                if (count)
                    out.push_back(uint8_t(buffer));
                buffer = 0;
                count = 0;
            }
        };

        void putLiteral(BitWriter& w, int symbol)
        {
            uint32_t code;
            int n;
            if (symbol < 144)
            {
                code = 0x30 + uint32_t(symbol);
                n = 8;
            }
            else if (symbol < 256)
            {
                code = 0x190 + uint32_t(symbol - 144);
                n = 9;
            }
            else if (symbol < 280)
            {
                code = uint32_t(symbol - 256);
                n = 7;
            }
            else
            {
                code = 0xC0 + uint32_t(symbol - 280);
                n = 8;
            }
            w.put(reverseBits(code, n), n);
        }

        void putMatch(BitWriter& w, size_t length, size_t distance)
        {
            int li = 28;
            while (kLengthBase[li] > length)
                --li;
            putLiteral(w, 257 + li);
            w.put(uint32_t(length - kLengthBase[li]), kLengthExtra[li]);
            int di = 29;
            while (kDistBase[di] > distance)
                --di;
            w.put(reverseBits(uint32_t(di), 5), 5);
            w.put(uint32_t(distance - kDistBase[di]), kDistExtra[di]);
        }

        constexpr size_t kWindow = 32768;
        constexpr size_t kNone = ~size_t(0);

        class Matcher
        {
        public:
            explicit Matcher(const Bytes& data) : m_data(data), m_head(kWindow, kNone), m_prev(kWindow, kNone) {}

            void insert(size_t pos)
            {
                if (pos + 3 > m_data.size())
                    return;
                const uint32_t h = hash(pos);
                m_prev[pos % kWindow] = m_head[h];
                m_head[h] = pos;
            }

            // Najdłuższe dopasowanie dla pos (przed wstawieniem pos); 0 gdy brak
            size_t find(size_t pos, size_t& distance) const
            {
                if (pos + 3 > m_data.size())
                    return 0;
                const size_t limit = std::min<size_t>(258, m_data.size() - pos);
                size_t best = 2;
                size_t candidate = m_head[hash(pos)];
                for (int chain = 0; chain < 128 && candidate != kNone && candidate < pos && pos - candidate <= kWindow; ++chain)
                {
                    if (m_data[candidate + best] == m_data[pos + best])
                    {
                        size_t length = 0;
                        while (length < limit && m_data[candidate + length] == m_data[pos + length])
                            ++length;
                        if (length > best)
                        {
                            best = length;
                            distance = pos - candidate;
                            if (length >= limit)
                                break;
                        }
                    }
                    const size_t next = m_prev[candidate % kWindow];
                    if (next != kNone && next >= candidate)
                        break;
                    candidate = next;
                }
                return best >= 3 ? best : 0;
            }

        private:
            uint32_t hash(size_t pos) const
            {
                const uint32_t v = uint32_t(m_data[pos]) | uint32_t(m_data[pos + 1]) << 8 | uint32_t(m_data[pos + 2]) << 16;
                return (v * 2654435761u) >> 17; // 15 bitów
            }
            const Bytes& m_data;
            std::vector<size_t> m_head, m_prev;
        };

        void deflateFixed(const Bytes& data, Bytes& out)
        {
            BitWriter w{ out };
            w.put(1, 1); // ostatni blok
            w.put(1, 2); // stałe kody
            Matcher matcher(data);
            size_t pos = 0;
            while (pos < data.size())
            {
                size_t distance = 0;
                size_t length = matcher.find(pos, distance);
                matcher.insert(pos);
                // Leniwe dopasowanie: jeśli od następnego bajtu jest dłuższe, wyślij literał
                if (length && length < 258)
                {
                    size_t nextDistance = 0;
                    if (matcher.find(pos + 1, nextDistance) > length)
                        length = 0;
                }
                if (length)
                {
                    putMatch(w, length, distance);
                    for (size_t i = 1; i < length; ++i)
                        matcher.insert(pos + i);
                    pos += length;
                }
                else
                    putLiteral(w, data[pos++]);
            }
            putLiteral(w, 256);
            w.flush();
        }

        void deflateStored(const Bytes& data, Bytes& out)
        {
            size_t pos = 0;
            do
            {
                const size_t length = std::min<size_t>(65535, data.size() - pos);
                out.push_back(pos + length == data.size() ? 1 : 0);
                out.push_back(uint8_t(length));
                out.push_back(uint8_t(length >> 8));
                out.push_back(uint8_t(~length));
                out.push_back(uint8_t(~length >> 8));
                out.insert(out.end(), data.begin() + std::ptrdiff_t(pos), data.begin() + std::ptrdiff_t(pos + length));
                pos += length;
            } while (pos < data.size());
        }
    }

    uint32_t crc32(const uint8_t* data, size_t size)
    {
        struct Table
        {
            uint32_t v[256];
            Table()
            {
                for (uint32_t i = 0; i < 256; ++i)
                {
                    uint32_t c = i;
                    for (int k = 0; k < 8; ++k)
                        c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
                    v[i] = c;
                }
            }
        };
        static const Table table;
        uint32_t c = 0xFFFFFFFFu;
        for (size_t i = 0; i < size; ++i)
            c = table.v[(c ^ data[i]) & 255] ^ (c >> 8);
        return c ^ 0xFFFFFFFFu;
    }

    uint32_t adler32(const uint8_t* data, size_t size)
    {
        uint32_t a = 1, b = 0;
        size_t i = 0;
        while (i < size)
        {
            // 5552 bajtów to najdłuższy odcinek bez przepełnienia 32 bitów
            const size_t end = i + std::min<size_t>(5552, size - i);
            for (; i < end; ++i)
            {
                a += data[i];
                b += a;
            }
            a %= 65521;
            b %= 65521;
        }
        return b << 16 | a;
    }

    bool zlibDecompress(const uint8_t* data, size_t size, size_t expectedSize, Bytes& out, std::string& error)
    {
        out.clear();
        if (size < 6 || (data[0] & 0x0F) != 8 || (data[0] >> 4) > 7 || (data[0] * 256 + data[1]) % 31 != 0 || (data[1] & 0x20))
        {
            error = "niepoprawny nagłówek zlib";
            return false;
        }
        out.reserve(expectedSize);
        BitReader in{ data + 2, size - 2 };
        if (const char* e = inflate(in, out, expectedSize))
        {
            error = e;
            return false;
        }
        if (out.size() != expectedSize)
        {
            error = "za mało danych po dekompresji";
            return false;
        }
        in.consume(in.count & 7);
        uint32_t check = 0;
        for (int i = 0; i < 4; ++i)
        {
            uint32_t byte;
            if (!in.bits(8, byte))
            {
                error = "brak sumy kontrolnej Adler-32";
                return false;
            }
            check = check << 8 | byte;
        }
        if (check != adler32(out.data(), out.size()))
        {
            error = "błędna suma kontrolna Adler-32";
            return false;
        }
        return true;
    }

    Bytes zlibCompress(const Bytes& data)
    {
        Bytes out = { 0x78, 0x9C };
        deflateFixed(data, out);
        const size_t storedSize = 2 + data.size() + 5 * (data.size() / 65535 + 1);
        if (out.size() > storedSize)
        {
            out.resize(2);
            deflateStored(data, out);
        }
        const uint32_t check = adler32(data.data(), data.size());
        for (int shift = 24; shift >= 0; shift -= 8)
            out.push_back(uint8_t(check >> shift));
        return out;
    }
}
