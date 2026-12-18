// Przeglądarka: canvas 2D, zdarzenia html5.h, WebAudio, localStorage, schowek.
#ifdef __EMSCRIPTEN__

#include "platform_internal.h"
#include <emscripten.h>
#include <emscripten/html5.h>
#include <cstdlib>
#include <deque>
#include <functional>
#include <map>
#include <cstring>
#include <exception>
#include <utility>
#include <vector>

// Umowa ze stroną (web/*.html), wszystkie pola Module są opcjonalne:
//   wnPaused        - true wstrzymuje klatki, dźwięk i wejście
//   onWnReady()     - narysowano pierwszą klatkę
//   onWnQuit()      - aplikacja zakończyła działanie
//   onWnError(text) - wyjątek C++ w pętli głównej
// Wybór pliku (pickFile) platforma rysuje sama jako warstwę HTML (#wn-picker) nad stroną.
EM_JS_DEPS(wn_platform_deps, "$UTF8ToString,$stringToNewUTF8");

EM_JS(void, wn_js_init, (), {
    var canvas = Module['canvas'] || document.querySelector('#canvas');
    Module['canvas'] = canvas;
    if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '0');

    var web = Module['wnWeb'] = { removers: [], audio: null, buffer: null, pixels: null };
    var listen = function(target, type, handler, options) {
        target.addEventListener(type, handler, options);
        web.removers.push(function() { target.removeEventListener(type, handler, options); });
    };

    listen(canvas, 'contextmenu', function(e) { e.preventDefault(); });
    listen(document, 'paste', function(e) {
        if (!e.clipboardData) return;
        var text = e.clipboardData.getData('text/plain');
        e.preventDefault();
        if (text) _wn_web_paste(stringToNewUTF8(text));
    });


    // Klawiatura ekranowa telefonu: ukryte pole tekstowe dostaje fokus, gdy aplikacja czeka na tekst.
    // Zmiany jego treści (także podczas podpowiedzi klawiatury) zamieniamy na znaki i Backspace.
    var coarse = false;
    try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window; } catch (e) {}
    web.touchUi = coarse || /[?&]touch=1/.test(location.search);
    var zw = String.fromCharCode(8203), pad = zw + zw + zw + zw;
    var box = document.createElement('textarea');
    box.setAttribute('autocomplete', 'off');
    box.setAttribute('autocapitalize', 'off');
    box.setAttribute('autocorrect', 'off');
    box.setAttribute('spellcheck', 'false');
    box.setAttribute('enterkeyhint', 'done');
    box.setAttribute('aria-hidden', 'true');
    box.tabIndex = -1;
    box.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;border:0;padding:0;margin:0;' +
        'resize:none;font-size:16px;pointer-events:none;caret-color:transparent;background:transparent;color:transparent;z-index:-1;';
    document.body.appendChild(box);
    web.textBox = box;
    web.removers.push(function() { if (box.parentNode) box.parentNode.removeChild(box); });
    var prev = pad, realKeyAt = 0, lastGesture = 0;
    var reset = function() {
        box.value = pad;
        prev = pad;
        try { box.setSelectionRange(pad.length, pad.length); } catch (e) {}
    };
    reset();
    listen(window, 'keydown', function(e) {
        if (e.key && e.key !== 'Unidentified' && e.key !== 'Process' && !e.isComposing) realKeyAt = performance.now();
    }, true);
    listen(box, 'input', function(e) {
        var v = box.value;
        if (performance.now() - realKeyAt > 40) {
            var cp = 0, max = Math.min(prev.length, v.length);
            while (cp < max && prev.charCodeAt(cp) === v.charCodeAt(cp)) cp++;
            var removed = prev.length - cp;
            var added = v.slice(cp).split(zw).join('').split(String.fromCharCode(13)).join('').split(String.fromCharCode(10)).join('');
            if (removed > 0) _wn_web_backspace(removed);
            if (added) _wn_web_text(stringToNewUTF8(added));
        }
        prev = v;
        if (!e.isComposing && (v.length < pad.length || v.length > 64)) reset();
    });
    var focusBox = function() {
        if (document.activeElement === box) return;
        try { box.focus({ preventScroll: true }); reset(); } catch (e) {}
    };
    web.setTextWanted = function(on) {
        Module['wnWantsText'] = on;
        if (!web.touchUi) return;
        if (on) { if (performance.now() - lastGesture < 4000) focusBox(); }
        else if (document.activeElement === box) {
            box.blur();
            try { canvas.focus({ preventScroll: true }); } catch (e) {}
        }
    };
    var gesture = function() {
        lastGesture = performance.now();
        if (web.touchUi && Module['wnWantsText']) focusBox();
    };
    listen(canvas, 'touchend', gesture, true);
    listen(canvas, 'pointerup', gesture, true);
    listen(canvas, 'click', gesture, true);

    var unlock = function() {
        var Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        if (!web.audio) {
            try {
                var context = new Context();
                var node = context.createScriptProcessor(2048, 0, 1);
                node.onaudioprocess = function(e) {
                    var out = e.outputBuffer.getChannelData(0);
                    var start = 0;
                    try { if (!ABORT) start = _wn_web_audio(out.length, context.sampleRate) >>> 2; }
                    catch (error) { console.error(error); node.onaudioprocess = null; }
                    if (start) out.set(HEAPF32.subarray(start, start + out.length));
                    else out.fill(0);
                };
                node.connect(context.destination);
                web.audio = { context: context, node: node };
            } catch (error) { console.warn('WebAudio:', error); return; }
        }
        if (web.audio.context.state !== 'running') web.audio.context.resume();
    };
    var gestures = ['keydown', 'mousedown', 'pointerup', 'touchend', 'click'];
    for (var i = 0; i < gestures.length; i++) listen(window, gestures[i], unlock, true);

    // Pełny ekran odrzucony z braku gestu użytkownika: ponawiamy przy następnym kliknięciu lub klawiszu
    var retry = function() { if (web.fullscreenPending) web.enterFullscreen(); };
    var activations = ['keydown', 'pointerup', 'touchend', 'click'];
    for (var j = 0; j < activations.length; j++) listen(window, activations[j], retry, true);
});

EM_JS(void, wn_js_fullscreen, (int on), {
    var web = Module['wnWeb'];
    var canvas = Module['canvas'];
    if (!web || !canvas) return;
    var current = function() { return document.fullscreenElement || document.webkitFullscreenElement; };
    web.fullscreenPending = false;
    if (!on) {
        var exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (current() && exit) {
            var left = exit.call(document);
            if (left && left.catch) left.catch(function() {});
        }
        return;
    }
    web.enterFullscreen = function() {
        var request = canvas.requestFullscreen || canvas.webkitRequestFullscreen;
        web.fullscreenPending = false;
        if (current() || !request) return;
        try {
            var result = request.call(canvas);
            if (result && result.catch) result.catch(function() { web.fullscreenPending = true; });
        } catch (e) { web.fullscreenPending = true; }
    };
    if (navigator.userActivation && !navigator.userActivation.isActive) web.fullscreenPending = true;
    else web.enterFullscreen();
});

EM_JS(int, wn_js_is_fullscreen, (), { return document.fullscreenElement || document.webkitFullscreenElement ? 1 : 0; });

EM_JS(void, wn_js_shutdown, (), {
    var web = Module['wnWeb'];
    if (!web) return;
    if (web.picker) web.picker.remove();
    web.removers.forEach(function(remove) { remove(); });
    if (web.audio) {
        web.audio.node.onaudioprocess = null;
        web.audio.node.disconnect();
        web.audio.context.close();
    }
    Module['wnWeb'] = null;
});

EM_JS(int, wn_js_host_active, (), { return Module['wnHost'] ? 1 : 0; });
EM_JS(void, wn_js_host_send, (const char* type, const char* payload), {
    if (Module['onWnHost']) Module['onWnHost'](UTF8ToString(type), UTF8ToString(payload));
});

// Dekodowanie dźwięku (OGG/MP3/WAV) przez WebAudio do mono 44100 Hz; wynik wraca przez wn_web_audio_decoded
EM_JS(void, wn_js_decode_audio, (int id, const uint8_t* data, int size), {
    var fail = function() { _wn_web_audio_decoded(id, 0, 0); };
    try {
        var Context = window.AudioContext || window.webkitAudioContext;
        if (!Module['wnDecodeCtx']) Module['wnDecodeCtx'] = new Context();
        var copy = HEAPU8.slice(data, data + size).buffer;
        var done = function(buffer) {
            var n = buffer.length, channels = buffer.numberOfChannels, mono = new Float32Array(n);
            for (var c = 0; c < channels; c++) {
                var ch = buffer.getChannelData(c);
                for (var i = 0; i < n; i++) mono[i] += ch[i] / channels;
            }
            var rate = buffer.sampleRate, outLen = Math.floor(n * 44100 / rate), out = new Float32Array(outLen);
            for (var j = 0; j < outLen; j++) {
                var pos = j * rate / 44100, k = Math.floor(pos), a = mono[k], b = mono[Math.min(k + 1, n - 1)];
                out[j] = a + (b - a) * (pos - k);
            }
            var ptr = _malloc(outLen * 4);
            if (!ptr) { fail(); return; }
            HEAPF32.set(out, ptr >> 2);
            _wn_web_audio_decoded(id, ptr, outLen);
        };
        var promise = Module['wnDecodeCtx'].decodeAudioData(copy, done, fail);
        if (promise && promise.catch) promise.catch(fail);
    } catch (e) { fail(); }
});

// Pomiar wydajności: średnie czasy (ms) klatki aplikacji i wysłania obrazu na ekran, dla testów i diagnostyki
EM_JS(void, wn_js_perf, (double frameMs, double presentMs), {
    var p = Module['wnPerf'] || (Module['wnPerf'] = { frame: 0, present: 0, frames: 0, max: 0 });
    p.frame = p.frame ? p.frame * 0.9 + frameMs * 0.1 : frameMs;
    p.present = p.present ? p.present * 0.9 + presentMs * 0.1 : presentMs;
    p.max = Math.max(p.max * 0.995, frameMs + presentMs);
    p.frames++;
});

EM_JS(void, wn_js_text_wanted, (int on), {
    var web = Module['wnWeb'];
    if (web && web.setTextWanted) web.setTextWanted(on != 0);
});

EM_JS(void, wn_js_focus, (), {
    var web = Module['wnWeb'];
    if (web && web.textBox && document.activeElement === web.textBox && Module['wnWantsText']) return; // klawiatura ekranowa zostaje
    try { window.focus(); Module['canvas'].focus({ preventScroll: true }); } catch (e) {}
});

EM_JS(void, wn_js_canvas_info, (double* out), {
    var rect = Module['canvas'].getBoundingClientRect();
    var base = out >>> 3;
    HEAPF64[base] = rect.left;
    HEAPF64[base + 1] = rect.top;
    HEAPF64[base + 2] = rect.width;
    HEAPF64[base + 3] = rect.height;
    HEAPF64[base + 4] = window.devicePixelRatio || 1;
});

EM_JS(void, wn_js_present, (const uint32_t* pixels, int width, int height, int canvasW, int canvasH, int x, int y, int w, int h, int smooth), {
    var web = Module['wnWeb'];
    var canvas = Module['canvas'];
    if (canvas.width !== canvasW) canvas.width = canvasW;
    if (canvas.height !== canvasH) canvas.height = canvasH;
    if (!web.buffer) web.buffer = document.createElement('canvas');
    if (!web.pixels || web.buffer.width !== width || web.buffer.height !== height) {
        web.buffer.width = width;
        web.buffer.height = height;
        web.pixels = web.buffer.getContext('2d').createImageData(width, height);
    }
    web.pixels.data.set(HEAPU8.subarray(pixels >>> 0, (pixels >>> 0) + width * height * 4));
    web.buffer.getContext('2d').putImageData(web.pixels, 0, 0);
    var context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvasW, canvasH);
    context.imageSmoothingEnabled = smooth != 0;
    context.imageSmoothingQuality = 'high';
    context.drawImage(web.buffer, x, y, w, h);
});

// Okno plików można otworzyć tylko w reakcji na gest użytkownika. Kliknięcie w canvas obsługujemy dopiero
// w następnej klatce: Chrome/Edge i Firefox jeszcze wtedy pozwalają (aktywacja trwa kilka sekund), więc
// próbujemy od razu. Zostaje też warstwa z prawdziwym przyciskiem dla przeglądarek, które odmówią.
EM_JS(void, wn_js_pick, (const char* accept, const char* title, double maxBytes), {
    var web = Module['wnWeb'];
    var make = function(tag, css, text) {
        var element = document.createElement(tag);
        element.style.cssText = css;
        if (text) element.textContent = text;
        return element;
    };
    var layer = make('div', 'position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(3,8,15,.75);font-family:system-ui,sans-serif');
    layer.id = 'wn-picker';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    var box = make('div', 'background:#14233a;color:#e2eef8;border:1px solid #2c4666;border-radius:12px;padding:20px 24px;max-width:min(440px,90vw);text-align:center;box-shadow:0 12px 48px rgba(0,0,0,.5)');
    var heading = make('p', 'margin:0 0 6px;font-size:18px', UTF8ToString(title));
    var limit = Math.round(maxBytes / 1048576 * 10) / 10;
    var hint = make('p', 'margin:0 0 16px;font-size:13px;color:#94a9c0', 'Największy rozmiar pliku: ' + String(limit).replace('.', ',') + ' MB');
    var buttonCss = 'font:inherit;border:0;border-radius:8px;padding:9px 18px;margin:0 5px;cursor:pointer;color:#fff;';
    var choose = make('button', buttonCss + 'background:#0ea5e9', 'Wybierz plik…');
    var cancel = make('button', buttonCss + 'background:#334b6b', 'Anuluj');
    choose.type = cancel.type = 'button';
    choose.id = 'wn-picker-choose';
    cancel.id = 'wn-picker-cancel';
    var input = make('input', 'display:none');
    input.type = 'file';
    input.accept = UTF8ToString(accept);
    [heading, hint, choose, cancel, input].forEach(function(e) { box.appendChild(e); });
    layer.appendChild(box);

    var finished = false;
    // status: 0 plik, 1 anulowano, 2 za duży, 3 błąd odczytu
    var finish = function(status, name, bytes) {
        if (finished) return;
        finished = true;
        layer.remove();
        window.removeEventListener('keydown', escape, true);
        if (Module['wnWeb'] !== web) return;
        web.picker = null;
        if (status === 0) {
            var target = _wn_web_file_buffer(bytes.length) >>> 0;
            if (target) HEAPU8.set(bytes, target);
            else status = 3;
        }
        _wn_web_file_done(status, stringToNewUTF8(name || ""));
        try { Module['canvas'].focus({ preventScroll: true }); } catch (e) {}
    };
    var escape = function(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(1); }
    };
    window.addEventListener('keydown', escape, true);
    cancel.onclick = function() { finish(1); };
    choose.onclick = function() { input.value = ""; input.click(); };
    input.addEventListener('cancel', function() { finish(1); });
    input.onchange = function() {
        var file = input.files && input.files[0];
        if (!file) return;
        if (file.size > maxBytes) { finish(2, file.name); return; }
        var reader = new FileReader();
        reader.onload = function() { finish(0, file.name, new Uint8Array(reader.result)); };
        reader.onerror = function() { finish(3, file.name); };
        reader.readAsArrayBuffer(file);
    };
    web.picker = layer;
    document.body.appendChild(layer);
    choose.focus();
    if (!navigator.userActivation || navigator.userActivation.isActive) {
        try { input.click(); } catch (e) { console.warn(e); }
    }
});

EM_JS(int, wn_js_paused, (), { return Module['wnPaused'] || (Module['wnWeb'] && Module['wnWeb'].picker) ? 1 : 0; });
EM_JS(int, wn_js_is_mac, (), { return /Mac|iPhone|iPad/.test(navigator.platform || "") ? 1 : 0; });
EM_JS(void, wn_js_ready, (), { if (Module['onWnReady']) Module['onWnReady'](); });
EM_JS(void, wn_js_quit, (), { if (Module['onWnQuit']) Module['onWnQuit'](); });
EM_JS(void, wn_js_error, (const char* text), {
    var message = UTF8ToString(text);
    console.error(message);
    if (Module['onWnError']) Module['onWnError'](message);
});
EM_JS(void, wn_js_title, (const char* text), { document.title = UTF8ToString(text); });

EM_JS(void, wn_js_clipboard_write, (const char* text), {
    var value = UTF8ToString(text);
    var fallback = function() {
        var previous = document.activeElement;
        var area = document.createElement('textarea');
        area.value = value;
        area.style.cssText = 'position:fixed;left:-9999px;top:0';
        document.body.appendChild(area);
        area.select();
        try { document.execCommand('copy'); } catch (e) {}
        area.remove();
        if (previous && previous.focus) previous.focus();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).catch(function() {});
    else fallback();
});

EM_JS(int, wn_js_storage_save, (const char* key, const char* value), {
    try { localStorage.setItem('waternelo:' + UTF8ToString(key), UTF8ToString(value)); return 1; }
    catch (e) { return 0; }
});

EM_JS(char*, wn_js_storage_load, (const char* key), {
    try {
        var value = localStorage.getItem('waternelo:' + UTF8ToString(key));
        return value === null ? 0 : stringToNewUTF8(value);
    } catch (e) { return 0; }
});

EM_JS(int, wn_js_download, (const char* name, const char* data, int size), {
    try {
        var start = data >>> 0;
        var blob = new Blob([HEAPU8.slice(start, start + size)], { type: 'application/octet-stream' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = UTF8ToString(name);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function() { URL.revokeObjectURL(url); }, 10000);
        return 1;
    } catch (e) { console.error(e); return 0; }
});

namespace wn
{
    namespace
    {
        using namespace platform_detail;

        constexpr double framePeriodMs = 1000.0 / 60.0;

        struct Held { std::string id; Key key; double time; };

        struct Web
        {
            Application* app = nullptr;
            WindowConfig config;
            InputState input;
            LateReleases late;
            Image screen;
            std::vector<uint32_t> opaque;
            std::vector<float> samples;
            std::vector<Held> held;
            double mouseX = 0, mouseY = 0; // piksele CSS względem lewego górnego rogu canvas
            double lastFrame = 0, nextFrame = 0;
            long touchId = -1; // palec sterujący myszą; -1 brak, -2 gest wielopalcowy (mysz puszczona)
            struct Finger { long id; double x, y; bool pressed, released; };
            std::vector<Finger> fingers; // palce w pikselach CSS względem canvas
            bool touchDevice = false;
            int backspaces = 0;          // Backspace z klawiatury ekranowej czekają po jednym na klatkę
            bool altGr = false, mac = false, ready = false, paused = false;
            // Najwięcej pikseli obrazu; maleje, gdy komputer nie nadąża rysować tak dużo
            double maxPixels = 2560.0 * 1440.0, cost = 0;
            int slowFrames = 0;
        };

        Web* web = nullptr;
        std::string clipboard;
        bool fullscreenBeforeStart = false; // żądanie sprzed uruchomienia pętli

        std::deque<std::pair<std::string, std::string>> hostQueue; // wiadomości od strony-gospodarza
        std::map<int, std::function<void(bool, std::vector<float>)>> audioWaiting; // dekodowanie dźwięku w toku
        int audioNextId = 1;

        std::function<void(const PickedFile&)> pickDone; // niepuste: trwa wybór pliku
        PickedFile picked;
        bool pickReady = false;

        struct CanvasInfo
        {
            double left = 0, top = 0, width = 0, height = 0, dpr = 1;
            CanvasInfo() { wn_js_canvas_info(&left); }
            int pixelWidth() const { return std::max(1, int(std::lround(width * dpr))); }
            int pixelHeight() const { return std::max(1, int(std::lround(height * dpr))); }
        };

        Viewport viewport(const Web& w, const CanvasInfo& c)
        {
            if (w.config.fixedResolution)
            {
                const bool native = w.config.nativeResolution;
                return letterbox(c.pixelWidth(), c.pixelHeight(), native ? w.config.width : w.screen.width,
                                 native ? w.config.height : w.screen.height);
            }
            if (w.config.nativeResolution) return { 0, 0, c.pixelWidth(), c.pixelHeight() };
            const int s = uiScale(c.dpr);
            return { 0, 0, w.screen.width * s, w.screen.height * s };
        }

        void draw(Web& w, const CanvasInfo& c)
        {
            if (w.screen.empty() || w.screen.pixels.size() < size_t(w.screen.width) * size_t(w.screen.height)) return;
            w.opaque.resize(size_t(w.screen.width) * size_t(w.screen.height));
            for (size_t i = 0; i < w.opaque.size(); i++) w.opaque[i] = w.screen.pixels[i] | 0xFF000000u;
            const Viewport v = viewport(w, c);
            // gdy obraz i tak trzeba lekko rozciągnąć (limit pikseli), gładko zamiast nierównych pikseli
            const bool smooth = w.config.nativeResolution && std::abs(v.w - w.screen.width) > 2 && v.w % w.screen.width != 0;
            wn_js_present(w.opaque.data(), w.screen.width, w.screen.height, c.pixelWidth(), c.pixelHeight(), v.x, v.y, v.w, v.h,
                          smooth ? 1 : 0);
        }

        void releaseInput(Web& w)
        {
            releaseAll(w.input);
            w.late = {};
            w.held.clear();
            w.altGr = false;
            w.touchId = -1;
            w.fingers.clear();
            w.backspaces = 0;
        }

        void stop()
        {
            emscripten_cancel_main_loop();
            emscripten_html5_remove_all_event_listeners();
            wn_js_shutdown();
            pickDone = nullptr;
            picked = {};
            pickReady = false;
            delete web;
            web = nullptr;
        }

        void tick()
        {
            if (!web) return;
            Web& w = *web;
            const double now = emscripten_get_now();
            if (now < w.nextFrame - 2.0) return; // ekrany powyżej 60 Hz
            if (now - w.nextFrame > framePeriodMs) w.nextFrame = now;
            w.nextFrame += framePeriodMs;

            if (pickReady)
            {
                pickReady = false;
                const std::function<void(const PickedFile&)> done = std::move(pickDone);
                const PickedFile file = std::move(picked);
                pickDone = nullptr;
                picked = {};
                releaseInput(w);
                try
                {
                    if (done) done(file);
                }
                catch (const std::exception& e)
                {
                    wn_js_error(e.what());
                    stop();
                    return;
                }
            }

            const CanvasInfo canvas;
            if (canvas.width <= 0 || canvas.height <= 0) return;
            const bool paused = wn_js_paused() != 0;
            if (paused && w.ready)
            {
                if (!w.paused) releaseInput(w);
                w.paused = true;
                w.lastFrame = now;
                draw(w, canvas); // po zmianie rozmiaru canvas trzeba narysować ponownie
                return;
            }
            w.paused = false;

            const float dt = float(std::min(0.05, std::max(0.0, (now - w.lastFrame) / 1000.0)));
            w.lastFrame = now;
            int width = std::max(1, w.config.width), height = std::max(1, w.config.height);
            if (w.config.nativeResolution)
            {
                const Viewport v = viewport(w, canvas);
                width = std::max(1, v.w);
                height = std::max(1, v.h);
                limitPixels(width, height, w.maxPixels);
                w.input.uiScale = w.config.fixedResolution ? 1.0f
                    : float(uiScale(canvas.dpr) * (double(width) / std::max(1, v.w)));
            }
            else if (!w.config.fixedResolution)
            {
                const int s = uiScale(canvas.dpr);
                width = std::max(1, canvas.pixelWidth() / s);
                height = std::max(1, canvas.pixelHeight() / s);
            }
            if (w.screen.width != width || w.screen.height != height) w.screen.resize(width, height);
            mapToImage(viewport(w, canvas), w.screen.width, w.screen.height,
                       w.mouseX * canvas.pixelWidth() / canvas.width, w.mouseY * canvas.pixelHeight() / canvas.height,
                       w.input.mouseX, w.input.mouseY);

            // Wielodotyk: piksele CSS -> piksele obrazu
            w.input.touchCount = 0;
            for (const Web::Finger& f : w.fingers)
            {
                if (w.input.touchCount >= InputState::MaxTouches) break;
                TouchPoint& t = w.input.touches[w.input.touchCount++];
                t.id = int(f.id);
                mapToImage(viewport(w, canvas), w.screen.width, w.screen.height,
                           f.x * canvas.pixelWidth() / canvas.width, f.y * canvas.pixelHeight() / canvas.height, t.x, t.y);
                t.down = !f.released;
                t.pressed = f.pressed;
                t.released = f.released;
            }
            w.input.touchDevice = w.touchDevice;
            if (w.backspaces > 0)
            {
                w.backspaces--;
                keyDown(w.input, Key::Backspace);
                keyUp(w.input, Key::Backspace);
            }
            const double frameStart = emscripten_get_now();
            const InputState snapshot = takeFrame(w.input, w.late);
            for (size_t i = 0; i < w.fingers.size();)
            {
                if (w.fingers[i].released) w.fingers.erase(w.fingers.begin() + long(i));
                else { w.fingers[i].pressed = false; i++; }
            }
            bool quit = false;
            try
            {
                w.app->frame(snapshot, w.screen, dt);
                quit = w.app->wantsQuit();
            }
            catch (const std::exception& e)
            {
                wn_js_error(e.what());
                stop();
                return;
            }
            const double drawStart = emscripten_get_now();
            draw(w, canvas);
            const double drawEnd = emscripten_get_now();
            wn_js_perf(drawStart - frameStart, drawEnd - drawStart);
            if (w.config.nativeResolution)
            {
                w.cost = w.cost * 0.95 + (drawEnd - frameStart) * 0.05;
                // pół sekundy wyraźnie za wolno: mniej pikseli (nie schodzimy poniżej 960x540)
                w.slowFrames = w.cost > 20 ? w.slowFrames + 1 : 0;
                if (w.slowFrames > 30 && w.maxPixels > 960.0 * 540.0)
                {
                    w.maxPixels = std::max(960.0 * 540.0, std::min(w.maxPixels, double(width) * height) * 0.66);
                    w.slowFrames = 0;
                    w.cost = 0;
                }
            }
            wn_js_text_wanted(w.app->wantsTextInput() ? 1 : 0);
            if (!w.ready)
            {
                w.ready = true;
                wn_js_ready();
            }
            if (quit)
            {
                stop();
                wn_js_quit();
            }
        }

        Key translate(const Web& w, const char* key, const char* code)
        {
            static const std::pair<const char*, Key> named[] = {
                { "ArrowLeft", Key::Left }, { "ArrowRight", Key::Right }, { "ArrowUp", Key::Up }, { "ArrowDown", Key::Down },
                { " ", Key::Space }, { "Enter", Key::Enter }, { "Escape", Key::Escape }, { "Tab", Key::Tab },
                { "Backspace", Key::Backspace }, { "Delete", Key::Delete }, { "Insert", Key::Insert },
                { "Home", Key::Home }, { "End", Key::End }, { "PageUp", Key::PageUp }, { "PageDown", Key::PageDown },
                { "Shift", Key::Shift }, { "Control", Key::Ctrl }, { "Alt", Key::Alt }
            };
            for (const auto& entry : named) if (!std::strcmp(key, entry.first)) return entry.second;
            if (w.mac && !std::strcmp(key, "Meta")) return Key::Ctrl; // Cmd działa jak Ctrl
            if (key[0] == 'F' && key[1] >= '1' && key[1] <= '9')
            {
                const int n = std::atoi(key + 1);
                return n >= 1 && n <= 12 ? Key(int(Key::F1) + n - 1) : Key::Unknown;
            }
            // Litery według układu klawiatury
            if (key[0] && !key[1])
            {
                const char c = key[0];
                if (c >= 'a' && c <= 'z') return Key(int(Key::A) + c - 'a');
                if (c >= 'A' && c <= 'Z') return Key(int(Key::A) + c - 'A');
            }
            if (!std::strncmp(code, "Digit", 5) && code[5] >= '0' && code[5] <= '9') return Key(int(Key::Num0) + code[5] - '0');
            if (!std::strncmp(code, "Numpad", 6) && code[6] >= '0' && code[6] <= '9') return Key(int(Key::Num0) + code[6] - '0');
            static const std::pair<const char*, Key> codes[] = {
                { "Minus", Key::Minus }, { "NumpadSubtract", Key::Minus }, { "Equal", Key::Equals },
                { "Comma", Key::Comma }, { "Period", Key::Period }, { "NumpadDecimal", Key::Period },
                { "Slash", Key::Slash }, { "NumpadDivide", Key::Slash }, { "Backslash", Key::Backslash },
                { "IntlBackslash", Key::Backslash }, { "Semicolon", Key::Semicolon }, { "Quote", Key::Quote },
                { "BracketLeft", Key::LeftBracket }, { "BracketRight", Key::RightBracket }, { "Backquote", Key::Backquote }
            };
            for (const auto& entry : codes) if (!std::strcmp(code, entry.first)) return entry.second;
            if (!std::strncmp(code, "Key", 3) && code[3] >= 'A' && code[3] <= 'Z')
            {
                // np. Dvorak: pod literowym klawiszem leży znak przestankowy
                const Key punctuation = keyFromName(key);
                if (punctuation != Key::Unknown) return punctuation;
                return Key(int(Key::A) + code[3] - 'A'); // także AltGr (key = "ą") i inne alfabety
            }
            return keyFromName(key);
        }

        bool stillHeld(const Web& w, Key key)
        {
            for (const Held& h : w.held) if (h.key == key) return true;
            return false;
        }

        void pressKey(Web& w, const EmscriptenKeyboardEvent& e)
        {
            if (!std::strcmp(e.key, "AltGraph"))
            {
                // Windows: AltGr przychodzi jako lewy Ctrl i zaraz po nim AltGraph
                w.altGr = true;
                for (size_t i = 0; i < w.held.size(); i++)
                    if (w.held[i].id == "ControlLeft" && std::fabs(e.timestamp - w.held[i].time) < 50)
                    {
                        w.held.erase(w.held.begin() + long(i));
                        if (!stillHeld(w, Key::Ctrl)) keyCancel(w.input, Key::Ctrl);
                        break;
                    }
                return;
            }
            if (w.altGr && !std::strcmp(e.code, "ControlLeft")) return;
            const Key key = translate(w, e.key, e.code);
            if (key == Key::Unknown) return;
            const std::string id = e.code[0] ? e.code : e.key;
            bool known = false;
            for (const Held& h : w.held) if (h.id == id) known = true;
            if (!known) w.held.push_back({ id, key, e.timestamp });
            keyDownOrdered(w.input, key, w.late);
        }

        void releaseKey(Web& w, const EmscriptenKeyboardEvent& e)
        {
            if (!std::strcmp(e.key, "AltGraph")) { w.altGr = false; return; }
            const std::string id = e.code[0] ? e.code : e.key;
            Key key = Key::Unknown;
            for (size_t i = 0; i < w.held.size(); i++)
                if (w.held[i].id == id)
                {
                    key = w.held[i].key;
                    w.held.erase(w.held.begin() + long(i));
                    break;
                }
            if (key == Key::Unknown) key = translate(w, e.key, e.code);
            if (!stillHeld(w, key)) keyUpOrdered(w.input, key, w.late);
            // macOS nie zgłasza puszczenia klawiszy, gdy trzymany jest Cmd
            if (w.mac && !std::strcmp(e.key, "Meta")) releaseInput(w);
        }

        void addTypedText(Web& w, const EmscriptenKeyboardEvent& e)
        {
            const unsigned char* s = reinterpret_cast<const unsigned char*>(e.key);
            if (!s[0] || isControlChar(s[0] < 0x80 ? s[0] : 0xA0)) return;
            const size_t length = s[0] < 0x80 ? 1 : s[0] >= 0xF0 ? 4 : s[0] >= 0xE0 ? 3 : 2;
            if (std::strlen(e.key) != length) return;          // nazwa klawisza, np. "Enter"
            if (s[0] == 0xC2 && s[1] < 0xA0) return;           // znaki sterujące C1
            if (e.metaKey) return;
            if (!w.altGr)
            {
                if (e.ctrlKey && !e.altKey) return;            // skrót
                if (e.altKey && !e.ctrlKey && s[0] < 0x80) return; // macOS: Option pisze znaki spoza ASCII
            }
            w.input.text += e.key;
        }

        // true = nie pozwól przeglądarce na domyślną akcję
        bool blocksDefault(const Web& w, const EmscriptenKeyboardEvent& e)
        {
            if (!std::strcmp(e.key, "F11") || !std::strcmp(e.key, "F12") || !std::strcmp(e.key, "Dead")) return false;
            const bool command = e.ctrlKey || (w.mac && e.metaKey);
            if (e.metaKey && !w.mac) return false;
            if (command && !e.altKey)
            {
                if (!std::strcmp(e.code, "KeyV")) return false; // inaczej nie przyjdzie zdarzenie paste
                if (e.shiftKey && (!std::strcmp(e.code, "KeyI") || !std::strcmp(e.code, "KeyJ"))) return false;
            }
            if (e.shiftKey && !std::strcmp(e.key, "Insert")) return false; // także wklejanie
            return true;
        }

        EM_BOOL onKey(int type, const EmscriptenKeyboardEvent* e, void*)
        {
            if (!web || wn_js_paused()) return EM_FALSE;
            Web& w = *web;
            if (type == EMSCRIPTEN_EVENT_KEYUP)
            {
                releaseKey(w, *e);
                return blocksDefault(w, *e);
            }
            if (!std::strcmp(e->key, "Process") || !std::strcmp(e->key, "Unidentified")) return EM_FALSE;
            // Alt+Enter i F11 należą do platformy; obsługa klawisza to gest wymagany przez Fullscreen API
            if (!std::strcmp(e->key, "F11") || (e->altKey && !e->ctrlKey && !std::strcmp(e->key, "Enter")))
            {
                if (!e->repeat) wn_js_fullscreen(!wn_js_is_fullscreen());
                return EM_TRUE;
            }
            pressKey(w, *e);
            addTypedText(w, *e);
            return blocksDefault(w, *e);
        }

        void moveMouse(Web& w, double clientX, double clientY)
        {
            const CanvasInfo canvas;
            w.mouseX = clientX - canvas.left;
            w.mouseY = clientY - canvas.top;
        }

        EM_BOOL onMouse(int type, const EmscriptenMouseEvent* e, void*)
        {
            if (!web || wn_js_paused()) return EM_FALSE;
            Web& w = *web;
            moveMouse(w, e->clientX, e->clientY);
            const int button = e->button == 0 ? 0 : e->button == 2 ? 1 : e->button == 1 ? 2 : -1;
            if (type == EMSCRIPTEN_EVENT_MOUSEDOWN)
            {
                wn_js_focus();
                mouseButton(w.input, button, true);
                return EM_TRUE;
            }
            if (type == EMSCRIPTEN_EVENT_MOUSEUP) mouseButton(w.input, button, false);
            else
            {
                // puszczenie przycisku mogło nas ominąć (np. menu systemowe)
                const int bits[3] = { 1, 2, 4 };
                for (int i = 0; i < 3; i++)
                    if (w.input.mouseDown[i] && !(e->buttons & bits[i])) mouseButton(w.input, i, false);
            }
            return EM_FALSE;
        }

        EM_BOOL onWheel(int, const EmscriptenWheelEvent* e, void*)
        {
            if (!web || wn_js_paused()) return EM_FALSE;
            moveMouse(*web, e->mouse.clientX, e->mouse.clientY);
            const double perNotch = e->deltaMode == DOM_DELTA_PIXEL ? 100.0 : e->deltaMode == DOM_DELTA_LINE ? 3.0 : 1.0;
            web->input.wheel -= float(e->deltaY / perNotch);
            return EM_TRUE;
        }

        // Wszystkie palce trafiają do InputState::touches; pierwszy dodatkowo steruje myszą (lewy przycisk),
        // dopóki nie dotknie drugi - wtedy mysz jest puszczana i palce służą tylko do gestów (szczypanie, przesuwanie).
        EM_BOOL onTouch(int type, const EmscriptenTouchEvent* e, void*)
        {
            if (!web || wn_js_paused()) return EM_FALSE;
            Web& w = *web;
            w.touchDevice = true;
            const CanvasInfo canvas;
            auto find = [&w](long id) -> Web::Finger* {
                for (Web::Finger& f : w.fingers) if (f.id == id && !f.released) return &f;
                return nullptr;
            };
            auto active = [&w]() {
                int n = 0;
                for (const Web::Finger& f : w.fingers) if (!f.released) n++;
                return n;
            };
            for (int i = 0; i < e->numTouches; i++)
            {
                const EmscriptenTouchPoint& t = e->touches[i];
                if (!t.isChanged) continue;
                const long id = long(t.identifier);
                const double x = t.clientX - canvas.left, y = t.clientY - canvas.top;
                if (type == EMSCRIPTEN_EVENT_TOUCHSTART)
                {
                    wn_js_focus();
                    if (!find(id)) w.fingers.push_back({ id, x, y, true, false });
                    if (w.touchId == -1 && active() == 1)
                    {
                        w.touchId = id;
                        w.mouseX = x;
                        w.mouseY = y;
                        mouseButton(w.input, 0, true);
                    }
                    else if (w.touchId != -2)
                    {
                        if (w.touchId >= 0) mouseButton(w.input, 0, false);
                        w.touchId = -2;
                    }
                }
                else if (type == EMSCRIPTEN_EVENT_TOUCHMOVE)
                {
                    if (Web::Finger* f = find(id)) { f->x = x; f->y = y; }
                    if (id == w.touchId) { w.mouseX = x; w.mouseY = y; }
                }
                else
                {
                    if (Web::Finger* f = find(id)) { f->x = x; f->y = y; f->released = true; }
                    if (id == w.touchId)
                    {
                        w.mouseX = x;
                        w.mouseY = y;
                        mouseButton(w.input, 0, false);
                        w.touchId = -1;
                    }
                }
            }
            if (w.touchId == -2 && active() == 0) w.touchId = -1;
            return EM_TRUE; // bez przewijania i udawanych zdarzeń myszy
        }

        EM_BOOL onBlur(int, const EmscriptenFocusEvent*, void*)
        {
            if (web) releaseInput(*web);
            return EM_FALSE;
        }

        EM_BOOL onVisibility(int, const EmscriptenVisibilityChangeEvent* e, void*)
        {
            if (web && e->hidden) releaseInput(*web);
            return EM_FALSE;
        }

        const char* onBeforeUnload(int, const void*, void*)
        {
            if (!web) return "";
            web->app->closeRequested();
            return web->app->canClose() ? "" : "Masz niezapisane zmiany.";
        }

        void registerEvents()
        {
            const char* canvas = "#canvas";
            emscripten_set_keydown_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, nullptr, EM_TRUE, onKey);
            emscripten_set_keyup_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, nullptr, EM_TRUE, onKey);
            emscripten_set_mousedown_callback(canvas, nullptr, EM_FALSE, onMouse);
            emscripten_set_mousemove_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, nullptr, EM_FALSE, onMouse);
            emscripten_set_mouseup_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, nullptr, EM_FALSE, onMouse);
            emscripten_set_wheel_callback(canvas, nullptr, EM_FALSE, onWheel);
            emscripten_set_touchstart_callback(canvas, nullptr, EM_FALSE, onTouch);
            emscripten_set_touchmove_callback(canvas, nullptr, EM_FALSE, onTouch);
            emscripten_set_touchend_callback(canvas, nullptr, EM_FALSE, onTouch);
            emscripten_set_touchcancel_callback(canvas, nullptr, EM_FALSE, onTouch);
            emscripten_set_blur_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, nullptr, EM_FALSE, onBlur);
            emscripten_set_visibilitychange_callback(nullptr, EM_FALSE, onVisibility);
            emscripten_set_beforeunload_callback(nullptr, onBeforeUnload);
        }
    }
}

extern "C"
{
    // Wołane z JavaScriptu
    EMSCRIPTEN_KEEPALIVE const float* wn_web_audio(int frames, int sampleRate)
    {
        wn::Web* w = wn::web;
        if (!w || frames <= 0 || wn_js_paused()) return nullptr;
        w->samples.assign(size_t(frames), 0.f);
        w->app->audio(w->samples.data(), frames, sampleRate);
        for (float& v : w->samples)
            if (!(v >= -1.f && v <= 1.f)) v = v > 1.f ? 1.f : v < -1.f ? -1.f : 0.f;
        return w->samples.data();
    }

    // Miejsce na bajty wybranego pliku; nullptr, gdy zabrakło pamięci
    EMSCRIPTEN_KEEPALIVE char* wn_web_file_buffer(int size)
    {
        try
        {
            wn::picked.data.assign(size_t(size < 0 ? 0 : size), '\0');
            return &wn::picked.data[0]; // dla pustego pliku wskazuje na końcowe zero
        }
        catch (const std::exception&)
        {
            return nullptr;
        }
    }

    EMSCRIPTEN_KEEPALIVE void wn_web_file_done(int status, char* name)
    {
        using wn::PickStatus;
        wn::picked.status = status == 0 ? PickStatus::Ok : status == 1 ? PickStatus::Cancelled
            : status == 2 ? PickStatus::TooLarge : PickStatus::Failed;
        if (wn::picked.status != PickStatus::Ok) wn::picked.data.clear();
        wn::picked.name = name;
        wn::pickReady = true;
        std::free(name);
    }

    // Wiadomość od strony-gospodarza (wn-host.js): typ i treść jako tekst UTF-8
    EMSCRIPTEN_KEEPALIVE void wn_web_host_push(char* type, char* payload)
    {
        if (wn::hostQueue.size() < 256) wn::hostQueue.emplace_back(type, payload);
        std::free(type);
        std::free(payload);
    }

    // Tekst z klawiatury ekranowej (ukryte pole tekstowe strony)
    EMSCRIPTEN_KEEPALIVE void wn_web_text(char* text)
    {
        if (wn::web && wn::web->input.text.size() < 4096)
            for (const unsigned char* c = reinterpret_cast<const unsigned char*>(text); *c; c++)
                if (*c >= 0x20 && *c != 0x7F) wn::web->input.text += char(*c);
        std::free(text);
    }

    EMSCRIPTEN_KEEPALIVE void wn_web_backspace(int count)
    {
        if (wn::web && count > 0) wn::web->backspaces = std::min(wn::web->backspaces + count, 64);
    }

    // Wynik dekodowania dźwięku z JS (ptr = bufor z malloc, który przejmujemy)
    EMSCRIPTEN_KEEPALIVE void wn_web_audio_decoded(int id, float* samples, int frames)
    {
        const auto it = wn::audioWaiting.find(id);
        if (it == wn::audioWaiting.end())
        {
            std::free(samples);
            return;
        }
        auto done = std::move(it->second);
        wn::audioWaiting.erase(it);
        std::vector<float> pcm;
        if (samples && frames > 0) pcm.assign(samples, samples + frames);
        std::free(samples);
        done(!pcm.empty(), std::move(pcm));
    }

    EMSCRIPTEN_KEEPALIVE void wn_web_paste(char* text)
    {
        wn::clipboard.clear();
        for (const char* c = text; *c; c++)
            if (!(c[0] == '\r' && c[1] == '\n')) wn::clipboard += *c;
        std::free(text);
    }
}

namespace wn
{
    int runApplication(Application& app, const WindowConfig& config)
    {
        if (web) return 1;
        web = new Web;
        web->app = &app;
        web->config = config;
        web->mac = wn_js_is_mac() != 0;
        wn_js_init();
        wn_js_title(config.title.c_str());
        registerEvents();
        if (config.fullscreen || fullscreenBeforeStart) wn_js_fullscreen(1);
        web->lastFrame = emscripten_get_now() - framePeriodMs;
        web->nextFrame = emscripten_get_now();
        emscripten_set_main_loop(tick, 0, true); // nie wraca
        return 0;
    }

    void setWindowTitle(const std::string& title) { wn_js_title(title.c_str()); }

    bool decodeAudioAsync(const std::string& bytes, std::function<void(bool, std::vector<float>)> done)
    {
        if (bytes.empty() || bytes.size() > (size_t(16) << 20) || audioWaiting.size() > 32) return false;
        const int id = audioNextId++;
        audioWaiting[id] = std::move(done);
        wn_js_decode_audio(id, reinterpret_cast<const uint8_t*>(bytes.data()), int(bytes.size()));
        return true;
    }

    bool hostActive() { return wn_js_host_active() != 0; }

    bool hostTakeMessage(std::string& type, std::string& payload)
    {
        if (hostQueue.empty()) return false;
        type = std::move(hostQueue.front().first);
        payload = std::move(hostQueue.front().second);
        hostQueue.pop_front();
        return true;
    }

    void hostSend(const std::string& type, const std::string& payload) { wn_js_host_send(type.c_str(), payload.c_str()); }

    void setFullscreen(bool fullscreen)
    {
        if (web) wn_js_fullscreen(fullscreen ? 1 : 0);
        else fullscreenBeforeStart = fullscreen;
    }

    bool isFullscreen() { return web ? wn_js_is_fullscreen() != 0 : fullscreenBeforeStart; }

    std::string clipboardGet() { return clipboard; }

    void clipboardSet(const std::string& text)
    {
        clipboard = text;
        wn_js_clipboard_write(text.c_str());
    }

    bool storageSave(const std::string& key, const std::string& value)
    {
        return wn_js_storage_save(key.c_str(), value.c_str()) != 0;
    }

    bool storageLoad(const std::string& key, std::string& value)
    {
        char* loaded = wn_js_storage_load(key.c_str());
        if (!loaded) return false;
        value = loaded;
        std::free(loaded);
        return true;
    }

    bool downloadFile(const std::string& name, const std::string& content)
    {
        return wn_js_download(name.c_str(), content.data(), int(content.size())) != 0;
    }

    bool pickFile(const std::string& accept, const std::string& title, size_t maxBytes,
        std::function<void(const PickedFile&)> done)
    {
        if (!web || pickDone || !done) return false;
        pickDone = std::move(done);
        picked = {};
        releaseInput(*web);
        wn_js_pick(accept.c_str(), title.c_str(), double(maxBytes));
        return true;
    }

    std::string executableDirectory() { return "/"; }
}

#endif
