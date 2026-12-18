---
name: predator-gui-design
description: Designing on-screen GUIs for Predator games (menus, HUD, shops, dialogs, scoreboards, inventory) with save_gui, render_gui and Lua: Roblox-style UI tree, ten theme kits, ready components, layout recipes per genre, states and animations, phones and PCs. Use when making or fixing any menu, HUD, counter, shop window or button in a Predator game.
---

# GUI design for Predator

A GUI is a named screen layer holding a **tree of objects like Roblox**: `Frame`, `TextLabel`, `TextButton`, `TextBox`, `ImageLabel`, `ImageButton`, `ScrollingFrame`, `CanvasGroup`, with **modifier children** (`UICorner`, `UIStroke`, `UIGradient`, `UIShadow`, `UIBlur`, `UIPadding`, `UIListLayout`, `UIGridLayout`, `UIState`, `UIAnimation`...). Sizes and positions are `UDim2` = scale (part of the parent) + offset (pixels). Old simple GUIs (percent elements) are converted to this tree automatically.

## The loop (never skip a step)

1. **Brief yourself**: which game genre, which screens (HUD that stays on screen, menu, shop, result, dialog...), which names the script will use (`setGuiText`, `onGuiClick`).
2. `list_gui_components` once: components, themes, icons, fonts.
3. **Pick ONE theme that fits the mood** and keep it on every GUI of the game (table below). Do not default to "dark navy + yellow header".
4. **Pick a layout recipe** (below) for each screen. Two screens of one game must not look like the same box with different text.
5. `save_gui` with `design: true` and a `tree`: build from **components** (`component: "window" | "button" | "toggle" | "slider" | "progress" | "health" | "counter" | "hotbar" | "inventory" | "shop-card" | "toast" | "dialog" | "menu" | "tabs" | "dropdown" | "input" | "badge"`) and theme roles (`bg: "surface"`, `fg: "text"`). They bring rounded corners, outlines, shadows, hover/press states, sounds and entry animations.
6. `render_gui` on **desktop AND phone**, then LOOK at the picture. Write down what is wrong: cramped spacing, uneven margins, tiny text, low contrast, empty areas, things touching the edge, overlap with Predator's own UI, buttons that look the same. Read every `layout_warnings` line.
7. Fix and `render_gui` again. **Repeat until nothing on your list remains** (usually 2-4 rounds). A GUI that was never rendered is not finished.
8. `run_test` with `gui_click` to confirm the flow, then tell the user what each screen does.

## Themes: pick by mood

| Theme | Use for |
|---|---|
| `neon` | arcade, party games, races, disco, minigames |
| `candy` | food, tycoons, kids, shops, cute games |
| `glass` | social hubs, cities, modern menus, avatar and catalog screens |
| `clean` | hospitals, schools, simulators, anything calm and readable |
| `fantasy` | RPG, castles, arenas, quests (parchment, gold, serif) |
| `scifi` | space, flight, tech, cockpits (thin cyan lines, uppercase) |
| `cartoon` | obby, platformers, comic style (thick black outline, yellow) |
| `mono` | horror, prison, hard or serious games (black, white, one accent) |
| `forest` | farms, survival, nature |
| `pixel` | retro, pixel-art, 2D classics |

Need a different accent? Keep the theme but give the key elements an explicit `#rrggbb` (`bg`, `fg`) - at most 1-2 custom colors. Everything else uses roles so the GUI stays consistent.

## Screen and safe area (Predator draws its own UI on top)

Design in the **1280x720 reference** with `design: true` (pixels scale with the screen): the same layout then looks the same on phone and PC. Predator's own UI:

| What is there | x | y (of 720) |
|---|---|---|
| top bar (menu, chat button, coins) | all | 0-56 |
| chat (log grows with messages) | 0-34% | 58-285 |
| leaderboard | 78-100% | 58-235 |
| tools and health | 25-75% | 605-720 |
| joystick (phone) | 0-25% | 470-720 |
| jump button (phone) | 80-100% | 505-720 |

HUD goes below the top bar: top centre (y 66+, narrower than 44% of the width so it clears chat and leaderboard) or at the right edge under the leaderboard (y 246-500, above the phone jump button). The left edge is taken by the chat log (to y 285) and, on phones, the joystick (from y 470): only put something there below y 290 and above y 470. Modal windows: centred, at most ~540 px tall, `UISizeConstraint` is built in.

## Typography, spacing, touch

- Body text 22-26, labels 18-20, titles 34-64, big numbers 40-56. On a phone the reference is scaled to about 0.54, so text below 22 becomes smaller than 12 px: for small captions (13-18) always add `MinTextPx: 11` in props_json (the renderer then keeps them readable and the lint accepts them).
- Primary buttons 72-88 px tall, secondary 68. Never below 68 for anything the player must tap on a phone (render_gui warns below 36 real px; close buttons are 68 square too). One primary action per screen (`variant: "primary"`), the rest `secondary` or `ghost`; destructive = `danger`.
- Padding 16-28 inside panels, gaps 8-16 between items, the same margin on all sides. Align left edges. Use `list` / `grid` on the parent instead of hand-placing rows.
- Use icons (`icon: "coin"`, `"heart"`, `"gem"`, `"sword"`, `"star"`, `"trophy"`, `"clock"`...) instead of emoji and tint them with `fg`. Emoji only when they are the content (a dish, an item picture).
- Hierarchy: one big thing (title or number), one medium group, small muted captions. If everything is the same size, nothing is readable.
- Contrast: light text on dark surfaces and the reverse. Never put bare text on the 3D scene: use a panel, a pill or `TextShadow` + `TextStrokeTransparency`.
- Numbers that change (`coins`, time, score) go in their own label named for the script. Do not build strings like "Coins: " .. n with an emoji - an icon next to a label with just the number looks better and is easier to update.
- Progress and health: `component: "progress"` with `Behavior Bar` and set `Value` from the script (`PlayerGui(p).HUD:FindFirstChild("Pasek", true).Value = 3`; a plain `.Pasek` only finds direct children of the GUI) instead of drawing text bars.

## Layout recipes (copy the idea, change the content)

Do not make every GUI "window in the middle with a title and three buttons".

**HUD by genre** (always non-modal, small, in the safe zones):
- *Obby / platformer*: right column under the leaderboard: stage card (flag icon, "Stage 2/6", name, progress bar), under it two pills (coins, collectables) and a "back to checkpoint" button; top centre a timer pill with best time and a menu icon button.
- *Shooter / arena*: top centre banner with round timer and leader; right edge a stat plate (kills, deaths, streak as icon + number rows); a feed line under the banner (text with outline).
- *Tycoon / simulator*: right-edge card with money (big number + coin icon), income per second as a green pill, "next goal" caption; buttons for shop and upgrades as an icon row.
- *Race*: top centre stopwatch panel with big digits and a status pill under it (lap, "waiting for start"); nothing at the sides.
- *RPG / adventure*: quest log at the right edge (title, progress bar, objective text, hint button), health and mana bars are Predator's own; counters top centre.
- *Horror / stealth*: almost nothing: a thin top strip (objective, stage), a small item pocket; no bright panels.
- *Puzzle / escape room*: top centre pill (room 2/4 + timer) and a hint button; the puzzles themselves are modal windows.
- *Hangout / roleplay*: one compact glass card (money, job, time of day) at the right edge.

**Menu** (not three centred buttons): two columns - left a big title block (colour band, icon, tagline, the one big primary button), right the rules as rows with icon squares and your stats card at the bottom. Or: a banner across the top of the card, three "rule" tiles, a wide primary button next to a smaller secondary one, a record strip at the bottom.

**Shop**: header band with the title, a balance pill and a close icon button; below a row of cards (thumbnail square in the item colour with a big icon, name, one-line effect, buy button with the price). The owned state changes the button text. On a phone 3 cards in a row still fit.

**Inventory**: `tabs` (categories) + `inventory` grid of slots, a detail card on the right (icon, name, stats, Use button).

**Dialog / question**: dim + small card, one sentence, the safe choice left (`secondary`), the main choice right (`primary`), destructive in `danger`. NPC dialog: a wide panel at the bottom centre with a name tag.

**Scoreboard / result**: a banner with the result ("Round over"), podium rows (medal icon coloured gold / silver / bronze, name, score), your own result as a muted line, one button. Winner row bigger than the rest.

**Notifications**: `component: "toast"` or a pill under the top bar, auto-hide.

**Controls / gadgets** (flight, vehicles): bottom-centre pill for the direction or speed, side buttons as icon buttons with tooltips.

## Node shortcuts (save_gui tree)

`cls` or `component`, `name` (unique among siblings; scripts use it), `pos` / `size` as `[xScale, xOffsetPx, yScale, yOffsetPx]`, `anchor [x,y]`, `bg` / `fg` (theme role or `#rrggbb`), `text`, `icon` (built-in vector icon), `corner` px, `padding` px, `list {dir, gap, h, v, wrap, hflex}`, `grid {cell, gap}`, `stroke`, `gradient`, `shadow`, `blur`, `pattern`, `aspect`, `hover/pressed/selected/focus {Props}`, `anim {show, loop, duration, easing, transition}`, `sound {click, hover}`, `children`; anything else in `props_json` (e.g. `{"TextSize":24,"FontRole":"heading","Tooltip":"Hint","AutoHide":4}`). Actions without scripts: `{"Action":{"type":"close"}}` or `open` (target = other GUI name), `level` (2D), `place` (3D).

Component options: `window` (`title`, `closable`), `button` (`text`, `variant`, `icon`, `px`), `progress` (`value`, `max`, `role`, `label`), `counter` (`text`, `icon`, `role`), `shop-card` (`title`, `price`, `icon`, `message`; its buy button is named `Kup<card name>`, e.g. `KupMiecz`), `tabs` (`names`), `inventory` (`slots`, `items`), `toast` (`text`, `kind`), `dialog` (`title`, `message`, `options`). Children of `window` land in its body; children of `tabs` become the pages.

## Layout rules that keep it from breaking

- Rows and columns: put a `list` (or `grid`) on the parent, `hflex: "SpaceBetween"` spreads children, `flex: "Fill"` makes one child take the rest.
- Text must fit: set `fit` (UITextSizeConstraint + TextScaled) on dynamic labels, or a size with room; long values (names, times) are the usual cause of overflow.
- Never use `ZIndex` games to put a label over a button: make the label a **child of the button** (clicks reach the button). A label with `Interactable: false` is drawn dimmed.
- Modal windows: a full-screen dim `Frame` (`bg: "#000000"`, `BackgroundTransparency 0.5`, `Active: true`) behind the window and a close button; set `modal: true`.
- Scale for panels, pixels for controls; `UIAspectRatioConstraint` for things that must keep their shape.
- Cards inside a ScrollingFrame need a few pixels of padding or their outline is clipped.

## Behaviors (no script needed for the look)

`Behavior: "Toggle"` (Value true/false, child `Knob`), `"Slider"` (Min, Max, Step, Value, children `Fill`, `Knob`), `"Bar"` (Value, Max, child `Fill`), `"Dropdown"` (Options `"a|b|c"`), `"Tabs"` (Value = tab number; buttons `TabIndex`, pages `Page`), `"Drag"` (drag handle moves its parent). `Tooltip` shows a bubble on hover, `AutoHide` hides after N seconds.

## Script control

```lua
showGui(player, "HUD"); hideGui(player, "Menu"); toggleGui(player, "Sklep")   -- player = nil -> everyone
setGuiText(player, "HUD", "Monety", "250")             -- the first element with that name that has Text
onGuiClick(function(player, gui, button) if gui == "Menu" and button == "Graj" then hideGui(player, "Menu") end end)

local menu = StarterGui.Ustawienia                      -- or PlayerGui(player).Ustawienia for one player
menu.Okno.Tresc.Glosnosc.Suwak.Changed:Connect(function(player, value) setVolume(value) end)
PlayerGui(player).HUD.Pasek.Value = 40                  -- Bar behavior: the fill follows (direct child of the GUI)
PlayerGui(player).HUD:FindFirstChild("Pasek", true).Value = 40   -- same, when the bar is nested inside a panel
StarterGui.HUD.Monety:Animate("Pulse")                  -- Pulse, Pop, Bounce, Shake, Wiggle, Flash, Fade
CreateGui("toast", { text = "Brawo!", kind = "success", theme = "glass" }, StarterGui)
```

`ReportHover = true` on an element enables `.MouseEnter` / `.MouseLeave`. Everything (Visible, Text, colors, Image, Rotation, TextSize, Value...) can be read and set per player via `PlayerGui(player)`.

## Example: shop with cards (candy theme, `design: true`)

```json
{"name":"Sklep","theme":"candy","design":true,"modal":true,"tree":[
 {"cls":"Frame","name":"Tlo","size":[1,0,1,0],"bg":"#000000","props_json":"{\"BackgroundTransparency\":0.5,\"Active\":true}"},
 {"cls":"Frame","name":"Okno","pos":[0.5,0,0.5,0],"anchor":[0.5,0.5],"size":[0,900,0,500],"bg":"surface","corner":16,"stroke":{"role":"stroke","mul":1.2},"shadow":true,"children":[
  {"cls":"Frame","name":"Naglowek","size":[1,0,0,84],"bg":"primary","corner":16,"children":[
   {"cls":"TextLabel","name":"Tytul","text":"Sklep","fg":"primaryText","pos":[0,32,0,0],"size":[0.5,0,1,0],"props_json":"{\"TextSize\":40,\"FontRole\":\"heading\",\"BackgroundTransparency\":1,\"TextXAlignment\":\"Left\"}"},
   {"component":"counter","name":"Saldo","text":"250","icon":"coin","pos":[1,-90,0.5,0],"anchor":[1,0.5]},
   {"component":"icon-button","name":"Zamknij","icon":"close","variant":"danger","pos":[1,-16,0.5,0],"anchor":[1,0.5],"props_json":"{\"Action\":{\"type\":\"close\"}}"}]},
  {"cls":"Frame","name":"Lista","pos":[0,28,0,108],"size":[1,-56,0,360],"list":{"dir":"Horizontal","gap":16,"h":"Center"},"children":[
   {"component":"shop-card","name":"Miecz","title":"Miecz","price":"120","icon":"sword","message":"+10 obrazen"},
   {"component":"shop-card","name":"Tarcza","title":"Tarcza","price":"90","icon":"shield","message":"+20 obrony"}]}]}]}
```

## Final checklist

- [ ] One theme everywhere, chosen for the mood; components used instead of hand-made boxes where possible.
- [ ] Each screen uses a different recipe than a centred box; HUD sits in the safe zones.
- [ ] `render_gui` looked at on phone AND desktop, at least two rounds, no layout warnings left.
- [ ] Numbers in their own labels with icons, no emoji used as icons; text fits with long values.
- [ ] Every button has a unique `name` the script compares exactly; primary action is obvious; buttons >= 68 px.
- [ ] Menus `modal: true`, HUD not modal; menu `open: true`, other windows `open: false`.
- [ ] `run_test` with `gui_click` confirms the flow.
