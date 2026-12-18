#pragma once
// Wewnętrzne: strumień zlib (DEFLATE) i sumy kontrolne dla PNG
#include "wn/util.h"

namespace wn::detail
{
    uint32_t crc32(const uint8_t* data, size_t size);
    uint32_t adler32(const uint8_t* data, size_t size);

    // Rozpakowuje strumień zlib, który musi dać dokładnie expectedSize bajtów
    bool zlibDecompress(const uint8_t* data, size_t size, size_t expectedSize, Bytes& out, std::string& error);

    // LZ77 + stałe kody Huffmana; bloki "stored", gdy to się bardziej opłaca
    Bytes zlibCompress(const Bytes& data);
}
