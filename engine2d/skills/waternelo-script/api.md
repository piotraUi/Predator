# WaterScript: pełne API

Funkcji spoza tych list nie ma.

## Wbudowane w język

| Grupa | Funkcje |
|---|---|
| Wypisywanie i typy | `print(...)`, `len(x)`, `type(x)`, `str(x)`, `num(x)` (nil gdy się nie da), `int(x)` |
| Matematyka | `abs floor ceil round sqrt sin cos atan2 pow` (kąty w radianach), `min(a,b,...)`, `max(a,b,...)`, `clamp(v,lo,hi)`, `lerp(a,b,t)`, `sign(x)`, stała `PI` |
| Zakresy | `range(n)`, `range(a,b)`, `range(a,b,krok)` |
| Listy | `push(list,v)`, `pop(list)`, `insert(list,i,v)`, `remove(list,i)`, `contains(list,v)`, `index_of(list,v)` (-1 gdy brak), `sort(list)`, `join(list,sep)` |
| Mapy | `keys(map)`, `remove(map,key)`, `contains(map,v)` |
| Napisy | `contains(string,v)`, `split(s,sep)`, `upper(s)`, `lower(s)`, `substr(s,start,len)` |

`type(x)` zwraca: `"nil" "bool" "number" "string" "list" "map" "function" "object"`.

## Obiekt gry (`self` i inne)

Odczyt i zapis:

| Pole | Znaczenie |
|---|---|
| `x`, `y` | ŚRODEK obiektu w pikselach, y w dół |
| `w`, `h` | rozmiar |
| `vx`, `vy` | prędkość w pikselach na sekundę |
| `rotation` | stopnie |
| `visible` | bool |
| `color` | napis, np. `"#38bdf8"` lub `"red"` |
| `text` | napis rysowany na obiekcie |
| `name`, `layer` | nazwa, warstwa |
| `font`, `size` | czcionka napisu (pusta = domyślna gry), rozmiar (1 = 16 px) |
| `flip_x` | odbicie w poziomie |
| `frame` | klatka obrazu |
| `solid`, `gravity` | bool |

Tylko do odczytu: `on_ground`, `alive`, `id`.

`self.props` to mapa własnych danych obiektu z pliku sceny.

Metody: `destroy()`, `has_tag(t)`, `add_tag(t)`, `touching(other)`, `call(nazwa, ...)`
(wywołuje funkcję w skrypcie obiektu).

## Wejście

| Funkcja | Znaczenie |
|---|---|
| `key(n)` | klawisz trzymany |
| `pressed(n)` | wciśnięty w tej klatce |
| `released(n)` | puszczony w tej klatce |
| `mouse_x()`, `mouse_y()` | pozycja myszy w świecie |
| `mouse_down(b)`, `mouse_pressed(b)` | przycisk 0 lewy (domyślny), 1 prawy |

Nazwy klawiszy (małe litery): `"a"`..`"z"`, `"0"`..`"9"`, `"left" "right" "up" "down" "space" "enter"
"escape" "tab" "backspace" "delete" "insert" "home" "end" "pageup" "pagedown" "shift" "ctrl" "alt"`,
`"f1"`..`"f12"`, oraz znaki `"-" "=" "," "." "/" "\\" ";" "'" "[" "]"` i "`".

## Scena

| Funkcja | Znaczenie |
|---|---|
| `find(name)` | obiekt o nazwie albo nil |
| `find_all(tag)` | lista obiektów z tagiem |
| `spawn(map)` | nowy obiekt; mapa jak obiekt w pliku sceny; zwraca obiekt |
| `load_scene(path_lub_nazwa)` | zmiana sceny |
| `restart()` | restart sceny |
| `quit()` | zakończenie gry |
| `camera(x,y)` | środek widoku |
| `camera_x()`, `camera_y()` | aktualny środek widoku |
| `shake(sila, czas)` | wstrząs ekranu |
| `screen_width()`, `screen_height()` | rozmiar ekranu gry |
| `time()` | sekundy od startu sceny |
| `set_gravity(gx,gy)` | grawitacja sceny |
| `after(sekundy, func)` | jednorazowy timer |
| `every(sekundy, func)` | timer cykliczny |

Zmiana sceny i `restart()` usuwają timery. `every` ustawione przez obiekt znika razem z nim; `after`
wykona się mimo to (przed użyciem `self` sprawdź `self.alive`).

## Dane i zapis

- `game` : globalna mapa, przenosi dane między scenami.
- `save(klucz, wartość)`, `load(klucz, domyślna)` : zapis na stałe.

Limity: 4000 obiektów, 10000 timerów, 256 znaczników na obiekt, 1000 pól `props` w `spawn`, `text` do
64 KB, zapis do 4 MB i 10000 kluczy, 10 mln instrukcji na wywołanie i ok. 5 s na klatkę.

## Losowość i geometria

`random()` w [0,1), `random(a,b)`, `random_int(a,b)` (włącznie), `choice(list)`,
`distance(x1,y1,x2,y2)`.

## Rysowanie (tylko w `draw()`)

Współrzędne świata (przesuwają się z kamerą):

- `draw_rect(x,y,w,h,color)` : `x,y` to LEWY GÓRNY róg (inaczej niż `self.x/y`)
- `draw_circle(x,y,r,color)`
- `draw_line(x1,y1,x2,y2,color)`
- `draw_text(text,x,y,color,size,font)`

Współrzędne ekranu (HUD):

- `ui_rect(x,y,w,h,color)`
- `ui_text(text,x,y,color,size,font)`

`color`, `size` i `font` są opcjonalne. `size`: 1 = 16 px, może być ułamkiem (domyślna czcionka `pixel`
skaluje się całkowicie, znak 8x16 przy skali 1). Czcionki mają polskie litery.

`text_width(text, size, font)` : szerokość napisu w pikselach. `fonts()` : lista identyfikatorów
czcionek, także `assets/*.ttf` (lista wbudowanych: skill `waternelo-scenes`, gui.md).

Kolory: `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"` albo `white black red green blue yellow orange purple pink
cyan gray brown transparent`.

## Interfejs gry

Elementy z polem `ui` (opis i przykłady: skill `waternelo-scenes`, gui.md).

| Funkcja / wywołanie | Znaczenie |
|---|---|
| `on_click()`, `on_change(value)`, `on_hover()`, `on_submit(text)` | w skrypcie elementu |
| `on_ui(element, event, value)` | w skrypcie sceny; `event`: `"click"`, `"change"`, `"submit"` |
| `ui_button(name,text,x,y,w,h,anchor)` | tworzy i zwraca element; tak samo `ui_label ui_panel ui_image ui_slider ui_checkbox ui_progress ui_input ui_toggle ui_dropdown ui_list` |
| `ui_focus(nazwa_lub_obiekt)` | fokus klawiatury; `nil` zdejmuje |
| `ui_theme(nazwa)`, `ui_theme()` | ustawia / zwraca motyw sceny |
| `paused(bool)`, `paused()` | pauza świata (skrypt sceny i interfejs działają) |
| `mouse_over_ui()` | czy kursor jest nad interfejsem |

Pola elementu: `value min max checked enabled selected items focused theme background placeholder` oraz
`text visible x y w h`. Wybór w `dropdown`/`list` to `selected` (od 0); `items` zwraca kopię listy.

## Okno

`set_fullscreen(bool)`, `is_fullscreen()`. W przeglądarce pełny ekran wymaga gestu gracza.

## Dźwięk

- `volume(v)`, `volume()` : głośność całej gry 0..1
- `sfx(nazwa)` : `"jump" "coin" "hit" "explode" "laser" "powerup" "click"`
- `tone(hz, sekundy, fala)` : fala `"sine" "square" "triangle" "noise"` (domyślnie `square`)
