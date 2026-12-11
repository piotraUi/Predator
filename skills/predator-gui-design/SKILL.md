---
name: predator-gui-design
description: Designing on-screen GUIs for Predator games (menus, HUD, shops, dialogs, end screens) with the save_gui tool and Lua: ten ready themed styles, different layouts, percent-based layout for phones and PCs, element types, actions and scripting. Use when making or fixing any menu, HUD, counter, shop window or button in a Predator game.
---

# GUI design for Predator

A GUI is a named screen layer with **elements** (`frame`, `text`, `button`, `image`). Positions and sizes are **percent of the screen** (0-100) so the same GUI works on phones and PCs. Max 40 GUIs per game, 60 elements each. Elements draw in order (first = bottom).


## Miejsce zajęte przez Predatora (OBOWIĄZKOWE)

Interfejs Predatora rysuje się **zawsze nad** GUI gry, więc to, co tam postawisz, będzie zasłonięte. Nie stawiaj elementów w tych polach (procenty ekranu):

| Co tam jest | x | y |
|---|---|---|
| górny pasek (menu, tytuł, monety) | 0-100 | 0-10 |
| czat | 0-34 | 8-26 |
| tablica wyników | 78-100 | 8-32 |
| pasek narzędzi i życia | 25-75 | 84-100 |
| joystick (telefon) | 0-25 | 65-100 |
| przycisk skoku (telefon) | 80-100 | 70-100 |

Liczniki HUD: na środku pod paskiem (y 11-20) albo przy bocznych krawędziach (y 34-62). Okna i menu: w polu x 15-85, y 12-82.

## Element fields (save_gui)

`name` (unique inside the GUI; scripts use it), `type`, `x y w h` (%, top-left origin), `text`, `color` (text), `bg`, `bg2` (second color: top-to-bottom gradient), `bgOpacity` 0-1, `radius` (px at 1280×720), `border` color, `borderWidth` 1-12, `font` default|cartoon|fantasy|impact|mono, `fontSize` (px at 1280×720, default 24), `bold`, `align` left|center|right, `image_attachment`, `action {type, target}`.
GUI-level: `open` (visible from start), `modal` (dims and pauses the game - menus, shops), `where` (only on this 2D level / 3D place).

**Button actions without scripts**: `close`, `open` (target = other GUI), `level` (2D), `place` (3D). Every button also fires `onGuiClick(player, gui, button)`.

## 1. Pick a style (never the same navy box every time)

Take the style that fits the game's theme. Use its colors, radius, border and font on **every** window of that game.

| Style | Window bg → bg2 | Border | Button | Text | radius / font | Good for |
|---|---|---|---|---|---|---|
| Drewno | `#8a5a2b` → `#5c3a1a` | `#3b230f`, 8 | `#6fa84f` | `#fff3d6` | 10 / fantasy | farm, jungle, village |
| Kosmos | `#0b1030` → `#1b0b3a` | `#35e0ff`, 3 | `#35e0ff` (text `#06101f`) | `#d8f6ff` | 4 / mono | space, robots, sci-fi |
| Cukierki | `#ffd6ec` → `#ff9ecf` | `#ffffff`, 8 | `#ff5aa5` | `#6a1b4d` | 40 / cartoon | sweets, pets, simulator |
| Komiks | `#ffe14a` → `#ffb81f` | `#111111`, 8 | `#e8332a` | `#111111` | 6 / impact | superheroes, fights, obby |
| Pergamin | `#f4e3b5` → `#d9bd82` | `#7a5527`, 5 | `#8c2f24` | `#3d2a12` | 4 / fantasy | castle, quests, RPG |
| Klinika | `#ffffff` → `#e3f4f6` | `#17b8b0`, 4 | `#17b8b0` | `#123a46` | 22 / default | hospital, school, city |
| Magazyn | `#4a4d52` → `#2b2d31` | `#ffc400`, 6 | `#ffc400` (text `#1a1a1a`) | `#f2f2f2` | 2 / impact | prison, factory, army base |
| Podwodny | `#0aa6c2` → `#05415c` | `#9ff3e4`, 4 | `#ff8a5c` | `#eaffff` | 30 / cartoon | ocean, pirates |
| Arcade | `#14001f` → `#2a0040` | `#ff3df2`, 5 | `#39ff88` (text `#111111`) | `#ffffff` | 0 / mono | racing, arcade, retro |
| Noc grozy | `#1a0d0d` → `#050505` | `#7a1010`, 4 | `#7a1010` | `#e8d9c8` | 2 / fantasy | horror, mystery |

## 2. Pick a layout (vary it too)

- **Cards in a row** - 3 tall cards side by side (shop with 3 items, role picker).
- **List rows** - icon left, name and price middle, button right (long lists).
- **Side drawer** - panel on the right `x62 y8 w36 h84`, game stays visible on the left.
- **Bottom bar** - `x4 y68 w92 h28` with items in a row (dialogs, quick shop, hotbar).
- **Big banner + one button** - title screen and round results.
- **Counter tag** - small frame + text in a corner (HUD).

Add one detail that belongs to the theme: a header plank, hazard stripes made of small alternating frames, a "price tag" frame behind the price, big emoji as item pictures (font size 60-90).

## Example: wooden shop with three cards

```json
{"name":"Sklep","open":false,"modal":true,"elements":[
 {"name":"Tlo","type":"frame","x":15,"y":12,"w":70,"h":76,"bg":"#8a5a2b","bg2":"#5c3a1a","border":"#3b230f","borderWidth":8,"radius":10},
 {"name":"Deska","type":"frame","x":28,"y":7,"w":44,"h":12,"bg":"#b9803f","bg2":"#8a5a2b","border":"#3b230f","borderWidth":6,"radius":8},
 {"name":"Tytul","type":"text","x":28,"y":7,"w":44,"h":12,"text":"🪵 Sklepik u Borsuka","color":"#fff3d6","fontSize":40,"bold":true,"font":"fantasy"},
 {"name":"Karta1","type":"frame","x":18,"y":24,"w":20,"h":46,"bg":"#f4e3b5","border":"#3b230f","radius":10},
 {"name":"Ikona1","type":"text","x":18,"y":26,"w":20,"h":16,"text":"👟","fontSize":70},
 {"name":"Nazwa1","type":"text","x":18,"y":44,"w":20,"h":8,"text":"Szybkie buty","color":"#3d2a12","bold":true,"font":"fantasy"},
 {"name":"Kup1","type":"button","x":20,"y":55,"w":16,"h":11,"text":"5 🪙","bg":"#6fa84f","bg2":"#4b7d33","color":"#fff3d6","radius":10,"bold":true},
 {"name":"Zamknij","type":"button","x":40,"y":74,"w":20,"h":10,"text":"Wychodzę","bg":"#a8432f","color":"#fff3d6","radius":10,"action":{"type":"close"}}
]}
```

## Script control

```lua
showGui(player, "HUD")
hideGui(player, "Menu")
toggleGui(player, "Sklep")            -- player = nil → everyone
setGuiText(player, "HUD", "Monety", "🪙 12")
local otwarte = isGuiOpen(player, "Menu")
onGuiClick(function(player, gui, button)
  if gui == "Menu" and button == "Graj" then hideGui(player, "Menu") end
end)
```

Elements can also be changed as objects, for one player: `Visible`, `Text`, `Position`, `Size`, `BackgroundColor3`, `TextColor3`.

```lua
onPlayerJoin(function(player)
  local hud = PlayerGui(player).HUD
  hud.Pasek.Size = UDim2.new(0.2, 0, 0.03, 0)   -- progress bar: change the width
  hud.Rada.Visible = false
end)
```

## Layout rules

- **Buttons ≥ 8% tall** and ≥ 14% wide; fontSize 26-40 for buttons, 20-24 for body, 44-72 for titles.
- Keep 2-3% from the screen edges. Nothing important in the bottom-left (joystick) or bottom-right (jump) corners.
- Dark text on light backgrounds, light text on dark ones.
- One primary action per screen. A modal window always has a close button.
- Short Polish labels; emojis as icons (🪙 ⭐ ❤ ⏱ 🛒 ▶ ✖). Some symbols (🗡 ✖ ☠) take the text `color` - make it dark on a light card. Line breaks in fixed element text are removed - use separate text elements.
- Order matters: background first, then decorations, texts, buttons.

## Checklist

- [ ] The style matches the theme and every window of the game uses it.
- [ ] Every button has a unique `name`; the script compares exact names.
- [ ] Menus `modal: true`; HUD not modal. Menu `open: true`, other windows `open: false`.
- [ ] Nothing overlaps by accident or sticks out of 0-100.
- [ ] `run_test` with `gui_click` actions confirms the flow.
