// Dźwięki z plików projektu (WAV, OGG i MP3; w przeglądarce dwa ostatnie dekoduje WebAudio): sound(), music(), stop_music().
#include "world.h"
#include "wn/platform.h"
#include <algorithm>
#include <filesystem>

namespace wn::runtime
{
    namespace fs = std::filesystem;
    using script::ScriptError;

    namespace
    {
        constexpr size_t MaxSoundBytes = size_t(8) << 20;
        constexpr int MaxPreloaded = 16;

        std::string extensionOf(const std::string& path)
        {
            const size_t dot = path.find_last_of('.');
            std::string e = dot == std::string::npos ? std::string() : path.substr(dot);
            for (char& c : e)
                if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
            return e;
        }
        bool isSoundFile(const std::string& path)
        {
            const std::string e = extensionOf(path);
            return e == ".wav" || e == ".ogg" || e == ".mp3";
        }
    }

    void World::playSound(const std::string& path, double volume, bool loop, bool music)
    {
        if (!isSafeRelativePath(path) || !isSoundFile(path))
            throw ScriptError("dźwięk: niedozwolona ścieżka '" + path + "' (oczekiwano pliku .wav, .ogg lub .mp3 w projekcie)");
        auto found = sounds.find(path);
        if (found == sounds.end())
        {
            Bytes bytes;
            if (!fileExists(joinPath(projectDir, path)) || !readFile(joinPath(projectDir, path), bytes))
                throw ScriptError("dźwięk: brak pliku '" + path + "'");
            if (bytes.size() > MaxSoundBytes) throw ScriptError("dźwięk: plik '" + path + "' jest za duży (limit 8 MB)");
            SoundAsset asset;
            const std::string ext = extensionOf(path);
            auto fail = [&](const std::string& reason) {
                asset.state = SoundAsset::State::Failed;
                addLog(path + ": nie można wczytać dźwięku (" + reason + ")", true);
            };
            if (ext == ".wav")
            {
                std::vector<float> pcm;
                std::string error;
                if (decodeWav(bytes, pcm, error))
                {
                    asset.state = SoundAsset::State::Ready;
                    asset.pcm = std::make_shared<const std::vector<float>>(std::move(pcm));
                }
                else fail(error);
            }
            else
            {
                // wpis musi istnieć przed dekodowaniem: natywny dekoder woła 'done' od razu
                sounds.emplace(path, SoundAsset{});
                const std::weak_ptr<bool> guard = alive;
                World* self = this;
                const bool started = decodeAudioAsync(std::string(bytes.begin(), bytes.end()),
                    [guard, self, path](bool ok, std::vector<float> pcm) {
                        if (!guard.lock()) return; // gra została już zamknięta
                        auto it = self->sounds.find(path);
                        if (it == self->sounds.end()) return;
                        SoundAsset& a = it->second;
                        if (!ok)
                        {
                            a.state = SoundAsset::State::Failed;
                            a.pending.clear();
                            self->addLog(path + ": nie da się zdekodować tego dźwięku", true);
                            return;
                        }
                        a.state = SoundAsset::State::Ready;
                        a.pcm = std::make_shared<const std::vector<float>>(std::move(pcm));
                        for (const auto& p : a.pending) self->mixer.playSamples(a.pcm, p.volume, p.loop, p.music);
                        a.pending.clear();
                    });
                if (!started)
                {
                    sounds[path].state = SoundAsset::State::Failed;
                    fail("nie rozpoznano formatu pliku");
                }
            }
            found = sounds.emplace(path, std::move(asset)).first;
        }
        SoundAsset& a = found->second;
        if (a.state == SoundAsset::State::Ready) mixer.playSamples(a.pcm, volume, loop, music);
        else if (a.state == SoundAsset::State::Loading && a.pending.size() < 8) a.pending.push_back({ volume, loop, music });
    }

    // Rozpoczyna dekodowanie dźwięków z assets/, żeby pierwsze odtworzenie nie czekało
    void World::preloadSounds()
    {
        try
        {
            int count = 0;
            std::error_code ec;
            const fs::path root = fs::u8path(joinPath(projectDir, "assets"));
            if (!fs::is_directory(root, ec)) return;
            for (fs::recursive_directory_iterator it(root, ec), end; !ec && it != end && count < MaxPreloaded; it.increment(ec))
            {
                if (!it->is_regular_file(ec)) continue;
                const std::string rel = it->path().lexically_relative(fs::u8path(projectDir)).generic_u8string();
                if (!isSoundFile(rel) || sounds.count(rel)) continue;
                count++;
                try
                {
                    // pusty głos: tylko wczytuje do pamięci podręcznej
                    playSound(rel, 0.0, false, false);
                }
                catch (const ScriptError& e)
                {
                    addLog(e.what(), true);
                }
            }
        }
        catch (const std::exception&) {}
    }
}
