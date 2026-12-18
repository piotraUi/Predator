# WaterScript (pliki `.wl`)

Prosty, dynamiczny język. Własny parser, kompilator i maszyna wirtualna.

## Składnia

```
// komentarz liniowy      /* komentarz blokowy */
var speed = 120
var names = ["a", "b"]
var stats = { hp: 3, "max hp": 5 }

func start() {
  self.x = 100
}

func update(dt) {
  if key("right") { self.x += speed * dt }
  else if key("left") { self.x -= speed * dt }
  else { }
  for i in range(3) { print(i) }
  while stats.hp > 3 { stats.hp -= 1 }
  var twice = func(v) { return v * 2 }
}
```

- Słowa kluczowe: `var func if else while for in return break continue true false nil and or not`.
- Typy: nil, bool, number (double), string, list, map, function, object (z silnika).
- Napisy w `"` lub `'`, sekwencje `\n \t \\ \" \'`. UTF-8.
- Operatory (od najsłabszego): `or`; `and`; `== !=`; `< <= > >=`; `+ -`; `* / %`; unarne `- not`; wywołanie `f()`, indeks `a[i]`, pole `a.b`.
- Przypisania: `= += -= *= /=` do zmiennej, pola i indeksu. Przypisanie nie jest wyrażeniem.
- `+` łączy napisy; gdy jedna strona to napis, druga jest zamieniana na tekst.
- Dzielenie i modulo przez zero to błąd.
- Fałszywe tylko `nil` i `false`. `and`/`or` zwracają jeden z operandów (zwarcie).
- Średniki opcjonalne. Nawias `(` wywołania i `[` indeksu muszą być w tej samej linii co wyrażenie przed nimi
  (nowa linia kończy instrukcję); wewnątrz nawiasów i po operatorze można łamać linie.
- Klamry `{ }` bloków są obowiązkowe; warunki bez nawiasów (nawiasy dozwolone).
- `var` jest lokalne w bloku; na najwyższym poziomie tworzy zmienną globalną instancji.
  Przypisanie do niezadeklarowanej nazwy to błąd kompilacji lub wykonania (z numerem linii).
- Funkcje to wartości, domknięcia przechwytują zmienne przez referencję. Rekurencja dozwolona.
  Brakujące argumenty to nil, nadmiarowe to błąd.
- `for x in lista`, `for ch in "napis"`, `for klucz in mapa`.
- Indeksy list od 0; ujemne liczą od końca; poza zakresem to błąd. Brakujący klucz mapy to nil.
  `mapa.klucz` to to samo co `mapa["klucz"]`.
- Błędy podają plik, linię i czytelny komunikat PO POLSKU.
- Zbyt długie wywołanie (limit instrukcji) i zbyt głęboka rekurencja to błąd, nie zawieszenie.

## Funkcje wbudowane w język (moduł script)

`print(...)`, `len(x)`, `type(x)`, `str(x)`, `num(x)` (nil gdy się nie da), `int(x)`,
`abs floor ceil round sqrt sin cos atan2 pow` (kąty w radianach), `min(a,b,...)`, `max(a,b,...)`,
`clamp(v,lo,hi)`, `lerp(a,b,t)`, `sign(x)`, `range(n)` / `range(a,b)` / `range(a,b,krok)`,
`push(list,v)`, `pop(list)`, `insert(list,i,v)`, `remove(list,i)` albo `remove(map,key)`,
`contains(list|map|string, v)`, `index_of(list,v)` (-1), `sort(list)`, `keys(map)`,
`join(list,sep)`, `split(s,sep)`, `upper(s)`, `lower(s)`, `substr(s,start,len)`.
Stała `PI`.

`random` i funkcje gry rejestruje silnik (niżej), nie moduł script.

## API gry (moduł runtime)

Każdy obiekt ze skryptem ma własną instancję programu i globalną `self`.

Wywołania zwrotne (opcjonalne): `start()`, `update(dt)`, `draw()` (rysowanie własne),
`on_collision(other)` (co klatkę, gdy obiekt dotyka innego), `on_click()` (kliknięto obiekt).
Elementy interfejsu mają też `on_change(value)`, `on_hover()`, `on_submit(text)` (niżej).
Parametry wywołań zwrotnych można pominąć (`func update() { }` działa; w innych funkcjach nadmiarowe
argumenty nadal są błędem). Funkcja o nazwie typu `Update` lub `onClick` daje w logu ostrzeżenie.

`self` i inne obiekty:
- pola do odczytu i zapisu: `x y` (ŚRODEK obiektu), `w h`, `vx vy`, `rotation` (stopnie), `visible`,
  `color` (napis), `text` (napis), `name`, `layer`, `flip_x`, `frame`, `solid`, `gravity` (bool)
- `font` (napis, pusty = domyślna gry), `size` (1 = 16 px, może być ułamkiem)
- tylko odczyt: `on_ground`, `alive`, `id`
- `props` — mapa własnych danych obiektu (z pliku sceny)
- metody: `destroy()`, `has_tag(t)`, `add_tag(t)`, `touching(other)`, `call(nazwa, ...)` (funkcja w skrypcie obiektu)

Wejście: `key(n)`, `pressed(n)`, `released(n)` (nazwy klawiszy jak w platform.h),
`mouse_x()`, `mouse_y()` (świat), `mouse_down(b)`, `mouse_pressed(b)` (b: 0 lewy, 1 prawy; domyślnie 0),
`mouse_wheel()` (ząbki rolki w tej klatce, + w górę), `touch_aim()` (drugi joystick ekranowy: `{x, y}` -1..1 albo nil).

Scena: `find(name)` (nil), `find_all(tag)`, `spawn(map)` — mapa jak obiekt w pliku sceny, zwraca obiekt;
`load_scene(path_lub_nazwa)`, `restart()`, `quit()`, `camera(x,y)` (środek widoku), `camera_x()`, `camera_y()`,
`shake(sila, czas)`, `screen_width()`, `screen_height()`, `time()` (sekundy od startu sceny),
`set_gravity(gx,gy)`, `after(sekundy, func)`, `every(sekundy, func)`.
Zmiana sceny usuwa wszystkie timery. `every` ustawione w skrypcie obiektu znika razem z obiektem;
`after` wykona się także po jego zniszczeniu (`self` jest wtedy nieaktualny: sprawdź `self.alive`).

Dane między scenami: globalna mapa `game`. Zapis na stałe: `save(klucz, wartość)`, `load(klucz, domyślna)`.

Losowość: `random()` [0,1), `random(a,b)`, `random_int(a,b)` (włącznie), `choice(list)`, `distance(x1,y1,x2,y2)`.

Rysowanie (tylko w `draw()`): współrzędne świata: `draw_rect(x,y,w,h,color)` (x,y lewy górny),
`draw_circle(x,y,r,color)`, `draw_line(x1,y1,x2,y2,color)`, `draw_text(text,x,y,color,size,font)`;
`draw_image(plik, x, y, {w, h, frame, frame_width, frame_height, flip_x})` rysuje obraz PNG (x, y to lewy górny róg w świecie);
współrzędne ekranu (HUD): `ui_rect(x,y,w,h,color)`, `ui_text(text,x,y,color,size,font)`. color, size i font opcjonalne.

Czcionki (lista w FORMAT.md): `text_width(text, size, font)` (szerokość w pikselach), `fonts()` (lista
identyfikatorów, także `assets/*.ttf`).

Okno: `set_fullscreen(bool)`, `is_fullscreen()`. W przeglądarce pełny ekran wymaga gestu gracza; w edytorze
i testach bez okna zmienia się tylko wartość `is_fullscreen()`.

## Interfejs gry

Elementy opisuje pole `ui` obiektu (FORMAT.md). Zdarzenia w skrypcie elementu: `on_click()`,
`on_change(value)` (suwak: liczba; checkbox i toggle: true/false; input: tekst; dropdown i list: numer
pozycji), `on_submit(text)` (Enter w polu), `on_hover()`. Skrypt sceny dostaje `on_ui(element, event, value)`
dla `"click"`, `"change"` i `"submit"`. Zmiana pola ze skryptu nie wywołuje zdarzeń. Checkbox i toggle
zgłaszają `click`, potem `change`; suwak i pole tekstowe tylko `change`/`submit`; `list` tylko `change`
(oraz `click` po puszczeniu przycisku).

Pola elementu (obok zwykłych `x y w h visible text name layer font size color`): `value min max checked
enabled selected items focused theme background placeholder`. `color` to kolor tekstu. `items` zwraca kopię:
po zmianie przypisz ją z powrotem (`e.items = lista`).

Tworzenie: `ui_button(name, text, x, y, w, h, anchor)` i tak samo `ui_label ui_panel ui_image ui_slider
ui_checkbox ui_progress ui_input ui_toggle ui_dropdown ui_list`. Wymagana tylko nazwa; domyślnie
x=y=0, w=200, h=44, anchor `"top-left"`. W `ui_dropdown` i `ui_list` drugi argument może być listą pozycji,
w `ui_image` to ścieżka PNG. Zwracają obiekt. Pełny opis (np. `parent`) podaj w
`spawn({ name: "X", w: 100, h: 30, ui: { type: "button", parent: "Menu" } })`.

`ui_focus(nazwa_lub_obiekt)` (nil zdejmuje fokus), `ui_theme(nazwa)` ustawia motyw sceny, `ui_theme()` go
zwraca, `paused(true/false)` / `paused()`: pauza zatrzymuje świat (fizykę, `update` i timery obiektów świata,
`time()`), a skrypt sceny, interfejs i jego skrypty działają dalej. Zmiana sceny wyłącza pauzę.

`mouse_over_ui()` mówi, czy kursor jest nad interfejsem. `mouse_pressed()` zwraca false w klatce kliknięcia
zjedzonego przez interfejs, `mouse_down(0)` dopóki trzymany jest przycisk wciśnięty na elemencie. Klawisze
użyte przez interfejs (nawigacja, aktywacja, wpisywanie w polu) nie są widoczne w `key()` i `pressed()`.

Dźwięk: `volume(v)` / `volume()` (głośność całej gry 0..1), `sfx(nazwa)` — `"jump" "coin" "hit" "explode" "laser" "powerup" "click"`;
`tone(hz, sekundy, fala)` — fala `"sine" "square" "triangle" "noise"` (domyślnie square).

## Limity

Chronią przed zawieszeniem gry; przekroczenie to błąd w logu.

- jedno wywołanie funkcji: 10 mln instrukcji; jedna klatka (krok lub rysowanie): ok. 5 s
- 4000 obiektów w scenie, 10000 timerów, 256 znaczników na obiekt, 1000 pól `props` w `spawn`
- `text` i `name` obiektu: do 64 KB; linia logu jest skracana po 16000 bajtach
- `save` i `spawn`: dane do 32 poziomów zagnieżdżenia, bez cykli, funkcji i obiektów gry
- cały zapis gry: do 4 MB i 10000 kluczy

## Sieć (gra wieloosobowa)

Włączana w `project.json`: `"net": {"enabled": true, "maxPlayers": 8}`. Ten sam skrypt sceny działa u każdego gracza
i na serwerze gry; `net_is_server()` mówi gdzie. Funkcje z uprawnieniami (monety, odznaki, zapis danych) działają
**tylko na serwerze** - u klienta kończą się błędem, więc nie da się ich oszukać. Pełny opis i uzasadnienie: `docs/engine2d-net.md`
w repozytorium Predatora (szablon `coop` pokazuje całość).

Wspólne: `net_is_server()`, `net_connected()`, `net_players()` (lista map `{id, name, ...stan}`), `net_player(id)`,
`net_send(nazwa, dane)` (klient: do serwera, serwer: do wszystkich; dane do 4 KB; zwraca true/false),
funkcje sceny `on_net(nazwa, dane, od)`, `on_player_join(gracz)`, `on_player_leave(gracz)`.

Tylko klient: `net_me()`, `net_set_state({x=..., y=...})` (publiczny stan widoczny dla innych, 15 razy na sekundę),
`net_remote_players()` (inni gracze z wygładzonym ruchem).

Tylko serwer: `net_send_to(id, nazwa, dane)`, `give_coins(id, n)` (1-1000; serwer Predatora stosuje dzienne limity),
`give_badge(id, "id")` (odznaka musi być w `project.json` -> `badges`), `player_get(id, klucz, domyślna)`,
`player_set(id, klucz, wartość)`, `global_get(klucz, domyślna)`, `global_set(klucz, wartość)`,
`score_add/score_set/score_max(tabela, id, liczba)`, `kick_player(id, powód)`, `net_chat(tekst)`.

### Kontrola ruchu (przeciw oszustom)

Ruch liczy gracz u siebie, więc serwer musi go sprawdzać. Najprościej w `project.json`:
`"net": {"enabled": true, "movement": {"maxSpeed": 270, "bounds": [0, 0, 640, 360]}}`.
`maxSpeed` w px/s (po skosie prędkość to ok. 1,41 x prędkość w osi - zostaw zapas), `bounds` = `[x1, y1, x2, y2]`,
opcjonalnie `teleport` (skok w px uznawany za teleport; domyślnie większa z 300 i 1,5 x maxSpeed), `burst` (zapas
na opóźnienia w sekundach, 0.6), `tolerance` (px, 12), `fields` (nazwy pól stanu, `["x","y"]`), `entity` (nazwa albo
znacznik obiektu gracza, który silnik ma sam przesunąć przy korekcie).

* Klient: `on_net_correct(c)` - serwer poprawił pozycję; dodaj `c.dx`, `c.dy` do swojej zmiennej (`c.reason`:
  `speed`, `teleport`, `bounds` albo powód z `net_correct`). Bez tej funkcji (i bez `entity`) klient będzie cofany stale.
* Serwer: `on_net_violation(gracz, info)` (`info.reason`, `info.count`), `net_violations(id)`,
  `net_correct(id, x, y[, powód])` (teleport z autorytetu: odrodzenie, portal - zawsze tak, inaczej uzna to za oszustwo,
  jeśli zrobi to klient), `net_set_movement({max_speed: 300, bounds: [...]})` albo `net_set_movement()` (wyłącz).
  `start()` działa przed podłączeniem do sieci, więc `net_set_movement` wołaj w `update` (raz) albo w `on_player_join`.

### Pokoje

Gracze mogą w Predatorze założyć pokój (także prywatny z kodem) przyciskiem „Pokoje”. W skrypcie: `net_room()`
(`{name, code, max, private, lobby, host}`), `net_host()` (numer gracza-gospodarza albo nil), `net_is_host()`.
Po zerwaniu połączenia gracz ma 30 s na powrót (zachowuje numer; nie ma wtedy `on_player_leave`).

Sterowanie na telefonie (`project.json` -> `"touch"`): `{"mode":"auto|on|off", "stick": {...} lub false, "buttons":[{"label","key","x","y","radius"}], "aim": {"label","x","y","radius"}}`.
`aim` to opcjonalny drugi joystick (np. celowanie); skrypt czyta go przez `touch_aim()`.
Domyślnie (tryb auto, na urządzeniu dotykowym): joystick = klawisze strzałek i przycisk Skok (spacja) oraz Akcja (enter).

## Dźwięk z plików
`sound("assets/skok.wav"[, głośność 0-1])`, `music("assets/tlo.ogg"[, głośność, pętla=true])` (jedna muzyka naraz, nowa zastępuje starą),
`stop_music()`, `music_playing()`. Formaty: WAV (PCM 8/16/24/32 bity i float, mono lub stereo) działa wszędzie;
OGG i MP3 w przeglądarce (dekoduje je WebAudio). Program na Windows gra WAV, OGG Vorbis (wbudowany stb_vorbis)
i MP3 (przez Windows Media Foundation). Pliki do 8 MB, najwyżej 16 wczytywanych
z góry z `assets/`. Wbudowane efekty to nadal `sfx(nazwa)` i `tone(...)`.

## Kamera
`camera(x, y)`, `camera_follow(obiekt, wygładzanie=0, offset_x=0, offset_y=0)` (nil wyłącza; wygładzanie to szybkość doganiania, np. 6),
`camera_zoom(z)` (0.25-4; bez argumentu zwraca bieżące), `camera_bounds(x1, y1, x2, y2)` (kamera nie wychodzi poza ten prostokąt świata;
bez argumentów wyłącza), `shake(siła, czas)`. Współrzędne myszy (`mouse_x`, `mouse_y`) uwzględniają przybliżenie.

## Mapy kafelków i niszczalny teren
W scenie `"tilemaps": [{ "name": "teren", "x": 0, "y": 0, "tileWidth": 16, "tileHeight": 16, "layer": 0, "image": "assets/kafelki.png",
"rows": ["####", "#..#"], "legend": {"#": 1}, "solid": [1], "oneWay": [2], "colors": {"1": "#8b5a2b"} }]`
(zamiast `rows`+`legend` można podać `data` (lista liczb) i `cols`). Kafelek `n` to n-ty obrazek arkusza (od 1, wierszami); bez `image`
rysowane są kolory. Kafelki z `solid` blokują ciała fizyki, z `oneWay` są platformami jednokierunkowymi.
Funkcje: `tile_get(mapa, kolumna, wiersz)`, `tile_set(mapa, kolumna, wiersz, id)`, `tile_at(mapa, x, y)` (kafelek pod punktem świata),
`tile_cell(mapa, x, y)` (-> `{col, row}`), `tile_dig(mapa, x, y)` (usuwa kafelek i zwraca jego id; tak robi się kopanie),
`tilemap_info(mapa)` (-> `cols, rows, tile_width, tile_height, x, y`). Zmiany zapisują się w `Game::snapshot`.

## Fizyka: dodatki
Pola `body`: `"oneWay": true` (platforma, na którą się wskakuje od dołu), `"spring": 700` (lądujące ciało dostaje prędkość odbicia),
`"ladder": true` (najlepiej z `"solid": false`; ciało w drabinie nie spada, a skrypt steruje wspinaczką przez `self.vy`; `self.on_ladder`),
`"hard": true` (twarde zderzenia z innymi ciałami `hard`: blokują się i można je popychać - skrzynie; domyślnie ciała dynamiczne
przenikają się i tylko zgłaszają `on_collision`). Tryb "z góry": ustaw grawitację sceny na `[0, 0]`.

**Pochylnie i schody.** `"slopes": {"id kafelka": kształt}` w mapie kafelków albo `"slope": kształt` w `body` nieruchomego obiektu. Kształt to `[lewa, prawa]`
(wysokość powierzchni na krawędziach kafelka/obiektu, 0-1) albo nazwa: `ramp-right` (45 stopni w górę w prawo, `[0,1]`), `ramp-left` (`[1,0]`),
łagodna rampa na dwóch kafelkach: `ramp-right-low` (`[0,0.5]`) + `ramp-right-high` (`[0.5,1]`), `ramp-left-high` (`[1,0.5]`) + `ramp-left-low` (`[0.5,0]`).
Kafelek-pochylnia jest pełny (nie trzeba go dopisywać do `solid`). Ciała dynamiczne leżą na niej dolnym rogiem od strony wyższej części powierzchni,
wchodzą w górę i schodzą w dół bez skakania (`self.on_ground` jest prawdą), skaczą z niej i lądują na niej; spód pochylni to płaski sufit, a jej stroma
tylna ściana zatrzymuje ruch w bok. Działa przy grawitacji w dół; przy grawitacji w bok, do góry i w widoku z góry (grawitacja 0) pochylnia to zwykły pełny blok.
`"step": 8` w `body` ciała dynamicznego: wchodzi samo na przeszkody niższe niż 8 px (schody z kafelków lub prostokątów) bez skoku.

## Animacje klipowe
`sprite.clips`: `{ "bieg": { "frames": [2,3,4,5], "fps": 10, "loop": true }, "skok": { "frames": [7], "fps": 1, "loop": false } }`
i opcjonalnie `sprite.anim` (klip na start); klatki liczy się w arkuszu (`frameWidth`, `frameHeight`). W skrypcie: `self.play("bieg")`
(bez restartu, gdy już gra; `self.play("skok", true)` restartuje), `self.anim` (nazwa lub zapis), `self.anim_done` (klip bez pętli doszedł do końca), `self.stop_anim()`.

## Cząsteczki
`burst(x, y, opcje)` jednorazowy wybuch, `emitter(x, y, opcje)` -> id (ciągły strumień), `emitter_move(id, x, y)`, `emitter_stop(id)`, `particle_count()`.
`particles("particles/ogien.json", x, y)` uruchamia efekt zapisany w pliku (edytor: karta Cząsteczki): strumień (zwraca id emitera
do `emitter_move`/`emitter_stop`) albo jednorazowy wybuch (zwraca nil). Obiekt sceny może mieć też pole `emitter` (patrz FORMAT.md).
Opcje: `count`, `speed` (liczba lub `[od, do]`), `angle` (stopnie), `spread` (rozrzut, 360 = wszędzie), `life` (s, liczba lub `[od, do]`),
`size`, `size_end`, `color`, `color_end`, `gravity`, `fade` (true), `shape` (`"circle"`, `"rect"`, `"spark"`); emiter ma też `rate` (na sekundę) i `duration` (s).

## Światła i ściemnienie
`darkness(poziom 0-1[, kolor])` ściemnia scenę (można też w scenie: `"darkness": 0.7, "darknessColor": "#05060f"`), a `light(x, y, promień[, kolor, siła])`
wywoływane co klatkę w `draw()` rozjaśnia okrąg wokół punktu (kolorowe światła mieszają się). Nie dotyczy interfejsu (`ui_*`, elementy GUI).

## Teksty w kilku językach
Pliki `lang/pl.json`, `lang/en.json`... z płaską mapą `{"klucz": "tekst z {0} i {1}"}`. `t("klucz", arg0, arg1)` zwraca tekst w bieżącym języku
(domyślnie `pl`; gdy brak klucza - z `pl`, a w ostateczności sam klucz), `set_language("en")`, `language()`.
