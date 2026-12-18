# Interfejs gry (GUI) i czcionki

Obiekt z polem `ui` to element interfejsu: współrzędne ekranu (kamera i wstrząsy go nie ruszają),
rysowany nad światem, bez fizyki. Menu, HUD, ustawienia i pauzę rób właśnie tak, nie z prostokątów
i `mouse_x()`.

Gotowy wzór całej gry z menu, ustawieniami i pauzą: szablon `menu`
(`waternelo new <dir> --template menu`).

## Zasady

- `x,y` to przesunięcie ŚRODKA elementu od punktu `ui.anchor`. Przy `"anchor": "top-left"` element
  200x44 w rogu z marginesem 10 ma `x: 110, y: 32`. Przy `"bottom-right"` przesunięcia są ujemne.
- `ui.type`: `button label panel image slider checkbox progress input toggle dropdown list`.
- `ui.anchor`: `top-left top top-right left center right bottom-left bottom bottom-right`.
- Motywy: `dark light neon wood candy retro glass` (pole sceny `uiTheme`, `ui.theme`, `ui_theme(nazwa)`).
- `ui.parent`: nazwa panelu. Dziecko liczy położenie od panelu i znika razem z nim.
- Napis, czcionka i rozmiar są w `text`. `slider`, `checkbox`, `toggle`: `text.value` to podpis.
- Panel zakrywający cały ekran działa jak okno dialogowe: blokuje to, co pod nim.
- Kliknięcie w element nie przechodzi do świata (`mouse_pressed()` zwraca wtedy false). Wyjątek:
  `label` i `progress` bez `background` i bez `on_click` przepuszczają klik.
- Klawiatura: Tab przenosi fokus, Enter i spacja aktywują. Strzałki dają pierwszy fokus tylko w menu
  (pauza albo scena bez obiektów z `body`).
- Zdarzenia: w skrypcie elementu `on_click()`, `on_change(value)`, `on_hover()`, `on_submit(text)`;
  w skrypcie sceny `on_ui(element, event, value)` dla `"click"`, `"change"`, `"submit"`.
- Zmiana pola ze skryptu (`find("X").value = 3`) nie wywołuje zdarzeń.

## Menu główne z ustawieniami

W `project.json` ustaw `"mainScene": "scenes/menu.scene.json"` i np. `"font": "nunito"`.

`scenes/menu.scene.json`:

```json
{
  "background": "#111827",
  "script": "scripts/menu.wl",
  "uiTheme": "dark",
  "entities": [
    { "name": "Tytuł", "x": 0, "y": 60, "w": 460, "h": 60,
      "text": { "value": "Moja gra", "font": "bungee", "size": 2.5, "color": "#fde047" },
      "ui": { "type": "label", "anchor": "top" } },
    { "name": "Graj", "x": 0, "y": -20, "w": 220, "h": 46,
      "text": { "value": "Graj", "size": 1.5 },
      "ui": { "type": "button", "anchor": "center" } },
    { "name": "Głośność", "x": 0, "y": 40, "w": 320, "h": 28,
      "text": { "value": "Dźwięk" },
      "ui": { "type": "slider", "anchor": "center", "value": 70, "min": 0, "max": 100, "step": 5 } },
    { "name": "Pełny ekran", "x": 0, "y": 78, "w": 320, "h": 28,
      "text": { "value": "Pełny ekran" },
      "ui": { "type": "checkbox", "anchor": "center" } },
    { "name": "Wyjście", "x": 0, "y": 126, "w": 220, "h": 40,
      "text": { "value": "Wyjście" },
      "ui": { "type": "button", "anchor": "center" } }
  ]
}
```

`scripts/menu.wl`:

```
func start() {
  volume(load("volume", 0.7))
  find("Głośność").value = volume() * 100
  if load("fullscreen", false) { set_fullscreen(true) }
  find("Pełny ekran").checked = is_fullscreen()
  ui_focus("Graj")
}

func on_ui(element, event, value) {
  if event == "click" {
    sfx("click")
    if element.name == "Graj" { load_scene("level1") }
    if element.name == "Wyjście" { quit() }
  }
  if event == "change" and element.name == "Głośność" {
    volume(value / 100)
    save("volume", volume())
  }
  if event == "change" and element.name == "Pełny ekran" {
    set_fullscreen(value)
    save("fullscreen", value)
  }
}
```

## HUD i menu pauzy

`paused(true)` zatrzymuje świat (fizykę, `update` i timery obiektów), a skrypt sceny i interfejs
działają dalej. Zmiana sceny wyłącza pauzę.

`scenes/level1.scene.json`:

```json
{
  "background": "#0f172a",
  "gravity": [0, 900],
  "script": "scripts/hud.wl",
  "entities": [
    { "name": "Ziemia", "x": 320, "y": 344, "w": 640, "h": 32,
      "sprite": { "shape": "rect", "color": "#475569" }, "body": { "type": "static" } },
    { "name": "Piłka", "x": 320, "y": 100, "w": 24, "h": 24,
      "sprite": { "shape": "circle", "color": "#facc15" },
      "body": { "type": "dynamic", "bounce": 0.9 } },
    { "name": "Wynik", "x": 90, "y": 24, "w": 160, "h": 28,
      "text": { "value": "Punkty: 0", "color": "#ffffff" },
      "ui": { "type": "label", "anchor": "top-left", "align": "left" } },
    { "name": "Zdrowie", "x": 0, "y": 24, "w": 200, "h": 20,
      "ui": { "type": "progress", "anchor": "top", "value": 3, "min": 0, "max": 3 } },
    { "name": "Pauza", "x": 0, "y": 0, "w": 640, "h": 360, "layer": 10, "visible": false,
      "ui": { "type": "panel", "anchor": "center", "background": "#030712b0" } },
    { "name": "Okno", "x": 0, "y": 0, "w": 300, "h": 180, "text": { "value": "Pauza", "size": 1.5 },
      "ui": { "type": "panel", "anchor": "center", "parent": "Pauza" } },
    { "name": "Wznów", "x": 0, "y": -8, "w": 220, "h": 42, "text": { "value": "Wznów" },
      "ui": { "type": "button", "anchor": "center", "parent": "Okno" } },
    { "name": "Do menu", "x": 0, "y": 46, "w": 220, "h": 42, "text": { "value": "Menu główne" },
      "ui": { "type": "button", "anchor": "center", "parent": "Okno" } }
  ]
}
```

`scripts/hud.wl`:

```
func start() {
  game.score = game.score or 0
  volume(load("volume", 0.7))
}

func set_pause(on) {
  paused(on)
  find("Pauza").visible = on
  if on { ui_focus("Wznów") }
}

func update(dt) {
  if pressed("escape") or pressed("p") { set_pause(not paused()) }
  find("Wynik").text = "Punkty: " + game.score
}

func on_ui(element, event, value) {
  if event != "click" { return }
  if element.name == "Wznów" { set_pause(false) }
  if element.name == "Do menu" { load_scene("menu") }
}
```

## Elementy tworzone w skrypcie

`ui_button(name, text, x, y, w, h, anchor)` i analogicznie `ui_label ui_panel ui_image ui_slider
ui_checkbox ui_progress ui_input ui_toggle ui_dropdown ui_list`. Wymagana jest tylko nazwa. Pozostałe
pola (np. `parent`) podaje się przez `spawn({ name: ..., ui: { type: ... } })`.

`scripts/ask.wl` (skrypt sceny):

```
func start() {
  ui_label("Pytanie", "Jak masz na imię?", 0, -60, 300, 30, "center")
  var field = ui_input("Imię", "", 0, -16, 240, 38, "center")
  field.placeholder = "wpisz i naciśnij Enter"
  ui_dropdown("Poziom", ["Łatwy", "Trudny"], 0, 36, 240, 36, "center")
  ui_focus(field)
}

func on_ui(element, event, value) {
  if event == "submit" and element.name == "Imię" {
    save("name", value)
    find("Pytanie").text = "Cześć, " + value + "!"
  }
  if event == "change" and element.name == "Poziom" {
    game.level = element.items[value]
    print("poziom: " + game.level)
  }
}
```

## Czcionki

- Gdzie: `project.json` → `"font"` (domyślna gry), `text.font` obiektu, `self.font`,
  `draw_text(text,x,y,color,size,font)`, `ui_text(text,x,y,color,size,font)`.
- `size`: 1 = 16 px, może być ułamkiem. Czcionka `pixel` (domyślna) skaluje się całkowicie.
- Wbudowane (z polskimi literami):
  - interfejs: `inter roboto nunito rubik montserrat open-sans work-sans`
  - kod: `jetbrains-mono fira-code space-mono roboto-mono`
  - pikselowe: `pixel press-start vt323 pixelify tiny5 jersey`
  - tytułowe: `bebas-neue anton righteous russo-one bungee oswald audiowide`
  - pismo: `caveat pacifico dancing-script patrick-hand kalam great-vibes`
  - zabawne: `baloo bangers comic-neue grandstander itim rubik-bubbles`
- Własna czcionka: plik `assets/nazwa.ttf` w projekcie, podawany tą ścieżką wszędzie zamiast id.
- `fonts()` zwraca listę, `text_width(text, size, font)` szerokość w pikselach.
- Nieznana czcionka: rysowana jest `pixel` i w logu pojawia się ostrzeżenie.
