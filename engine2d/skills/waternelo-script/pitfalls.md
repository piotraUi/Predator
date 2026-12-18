# WaterScript: pułapki

## Różnice względem JavaScript i Lua

| Nie pisz | Pisz w WaterScript |
|---|---|
| `let x`, `const x`, `local x` | `var x` |
| `function f() {}`, `x => x` | `func f() {}`, `func(x) { return x }` |
| `null`, `undefined` | `nil` |
| `&&`, `\|\|`, `!a` | `and`, `or`, `not a` |
| `===`, `!==`, `~=` | `==`, `!=` |
| `if x then ... elseif ... end` | `if x { } else if y { } else { }` |
| `if (x) y()` bez klamer | `if x { y() }` |
| `i++`, `i--`, `x %= 5` | `i += 1`, `i -= 1`, `x = x % 5` |
| `a ? b : c` | `if a { v = b } else { v = c }` |
| `for (var i = 0; i < n; i++)` | `for i in range(n)` |
| `list.length`, `#list` | `len(list)` |
| `list.push(v)` | `push(list, v)` |
| `list.includes(v)` | `contains(list, v)` |
| `s.toUpperCase()`, `s.split(",")` | `upper(s)`, `split(s, ",")` |
| `"a" .. "b"`, szablony `${x}` | `"a: " + x` |
| `Math.floor(x)`, `math.random()` | `floor(x)`, `random()` |
| `a ^ b`, `a ** b` | `pow(a, b)` |
| `-- komentarz`, `# komentarz` | `// komentarz` |
| `switch`, `class`, `new`, `try/catch` | nie istnieją |

## Błędy, które zdarzają się najczęściej

**Indeksy od 0** (w Lua od 1). `list[len(list)]` to błąd; ostatni element to `list[-1]`.
Przed `list[0]` sprawdź `len(list) > 0`, przed `choice(list)` również.

**`0` i `""` są prawdziwe.** Zamiast `if lives { }` pisz `if lives > 0 { }`.
Dzięki temu `self.props.speed or 100` zachowuje zero ustawione w scenie.

**Linia zaczynająca się od `(` lub `[`** to nowa instrukcja, nie wywołanie ani indeks poprzedniej.

```
// źle: operator na początku następnej linii
var total = a
  + b

// dobrze
var total = a +
  b
```

**Przesłonięcie funkcji silnika.** Nie nazywaj zmiennych ani własnych funkcji `key`, `len`, `str`, `num`,
`type`, `time`, `load`, `save`, `find`, `spawn`, `camera`, `random`, `min`, `max`.
Częsty przypadek: `for key in mapa` przesłania `key()`. Pisz `for k in mapa`.

**Zasięg `var`.** Zmienna zadeklarowana w bloku znika po `}`. Zadeklaruj ją przed `if`, jeśli ma
przetrwać. Stan pamiętany między klatkami musi być na najwyższym poziomie pliku; `var` wewnątrz
`update` powstaje od nowa co klatkę. Przypisanie do niezadeklarowanej nazwy to błąd.

**Przypisanie nie jest wyrażeniem.** `if (x = find("a")) != nil` nie zadziała:

```
var door = find("Drzwi")
if door != nil { door.destroy() }
```

**Nadmiarowe argumenty to błąd.** `self.call("damage", 1, 2)` wymaga funkcji z dwoma parametrami.
Wyjątek: wywołania zwrotne silnika mogą pominąć parametry (`func update()` i `func on_collision()`
działają, ale bez `dt` i `other`). `after` i `every` nie przekazują argumentów: pisz `func() { }`.

**Nazwy wywołań zwrotnych** pisz dokładnie: `update`, nie `Update`; `on_collision`, nie `onCollision`.

**Dzielenie i modulo przez zero to błąd.** Normalizując wektor, najpierw sprawdź długość:

```
var length = sqrt(dx * dx + dy * dy)
if length > 0 {
  dx = dx / length
  dy = dy / length
}
```

**Nieznane pole obiektu.** Obiekt gry ma tylko pola z [api.md](api.md). Własne dane trzymaj w zmiennych
skryptu albo w `self.props`, nie w `self.hp`.

**`find` zwraca nil**, gdy obiektu nie ma (np. został zniszczony). Zawsze sprawdzaj. Zapisaną referencję
sprawdzaj przez `.alive`.

**`on_collision` działa co klatkę** i dotyczy każdego dotykanego obiektu, np. także podłoża.
Filtruj tagiem i zabezpiecz flagą akcje jednorazowe (punkty, obrażenia, zmiana sceny).

**`call` na obiekcie bez tej funkcji.** Przed `other.call("damage", 1)` upewnij się tagiem, że to obiekt,
który ją definiuje.

**`game` na starcie jest puste.** Czytaj z wartością domyślną: `(game.score or 0) + 1`. Nie zakładaj,
który skrypt wykona `start()` jako pierwszy. Nową rozgrywkę zeruj jawnie (np. w menu).

**Po `load_scene()` i `restart()`** nic już nie rób w tej funkcji: dodaj `return`.

**`pressed` a `key`.** Skok i wybór w menu: `pressed`. Ruch i ogień ciągły: `key`.

**Ruch bez `dt`.** Zmieniając pozycję ręcznie, mnóż przez `dt`: `self.x += speed * dt`.
`vx` i `vy` są już w pikselach na sekundę, więc ich nie mnóż przez `dt`.

**`draw_*` i `ui_*` tylko w `draw()`.** Logikę trzymaj w `update`.
