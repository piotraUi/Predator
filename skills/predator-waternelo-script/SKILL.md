---
name: predator-waternelo-script
description: Referencja języka WaterScript (pliki .wl) silnika Waternelo oraz API gry (self, wejście, sceny, rysowanie, dźwięk). Używaj zawsze przed napisaniem lub zmianą pliku .wl, gdy użytkownik mówi "napisz skrypt", "dodaj zachowanie", "popraw błąd skryptu", "gracz ma skakać / strzelać", "przeciwnik ma chodzić", "WaterScript", "skrypt .wl", "script error in Waternelo", albo gdy waternelo check zgłasza błąd w pliku .wl. WaterScript to NIE JavaScript i NIE Lua.
---

# WaterScript

Dynamiczny język silnika Waternelo. Składnia wygląda podobnie do JS, ale nim nie jest.
Używaj wyłącznie tego, co jest tu opisane. Pełne listy funkcji: [api.md](api.md).
Typowe błędy przy przenoszeniu nawyków z JS i Lua: [pitfalls.md](pitfalls.md). Przeczytaj je przy
pierwszym skrypcie w sesji.

## Składnia w skrócie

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

  for i in range(3) { print(i) }
  while stats.hp > 3 { stats.hp -= 1 }
  var twice = func(v) { return v * 2 }
}
```

- Słowa kluczowe: `var func if else while for in return break continue true false nil and or not`.
- Typy: nil, bool, number, string, list, map, function, object (obiekt silnika).
- Klamry bloków są obowiązkowe. Warunki bez nawiasów (nawiasy dozwolone). Średniki opcjonalne.
- Nowa linia kończy instrukcję: `(` wywołania i `[` indeksu muszą być w tej samej linii co wyrażenie
  przed nimi. Długie wyrażenia łam po operatorze albo wewnątrz nawiasów.
- Operatory od najsłabszego: `or`; `and`; `== !=`; `< <= > >=`; `+ -`; `* / %`; unarne `-` i `not`.
- Przypisania `= += -= *= /=` do zmiennej, pola i indeksu. Przypisanie nie jest wyrażeniem.
- Fałszywe są tylko `nil` i `false`. `0` i `""` są prawdziwe.
- `+` łączy napisy; liczba po drugiej stronie napisu zamienia się w tekst.
- Indeksy list od 0, ujemne od końca, poza zakresem to błąd. Brakujący klucz mapy to `nil`.
- Brakujące argumenty funkcji to `nil`, nadmiarowe to błąd.

## Model wykonania

- Każdy obiekt ze skryptem ma własną instancję programu i globalną `self`. Zmienne `var` na najwyższym
  poziomie są osobne dla każdego obiektu.
- Skrypt sceny (`"script"` na poziomie sceny) ma te same wywołania zwrotne, ale nie ma `self`.
- Wywołania zwrotne (wszystkie opcjonalne):

| Funkcja | Kiedy |
|---|---|
| `start()` | na początku życia skryptu |
| `update(dt)` | co klatkę; `dt` w sekundach |
| `draw()` | własne rysowanie; tylko tu działają `draw_*` i `ui_*` |
| `on_collision(other)` | co klatkę, dopóki obiekt dotyka innego |
| `on_click()` | kliknięto obiekt |
| `on_change(v)`, `on_hover()`, `on_submit(t)` | tylko elementy interfejsu (`ui`) |
| `on_ui(element, event, value)` | tylko skrypt sceny: zdarzenia interfejsu |

Parametry wywołań zwrotnych można pominąć, np. `func update() { }`.

- Dane wspólne i przenoszone między scenami: globalna mapa `game`. Trwały zapis: `save` / `load`.
- Wywołanie funkcji innego obiektu: `other.call("damage", 1)`.
- Błędy podają plik, linię i komunikat po polsku. Nieskończona pętla i zbyt głęboka rekurencja kończą
  się błędem.

## Wzorce idiomatyczne

Ruch obiektu z fizyką przez prędkość, parametry z `props` z wartością domyślną:

```
var speed = 160
var jump = 360

func start() {
  speed = self.props.speed or speed
  jump = self.props.jump or jump
}

func update(dt) {
  var dir = 0
  if key("left") or key("a") { dir -= 1 }
  if key("right") or key("d") { dir += 1 }
  self.vx = dir * speed
  if dir != 0 { self.flip_x = dir < 0 }

  if self.on_ground and (pressed("space") or pressed("up")) {
    self.vy = -jump
    sfx("jump")
  }
}
```

Reakcja na dotyk dokładnie raz (kolizja zgłaszana jest co klatkę):

```
var taken = false

func on_collision(other) {
  if taken or not other.has_tag("player") { return }
  taken = true
  game.score = (game.score or 0) + 1
  sfx("coin")
  self.destroy()
}
```

Czas odnowienia:

```
var cooldown = 0

func update(dt) {
  cooldown = max(0, cooldown - dt)
  if key("space") and cooldown == 0 {
    cooldown = 0.25
    sfx("laser")
  }
}
```

Timery i domknięcia (przed użyciem obiektu po czasie sprawdź `alive`):

```
func start() {
  after(2, func() {
    if self.alive { self.destroy() }
  })
}
```

HUD w skrypcie sceny:

```
func draw() {
  ui_rect(4, 4, 160, 24, "#00000088")
  ui_text("Punkty: " + (game.score or 0), 10, 8, "white", 1)
}
```

## Po napisaniu skryptu

1. `waternelo_write_file` (zwraca diagnostykę) albo `waternelo check <dir>`.
2. Błędy wykonania wychodzą dopiero w trakcie gry: uruchom ją (skill `predator-waternelo-testing`) i przejrzyj log.
