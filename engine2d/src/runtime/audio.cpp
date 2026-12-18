// Syntezowane efekty dźwiękowe i prosty mikser.
#include "internal.h"
#include <algorithm>
#include <cmath>
#include <cstring>

namespace wn::runtime
{
    namespace
    {
        constexpr int SourceRate = 44100;
        constexpr size_t MaxVoices = 24;
        constexpr double Pi = 3.14159265358979323846;

        enum class Wave { Sine, Square, Triangle, Noise };

        struct Segment
        {
            Wave wave;
            double from, to;     // częstotliwość na początku i końcu (Hz)
            double seconds;
            double volume;
            double decay;        // wykładnik obwiedni (większy = szybsze wybrzmiewanie)
        };

        void synthesize(std::vector<float>& out, const Segment& s)
        {
            const size_t count = size_t(s.seconds * SourceRate);
            const size_t attack = SourceRate / 500, release = SourceRate / 200;
            double phase = 0, held = 0, noisePhase = 1;
            uint32_t seed = 0x1234567u;
            for (size_t i = 0; i < count; i++)
            {
                const double t = double(i) / double(count);
                const double hz = s.from + (s.to - s.from) * t;
                phase += hz / SourceRate;
                phase -= std::floor(phase);
                double v = 0;
                switch (s.wave)
                {
                case Wave::Sine: v = std::sin(phase * 2 * Pi); break;
                case Wave::Square: v = phase < 0.5 ? 0.6 : -0.6; break;
                case Wave::Triangle: v = 4 * std::abs(phase - 0.5) - 1; break;
                case Wave::Noise:
                    // Szum próbkowany z częstotliwością zależną od 'hz' (niższa = bardziej dudniący)
                    noisePhase += hz * 4 / SourceRate;
                    if (noisePhase >= 1)
                    {
                        noisePhase -= std::floor(noisePhase);
                        seed ^= seed << 13;
                        seed ^= seed >> 17;
                        seed ^= seed << 5;
                        held = double(seed) / 2147483648.0 - 1.0;
                    }
                    v = held;
                    break;
                }
                double envelope = std::pow(1 - t, s.decay);
                if (i < attack) envelope *= double(i) / attack;
                if (count - i < release) envelope *= double(count - i) / release;
                out.push_back(float(v * envelope * s.volume));
            }
        }

        std::vector<Segment> recipe(const std::string& name)
        {
            if (name == "jump") return { { Wave::Square, 260, 620, 0.16, 0.30, 1.0 } };
            if (name == "coin") return { { Wave::Square, 988, 988, 0.07, 0.25, 0.4 }, { Wave::Square, 1319, 1319, 0.22, 0.25, 1.5 } };
            if (name == "hit") return { { Wave::Noise, 900, 200, 0.07, 0.35, 1.0 }, { Wave::Square, 220, 70, 0.14, 0.30, 1.2 } };
            if (name == "explode") return { { Wave::Noise, 1400, 90, 0.55, 0.50, 1.8 } };
            if (name == "laser") return { { Wave::Square, 1500, 220, 0.14, 0.18, 1.0 } };
            if (name == "powerup")
                return { { Wave::Triangle, 523, 523, 0.07, 0.40, 0.3 }, { Wave::Triangle, 659, 659, 0.07, 0.40, 0.3 },
                         { Wave::Triangle, 784, 784, 0.07, 0.40, 0.3 }, { Wave::Triangle, 1047, 1047, 0.22, 0.40, 1.2 } };
            if (name == "click") return { { Wave::Sine, 1100, 800, 0.04, 0.35, 1.0 } };
            return {};
        }
    }

    bool Mixer::playEffect(const std::string& name)
    {
        auto cached = m_cache.find(name);
        if (cached == m_cache.end())
        {
            const auto segments = recipe(name);
            if (segments.empty()) return false;
            auto samples = std::make_shared<std::vector<float>>();
            for (const Segment& s : segments) synthesize(*samples, s);
            cached = m_cache.emplace(name, std::move(samples)).first;
        }
        start(cached->second);
        return true;
    }

    bool Mixer::playTone(double hz, double seconds, const std::string& wave)
    {
        Wave w;
        if (wave == "sine") w = Wave::Sine;
        else if (wave == "square") w = Wave::Square;
        else if (wave == "triangle") w = Wave::Triangle;
        else if (wave == "noise") w = Wave::Noise;
        else return false;
        hz = std::clamp(hz, 1.0, 20000.0);
        seconds = std::clamp(seconds, 0.0, 10.0);
        auto samples = std::make_shared<std::vector<float>>();
        synthesize(*samples, { w, hz, hz, seconds, 0.3, 0.5 });
        start(std::move(samples));
        return true;
    }

    void Mixer::start(std::shared_ptr<const std::vector<float>> samples)
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_voices.size() >= MaxVoices)
        {
            // najstarszy głos, ale nie muzyka
            auto it = std::find_if(m_voices.begin(), m_voices.end(), [](const Voice& v) { return !v.music; });
            m_voices.erase(it == m_voices.end() ? m_voices.begin() : it);
        }
        m_voices.push_back({ std::move(samples), 0, 1.0f, false, false });
    }

    void Mixer::playSamples(std::shared_ptr<const std::vector<float>> samples, double volume, bool loop, bool music)
    {
        if (!samples || samples->empty()) return;
        std::lock_guard<std::mutex> lock(m_mutex);
        const float v = std::isfinite(volume) ? float(std::clamp(volume, 0.0, 1.0)) : 1.0f;
        if (music) m_voices.erase(std::remove_if(m_voices.begin(), m_voices.end(), [](const Voice& x) { return x.music; }), m_voices.end());
        if (m_voices.size() >= MaxVoices)
        {
            auto it = std::find_if(m_voices.begin(), m_voices.end(), [](const Voice& x) { return !x.music; });
            m_voices.erase(it == m_voices.end() ? m_voices.begin() : it);
        }
        m_voices.push_back({ std::move(samples), 0, v, loop, music });
    }

    void Mixer::stopMusic()
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_voices.erase(std::remove_if(m_voices.begin(), m_voices.end(), [](const Voice& x) { return x.music; }), m_voices.end());
    }

    bool Mixer::musicPlaying()
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        return std::any_of(m_voices.begin(), m_voices.end(), [](const Voice& x) { return x.music; });
    }

    void Mixer::mix(float* out, int frames, int sampleRate)
    {
        for (int i = 0; i < frames; i++) out[i] = 0;
        if (sampleRate <= 0) return;
        const double advance = double(SourceRate) / sampleRate;
        std::lock_guard<std::mutex> lock(m_mutex);
        for (Voice& voice : m_voices)
        {
            const auto& s = *voice.samples;
            for (int i = 0; i < frames; i++, voice.position += advance)
            {
                if (size_t(voice.position) >= s.size())
                {
                    if (!voice.loop) break;
                    voice.position = std::fmod(voice.position, double(s.size()));
                }
                const size_t k = size_t(voice.position);
                const float next = k + 1 < s.size() ? s[k + 1] : voice.loop ? s[0] : 0.0f;
                out[i] += (s[k] + (next - s[k]) * float(voice.position - double(k))) * voice.volume;
            }
        }
        m_voices.erase(std::remove_if(m_voices.begin(), m_voices.end(),
            [](const Voice& v) { return !v.loop && size_t(v.position) >= v.samples->size(); }), m_voices.end());
        for (int i = 0; i < frames; i++) out[i] *= m_volume;
        // Łagodne ograniczanie przy wielu dźwiękach naraz
        for (int i = 0; i < frames; i++)
        {
            const float a = std::abs(out[i]);
            if (a > 0.7f) out[i] = std::copysign(0.7f + 0.3f * std::tanh((a - 0.7f) / 0.3f), out[i]);
        }
    }

    void Mixer::setVolume(double volume)
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_volume = std::isfinite(volume) ? float(std::clamp(volume, 0.0, 1.0)) : 1.0f;
    }

    double Mixer::volume()
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_volume;
    }

    void Mixer::clear()
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_voices.clear();
    }

    size_t Mixer::activeVoices()
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_voices.size();
    }

    // ---- dekodowanie plików ----

    std::vector<float> resampleTo44100(const std::vector<float>& mono, int rate)
    {
        if (rate <= 0 || mono.empty()) return {};
        if (rate == SourceRate) return mono;
        const double step = double(rate) / SourceRate;
        const size_t count = size_t(double(mono.size()) / step);
        std::vector<float> out;
        out.reserve(count);
        for (size_t i = 0; i < count; i++)
        {
            const double pos = double(i) * step;
            const size_t k = size_t(pos);
            const float a = mono[std::min(k, mono.size() - 1)], b = mono[std::min(k + 1, mono.size() - 1)];
            out.push_back(a + (b - a) * float(pos - double(k)));
        }
        return out;
    }

    bool decodeWav(const Bytes& data, std::vector<float>& mono44100, std::string& error)
    {
        auto u16 = [&](size_t at) { return at + 2 <= data.size() ? unsigned(data[at]) | (unsigned(data[at + 1]) << 8) : 0u; };
        auto u32 = [&](size_t at) { return at + 4 <= data.size() ? u16(at) | (u16(at + 2) << 16) : 0u; };
        if (data.size() < 44 || std::memcmp(data.data(), "RIFF", 4) != 0 || std::memcmp(data.data() + 8, "WAVE", 4) != 0)
        {
            error = "to nie jest plik WAV";
            return false;
        }
        unsigned format = 0, channels = 0, rate = 0, bits = 0;
        size_t dataAt = 0, dataSize = 0;
        for (size_t pos = 12; pos + 8 <= data.size();)
        {
            const std::string id(reinterpret_cast<const char*>(data.data() + pos), 4);
            const size_t size = u32(pos + 4), body = pos + 8;
            if (id == "fmt " && size >= 16)
            {
                format = u16(body);
                channels = u16(body + 2);
                rate = u32(body + 4);
                bits = u16(body + 14);
                if (format == 0xFFFE && size >= 26) format = u16(body + 24); // WAVE_FORMAT_EXTENSIBLE
            }
            else if (id == "data")
            {
                dataAt = body;
                dataSize = std::min(size, data.size() - body);
                break;
            }
            pos = body + size + (size & 1);
        }
        if (!dataAt || !channels || !rate || channels > 8 || rate < 1000 || rate > 400000)
        {
            error = "uszkodzony nagłówek WAV";
            return false;
        }
        const bool isFloat = format == 3 && bits == 32;
        if (!(format == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32)) && !isFloat)
        {
            error = "obsługiwane jest tylko nieskompresowane PCM (8/16/24/32 bity) i float 32";
            return false;
        }
        const size_t bytes = bits / 8, frames = dataSize / (bytes * channels);
        if (frames == 0 || frames > size_t(rate) * 600)
        {
            error = frames ? "dźwięk jest za długi (najwyżej 10 minut)" : "pusty dźwięk";
            return false;
        }
        std::vector<float> mono(frames);
        for (size_t f = 0; f < frames; f++)
        {
            double sum = 0;
            for (unsigned c = 0; c < channels; c++)
            {
                const size_t at = dataAt + (f * channels + c) * bytes;
                double v = 0;
                if (isFloat) { float x; std::memcpy(&x, data.data() + at, 4); v = x; }
                else if (bits == 8) v = (int(data[at]) - 128) / 128.0;
                else if (bits == 16) v = int16_t(u16(at)) / 32768.0;
                else if (bits == 24) { int x = int(data[at]) | (int(data[at + 1]) << 8) | (int(data[at + 2]) << 16); if (x & 0x800000) x -= 0x1000000; v = x / 8388608.0; }
                else v = int32_t(u32(at)) / 2147483648.0;
                sum += v;
            }
            mono[f] = float(std::clamp(sum / channels, -1.0, 1.0));
        }
        mono44100 = resampleTo44100(mono, int(rate));
        return !mono44100.empty();
    }

    bool decodeWavFile(const Bytes& data, std::string& error)
    {
        std::vector<float> pcm;
        return decodeWav(data, pcm, error);
    }
}
