// Edytor cząsteczek: gotowe efekty (ogień, iskry, dym, kurz, magia), podgląd na żywo, zapis jako zasób
// particles/*.json i przypisanie emitera do obiektu (pole "emitter" sceny). Symulację podglądu robi silnik gry.
#include "app.h"
#include <algorithm>
#include <cmath>

using namespace wn;
using namespace wn::editor;

namespace
{
    struct PresetInfo { const char* id; const char* label; const char* json; };
    const PresetInfo kPresets[] = {
        { "fire", "Ogień", R"({"name":"Ogień","rate":45,"count":10,"speed":[20,60],"angle":-90,"spread":40,"life":[0.5,1.0],"size":8,"size_end":1,"color":"#fbbf24","color_end":"#dc2626","gravity":-30,"fade":true,"shape":"circle"})" },
        { "sparks", "Iskry", R"({"name":"Iskry","rate":0,"burst":true,"count":24,"speed":[80,220],"angle":-90,"spread":120,"life":[0.3,0.7],"size":3,"size_end":0,"color":"#fde68a","color_end":"#f97316","gravity":300,"fade":true,"shape":"spark"})" },
        { "smoke", "Dym", R"({"name":"Dym","rate":14,"count":6,"speed":[10,30],"angle":-90,"spread":30,"life":[1.2,2.2],"size":6,"size_end":22,"color":"#6b7280","color_end":"#374151","gravity":-12,"fade":true,"shape":"circle"})" },
        { "dust", "Kurz", R"({"name":"Kurz","rate":0,"burst":true,"count":12,"speed":[20,70],"angle":-90,"spread":160,"life":[0.4,0.9],"size":5,"size_end":9,"color":"#d6c4a0","color_end":"#a8967a","gravity":20,"fade":true,"shape":"circle"})" },
        { "magic", "Magia", R"({"name":"Magia","rate":30,"count":8,"speed":[15,60],"angle":0,"spread":360,"life":[0.7,1.4],"size":4,"size_end":0,"color":"#c084fc","color_end":"#38bdf8","gravity":-20,"fade":true,"shape":"spark"})" },
    };

    Json presetJson(int index)
    {
        Json j;
        std::string error;
        Json::parse(kPresets[index].json, j, error);
        return j;
    }

    void rangeOf(const Json& o, const char* key, double def, double& lo, double& hi)
    {
        const Json& v = o[key];
        if (v.isNumber()) lo = hi = v.asNumber();
        else if (v.isArray() && v.size() == 2) { lo = v.at(0).asNumber(def); hi = v.at(1).asNumber(def); }
        else lo = hi = def;
        if (hi < lo) std::swap(lo, hi);
    }

    void setRange(Json& o, const char* key, double lo, double hi)
    {
        if (hi < lo) std::swap(lo, hi);
        if (lo == hi) o.set(key, lo);
        else o.set(key, Json(Json::Array{ Json(lo), Json(hi) }));
    }

    std::vector<std::string> particleAssets(const Document& doc)
    {
        std::vector<std::string> out;
        for (const std::string& f : doc.files())
            if (startsWith(f, "particles/") && endsWith(f, ".json")) out.push_back(f);
        return out;
    }
}

void EditorApp::Impl::drawParticlesTab(Rect r)
{
    Canvas& c = *canvas;
    c.fillRect(r, ui.theme.panel);
    ParticleTools& pt = particleTools;
    if (!pt.initialized)
    {
        pt.initialized = true;
        pt.options = presetJson(0);
        pt.name = "ogien";
        pt.applied.clear();
    }
    if (!particlePreview)
    {
        particlePreview = std::make_unique<runtime::ParticlePreview>();
        pt.applied.clear();
    }
    // Zmieniony opis trafia do symulacji i uruchamia podgląd od nowa
    const std::string dump = pt.options.dump();
    if (dump != pt.applied)
    {
        std::string error;
        if (particlePreview->configure(pt.options, error))
        {
            pt.error.clear();
            particlePreview->restart();
            pt.sinceRestart = 0;
        }
        else pt.error = error;
        pt.applied = dump;
    }

    // Szeroki ekran: podgląd i zasób po lewej, parametry po prawej; wąski (telefon): jedna kolumna
    const bool twoColumns = r.w >= 680;
    const float totalWidth = std::min(r.w - 24, twoColumns ? 1000.0f : 600.0f);
    const float left0 = std::floor(r.x + (r.w - totalWidth) / 2);
    const float colW = twoColumns ? std::floor((totalWidth - 16) / 2) : totalWidth;
    float x0 = left0, w = colW;
    const float offset = ui.beginScroll("particles.scroll", r, particleContent);
    float y = r.y + 10 - offset;
    const float startY = y;
    auto rec = [&](const std::string& name, Rect field) {
        if (field.y >= r.y && field.y + field.h <= r.y + r.h) hooks::record("particles." + name, field);
        return field;
    };
    Json& o = pt.options;
    auto touched = [&] { pt.applied.clear(); };

    const std::string pre = "particles." + std::to_string(generation) + ".";
    const float lw = 130;
    auto sectionPreview = [&] {
        // ---- podgląd na żywo
        const Rect pv{ x0, y, w, 190 };
        rec("preview", pv);
        c.pushClip(pv);
        for (int i = 0; i < int(pv.h); i += 4)
            c.fillRect({ pv.x, pv.y + i, pv.w, 4 }, mix({ 20, 22, 32, 255 }, { 40, 36, 52, 255 }, float(i) / pv.h));
        const Vec2 origin{ std::floor(pv.x + pv.w / 2), std::floor(pv.y + pv.h * 0.62f) };
        c.fillRect({ pv.x, origin.y, pv.w, 1 }, { 255, 255, 255, 30 });
        c.fillRect({ origin.x - 4, origin.y, 9, 1 }, { 255, 255, 255, 120 });
        c.fillRect({ origin.x, origin.y - 4, 1, 9 }, { 255, 255, 255, 120 });
        if (pt.error.empty())
        {
            particlePreview->step(dt);
            pt.sinceRestart += dt;
            // Efekty jednorazowe wracają same, żeby dało się je oglądać w kółko
            if (pt.loop && particlePreview->rate() <= 0 && particlePreview->count() == 0 && pt.sinceRestart > 0.5)
            {
                particlePreview->restart();
                pt.sinceRestart = 0;
            }
            particlePreview->draw(c, origin.x, origin.y);
        }
        else ui::drawText(c, pv.x + 10, pv.y + 10, fitText(pt.error, pv.w - 20), ui.theme.error);
        c.popClip();
        c.strokeRect(pv, ui.theme.border);
        ui::drawText(c, pv.x + 8, pv.y + pv.h - 20, "cząsteczek: " + std::to_string(particlePreview->count()), { 226, 238, 248, 220 }, ui::SmallSize);
        y += pv.h + 8;
        {
            const float bw = std::floor((w - 4) / 2);
            if (button(ui, "particles.restart", rec("restart", { x0, y, bw, 26 }), "Od nowa"))
            {
                particlePreview->restart();
                pt.sinceRestart = 0;
            }
            bool loop = pt.loop;
            if (ui.checkbox("particles.loop", rec("loop", { x0 + bw + 4, y, bw, 26 }), "Powtarzaj wybuch", loop)) pt.loop = loop;
            y += 34;
        }

        // ---- gotowe efekty
        ui::drawText(c, x0, y, "Gotowe efekty", ui.theme.accent);
        y += 22;
        {
            const float gap = 3, bw = std::floor((w - gap * 4) / 5);
            for (int i = 0; i < 5; i++)
                if (button(ui, std::string("particles.preset.") + kPresets[i].id, rec(std::string("preset.") + kPresets[i].id, { x0 + i * (bw + gap), y, bw, 28 }), kPresets[i].label))
                {
                    const std::string keepName = pt.name;
                    o = presetJson(i);
                    pt.name = std::string(kPresets[i].id) == "fire" ? "ogien" : kPresets[i].id;
                    (void)keepName;
                    pt.loadedAsset.clear();
                    generation++;
                    touched();
                }
            y += 38;
        }

    };
    auto sectionParams = [&] {
        // ---- parametry
        ui::drawText(c, x0, y, "Parametry", ui.theme.accent);
        y += 22;
        auto number = [&](const char* key, const char* label, double def, double step, double lo, double hi, const char* tip = "") {
            ui.label(x0, y + 4, fitText(label, lw - 4), ui.theme.textDim);
            double v = o[key].isNumber() ? o[key].asNumber() : def;
            const Rect f = rec(key, { x0 + lw, y, w - lw, 24 });
            if (ui.numberField(pre + key, f, v, step))
            {
                o.set(key, std::clamp(v, lo, hi));
                touched();
            }
            if (*tip) ui.tooltip({ x0, y, w, 24 }, tip);
            y += 29;
        };
        auto range = [&](const char* key, const char* label, double def, double step, double lo, double hi) {
            ui.label(x0, y + 4, fitText(label, lw - 4), ui.theme.textDim);
            double a, b;
            rangeOf(o, key, def, a, b);
            const float half = std::floor((w - lw - 4) / 2);
            bool changed = ui.numberField(pre + key + "0", rec(std::string(key) + "0", { x0 + lw, y, half, 24 }), a, step);
            changed |= ui.numberField(pre + key + "1", rec(std::string(key) + "1", { x0 + lw + half + 4, y, half, 24 }), b, step);
            if (changed)
            {
                setRange(o, key, std::clamp(a, lo, hi), std::clamp(b, lo, hi));
                touched();
            }
            y += 29;
        };
        number("rate", "Strumień (na s)", 0, 1, 0, 500, "Ile cząsteczek na sekundę; 0 = tylko jednorazowy wybuch");
        number("count", "Wybuch (sztuk)", 12, 1, 0, 500, "Ile cząsteczek w jednorazowym wybuchu");
        bool burst = o["burst"].asBool(false);
        if (ui.checkbox(pre + "burst", rec("burst", { x0, y, w, 24 }), "Wybuch od razu po starcie sceny", burst))
        {
            o.set("burst", burst);
            touched();
        }
        y += 29;
        number("duration", "Czas strumienia (s)", 0, 0.5, 0, 3600, "0 = bez końca");
        range("speed", "Prędkość od - do", 80, 5, 0, 2000);
        number("angle", "Kierunek (stopnie)", 0, 5, -360, 360, "0 = w prawo, -90 = w górę, 90 = w dół");
        number("spread", "Rozrzut (stopnie)", 360, 5, 0, 360, "360 = we wszystkich kierunkach");
        range("life", "Życie od - do (s)", 0.6, 0.1, 0.02, 30);
        number("size", "Rozmiar na starcie", 4, 0.5, 0, 200);
        number("size_end", "Rozmiar na końcu", 0, 0.5, 0, 200);
        number("gravity", "Grawitacja", 0, 5, -3000, 3000, "Dodatnia opada, ujemna unosi się w górę");
        {
            std::string c0 = o["color"].asString("#ffffff"), c1 = o["color_end"].asString(c0);
            ui.label(x0, y + 4, "Kolor start", ui.theme.textDim);
            if (ui.colorField(pre + "color", rec("color", { x0 + lw, y, w - lw, 24 }), c0)) { o.set("color", c0); touched(); }
            y += 29;
            ui.label(x0, y + 4, "Kolor koniec", ui.theme.textDim);
            if (ui.colorField(pre + "color_end", rec("color_end", { x0 + lw, y, w - lw, 24 }), c1)) { o.set("color_end", c1); touched(); }
            y += 29;
            bool fade = o["fade"].asBool(true);
            if (ui.checkbox(pre + "fade", rec("fade", { x0, y, w, 24 }), "Znikają stopniowo", fade)) { o.set("fade", fade); touched(); }
            y += 29;
            static const std::vector<std::string> shapes{ "circle", "rect", "spark" };
            static const std::vector<std::string> shapeLabels{ "Kółko", "Kwadrat", "Iskra (kreska)" };
            int shape = int(std::find(shapes.begin(), shapes.end(), o["shape"].asString("circle")) - shapes.begin());
            if (shape >= 3) shape = 0;
            ui.label(x0, y + 4, "Kształt", ui.theme.textDim);
            if (ui.dropdown(pre + "shape", rec("shape", { x0 + lw, y, w - lw, 24 }), shape, shapeLabels)) { o.set("shape", shapes[size_t(shape)]); touched(); }
            y += 34;
        }

    };
    auto sectionAsset = [&] {
        // ---- zasób i przypisanie
        ui::drawText(c, x0, y, "Zasób i obiekt", ui.theme.accent);
        y += 22;
        auto saveAsset = [&](std::string& pathOut) {
            std::string base = sanitizeFileName(trim(pt.name));
            if (base.empty()) base = "efekt";
            pathOut = "particles/" + base + ".json";
            Json out = o;
            out.set("name", trim(pt.name).empty() ? base : trim(pt.name));
            const std::string text = out.dump(2) + "\n";
            if (ScriptDoc* existing = doc->script(pathOut)) existing->text = text;
            else if (!doc->createScript(pathOut, text)) return false;
            pt.loadedAsset = pathOut;
            return true;
        };
        ui.label(x0, y + 4, "Nazwa zasobu", ui.theme.textDim);
        ui.textField(pre + "name", rec("name", { x0 + lw, y, w - lw, 24 }), pt.name);
        y += 30;
        if (iconButton(ui, "particles.save", rec("save", { x0, y, w, 28 }), Icon::Save, "Zapisz jako zasób (particles/...)",
                "Zapisuje efekt do pliku, który możesz przypisać wielu obiektom albo uruchomić ze skryptu: particles(\"particles/nazwa.json\", x, y)"))
        {
            std::string path;
            if (saveAsset(path)) status("Zapisano zasób " + path + " (zapisz projekt, Ctrl+S)", LogKind::Success);
            else status("Nie można zapisać zasobu (zła nazwa albo plik już istnieje poza projektem)", LogKind::Error);
        }
        y += 36;
        {
            std::vector<std::string> assets{ "(wczytaj zasób...)" };
            for (const std::string& a : particleAssets(*doc)) assets.push_back(a);
            int pick = 0;
            ui.label(x0, y + 4, "Wczytaj", ui.theme.textDim);
            if (ui.dropdown(pre + "load", rec("load", { x0 + lw, y, w - lw, 26 }), pick, assets) && pick > 0)
            {
                ScriptDoc* s = doc->script(assets[size_t(pick)]);
                Json parsed;
                std::string error;
                if (s && Json::parse(s->text, parsed, error) && parsed.isObject())
                {
                    o = parsed;
                    pt.loadedAsset = assets[size_t(pick)];
                    std::string base = fileName(pt.loadedAsset);
                    if (endsWith(base, ".json")) base.resize(base.size() - 5);
                    pt.name = base;
                    generation++;
                    touched();
                }
                else status("Nie można wczytać zasobu: " + error, LogKind::Error);
            }
            y += 34;
        }
        // Przypisanie do zaznaczonego obiektu
        Json* target = selected >= 0 && !isUi(doc->entityAt(selected)) ? doc->entity(selected) : nullptr;
        {
            const std::string who = target ? (*target)["name"].asString("(bez nazwy)") : std::string("(zaznacz obiekt na scenie)");
            ui.label(x0, y + 4, fitText("Obiekt: " + who, w), target ? ui.theme.text : ui.theme.textDim);
            y += 26;
            const float bw = std::floor((w - 4) / 2);
            if (button(ui, "particles.assign", rec("assign", { x0, y, bw, 28 }), "Przypisz do obiektu", target != nullptr))
            {
                std::string path;
                if (saveAsset(path))
                {
                    Json emitter = Json::object();
                    emitter.set("asset", path);
                    target->set("emitter", emitter);
                    doc->scene().touch();
                    status("Obiekt " + who + " emituje cząsteczki z " + path, LogKind::Success);
                }
            }
            if (button(ui, "particles.unassign", rec("unassign", { x0 + bw + 4, y, bw, 28 }), "Usuń emiter z obiektu", target && target->has("emitter")))
            {
                target->erase("emitter");
                doc->scene().touch();
            }
            y += 34;
            if (target && (*target)["emitter"].isObject())
            {
                if (button(ui, "particles.fromobject", rec("fromobject", { x0, y, w, 26 }), "Wczytaj efekt z tego obiektu"))
                {
                    const Json& em = (*target)["emitter"];
                    Json loaded = em;
                    const std::string asset = em["asset"].asString();
                    if (!asset.empty())
                        if (ScriptDoc* s = doc->script(asset))
                        {
                            Json base;
                            std::string error;
                            if (Json::parse(s->text, base, error) && base.isObject())
                            {
                                loaded = base;
                                for (const auto& m : em.members())
                                    if (m.first != "asset") loaded.set(m.first, m.second);
                                pt.loadedAsset = asset;
                            }
                        }
                    loaded.erase("asset");
                    o = loaded;
                    generation++;
                    touched();
                }
                y += 32;
            }
        }
        for (auto& line : wrapText("Przypisany obiekt emituje efekt, dopóki jest na scenie (przesunięcie: pola offsetX i offsetY w \"emitter\"). Ze skryptu: particles(\"particles/ogien.json\", x, y) albo burst/emitter z opcjami.", w))
        {
            ui::drawText(c, x0, y, line, ui.theme.textDim, ui::SmallSize);
            y += 17;
        }
    };
    const float top = y;
    if (twoColumns)
    {
        x0 = left0; w = colW; y = top;
        sectionPreview();
        sectionAsset();
        const float leftEnd = y;
        x0 = left0 + colW + 16; y = top;
        sectionParams();
        y = std::max(y, leftEnd);
    }
    else
    {
        sectionPreview();
        sectionParams();
        sectionAsset();
    }
    particleContent = y - startY + 24;
    ui.endScroll();
}
