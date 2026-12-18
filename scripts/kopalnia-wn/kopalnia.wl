// Kopalnia Iskier na silniku Waternelo. Ten sam skrypt działa u gracza i na serwerze gry:
//  - "władza" (serwer; a bez sieci - sam gracz) liczy kopanie, plecak, sprzedaż, zakupy i ranking,
//  - gracz porusza górnikiem, celuje, rysuje i pokazuje interfejs.
// Plik project.json, scenę i obrazki robi scripts/kopalnia-wn.ts (npm run kopalnia:wn).

var COLS = 300
var ROWS = 640
var CELL = 8
var SPAWN_X = 1260
var SPAWN_Y = -20
var SHOP_X1 = 1104
var SHOP_X2 = 1304
var LIGHT_X = 1192
var FUSE = 1.4
var HOME_WAIT = 8

// materiały: numer = indeks (0 = powietrze); kafelek = materiał + 40 * stopień pęknięcia
var HP = [0, 1, 2, 4, 9, 18, 32, 55, 0, 0, 1.5, 3, 5, 8, 12, 18, 28, 40, 60, 90, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
var VALUE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 8, 15, 35, 80, 160, 320, 650, 1500, 4000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
var NAMES = ["", "Ziemia", "Glina", "Kamień", "Lodowa skała", "Fioletowy łupek", "Magmowa skała", "Gwiezdny rdzeń", "", "", "Węgiel", "Miedź", "Żelazo", "Srebro", "Złoto", "Szafir", "Rubin", "Żarit", "Gwiazdyt", "Pradiament", "", "", "", "", "", "", "", "", "", "", "Płyta bazy", "Skała macierzysta"]
var COLORS = ["#000000", "#6b4a2b", "#8a5a3c", "#545c6b", "#2f5fbf", "#4b2f7a", "#6e2219", "#0f3b3b", "#000000", "#000000", "#57575f", "#d9824b", "#c9b8a6", "#e8eef5", "#ffd23f", "#4fc3ff", "#ff3b5c", "#ff9a1f", "#b6fff2", "#f6a8ff", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#3d4452", "#121218"]

var TOOLS = [
  { id: "wiertlo", name: "Wiertło", short: "Wiertło", kind: "drill", power: 2.2, radius: 1.7, range: 3.2, rate: 7, price: 0 },
  { id: "bomba", name: "Bomba-iskra", short: "Bomby", kind: "bomb", power: 14, radius: 4.5, range: 9, rate: 1.5, price: 250 },
  { id: "zar", name: "Miotacz żaru", short: "Miotacz", kind: "flame", power: 1.1, radius: 2.8, range: 9, rate: 10, price: 900 },
  { id: "lanca", name: "Lanca plazmowa", short: "Lanca", kind: "drill", power: 5, radius: 1.3, range: 14, rate: 6, price: 7000 }
]
var UPGRADES = [
  { id: "power", name: "Moc narzędzi", top: 15, price: 60, growth: 1.55 },
  { id: "radius", name: "Zasięg rażenia", top: 8, price: 120, growth: 1.7 },
  { id: "fuel", name: "Zbiornik paliwa", top: 10, price: 50, growth: 1.5 },
  { id: "speed", name: "Silnik plecaka", top: 10, price: 70, growth: 1.5 },
  { id: "cargo", name: "Plecak na rudy", top: 12, price: 40, growth: 1.55 }
]
var BOMB_PRICE = 15
var START_BOMBS = 3
var SKINS = ["Iskra", "Wolt", "Rosa"]

// ---------- wspólne ----------

func stats(up) {
  return {
    power: 1 + 0.6 * up.power,
    radius: 0.35 * up.radius,
    fuel: 2.5 + 1.25 * up.fuel,
    speed: 120 + 16 * up.speed,
    rise: 170 + 22 * up.speed,
    thrust: 1250 + 90 * up.speed,
    cargo: 25 + 25 * up.cargo
  }
}

func price_of(u, level) {
  if level >= u.top { return nil }
  return round(u.price * pow(u.growth, level))
}

func solid_at(c, r) { return tile_get("teren", c, r) > 0 }

// promień po komórkach (DDA): pierwszy blok na drodze albo nil
func raycast(x0, y0, dx, dy, reach) {
  var c = floor(x0 / CELL)
  var r = floor(y0 / CELL)
  if solid_at(c, r) { return { x: x0, y: y0 } }
  var sc = -1
  if dx > 0 { sc = 1 }
  var sr = -1
  if dy > 0 { sr = 1 }
  var tdx = 1000000
  var tdy = 1000000
  var tmx = 1000000
  var tmy = 1000000
  if dx != 0 {
    tdx = abs(CELL / dx)
    var bx = c * CELL
    if dx > 0 { bx = (c + 1) * CELL }
    tmx = (bx - x0) / dx
  }
  if dy != 0 {
    tdy = abs(CELL / dy)
    var by = r * CELL
    if dy > 0 { by = (r + 1) * CELL }
    tmy = (by - y0) / dy
  }
  for n in range(200) {
    var t = 0
    if tmx < tmy {
      t = tmx
      c += sc
      tmx += tdx
    } else {
      t = tmy
      r += sr
      tmy += tdy
    }
    if t > reach { return nil }
    if solid_at(c, r) { return { x: x0 + dx * t, y: y0 + dy * t } }
  }
  return nil
}

func crack_stage(h, full) {
  if h < full * 0.34 { return 2 }
  if h < full * 0.67 { return 1 }
  return 0
}

// ---------- władza: górnicy, kopanie, sklep ----------

var miners = {}
var damaged = {}       // numer komórki -> wytrzymałość (w dziesiątych)
var dirty_rows = {}    // wiersze z wykopanymi blokami (dla nowych graczy)
var bombs = []
var out_cells = []
var out_fx = []
var top = []

func new_miner(id, rec) {
  var saved = rec != nil
  if not saved { rec = {} }
  var u = rec.u
  if u == nil { u = {} }
  var up = {}
  for info in UPGRADES { up[info.id] = clamp(floor(u[info.id] or 0), 0, info.top) }
  var tools = { wiertlo: true }
  if rec.t != nil { for t in rec.t { tools[t] = true } }
  var cargo = {}
  var n = 0
  if rec.c != nil {
    for k in keys(rec.c) {
      cargo[k] = rec.c[k]
      n += rec.c[k]
    }
  }
  var bombs_left = START_BOMBS
  if saved { bombs_left = rec.b or 0 }
  var m = {
    id: id, money: rec.m or 0, earned: rec.e or 0, cargo: cargo, cargo_n: n, up: up, tools: tools,
    bombs: bombs_left, best: rec.d or 0, tok: [1, 1, 1, 1], tok_t: [time(), time(), time(), time()],
    in_shop: false, last_home: -100, dirty: true, save_dirty: false, last_save: time(),
    note: nil, got: {}, sold: nil, full_warned: -100
  }
  miners[str(id)] = m
  return m
}

func record(m) {
  return { m: m.money, e: m.earned, u: m.up, t: keys(m.tools), b: m.bombs, d: m.best, c: m.cargo }
}

func save_miner(m) {
  m.save_dirty = false
  m.last_save = time()
  if net_is_server() { player_set(m.id, "kopalnia", record(m)) }
  else if not net_connected() { save("kopalnia", record(m)) }
}

func get_miner(id) {
  var m = miners[str(id)]
  if m != nil { return m }
  if net_is_server() {
    if net_player(id) == nil { return nil }
    m = new_miner(id, player_get(id, "kopalnia", nil))
    score_set("kopalnia", id, m.earned)
  } else {
    m = new_miner(id, load("kopalnia", nil))
  }
  return m
}

func emit_fx(f) {
  if net_is_server() { push(out_fx, f) }
  else { client_fx(f) }
}

// uderzenie w koło: moc w środku pełna, na brzegu połowa
func damage(x, y, radius, power, m) {
  var c0 = max(0, floor((x - radius) / CELL))
  var c1 = min(COLS - 1, floor((x + radius) / CELL))
  var r0 = max(0, floor((y - radius) / CELL))
  var r1 = min(ROWS - 1, floor((y + radius) / CELL))
  var r2 = radius * radius
  var debris_left = 14
  var cap = 0
  if m != nil { cap = stats(m.up).cargo }
  for r in range(r0, r1 + 1) {
    for c in range(c0, c1 + 1) {
      var id = tile_get("teren", c, r)
      if id == 0 { continue }
      var mat = (id - 1) % 40 + 1
      if HP[mat] == 0 { continue }
      var px = (c + 0.5) * CELL - x
      var py = (r + 0.5) * CELL - y
      var d2 = px * px + py * py
      if d2 > r2 { continue }
      var k = 1 - 0.5 * (d2 / max(1, r2))
      var dmg = max(1, round(power * k * 10))
      var index = r * COLS + c
      var spot = str(index)
      var full = HP[mat] * 10
      var h = damaged[spot]
      if h == nil { h = full }
      h = max(0, h - dmg)
      if net_is_server() {
        push(out_cells, index)
        push(out_cells, h)
      }
      if h > 0 {
        damaged[spot] = h
        tile_set("teren", c, r, mat + 40 * crack_stage(h, full))
        continue
      }
      tile_set("teren", c, r, 0)
      remove(damaged, spot)
      dirty_rows[str(r)] = true
      if not net_is_server() and debris_left > 0 {
        debris_left -= 1
        debris(c, r, mat)
      }
      if m == nil or VALUE[mat] <= 0 { continue }
      if m.cargo_n >= cap {
        if time() - m.full_warned > 4 {
          m.full_warned = time()
          m.note = "Plecak pełny! Wróć do bazy sprzedać rudy"
          m.dirty = true
        }
        continue
      }
      var ore = str(mat)
      m.cargo[ore] = (m.cargo[ore] or 0) + 1
      m.cargo_n += 1
      m.got[ore] = (m.got[ore] or 0) + 1
      m.dirty = true
      m.save_dirty = true
    }
  }
}

func mine_dig(m, ti, ax, ay, px, py) {
  if ti < 0 or ti >= len(TOOLS) { return }
  var tool_info = TOOLS[ti]
  if not m.tools[tool_info.id] { return }
  // tempo narzędzia: "żetony" odnawiane w czasie (mały zapas na nierówne wysyłanie)
  m.tok[ti] = min(1 + tool_info.rate * 0.3, m.tok[ti] + (time() - m.tok_t[ti]) * tool_info.rate)
  m.tok_t[ti] = time()
  if m.tok[ti] < 0.9 { return }
  m.tok[ti] -= 1
  var dx = ax - px
  var dy = ay - py
  var length = sqrt(dx * dx + dy * dy)
  if length < 0.01 { return }
  dx = dx / length
  dy = dy / length
  var st = stats(m.up)
  var reach = tool_info.range * CELL + CELL
  if tool_info.kind == "bomb" {
    if m.bombs <= 0 {
      m.note = "Nie masz bomb - kup je w bazie"
      m.dirty = true
      return
    }
    var far = min(length, reach)
    var hit = raycast(px, py, dx, dy, far)
    var bx = px + dx * far
    var by = py + dy * far
    if hit != nil {
      bx = hit.x + dx * CELL * 0.5
      by = hit.y + dy * CELL * 0.5
    }
    m.bombs -= 1
    m.dirty = true
    m.save_dirty = true
    push(bombs, { x: bx, y: by, at: time() + FUSE, power: tool_info.power * st.power, radius: (tool_info.radius + st.radius * 1.5) * CELL, s: m.id })
    emit_fx({ k: "bomb", s: m.id, x: round(bx), y: round(by) })
    return
  }
  var boost = 1
  if tool_info.kind == "flame" { boost = 1.5 }
  var radius = (tool_info.radius + st.radius * boost) * CELL
  var target = raycast(px, py, dx, dy, reach)
  if target == nil { return }
  var shove = radius * 0.3
  if tool_info.kind == "flame" { shove = radius * 0.45 }
  var x = target.x + dx * shove
  var y = target.y + dy * shove
  emit_fx({ k: tool_info.kind, s: m.id, x: round(x), y: round(y), ox: round(px), oy: round(py) })
  damage(x, y, radius, tool_info.power * st.power, m)
}

func pay(m, cost) {
  if m.money < cost {
    m.note = "Brakuje " + (cost - m.money) + " monet kopalni"
    return false
  }
  m.money -= cost
  m.save_dirty = true
  return true
}

func mine_buy(m, wish) {
  m.dirty = true
  if not m.in_shop {
    m.note = "Ulepszenia kupisz tylko w bazie"
    return
  }
  if wish.k == "up" {
    for u in UPGRADES {
      if u.id != wish.id { continue }
      var cost = price_of(u, m.up[u.id])
      if cost == nil {
        m.note = "To już najwyższy poziom"
        return
      }
      if not pay(m, cost) { return }
      m.up[u.id] += 1
      m.note = u.name + ": poziom " + m.up[u.id] + "!"
    }
  }
  if wish.k == "tool" {
    for t in TOOLS {
      if t.id != wish.id or m.tools[t.id] { continue }
      if not pay(m, t.price) { return }
      m.tools[t.id] = true
      m.note = "Nowe narzędzie: " + t.name + "!"
    }
  }
  if wish.k == "bomb" {
    var n = 1
    if wish.n == 5 { n = 5 }
    if m.bombs + n > 99 {
      m.note = "Więcej bomb się nie zmieści"
      return
    }
    if not pay(m, BOMB_PRICE * n) { return }
    m.bombs += n
    m.note = "Kupiono bomby: " + n
  }
  save_miner(m)
}

func update_top(m) {
  if m.earned <= 0 { return }
  var who = "Ty"
  if net_is_server() {
    var p = net_player(m.id)
    if p == nil { return }
    who = p.name
  }
  var entry = [who, m.earned, round(m.best * 0.5)]
  var list = []
  var placed = false
  for e in top {
    if e[0] == who { continue }
    if not placed and entry[1] > e[1] {
      push(list, entry)
      placed = true
    }
    push(list, e)
  }
  if not placed { push(list, entry) }
  while len(list) > 10 { pop(list) }
  top = list
  if net_is_server() {
    global_set("top", top)
    net_send("ktop", { top: top })
  } else {
    save("top", top)
  }
}

func sell(m) {
  var total = 0
  var n = 0
  for k in keys(m.cargo) {
    total += VALUE[num(k)] * m.cargo[k]
    n += m.cargo[k]
  }
  m.cargo = {}
  m.cargo_n = 0
  m.money += total
  m.earned += total
  m.sold = { n: n, total: total }
  m.note = "Sprzedano rudy: " + n + " za " + total
  m.dirty = true
  save_miner(m)
  update_top(m)
  if net_is_server() { score_set("kopalnia", m.id, m.earned) }
}

func deliver(m) {
  m.dirty = false
  var st = {
    money: m.money, earned: m.earned, cargo_n: m.cargo_n, up: m.up, tools: keys(m.tools), bombs: m.bombs,
    best: round(m.best * 0.5), in_shop: m.in_shop, note: m.note, got: m.got, sold: m.sold
  }
  m.note = nil
  m.got = {}
  m.sold = nil
  if net_is_server() { net_send_to(m.id, "kst", st) }
  else { client_state(st) }
}

func authority_step(m, x, y) {
  var row = floor((y + 11) / CELL)
  if row > m.best {
    m.best = row
    m.save_dirty = true
    if row % 20 == 0 { m.dirty = true }
  }
  var inside = x >= SHOP_X1 and x <= SHOP_X2 and y >= -100 and y <= 6
  if inside != m.in_shop {
    m.in_shop = inside
    m.dirty = true
  }
  if inside and m.cargo_n > 0 { sell(m) }
  if m.dirty { deliver(m) }
  if m.save_dirty and time() - m.last_save > 4 { save_miner(m) }
}

func tick_bombs() {
  if len(bombs) == 0 { return }
  var left = []
  for b in bombs {
    if time() < b.at {
      push(left, b)
      continue
    }
    emit_fx({ k: "boom", s: b.s, x: round(b.x), y: round(b.y), r: round(b.radius) })
    damage(b.x, b.y, b.radius, b.power, miners[str(b.s)])
  }
  bombs = left
}

// ---------- serwer ----------

var flush_in = 0
var joiners = {}

// nowy gracz dostaje po kawałku: puste odcinki w naruszonych wierszach i nadkruszone bloki
func send_snapshots() {
  for k in keys(joiners) {
    var j = joiners[k]
    if net_player(j.id) == nil {
      remove(joiners, k)
      continue
    }
    var runs = []
    var rows_done = 0
    while j.row < len(j.rows) and rows_done < 30 and len(runs) < 300 {
      var r = num(j.rows[j.row])
      var from = -1
      for c in range(COLS + 1) {
        var air = c < COLS and tile_get("teren", c, r) == 0
        if air and from < 0 { from = c }
        if not air and from >= 0 {
          push(runs, r * COLS + from)
          push(runs, c - from)
          from = -1
        }
      }
      j.row += 1
      rows_done += 1
    }
    var cracked = []
    while j.hit < len(j.hits) and len(cracked) < 100 {
      var spot = j.hits[j.hit]
      if damaged[spot] != nil {
        push(cracked, num(spot))
        push(cracked, damaged[spot])
      }
      j.hit += 1
    }
    if len(runs) > 0 or len(cracked) > 0 { net_send_to(j.id, "ksnap", { a: runs, d: cracked }) }
    if j.row >= len(j.rows) and j.hit >= len(j.hits) { remove(joiners, k) }
  }
}

func server_update(dt) {
  tick_bombs()
  for p in net_players() {
    var m = get_miner(p.id)
    if m == nil or p.x == nil { continue }
    authority_step(m, p.x, p.y)
  }
  send_snapshots()
  flush_in -= dt
  if flush_in > 0 { return }
  flush_in = 0.1
  if len(out_fx) > 0 {
    var some = []
    for f in out_fx { if len(some) < 30 { push(some, f) } }
    net_send("kfx", { f: some })
    out_fx = []
  }
  // zmiany terenu: po 250 komórek w wiadomości (limit 4 KB)
  var total = len(out_cells)
  var from = 0
  var packets = 0
  while from < total and packets < 5 {
    var part = []
    for i in range(from, min(total, from + 500)) { push(part, out_cells[i]) }
    net_send("kgd", { c: part })
    from += 500
    packets += 1
  }
  var rest = []
  for i in range(from, total) { push(rest, out_cells[i]) }
  out_cells = rest
}

func server_message(name, data, from) {
  var m = get_miner(from)
  var p = net_player(from)
  if m == nil or type(data) != "map" { return }
  if name == "khi" {
    m.dirty = true
    joiners[str(from)] = { id: from, rows: keys(dirty_rows), row: 0, hits: keys(damaged), hit: 0 }
    net_send_to(from, "ktop", { top: top })
    return
  }
  if p == nil or p.x == nil { return }
  if name == "dig" {
    if type(data.t) != "number" or type(data.x) != "number" or type(data.y) != "number" { return }
    mine_dig(m, floor(data.t), data.x, data.y, p.x, p.y)
  }
  if name == "kbuy" { mine_buy(m, data) }
  if name == "khome" {
    if time() - m.last_home < HOME_WAIT {
      m.note = "Powrót do bazy za chwilę"
      m.dirty = true
      return
    }
    m.last_home = time()
    net_correct(from, SPAWN_X, SPAWN_Y, "baza")
  }
}

func on_player_join(p) {
  if net_is_server() { get_miner(p.id) }
}

func on_player_leave(p) {
  if not net_is_server() { return }
  var m = miners[str(p.id)]
  if m != nil {
    save_miner(m)
    remove(miners, str(p.id))
  }
  remove(joiners, str(p.id))
}

// ---------- gracz ----------

var S = nil             // mój stan od władzy
var hero = nil
var fuel = 2.5
var flying = false
var flip = false
var walk_t = 0
var tool = 0
var fire_in = 0
var aim_x = 0
var aim_y = 0
var aiming = false
var floats = []
var flashes = []
var bombs_seen = []
var message = ""
var message_left = 0
var shop_open = false
var tab = "up"
var skin = 0
var greeted = false
var jet_sound = 0
var last_crumble = 0
var last_tool_sound = 0
var home_at = -100
var stars = []
var shown = ""
var rows_ui = []

func say(t) {
  message = t
  message_left = 4
}

func my_stats() {
  if S == nil { return stats({ power: 0, radius: 0, fuel: 0, speed: 0, cargo: 0 }) }
  return stats(S.up)
}

func has_tool(i) {
  if S == nil { return i == 0 }
  return contains(S.tools, TOOLS[i].id)
}

func client_state(st) {
  S = st
  if st.note != nil { say(st.note) }
  if st.got != nil {
    var i = 0
    for k in keys(st.got) {
      var mat = num(k)
      push(floats, { x: hero.x, y: hero.y - 20 - i * 9, t: "+" + st.got[k] + " " + NAMES[mat], c: COLORS[mat], age: 0 })
      i += 1
    }
    if i > 0 { sfx("coin") }
  }
  if st.sold != nil { sfx("powerup") }
  if not has_tool(tool) { tool = 0 }
  shown = ""
}

func debris(c, r, mat) {
  var x = (c + 0.5) * CELL
  var y = (r + 0.5) * CELL
  burst(x, y, { count: 2, color: COLORS[mat], size: 3, speed: [20, 70], life: 0.6, gravity: 300 })
  if VALUE[mat] > 0 { burst(x, y, { count: 4, color: COLORS[mat], size: 2, speed: [30, 90], life: 0.7 }) }
}

func near(x, y) {
  return max(0, 1 - distance(x, y, hero.x, hero.y) / 500)
}

func flame_look(x0, y0, x1, y1) {
  var dx = x1 - x0
  var dy = y1 - y0
  var length = max(1, sqrt(dx * dx + dy * dy))
  var angle = atan2(dy, dx) * 180 / PI
  burst(x0 + dx / length * 6, y0 + dy / length * 6, { count: 4, color: "#ffe066", color_end: "#ff4a1f", size: 4, speed: [length * 1.5, length * 2.6], angle: angle, spread: 18, life: 0.4 })
  burst(x1, y1, { count: 3, color: "#ff9a1f", color_end: "#7a1f10", size: 5, speed: [10, 50], life: 0.5 })
  push(flashes, { x: x1, y: y1, r: 70, age: 0, life: 0.12 })
}

func client_fx(f) {
  if f.k == "bomb" {
    push(bombs_seen, { x: f.x, y: f.y, left: FUSE })
    tone(900, 0.08, "square")
    return
  }
  if f.k == "boom" {
    var left = []
    for b in bombs_seen { if distance(b.x, b.y, f.x, f.y) > 4 { push(left, b) } }
    bombs_seen = left
    var r = f.r or 30
    burst(f.x, f.y, { count: 90, color: "#ffe066", color_end: "#ff4a1f", size: 6, speed: [20, r * 4], life: 0.9 })
    burst(f.x, f.y, { count: 30, color: "#fff3c4", size: 2, speed: [80, r * 7], life: 0.7 })
    burst(f.x, f.y, { count: 20, color: "#55505a", size: 7, speed: [5, r * 2], life: 1.5 })
    push(flashes, { x: f.x, y: f.y, r: r * 4, age: 0, life: 0.55 })
    var close = near(f.x, f.y)
    shake(1 + 6 * close, 0.4)
    if close > 0 { sfx("explode") }
    return
  }
  if near(f.x, f.y) <= 0 { return }
  if f.k == "flame" { flame_look(f.ox, f.oy, f.x, f.y) }
  if f.k == "drill" {
    burst(f.x, f.y, { count: 4, color: "#ffd38a", size: 2, speed: [30, 90], life: 0.3, shape: "spark" })
  }
}

func crack_cell(index, h) {
  var c = index % COLS
  var r = floor(index / COLS)
  var id = tile_get("teren", c, r)
  if id == 0 { return }
  var mat = (id - 1) % 40 + 1
  tile_set("teren", c, r, mat + 40 * crack_stage(h, HP[mat] * 10))
}

func apply_cells(list) {
  var debris_left = 24
  var crumbled = false
  for i in range(0, len(list) - 1, 2) {
    var index = list[i]
    if list[i + 1] > 0 {
      crack_cell(index, list[i + 1])
      continue
    }
    var c = index % COLS
    var r = floor(index / COLS)
    var id = tile_dig("teren", c * CELL + 4, r * CELL + 4)
    if id == 0 { continue }
    crumbled = true
    if debris_left > 0 {
      debris_left -= 1
      debris(c, r, (id - 1) % 40 + 1)
    }
  }
  if crumbled and time() - last_crumble > 0.12 {
    last_crumble = time()
    tone(120, 0.05, "noise")
  }
}

func on_net(name, data, from) {
  if net_is_server() {
    server_message(name, data, from)
    return
  }
  if name == "kst" { client_state(data) }
  if name == "ktop" {
    top = data.top or []
    shown = ""
  }
  if name == "kfx" {
    var me = net_me()
    for f in data.f {
      if (f.k == "drill" or f.k == "flame") and me != nil and f.s == me.id { continue }
      client_fx(f)
    }
  }
  if name == "kgd" { apply_cells(data.c) }
  if name == "ksnap" {
    var a = data.a
    for i in range(0, len(a) - 1, 2) {
      for j in range(a[i + 1]) {
        var at = a[i] + j
        tile_set("teren", at % COLS, floor(at / COLS), 0)
      }
    }
    var d = data.d
    for i in range(0, len(d) - 1, 2) { crack_cell(d[i], d[i + 1]) }
  }
}

func hit_point() {
  var t = TOOLS[tool]
  var dx = aim_x - hero.x
  var dy = aim_y - hero.y
  var length = max(0.01, sqrt(dx * dx + dy * dy))
  dx = dx / length
  dy = dy / length
  var reach = t.range * CELL + CELL
  var hit = raycast(hero.x, hero.y, dx, dy, reach)
  if hit == nil { return { x: hero.x + dx * reach, y: hero.y + dy * reach, found: false } }
  return { x: hit.x, y: hit.y, found: true }
}

func fire() {
  var t = TOOLS[tool]
  var wish = { t: tool, x: round(aim_x * 10) / 10, y: round(aim_y * 10) / 10 }
  if net_connected() { net_send("dig", wish) }
  else { mine_dig(get_miner(0), tool, wish.x, wish.y, hero.x, hero.y) }
  if t.kind == "bomb" { return }
  var p = hit_point()
  if t.kind == "drill" {
    if p.found {
      burst(p.x, p.y, { count: 5, color: "#ffd38a", color_end: "#e8fbff", size: 2, speed: [30, 90], life: 0.3, shape: "spark" })
      if time() - last_tool_sound > 0.1 {
        last_tool_sound = time()
        tone(220, 0.05, "noise")
      }
    }
    if t.range > 8 { push(flashes, { x: p.x, y: p.y, r: 50, age: 0, life: 0.12 }) }
  } else {
    flame_look(hero.x, hero.y, p.x, p.y)
    if time() - last_tool_sound > 0.14 {
      last_tool_sound = time()
      tone(70, 0.16, "noise")
    }
  }
}

func select_tool(i) {
  if i < 0 or i >= len(TOOLS) { return }
  if not has_tool(i) {
    say(TOOLS[i].name + ": odblokujesz w bazie za " + TOOLS[i].price)
    return
  }
  if tool != i { fire_in = 0 }
  tool = i
}

func cycle_tool(d) {
  var n = len(TOOLS)
  for k in range(1, n + 1) {
    var i = (tool + d * k + n * 10) % n
    if has_tool(i) {
      select_tool(i)
      return
    }
  }
}

func go_home() {
  if time() - home_at < HOME_WAIT {
    say("Powrót do bazy za chwilę")
    return
  }
  home_at = time()
  if net_connected() {
    net_send("khome", {})
  } else {
    hero.x = SPAWN_X
    hero.y = SPAWN_Y
    hero.vx = 0
    hero.vy = 0
  }
}

func move_hero(dt) {
  var st = my_stats()
  var left = key("left") or key("a")
  var right = key("right") or key("d")
  var up = key("up") or key("w") or key("space")
  var down = key("down") or key("s")
  var dir = 0
  if left { dir -= 1 }
  if right { dir += 1 }
  var grounded = hero.on_ground
  var vx = hero.vx
  if dir != 0 {
    var acc = 900 * dt
    if not grounded { acc = acc * 0.75 }
    if sign(vx) == -dir { acc = acc * 2 }
    vx += clamp(dir * st.speed - vx, -acc, acc)
  } else {
    var brake = 1100 * dt
    if not grounded { brake = brake * 0.35 }
    if abs(vx) <= brake { vx = 0 }
    else { vx -= sign(vx) * brake }
  }
  hero.vx = clamp(vx, -st.speed, st.speed)
  flying = false
  if up and fuel > 0 {
    flying = true
    fuel = max(0, fuel - dt)
    hero.vy = max(hero.vy - st.thrust * dt, -st.rise)
  }
  if down { hero.vy += 500 * dt }
  if hero.vy > 420 { hero.vy = 420 }
  if grounded and not flying { fuel = fuel + st.fuel * 0.9 * dt }
  fuel = min(fuel, st.fuel)
  if dir != 0 { flip = dir < 0 }
  if dir != 0 and grounded { walk_t += dt }
  else { walk_t = 0 }
  if hero.y < -1300 {
    hero.y = -1300
    hero.vy = 0
  }
  if flying {
    var nozzle = hero.x - 4
    if flip { nozzle = hero.x + 4 }
    burst(nozzle, hero.y + 5, { count: 2, color: "#ffe066", color_end: "#ff4a1f", size: 3, speed: [40, 120], angle: 90, spread: 25, life: 0.22 })
    jet_sound -= dt
    if jet_sound <= 0 {
      jet_sound = 0.09
      tone(55, 0.09, "noise")
    }
  }
}

func frame_of(grounded, is_flying) {
  if is_flying { return 2 }
  if not grounded { return 3 }
  if walk_t > 0 and floor(walk_t / 0.14) % 2 == 0 { return 1 }
  return 0
}

func read_aim(dt) {
  var t = TOOLS[tool]
  var firing = false
  var pad = touch_aim()
  if pad != nil {
    var reach = t.range * CELL
    var sx = pad.x
    var sy = pad.y
    if abs(sx) < 0.1 and abs(sy) < 0.1 {
      sx = 1
      if flip { sx = -1 }
      sy = 0.2
    }
    aim_x = hero.x + sx * reach
    aim_y = hero.y + sy * reach
    firing = true
  } else {
    aim_x = mouse_x()
    aim_y = mouse_y()
    firing = mouse_down(0)
  }
  aiming = firing and not shop_open
  if aiming {
    fire_in -= dt
    if fire_in <= 0 {
      fire_in += 1 / t.rate
      if fire_in < 0 { fire_in = 1 / t.rate }
      fire()
    }
  } else {
    fire_in = max(0, fire_in - dt)
  }
}

func update(dt) {
  if net_is_server() {
    server_update(dt)
    return
  }
  if hero == nil { return }
  if net_connected() and not greeted {
    greeted = true
    S = nil
    net_send("khi", {})
  }
  if not net_connected() {
    greeted = false
    var m = get_miner(0)
    tick_bombs()
    authority_step(m, hero.x, hero.y)
  }

  for i in range(len(TOOLS)) { if pressed(str(i + 1)) { select_tool(i) } }
  if pressed("q") { cycle_tool(1) }
  if mouse_wheel() > 0 { cycle_tool(-1) }
  if mouse_wheel() < 0 { cycle_tool(1) }
  if mouse_pressed(1) { select_tool(1) }
  if pressed("e") { toggle_shop("up") }
  if pressed("r") { toggle_shop("top") }
  if pressed("h") { go_home() }
  if pressed("escape") and shop_open { close_shop() }

  move_hero(dt)
  if net_connected() {
    net_set_state({ x: round(hero.x * 10) / 10, y: round(hero.y * 10) / 10, f: flip, a: frame_of(hero.on_ground, flying), j: flying, k: skin })
  }
  // na starcie czekamy chwilę na serwer, żeby nie kopać "u siebie"
  if time() > 1 { read_aim(dt) }

  message_left -= dt
  var keep = []
  for f in floats {
    f.age += dt
    f.y -= 14 * dt
    if f.age < 1.6 { push(keep, f) }
  }
  floats = keep
  var still = []
  for f in flashes {
    f.age += dt
    if f.age < f.life { push(still, f) }
  }
  flashes = still
  var ticking = []
  for b in bombs_seen {
    b.left -= dt
    if b.left > -0.5 { push(ticking, b) }
  }
  bombs_seen = ticking
  refresh_ui()
}

func start() {
  if net_is_server() {
    top = global_get("top", [])
    return
  }
  hero = find("Gracz")
  top = load("top", [])
  skin = load("skin", 0)
  for i in range(90) {
    push(stars, { x: random_int(-200, 900), y: random_int(-700, -8), big: random() < 0.15, c: choice(["#ffffff", "#9fd8ff", "#ffe9a8", "#c7b8ff"]) })
  }
  camera_zoom(1.5)
  camera_follow(hero, 9, 0, -8)
  camera_bounds(0, -600, COLS * CELL, ROWS * CELL)
  camera(SPAWN_X, SPAWN_Y)
  build_ui()
}

// ---------- interfejs ----------

func box(kind, name, text, left, at_top, w, h, parent) {
  var spec = { name: name, x: left + w / 2, y: at_top + h / 2, w: w, h: h, layer: 5, text: { value: text, size: 0.75 }, ui: { type: kind, anchor: "top-left" } }
  if parent != nil {
    spec.ui.parent = parent
    spec.layer = 11
  }
  return spawn(spec)
}

func build_ui() {
  box("button", "bShop", "Sklep (E)", 408, 8, 72, 26, nil)
  box("button", "bHome", "Baza (H)", 484, 8, 66, 26, nil)
  box("button", "bTop", "Ranking (R)", 554, 8, 80, 26, nil)
  for i in range(len(TOOLS)) {
    box("button", "tool" + i, TOOLS[i].name, 70 + i * 126, 326, 122, 28, nil)
  }
  spawn({ name: "Sklep", x: 320, y: 182, w: 460, h: 276, layer: 10, visible: false, ui: { type: "panel", anchor: "top-left", background: "#111827f2" } })
  box("label", "shopTitle", "Warsztat", 10, 6, 400, 22, "Sklep")
  box("button", "tab_up", "Ulepszenia", 10, 34, 104, 26, "Sklep")
  box("button", "tab_tools", "Narzędzia", 118, 34, 104, 26, "Sklep")
  box("button", "tab_top", "Ranking", 226, 34, 104, 26, "Sklep")
  box("button", "tab_skin", "Postać", 334, 34, 90, 26, "Sklep")
  box("button", "shopClose", "X", 424, 6, 26, 24, "Sklep")
  for i in range(11) {
    var line = box("label", "row" + i, "", 10, 66 + i * 19, 280, 19, "Sklep")
    var a = box("button", "buy" + i, "", 298, 66 + i * 34, 74, 28, "Sklep")
    var b = box("button", "more" + i, "", 376, 66 + i * 34, 74, 28, "Sklep")
    push(rows_ui, { line: line, a: a, b: b })
  }
}

func toggle_shop(which) {
  if shop_open and tab == which {
    close_shop()
    return
  }
  shop_open = true
  tab = which
  find("Sklep").visible = true
  shown = ""
}

func close_shop() {
  shop_open = false
  find("Sklep").visible = false
}

func order_item(wish) {
  if net_connected() { net_send("kbuy", wish) }
  else { mine_buy(get_miner(0), wish) }
}

// wiersz sklepu: napis i najwyżej dwa przyciski ({t: napis, on: aktywny})
func row(i, text, tall, first, second) {
  var ui = rows_ui[i]
  ui.line.visible = true
  ui.line.text = text
  var mid = 66 + i * 19 + 10
  if tall { mid = 66 + i * 34 + 14 }
  ui.line.y = mid
  ui.a.visible = first != nil
  if first != nil {
    ui.a.y = mid
    ui.a.text = first.t
    ui.a.enabled = first.on
  }
  ui.b.visible = second != nil
  if second != nil {
    ui.b.y = mid
    ui.b.text = second.t
    ui.b.enabled = second.on
  }
}

func effect_text(id, st) {
  if id == "power" { return "moc x" + (round(st.power * 10) / 10) }
  if id == "radius" { return "+" + (round(st.radius * 100) / 100) + " bloku" }
  if id == "fuel" { return "lot " + st.fuel + " s" }
  if id == "speed" { return st.speed + " px/s" }
  return st.cargo + " rud"
}

func refresh_shop() {
  for ui in rows_ui {
    ui.line.visible = false
    ui.a.visible = false
    ui.b.visible = false
  }
  var money = 0
  var can = false
  var owned_bombs = 0
  if S != nil {
    money = S.money
    can = S.in_shop
    owned_bombs = S.bombs
  }
  var title = "Warsztat  -  masz " + money + " monet kopalni"
  if not can and (tab == "up" or tab == "tools") { title = "Kupisz tylko w bazie (H)  -  masz " + money }
  find("shopTitle").text = title
  if tab == "up" {
    var i = 0
    for u in UPGRADES {
      var lv = 0
      if S != nil { lv = S.up[u.id] }
      var cost = price_of(u, lv)
      var text = u.name + " " + lv + "/" + u.top + " · " + effect_text(u.id, my_stats())
      if cost == nil { row(i, text + " (MAKS.)", true, nil, nil) }
      else { row(i, text, true, nil, { t: str(cost), on: can and money >= cost }) }
      i += 1
    }
    row(i, "Bomby-iskry: masz " + owned_bombs, true, { t: "+1: " + BOMB_PRICE, on: can and money >= BOMB_PRICE }, { t: "+5: " + (BOMB_PRICE * 5), on: can and money >= BOMB_PRICE * 5 })
  }
  if tab == "tools" {
    var i = 0
    for t in TOOLS {
      var text = t.name + " · moc " + t.power + ", zasięg " + t.range
      if has_tool(i) { row(i, text + " (MASZ)", true, nil, nil) }
      else { row(i, text, true, nil, { t: str(t.price), on: can and money >= t.price }) }
      i += 1
    }
  }
  if tab == "top" {
    var i = 0
    for e in top {
      if i >= 10 { break }
      row(i, (i + 1) + ". " + e[0] + " - " + e[1] + " monet, " + e[2] + " m", false, nil, nil)
      i += 1
    }
    if i == 0 {
      row(0, "Nikt jeszcze nic nie sprzedał - bądź pierwszy!", false, nil, nil)
      i = 1
    }
    var earned = 0
    var best = 0
    if S != nil {
      earned = S.earned
      best = S.best
    }
    row(i, "Ty: zarobione " + earned + ", najgłębiej " + best + " m", false, nil, nil)
  }
  if tab == "skin" {
    for i in range(len(SKINS)) {
      var mine = "Wybierz"
      if skin == i { mine = "Wybrana" }
      row(i, "Górnik: " + SKINS[i], true, nil, { t: mine, on: skin != i })
    }
  }
}

func refresh_ui() {
  for i in range(len(TOOLS)) {
    var b = find("tool" + i)
    var label = (i + 1) + " " + TOOLS[i].short
    if not has_tool(i) { label = TOOLS[i].short + " (" + TOOLS[i].price + ")" }
    else if TOOLS[i].kind == "bomb" {
      var n = 0
      if S != nil { n = S.bombs }
      label = (i + 1) + " Bomby x" + n
    }
    b.text = label
    if i == tool { b.background = "#b45309" }
    else if has_tool(i) { b.background = "#334155" }
    else { b.background = "#1f2937" }
  }
  if not shop_open { return }
  var sig = tab + skin
  if S != nil { sig += " " + S.money + " " + S.bombs + " " + S.in_shop + " " + len(S.tools) + " " + S.earned }
  sig += " " + len(top)
  if sig != shown {
    shown = sig
    refresh_shop()
  }
}

func on_ui(element, event, value) {
  if event != "click" { return }
  ui_focus(nil)
  sfx("click")
  var n = element.name
  if n == "bShop" { toggle_shop("up") }
  if n == "bHome" { go_home() }
  if n == "bTop" { toggle_shop("top") }
  if n == "shopClose" { close_shop() }
  if n == "tab_up" or n == "tab_tools" or n == "tab_top" or n == "tab_skin" {
    tab = substr(n, 4, 10)
    shown = ""
  }
  for i in range(len(TOOLS)) {
    if n != "tool" + i { continue }
    if has_tool(i) { select_tool(i) }
    else { toggle_shop("tools") }
  }
  for i in range(11) {
    if n != "buy" + i and n != "more" + i { continue }
    if tab == "skin" {
      skin = i
      save("skin", skin)
      shown = ""
    }
    if tab == "tools" { order_item({ k: "tool", id: TOOLS[i].id }) }
    if tab == "up" {
      if i < len(UPGRADES) { order_item({ k: "up", id: UPGRADES[i].id }) }
      else if n == "buy" + i { order_item({ k: "bomb", n: 1 }) }
      else { order_item({ k: "bomb", n: 5 }) }
    }
  }
}

// ---------- rysowanie ----------

func miner(x, y, frame, mirrored, look) {
  draw_image("assets/miner" + look + ".png", x - 8, y - 12.5, { frame: frame, frame_width: 16, frame_height: 24, flip_x: mirrored })
}

func bar(x, y, w, part, color) {
  ui_rect(x, y, w, 9, "#0f172acc")
  ui_rect(x + 1, y + 1, (w - 2) * clamp(part, 0, 1), 7, color)
}

// rudy świecą w ciemności: małe światełka na widocznych rudach (co drugi wiersz, najwyżej 60)
func glow_ores(cx, cy) {
  var count = 0
  var c0 = max(0, floor((cx - 215) / CELL))
  var r0 = max(0, floor((cy - 122) / CELL))
  for r in range(r0, min(ROWS, r0 + 32), 2) {
    for c in range(c0 + r % 2, min(COLS, c0 + 55)) {
      var id = tile_get("teren", c, r)
      if id == 0 { continue }
      var mat = (id - 1) % 40 + 1
      if mat < 11 or mat > 19 { continue }
      light((c + 0.5) * CELL, (r + 0.5) * CELL, 11, COLORS[mat], 0.8)
      count += 1
      if count >= 60 { return }
    }
  }
}

func centered(text, y, color) {
  var w = text_width(text, 0.75, "nunito")
  ui_rect(320 - w / 2 - 6, y - 2, w + 12, 17, "#020617b0")
  ui_text(text, 320 - w / 2, y, color, 0.75, "nunito")
}

func hud() {
  var money = 0
  var cargo_n = 0
  var best = 0
  var in_shop = false
  if S != nil {
    money = S.money
    cargo_n = S.cargo_n
    best = S.best
    in_shop = S.in_shop
  }
  var st = my_stats()
  var meters = max(0, round(((hero.y + 11) / CELL) * 0.5))
  ui_rect(6, 6, 208, 66, "#020617b8")
  ui_text("Monety kopalni: " + money, 12, 9, "#fde68a", 0.8, "nunito")
  ui_text("Głębokość " + meters + " m  ·  rekord " + max(best, meters) + " m", 12, 24, "#cbd5e1", 0.7, "nunito")
  var full = "#f59e0b"
  if cargo_n >= st.cargo { full = "#ef4444" }
  bar(12, 43, 110, cargo_n / st.cargo, full)
  ui_text("Plecak " + cargo_n + "/" + st.cargo, 128, 40, "#e2e8f0", 0.65, "nunito")
  var fuel_color = "#38bdf8"
  if fuel < st.fuel * 0.25 { fuel_color = "#f87171" }
  bar(12, 58, 110, fuel / st.fuel, fuel_color)
  ui_text("Paliwo " + (round(fuel * 10) / 10) + " s", 128, 55, "#e2e8f0", 0.65, "nunito")
  if shop_open { return }
  if in_shop { centered("Jesteś w bazie - E otwiera sklep", 306, "#fde68a") }
  if message_left > 0 { centered(message, 80, "#ffffff") }
  else if time() < 12 {
    centered("Leć w dół! Spacja / W / joystick w górę = plecak, myszka lub gałka KOP = kopanie.", 262, "#ffffff")
    centered("Rudy sprzedasz w bazie na powierzchni, tam też są ulepszenia.", 281, "#cbd5e1")
  }
}

func draw() {
  if net_is_server() or hero == nil { return }
  var cx = camera_x()
  var cy = camera_y()
  // gwiazdy z paralaksą (tylko nad ziemią)
  for s in stars {
    var sx = s.x + cx * 0.8
    var sy = s.y + cy * 0.5
    if sy < -4 and abs(sx - cx) < 230 {
      var size = 1
      if s.big { size = 2 }
      draw_rect(sx, sy, size, size, s.c)
    }
  }
  draw_image("assets/rig.png", 1064, -80)
  draw_image("assets/workshop.png", 1144, -64)
  draw_text("BAZA · skup rud i ulepszenia", 1124, -88, "#ffd98a", 0.55, "nunito")

  for b in bombs_seen {
    draw_circle(b.x, b.y, 3.5, "#1b1b22")
    var fast = 16
    if b.left < 0.5 { fast = 40 }
    if sin(time() * fast) > 0 {
      draw_rect(b.x - 1, b.y - 1, 2, 2, "#ff3b3b")
      light(b.x, b.y, 30, "#ff3030", 1)
    }
  }

  var depth = clamp((hero.y / CELL) / 70, 0, 1)
  darkness(0.28 + 0.56 * depth, "#04050c")

  if net_connected() {
    for p in net_remote_players() {
      if p.x == nil or p.y == nil { continue }
      miner(p.x, p.y, p.a or 0, p.f == true, p.k or 0)
      draw_text(p.name, p.x - text_width(p.name, 0.5, "nunito") / 2, p.y - 24, "#e2e8f0", 0.5, "nunito")
      light(p.x, p.y - 6, 70, "#d9d2ff", 0.8)
      if p.j { burst(p.x, p.y + 5, { count: 1, color: "#ffe066", color_end: "#ff4a1f", size: 3, speed: [40, 110], angle: 90, spread: 25, life: 0.2 }) }
    }
  }
  miner(hero.x, hero.y, frame_of(hero.on_ground, flying), flip, skin)

  var head_x = hero.x + 6
  if flip { head_x = hero.x - 6 }
  light(head_x, hero.y - 6, 130, "#fff1da", 1)
  light(hero.x, hero.y, 230, "#8a82a8", 0.55)
  light(LIGHT_X, -34, 180, "#ffcf8a", 1)
  for f in flashes {
    var a = 1 - f.age / f.life
    light(f.x, f.y, f.r * (0.6 + a * 0.6), "#ffb45a", a)
  }
  glow_ores(cx, cy)

  // celownik i zasięg narzędzia
  if aiming or (touch_aim() == nil and not mouse_over_ui() and not shop_open) {
    var p = hit_point()
    var color = "#ffffff59"
    if p.found { color = "#fff0c8d9" }
    draw_line(p.x - 3, p.y - 3, p.x + 3, p.y - 3, color)
    draw_line(p.x - 3, p.y + 3, p.x + 3, p.y + 3, color)
    draw_line(p.x - 3, p.y - 3, p.x - 3, p.y + 3, color)
    draw_line(p.x + 3, p.y - 3, p.x + 3, p.y + 3, color)
  }
  for f in floats { draw_text(f.t, f.x - text_width(f.t, 0.55, "nunito") / 2, f.y, f.c, 0.55, "nunito") }
  hud()
}
