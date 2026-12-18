// OGG Vorbis poza przeglądarką: stb_vorbis (third_party, domena publiczna). W przeglądarce dekoduje WebAudio.
#ifndef __EMSCRIPTEN__

// nasze nagłówki przed stb_vorbis: biblioteka definiuje krótkie makra (L, C, R)
#include "platform_internal.h"

// biblioteka zewnętrzna: jej ostrzeżeń nie poprawiamy
#if defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wunused-value"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#pragma GCC diagnostic ignored "-Wsign-compare"
#pragma GCC diagnostic ignored "-Wmaybe-uninitialized"
#elif defined(_MSC_VER)
#pragma warning(push, 0)
#endif
#define STB_VORBIS_NO_STDIO
#define STB_VORBIS_NO_PUSHDATA_API
#include "../../third_party/stb_vorbis.c"

namespace wn::platform_detail
{
    bool decodeOgg(const std::string& bytes, std::vector<float>& mono)
    {
        constexpr size_t maxSamples = 44100u * 60u * 10u; // najwyżej 10 minut
        if (bytes.empty() || bytes.size() > size_t(1) << 30) return false;
        int error = 0;
        stb_vorbis* file = stb_vorbis_open_memory(reinterpret_cast<const unsigned char*>(bytes.data()), int(bytes.size()), &error, nullptr);
        if (!file) return false;
        const stb_vorbis_info info = stb_vorbis_get_info(file);
        const int channels = info.channels;
        const unsigned rate = info.sample_rate;
        std::vector<float> source; // mono w częstotliwości pliku
        if (channels >= 1 && channels <= 8 && rate >= 4000 && rate <= 192000)
        {
            const size_t limit = maxSamples / 44100u * rate;
            std::vector<float> block(size_t(4096) * size_t(channels));
            while (source.size() < limit)
            {
                const int frames = stb_vorbis_get_samples_float_interleaved(file, channels, block.data(), int(block.size()));
                if (frames <= 0) break;
                for (int i = 0; i < frames; i++)
                {
                    float sum = 0;
                    for (int c = 0; c < channels; c++) sum += block[size_t(i) * size_t(channels) + size_t(c)];
                    source.push_back(sum / float(channels));
                }
            }
        }
        stb_vorbis_close(file);
        if (source.empty()) return false;
        mono = resampleTo44100(std::move(source), rate);
        return true;
    }
}

#endif
