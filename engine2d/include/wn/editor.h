#pragma once
// Graficzny edytor silnika. Implementacja: src/editor.
#include "wn/platform.h"
#include <memory>
#include <string>

namespace wn::editor
{
    class EditorApp : public Application
    {
    public:
        // projectDir puste: ekran startowy (nowy projekt z szablonu / otwórz)
        explicit EditorApp(const std::string& projectDir = "");
        ~EditorApp() override;
        WindowConfig windowConfig() const; // 1280x720, fixedResolution=false
        void frame(const InputState& input, Image& screen, float dt) override;
        bool wantsQuit() const override;
        void closeRequested() override;
        bool wantsTextInput() const override;
        bool canClose() override;          // false przy niezapisanych zmianach, dopóki użytkownik nie zdecyduje
        void audio(float* out, int frames, int sampleRate) override;
    private:
        struct Impl;
        std::unique_ptr<Impl> m_impl;
    };
}
