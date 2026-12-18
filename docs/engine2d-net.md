# Sieć w grach 2D (silnik Waternelo)

Ten dokument opisuje, jak działa gra wieloosobowa w silniku 2D Waternelo (`engine2d/`) uruchamianym w Predatorze, dlaczego
tak, i co dokładnie chroni ekonomię przed oszustami.

## Wybrany model: ruch u gracza, prawda na serwerze

```
 przeglądarka gracza A                       serwer Predatora                       przeglądarka gracza B
┌─────────────────────────┐   WebSocket   ┌────────────────────────────┐  WebSocket ┌─────────────────────────┐
│ strona Predatora (TS)   │◄─────────────►│ pokój Colyseus "wn"        │◄──────────►│ strona Predatora (TS)   │
│  client/src/wn/net.ts   │               │  server/src/rooms/WnRoom.ts│            │                         │
│   ▲ postMessage         │               │   ▲ wywołania              │            │                         │
│ ┌─┴───────────────────┐ │               │ ┌─┴──────────────────────┐ │            │ ┌─────────────────────┐ │
│ │ ramka: odtwarzacz   │ │               │ │ ta sama gra jako       │ │            │ │ ramka: odtwarzacz   │ │
│ │ (silnik, WASM)      │ │               │ │ waternelo-server.wasm  │ │            │ │ (silnik, WASM)      │ │
│ │ net_is_server()=false│ │              │ │ net_is_server() = true │ │            │ │ net_is_server()=false│ │
│ └─────────────────────┘ │               │ └────────────────────────┘ │            │ └─────────────────────┘ │
└─────────────────────────┘               └────────────────────────────┘            └─────────────────────────┘
```

* **Klient** (każdy gracz) uruchamia grę lokalnie: sterowanie, fizyka i rysowanie są natychmiastowe, bez opóźnienia sieci.
  Swój publiczny stan (`net_set_state({x, y, ...})`) wysyła do pokoju 15 razy na sekundę. Innych graczy dostaje z pokoju
  i pokazuje **wygładzonych** (`net_remote_players()` interpoluje liczby między dwoma ostatnimi stanami, z opóźnieniem 100 ms).
* **Serwer** uruchamia **ten sam projekt** bez okna i rysowania: silnik skompilowany do WebAssembly
  (`engine2d/src/cli/server_main.cpp` -> `waternelo-server.wasm`) działa w Node, w pokoju gry. Skrypty widzą
  `net_is_server() == true` i mogą tylko tam wywoływać funkcje z uprawnieniami.
* Wszystko, co się liczy - **monety, odznaki, wyniki, zapisane dane gracza i gry, wyrzucenie gracza** - dzieje się wyłącznie
  w skrypcie na serwerze. Klient nie ma tych funkcji (błąd: „tę funkcję może wywołać tylko skrypt działający na serwerze”),
  a serwer Predatora nie ma żadnej wiadomości „daj mi monety” - jedyna droga to `give_coins()` w skrypcie serwera.

### Dlaczego nie pełna autorytatywna symulacja z predykcją?

Rozważone warianty:

| wariant | plusy | minusy |
|---|---|---|
| **A. pełna symulacja na serwerze + predykcja i rekoncyliacja u klienta** | odporny na cheaty ruchu | w silniku brak serializacji i cofania stanu; fizyka musiałaby być deterministyczna; opóźnienie psuje sterowanie na telefonie; ogromny koszt, a gry 2D dla dzieci tego nie potrzebują |
| **B. klient liczy wszystko, serwer tylko przekazuje** | proste | **ekonomia do oszukania** (klient sam sobie wysyła „zebrałem monetę”) - odrzucone |
| **C. (wybrany) klient liczy ruch, serwer uruchamia tę samą grę jako autorytet dla ekonomii i danych** | płynne sterowanie, ekonomii nie da się oszukać z klienta, ten sam kod i narzędzia, serwer jest zwykłym procesem Node | ruch liczy klient - serwer sprawdza prędkość, teleport i granice (przykład w szablonie `coop`) |

Wariant C to model Robloxa (skrypty serwera + skrypty klienta). Gdyby gra potrzebowała twardej autorytatywnej fizyki,
skrypt serwera może trzymać własne obiekty (serwer ma pełną scenę, fizykę i kolizje) i rozsyłać wyniki przez `net_send`.

## API w WaterScript

Wspólne (klient i serwer):

| funkcja | opis |
|---|---|
| `net_is_server()` | `true` na serwerze gry |
| `net_connected()` | klient: połączony z pokojem; serwer: zawsze `true`; gra jednoosobowa: `false` |
| `net_players()` | lista wszystkich graczy `{id, name, ...stan}` (klient: także ja) |
| `net_player(id)` | jeden gracz albo `nil` |
| `net_send(nazwa, dane)` | klient: wiadomość do serwera; serwer: do wszystkich graczy. Zwraca `true`/`false` (limit 60/s) |
| `on_net(nazwa, dane, od)` | funkcja w skrypcie sceny: nadeszła wiadomość (`od` = id gracza na serwerze, 0 u klienta) |
| `on_player_join(gracz)`, `on_player_leave(gracz)` | zdarzenia sceny po obu stronach |

Tylko klient: `net_me()`, `net_set_state({x=..., y=...})`, `net_remote_players()` (inni, wygładzeni).

Tylko serwer (u klienta błąd): `net_send_to(id, nazwa, dane)`, `give_coins(id, n)` (1-1000 na wywołanie),
`give_badge(id, "id odznaki")`, `player_get/player_set(id, klucz, wartość)` (zapis na stałe, do 16 KB na gracza),
`global_get/global_set(klucz, wartość)` (do 64 KB na grę), `score_add/score_set/score_max(tabela, id, liczba)`,
`kick_player(id, powód)`, `net_chat(tekst)`.

Gra włącza tryb sieciowy w `project.json`: `"net": {"enabled": true, "maxPlayers": 8}` (w edytorze: Właściwości -> Projekt -> „Wieloosobowa”).
Odznaki deklaruje się w `project.json` (`"badges": [{"id","name","description","icon","reward"}]`); serwer przyznaje tylko zadeklarowane.
Szablon **Wieloosobowa** (`coop`) pokazuje całość: monety losuje i zbiera serwer, a klient tylko rysuje.

## Ochrona ekonomii

1. **Uprawnienia**: funkcje ekonomii istnieją tylko w skrypcie serwera (`World::netRequireServer`). Test: `net_client_cannot_call_economy_functions`.
2. **Walidacja każdej wartości**: liczba monet 1-1000, odznaki tylko z `project.json`, nazwy i klucze krótkie, dane do 4 KB na wiadomość (`MaxNetBytes`).
3. **Limity dzienne na serwerze Predatora** (`config.wnCoinsPerGamePerDay = 150`, `wnCoinsPerDay = 300`, tabela `wn_earn`):
   nawet błędna albo złośliwa gra (autor może napisać skrypt serwera, który rozdaje monety wszystkim) nie wypuści więcej monet
   na gracza niż limit. Gracz widzi komunikat o limicie.
4. **Wiadomości od klienta** to tylko dane: serwer ignoruje nieznane typy (`onMessage("*")`), ogranicza je do 40 na sekundę
   (worek żetonów), czyści stan gracza (płaska mapa do 24 kluczy, liczby skończone w granicach, napisy do 64 znaków)
   i nigdy nie wykonuje niczego, co przyszło w danych.
5. **Czat i moderacja**: ten sam filtr, wyciszenia i moderacja AI co w grach 3D; wyrzucenie z gry po banie (`kick.ts`) działa także w pokojach Waternelo.
6. **Błędy skryptu serwera** nie wywracają pokoju: trafiają do logu serwera, a gra z błędem składni nie startuje.

## Kontrola ruchu

Ruch liczy klient, a serwer go sprawdza, zanim poda dalej (`World::netValidate`, ustawienia `net.movement` w `project.json`
albo `net_set_movement`): **prędkość** (zapas pikseli rośnie z czasem, do `maxSpeed * burst + tolerance`; nadmiar jest
przycinany), **teleport** (skok większy niż próg jest odrzucany) i **granice**. Poprawiona pozycja trafia do skryptu serwera,
do pozostałych graczy (pokój nadpisuje stan oszusta) i jako polecenie `correct` do samego gracza. Klient uzgadnia ją po numerze
stanu `seq`: dodaje różnicę między tym, co wysłał, a tym, co serwer przyjął, więc ruch wykonany od tego czasu nie przepada.

Czego to NIE chroni: przechodzenia przez ściany (serwer nie symuluje fizyki gracza), oszustwa w granicach limitu prędkości
i pierwszej pozycji po wejściu. Gry bez `movement` nie są sprawdzane. Wyniki dodawaj ze skryptu serwera (`score_add`).

## Pokoje, gospodarz, powrót

* „Graj” = pokój `wn` (jak dotąd). Przycisk „Pokoje” w grze: pokoje graczy `wnlobby` (ta sama klasa `WnRoom`), tworzone
  `client.create("wnlobby", {worldId, token, lobby:{name, private, max}})`, dołączanie `joinById(roomId, {token, code})`.
* Lista i szukanie po kodzie: `GET /api/worlds/:id/wn/rooms[?code=]` (kody nie są na liście; 15 zgadnięć na minutę,
  w pokoju 5 błędnych prób na gracza). Kod losuje serwer.
* Gospodarz to pierwszy gracz pokoju (po wyjściu: następny). Może wyrzucać; wyrzucony nie wraca do tego pokoju.
* Zerwane połączenie: miejsce czeka 30 s (`allowReconnection`), klient sam wraca (`hello` z `resync`).

## Protokół

Pokój Colyseus `wn` (`joinOrCreate("wn", {worldId, token})`, jeden pokój na grę dopóki są miejsca):

* serwer -> klient: `hello {me:{id,name}, coins, players:[{id,name,state}], badges, room, resync?}`, `room {room}`, `correct {x,y,seq,reason,absolute}`, `join`, `leave`, `state {id,state}`,
  `msg {name,data}`, `chat {from,text,system?}`, `coins {coins,added,capped?}`, `badge {...}`, `kicked {reason}`.
* klient -> serwer: `kick {id}` (gospodarz), `state {...}`, `msg {name,data}`, `chat "tekst"`.

Między stroną Predatora a silnikiem w ramce (ten sam origin, `postMessage`, `{wn:1,type,payload}`; most: `engine2d/web/wn-host.js`):
`net-in` (strona -> gra: `hello|join|leave|state|msg|room|correct|disconnected` jako JSON) i `net-out` (gra -> strona: `msg|state`).
Silnik nie zna transportu: `runtime::NetHost` (`engine2d/include/wn/runtime.h`) implementują odtwarzacz (wiadomości do strony),
serwer WASM (polecenia do Node) i testy (pętla zwrotna).

Polecenia serwera gry dla platformy (`WnGameServer` -> `WnRoom.platformCall`): `coins`, `badge`, `player_data`, `global_data`, `score`, `kick`, `chat`.

## Testy

* Przeglądarka (`node scripts/e2e/engine2d-lobby.mjs`): prywatny pokój (PC i telefon), oszust, powrót po zerwaniu, wyrzucenie.

* C++ (`engine2d/tests/runtime/test_net.cpp`): serwer i dwóch klientów w jednym procesie - nagrody tylko z serwera, klient dostaje błąd,
  zakresy, replikacja i interpolacja stanu, zdarzenia dołączenia/wyjścia, dane gracza, limit rozmiaru wiadomości.
* Node (`server/src/wnServer.test.ts`): prawdziwy moduł WASM - przyznawanie nagród, próby oszustwa, dane, błędy startu.
* Serwer (`server/src/api.test.ts`, „gry Waternelo w sieci”): dwóch klientów Colyseus - ten sam pokój, replikacja i czyszczenie stanu,
  nagrody, fałszywe polecenia, odznaka tylko raz, dzienny limit monet, wyniki, czat, zapis danych po wyjściu, odrzucanie gier
  bez trybu sieciowego i niepublikowanych.
* Przeglądarka (`node scripts/e2e/engine2d-multiplayer.mjs`): dwie prawdziwe przeglądarki w jednej grze, ruch jednej widoczny u drugiej,
  moneta zebrana przez gracza daje nagrodę, wynik i odznakę na serwerze.

## Ograniczenia obecnej wersji

* Jedna instancja serwera gry na pokój (moduł WASM ~2,4 MB, kilkadziesiąt MB pamięci) - dla kilkudziesięciu równoczesnych pokoi to wystarczy;
  przy większej skali pokoje trzeba rozłożyć na procesy.
* Serwer nie symuluje ruchu (patrz „Kontrola ruchu”).
* Brak głosu (WebRTC) w grach Waternelo.
