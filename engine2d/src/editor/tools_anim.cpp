// Edytor klipów animacji: klatki z arkusza sprite'ów, prędkość, pętla, podgląd, przypisanie do obiektu.
// Zapisuje to samo, co czyta silnik: sprite.clips {nazwa: {frames, fps, loop}} i sprite.anim (klip na starcie).
#include "app.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    std::vector<int> framesOf(const Json& clip)
    {
        std::vector<int> out;
        for (const Json& f : clip["frames"].items())
            if (f.isNumber()) out.push_back(f.asInt());
        return out;
    }

    void setFrames(Json& clips, const std::string& name, const std::vector<int>& frames)
    {
        Json* clip = clips.find(name);
        if (!clip) return;
        Json list = Json::array();
        for (int f : frames) list.push(f);
        clip->set("frames", list);
    }
}

void EditorApp::Impl::drawAnimTab(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panel);
    JsonDoc& scene = doc->scene();
    if (!scene.editable())
    {
        ui::drawText(c, r.x + 16, r.y + 16, "Tej sceny nie można edytować.", ui.theme.error);
        return;
    }
    // Obiekty ze sprite'em
    std::vector<int> owners;
    std::vector<std::string> names;
    for (int i = 0; i < doc->entityCount(); i++)
        if (doc->entityAt(i)["sprite"].isObject() && !isUi(doc->entityAt(i)))
        {
            owners.push_back(i);
            names.push_back(doc->entityAt(i)["name"].asString("(bez nazwy)"));
        }
    // Szeroki ekran: arkusz po lewej, klipy i podgląd po prawej; wąski (telefon): jedna kolumna
    const bool twoColumns = r.w >= 680;
    const float totalWidth = std::min(r.w - 24, twoColumns ? 1000.0f : 600.0f);
    const float left0 = std::floor(r.x + (r.w - totalWidth) / 2);
    const float colW = twoColumns ? std::floor((totalWidth - 16) / 2) : totalWidth;
    float x0 = left0, w = colW;
    if (owners.empty())
    {
        float y = r.y + 16;
        for (auto& line : wrapText("Żaden obiekt na scenie nie ma sprite'a. Dodaj obiekt z obrazem (np. Gracz albo Obraz z arkuszem postaci), a potem wróć tutaj i ułóż jego animacje.", w))
        {
            ui::drawText(c, x0, y, line, ui.theme.textDim);
            y += 18;
        }
        return;
    }
    if (anim.object < 0 || std::find(owners.begin(), owners.end(), anim.object) == owners.end())
        anim.object = std::find(owners.begin(), owners.end(), selected) != owners.end() ? selected : owners.front();
    const Rect body{ r.x, r.y, r.w, r.h };
    const float offset = ui.beginScroll("anim.scroll", body, animContent);
    float y = r.y + 10 - offset;
    const float startY = y;
    auto rec = [&](const std::string& name, Rect field) {
        if (field.y >= body.y && field.y + field.h <= body.y + body.h) hooks::record("anim." + name, field);
        return field;
    };

    // ---- obiekt (na całą szerokość)
    w = totalWidth;
    int pick = int(std::find(owners.begin(), owners.end(), anim.object) - owners.begin());
    ui.label(x0, y + 4, "Obiekt", ui.theme.textDim);
    if (ui.dropdown("anim.object", rec("object", { x0 + 96, y, w - 96, 26 }), pick, names))
    {
        anim.object = owners[size_t(pick)];
        anim.clip.clear();
        generation++;
    }
    ui.tooltip({ x0, y, w, 26 }, "Obiekt, któremu przypisujesz klipy (zapisują się w jego sprite.clips)");
    y += 34;
    w = colW;
    Json* e = doc->entity(anim.object);
    Json* sprite = e ? e->find("sprite") : nullptr;
    if (!sprite) { ui.endScroll(); return; }
    const std::string pre = "anim." + std::to_string(generation) + "." + std::to_string(anim.object) + ".";

    const std::string imagePath = (*sprite)["image"].asString();
    const Image* sheet = imagePath.empty() ? nullptr : image(imagePath);
    const double fw = (*sprite)["frameWidth"].asNumber(0), fh = (*sprite)["frameHeight"].asNumber(0);
    const int ifw = int(std::round(fw)), ifh = int(std::round(fh));
    const bool sliced = sheet && ifw > 0 && ifh > 0;
    const int sheetCols = sliced ? std::max(1, sheet->width / ifw) : 1, sheetRows = sliced ? std::max(1, sheet->height / ifh) : 1;
    const int frameCount = sliced ? sheetCols * sheetRows : 0;
    // ---- klipy
    Json clipsCopy = (*sprite)["clips"].isObject() ? (*sprite)["clips"] : Json::object();
    std::vector<std::string> clipNames;
    for (const auto& m : clipsCopy.members()) clipNames.push_back(m.first);
    if (anim.clip.empty() || !clipsCopy.has(anim.clip)) anim.clip = clipNames.empty() ? std::string() : clipNames.front();
    Json* clips = sprite->find("clips");
    Json* clip = clips && !anim.clip.empty() ? clips->find(anim.clip) : nullptr;
    auto sectionSheet = [&] {
        // ---- arkusz
        std::vector<std::string> sheets{ "(brak obrazu)" };
        int sheetIndex = 0;
        for (const std::string& p : doc->imagePaths())
        {
            sheets.push_back(p);
            if (p == imagePath) sheetIndex = int(sheets.size()) - 1;
        }
        ui.label(x0, y + 4, "Arkusz", ui.theme.textDim);
        if (ui.dropdown(pre + "sheet", rec("sheet", { x0 + 96, y, w - 96, 26 }), sheetIndex, sheets))
        {
            if (sheetIndex == 0) sprite->set("image", "");
            else sprite->set("image", sheets[size_t(sheetIndex)]);
            scene.touch();
        }
        y += 34;
        double fw = (*sprite)["frameWidth"].asNumber(0), fh = (*sprite)["frameHeight"].asNumber(0);
        ui.label(x0, y + 4, "Klatka w px", ui.theme.textDim);
        const float half = std::floor((w - 96 - 4) / 2);
        bool sizeChanged = ui.numberField(pre + "fw", rec("fw", { x0 + 96, y, half, 24 }), fw, 1);
        sizeChanged |= ui.numberField(pre + "fh", rec("fh", { x0 + 96 + half + 4, y, half, 24 }), fh, 1);
        if (sizeChanged)
        {
            sprite->set("frameWidth", int(std::clamp(std::round(fw), 0.0, 4096.0)));
            sprite->set("frameHeight", int(std::clamp(std::round(fh), 0.0, 4096.0)));
            scene.touch();
        }
        ui.tooltip({ x0, y, w, 24 }, "Rozmiar jednej klatki w arkuszu. Klatki liczy się wierszami od zera");
        y += 30;
        if (!sheet)
        {
            for (auto& line : wrapText("Wybierz obraz (PNG z assets/) z arkuszem klatek. Import: panel Pliki -> ikona strzałki.", w))
            {
                ui::drawText(c, x0, y, line, ui.theme.textDim, ui::SmallSize);
                y += 17;
            }
            y += 6;
        }
        else if (!sliced)
        {
            for (auto& line : wrapText("Ustaw szerokość i wysokość jednej klatki, żeby podzielić arkusz (np. 16 i 24).", w))
            {
                ui::drawText(c, x0, y, line, ui.theme.error, ui::SmallSize);
                y += 17;
            }
            y += 6;
        }


        // ---- arkusz z siatką: klik dodaje klatkę do klipu
        if (sliced)
        {
            ui::drawText(c, x0, y, "Arkusz - stuknij klatkę, by dodać ją do klipu", ui.theme.accent);
            y += 22;
            const float s = std::min(w / float(sheet->width), 260.0f / float(sheet->height));
            const float sc = s >= 1 ? std::floor(s) : s;
            const Rect box{ x0, y, std::floor(sheet->width * sc), std::floor(sheet->height * sc) };
            for (int cy = 0; cy < int(box.h); cy += 8)
                for (int cx = 0; cx < int(box.w); cx += 8)
                    c.fillRect({ box.x + cx, box.y + cy, std::min(8.0f, box.w - cx), std::min(8.0f, box.h - cy) },
                        ((cx / 8 + cy / 8) % 2) ? Color{ 52, 52, 56, 255 } : Color{ 44, 44, 48, 255 });
            c.blit(*sheet, { 0, 0, float(sheet->width), float(sheet->height) }, box);
            rec("sheetview", box);
            const bool overSheet = ui.hovered(box) && ui.hovered(body);
            for (int f = 0; f < frameCount; f++)
            {
                const Rect q{ box.x + std::floor((f % sheetCols) * ifw * sc), box.y + std::floor((f / sheetCols) * ifh * sc), std::floor(ifw * sc), std::floor(ifh * sc) };
                c.strokeRect(q, { 255, 255, 255, 60 });
                if (q.w >= 18) ui::drawText(c, q.x + 2, q.y + 1, std::to_string(f), { 255, 255, 255, 200 }, 10.0f);
                if (overSheet && q.contains(ui.input().mouseX, ui.input().mouseY))
                {
                    c.strokeRect(q, ui.theme.accent, 2);
                    if (ui.input().mousePressed[0] && clip)
                    {
                        std::vector<int> frames = framesOf(*clip);
                        if (frames.size() < 512)
                        {
                            frames.push_back(f);
                            setFrames(*clips, anim.clip, frames);
                            scene.touch();
                        }
                    }
                }
            }
            y += box.h + 12;
        }
    };
    auto sectionClips = [&] {
        ui::drawText(c, x0, y, "Klipy", ui.theme.accent);
        y += 22;
        {
            int index = std::max(0, int(std::find(clipNames.begin(), clipNames.end(), anim.clip) - clipNames.begin()));
            const float bw = 78;
            if (!clipNames.empty() && ui.dropdown(pre + "clip", rec("clip", { x0, y, w - bw * 2 - 8, 26 }), index, clipNames))
            {
                anim.clip = clipNames[size_t(index)];
                anim.time = 0;
                generation++;
            }
            if (iconButton(ui, "anim.add", rec("add", { x0 + w - bw * 2 - 4, y, bw, 26 }), Icon::Plus, "Nowy", "Dodaj nowy klip"))
            {
                std::string name = "klip";
                for (int n = 2; clipsCopy.has(name); n++) name = "klip " + std::to_string(n);
                Json clip = Json::object();
                Json frames = Json::array();
                if (frameCount > 0) frames.push(0);
                clip.set("frames", frames).set("fps", 8).set("loop", true);
                clipsCopy.set(name, clip);
                sprite->set("clips", clipsCopy);
                anim.clip = name;
                anim.time = 0;
                scene.touch();
                generation++;
            }
            if (iconButton(ui, "anim.del", rec("del", { x0 + w - bw, y, bw, 26 }), Icon::Trash, "Usuń", "Usuń ten klip", !anim.clip.empty()))
            {
                Json next = Json::object();
                for (const auto& m : clipsCopy.members())
                    if (m.first != anim.clip) next.set(m.first, m.second);
                if ((*sprite)["anim"].asString() == anim.clip) sprite->erase("anim");
                if (next.members().empty()) sprite->erase("clips");
                else sprite->set("clips", next);
                anim.clip.clear();
                scene.touch();
                generation++;
            }
            y += 34;
        }
        if (anim.clip.empty())
        {
            for (auto& line : wrapText("Ten obiekt nie ma jeszcze klipów. Kliknij \"Nowy\", potem klikaj klatki arkusza, żeby ułożyć animację. W skrypcie: self.play(\"nazwa\").", w))
            {
                ui::drawText(c, x0, y, line, ui.theme.textDim, ui::SmallSize);
                y += 17;
            }
            y += 8;
        }
        clips = sprite->find("clips");
        clip = clips && !anim.clip.empty() ? clips->find(anim.clip) : nullptr;
        if (clip)
        {
            // nazwa
            ui.label(x0, y + 4, "Nazwa", ui.theme.textDim);
            std::string name = anim.clip;
            if (ui.textField(pre + "name", rec("name", { x0 + 96, y, w - 96, 24 }), name) && !trim(name).empty() && name != anim.clip && !clips->has(name))
            {
                Json next = Json::object();
                for (const auto& m : clips->members()) next.set(m.first == anim.clip ? name : m.first, m.second);
                if ((*sprite)["anim"].asString() == anim.clip) sprite->set("anim", name);
                sprite->set("clips", next);
                anim.clip = name;
                scene.touch();
                generation++;
                clips = sprite->find("clips");
                clip = clips->find(anim.clip);
            }
            y += 30;
            double fps = (*clip)["fps"].asNumber(8);
            ui.label(x0, y + 4, "Klatek/s", ui.theme.textDim);
            if (ui.numberField(pre + "fps", rec("fps", { x0 + 96, y, w - 96, 24 }), fps, 0.5))
            {
                clip->set("fps", std::clamp(fps, 0.1, 120.0));
                scene.touch();
            }
            y += 30;
            bool loop = (*clip)["loop"].asBool(true);
            if (ui.checkbox(pre + "loop", rec("loop", { x0, y, w / 2 - 2, 24 }), "Zapętlony", loop))
            {
                clip->set("loop", loop);
                scene.touch();
            }
            bool startClip = (*sprite)["anim"].asString() == anim.clip;
            if (ui.checkbox(pre + "start", rec("start", { x0 + w / 2 + 2, y, w / 2 - 2, 24 }), "Gra na starcie", startClip))
            {
                if (startClip) sprite->set("anim", anim.clip);
                else sprite->erase("anim");
                scene.touch();
            }
            ui.tooltip({ x0 + w / 2, y, w / 2, 24 }, "Klip uruchamiany od razu po starcie sceny (sprite.anim)");
            y += 32;

            // klatki klipu
            std::vector<int> frames = framesOf(*clip);
            ui::drawText(c, x0, y, "Klatki (" + std::to_string(frames.size()) + ") - stuknij klatkę, by ją usunąć", ui.theme.textDim, ui::SmallSize);
            y += 22;
            const float chip = 38, gap = 4;
            const int perRow = std::max(1, int((w + gap) / (chip + gap)));
            int removeAt = -1;
            for (size_t k = 0; k < frames.size(); k++)
            {
                const Rect q{ x0 + (int(k) % perRow) * (chip + gap), y + (int(k) / perRow) * (chip + gap), chip, chip };
                if (q.y + q.h < body.y || q.y > body.y + body.h) continue;
                if (button(ui, pre + "chip." + std::to_string(k), q, std::to_string(frames[k]))) removeAt = int(k);
                hooks::record("anim.chip." + std::to_string(k), q);
            }
            y += frames.empty() ? 0.0f : float((int(frames.size()) - 1) / perRow + 1) * (chip + gap) + 4;
            if (removeAt >= 0)
            {
                frames.erase(frames.begin() + removeAt);
                setFrames(*clips, anim.clip, frames);
                scene.touch();
            }
            const float bw = std::floor((w - 8) / 3);
            if (button(ui, "anim.clear", rec("clear", { x0, y, bw, 26 }), "Wyczyść", !frames.empty()))
            {
                setFrames(*clips, anim.clip, {});
                scene.touch();
            }
            if (button(ui, "anim.all", rec("all", { x0 + bw + 4, y, bw, 26 }), "Wszystkie", frameCount > 0))
            {
                std::vector<int> all;
                for (int i = 0; i < std::min(frameCount, 512); i++) all.push_back(i);
                setFrames(*clips, anim.clip, all);
                scene.touch();
            }
            if (button(ui, "anim.reverse", rec("reverse", { x0 + (bw + 4) * 2, y, bw, 26 }), "Odwróć", frames.size() > 1))
            {
                std::reverse(frames.begin(), frames.end());
                setFrames(*clips, anim.clip, frames);
                scene.touch();
            }
            y += 36;

            // podgląd
            ui::drawText(c, x0, y, "Podgląd", ui.theme.accent);
            y += 22;
            const Rect pv{ x0, y, std::min(w, 180.0f), 150 };
            rec("preview", pv);
            for (int cy = 0; cy < int(pv.h); cy += 10)
                for (int cx = 0; cx < int(pv.w); cx += 10)
                    c.fillRect({ pv.x + cx, pv.y + cy, std::min(10.0f, pv.w - cx), std::min(10.0f, pv.h - cy) },
                        ((cx / 10 + cy / 10) % 2) ? Color{ 52, 52, 56, 255 } : Color{ 44, 44, 48, 255 });
            const bool canPlay = sliced && !frames.empty();
            if (canPlay)
            {
                if (anim.playing) anim.time += dt;
                const double fpsNow = std::clamp((*clip)["fps"].asNumber(8), 0.1, 120.0);
                size_t index = size_t(anim.time * fpsNow);
                if (index >= frames.size()) index = (*clip)["loop"].asBool(true) ? index % frames.size() : frames.size() - 1;
                const int frame = ((frames[index] % frameCount) + frameCount) % frameCount;
                const Rect src{ float(frame % sheetCols * ifw), float(frame / sheetCols * ifh), float(ifw), float(ifh) };
                const float s = std::min((pv.w - 12) / float(ifw), (pv.h - 12) / float(ifh));
                const float sc = s >= 1 ? std::floor(s) : s;
                const Rect dst{ std::floor(pv.x + (pv.w - ifw * sc) / 2), std::floor(pv.y + (pv.h - ifh * sc) / 2), std::floor(ifw * sc), std::floor(ifh * sc) };
                c.blit(*sheet, src, dst);
                ui::drawText(c, pv.x + 6, pv.y + pv.h - 20, "klatka " + std::to_string(frames[index]), { 226, 238, 248, 255 }, ui::SmallSize);
            }
            else ui::drawText(c, pv.x + 8, pv.y + 8, fitText(sliced ? "Dodaj klatki" : "Ustaw arkusz i rozmiar klatki", pv.w - 16, ui::SmallSize), ui.theme.textDim, ui::SmallSize);
            c.strokeRect(pv, ui.theme.border);
            const Rect play{ x0 + pv.w + 8, y, std::min(100.0f, w - pv.w - 8), 28 };
            if (play.w > 30 && toggle(ui, "anim.play", rec("play", play), anim.playing ? "Pauza" : "Graj", anim.playing)) anim.playing = !anim.playing;
            y += pv.h + 12;
        }

    };
    const float top = y;
    if (twoColumns)
    {
        x0 = left0;
        w = colW;
        y = top;
        sectionSheet();
        const float leftEnd = y;
        x0 = left0 + colW + 16;
        y = top;
        sectionClips();
        y = std::max(y, leftEnd);
    }
    else
    {
        sectionSheet();
        sectionClips();
    }
    animContent = y - startY + 24;
    ui.endScroll();
}
