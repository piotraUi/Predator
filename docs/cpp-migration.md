# Predator: plan migracji serwera (potem klienta) na C++ / C++ migration plan

## Podsumowanie po polsku (15 linii)

1. Decyzja jest podjeta: przepisujemy po kawalku, serwer pierwszy, klient pozniej. Ten plan jest oparty na prawdziwym kodzie (server ~13,8 tys. linii TS, shared ~27 tys. linii bez demos/blueprints, client ~64 tys. linii).
2. Zasada nadrzedna: wzorzec "strangler" - kazdy kawalek C++ dziala obok TypeScriptu, za flaga, z automatycznym powrotem do TS. Gra nigdy nie jest wylaczona.
3. Colyseus nie ma serwera C++. Na poczatku zostaje cienka brama Node (WebSocket, pokoje, auth), a C++ dostaje logike jako moduly (WASM w Node albo proces lokalny). Wlasny protokol WebSocket dopiero w fazie 4.
4. Jeden rdzen C++ (fizyka, format swiata, symulacja, host Lua) kompilowany natywnie na serwer i do WASM na klienta - dokladnie ten trik, ktory silnik 2D (engine2d) juz robi. Warstwy DOM (UI, Studio, ~16 tys. linii Studio + UI) zostaja w TS na zawsze.
5. Testy zgodnosci: nagrywamy wejscia/wyjscia TS (golden files) i porownujemy z C++ bit w bit (albo z tolerancja dla floatow). Bez zielonych testow zgodnosci kawalek nie wchodzi na produkcje.
6. Na tej maszynie jest: MSYS2 g++ 15.2, cmake 4.4, ninja, emsdk (~/emsdk), a w MSYS2 naglowki sqlite3, lua 5.4, zstd, openssl, curl, boost. Nic nie trzeba pobierac na start, ale do repo trzeba je "zvendorowac" (skopiowac zrodla) - lista na dole do akceptacji.
7. Rekomendowana kolejnosc pierwszych 3 kawalkow: (1) walidacja/kompresja paczek (wnPack, pngSheet, deflate, hash) jako biblioteka C++ - male, czyste, latwe do testow; (2) natywny serwer Waternelo (headless) jako proces zamiast WASM w Node; (3) rdzen fizyki i formatu swiata wspolny z klientem WASM.
8. Uczciwie: wydajnosc to NIE jest powod. Serwer jest waski na I/O, SQLite i zewnetrznych AI, nie na CPU. Zysk z C++ w pierwszych kawalkach jest zerowy lub ujemny (wiecej kodu, wolniejsze zmiany). Realny zysk: jedna implementacja zamiast dwoch (TS + C++ silnik 2D), deterministyczna symulacja, mniej RAM na pokoj, jeden binarny serwer.
9. Najwieksze ryzyka: Colyseus/transport, Lua (fengari vs natywna Lua - roznice semantyki), dryf miedzy TS a C++ podczas rownoleglego rozwoju, koszt (rzedu 12-24 osobo-miesiecy calosc), regresje w grze produkcyjnej.
10. SQLite: baza zostaje w tym samym pliku i schemacie (WAL). Zadnej migracji danych w pierwszych kawalkach - C++ czyta/pisze ten sam plik. Migracje schematu tylko "dodaj kolumne", nigdy niszczace.
11. Punkt decyzyjny (go/no-go) po kawalku 1 i 2: czas pracy vs plan, 0 rozbieznosci w testach zgodnosci, brak spadku stabilnosci, rozmiar/czas builda, koszt utrzymania dwoch toolchainow (Node + C++ + emsdk). Kryteria liczbowe w sekcji 8.
12. Nie ruszamy engine2d/ (rownolegly agent). Nie robimy zmian w kodzie - ten dokument to tylko plan.
13. Klient (Apex 3D, Babylon, Studio, Capacitor, Electron) to osobna, pozniejsza faza; wiekszosc tego to DOM/WebGL i zostaje TS. Do C++/WASM przechodza tylko: fizyka, symulacja, parsery/importery, host Lua.
14. Do akceptacji (pobieranie): SQLite amalgamation, Lua 5.4 zrodla, zstd, (opcjonalnie) uWebSockets/IXWebSocket + zlib + mbedTLS, nlohmann/json lub wlasny json z engine2d. Lista w sekcji 6.
15. Dokument jest po angielsku ponizej; w razie watpliwosci pytaj o konkretna sekcje.

---

## 0. Scope and honesty

* Hard facts used below come from the repo at commit `69acbb1` + working tree. Line counts are `wc -l` of `.ts` files.
* This is a plan, not a commitment. Realistic total effort for "everything" is 12-24 person-months for one experienced C++ developer plus parity testing; the server alone is roughly a third of it. Estimates below are order-of-magnitude.
* Performance is NOT a reason to migrate. See section 5 for per-piece benefit, several of which are zero or negative.

## 1. Inventory

### 1.1 Server (`server/src`, 13,781 lines incl. tests; Node >= 22, `node:sqlite` built in, no native addon)

npm runtime deps: `colyseus`, `@colyseus/ws-transport`, `express`, `compression`, `cors`, `fflate`, `fengari`, `@dimforge/rapier3d-compat` (WASM), `tsx`. Node built-ins used: `node:sqlite`, `crypto`, `zlib`, `fs`, `child_process`, `http`, `stream`, `module` (loads engine2d WASM).

| Module | Lines | Responsibility | External deps | Pulls from shared/ |
|---|---|---|---|---|
| `rooms/WorldRoom.ts` | 956 | 3D/2D game room: Colyseus lifecycle, ~20 message types, ticks `GameSim` at TICK_MS, bots, duels, battle, bans, reports, WebRTC signalling relay, coin payout | colyseus | catalog, chatFilter, cheats, places, sim/{gameSim,sim2d,animeDuel,bigBattle}, types, world |
| `rooms/WnRoom.ts` | 295 | Room hosting a Waternelo (engine2d) game headless via WASM | colyseus, engine2d wasm | chatFilter, types, world |
| `rooms/StudioRoom.ts` | 169 | Collaborative 2D Studio editing | colyseus | collab2d, types, world |
| `api.ts` | 852 | REST: worlds CRUD, publish, votes, friends, skins, saves, thumbnails, game data, plugins, purchases (54 routes) | express | catalog, chatFilter, demos/blocks, htmlGame, rig, types, ugcCloth, ugcItem, world, world2d |
| `admin.ts` | 636 | Admin panel API: users, bans, servers, updates, AI settings (62 routes) | express | catalog |
| `db.ts` | 788 | Schema (18+ tables, `CREATE IF NOT EXISTS` + `PRAGMA table_info` / `ALTER TABLE ADD COLUMN` migrations), all queries | node:sqlite (WAL) | catalog, types |
| `moderation.ts` | 848 | Text/image/game moderation (rules + Gemini), reports, auto-actions | gemini | htmlGame, types |
| `socialApi.ts` / `social.ts` / `presence.ts` / `live.ts` | 500/397/68/74 | Friends, messages, presence, live list | express | catalog, chatFilter, types, world |
| `ugc.ts`, `ugcItems.ts`, `roblox.ts`, `robloxCore.ts`, `pngSheet.ts` | 355/354/269/466/163 | UGC upload/moderation, Roblox-style items, PNG sheet parsing | express, `zlib`, crypto | ugcCloth, ugcItem, chatFilter |
| `media.ts` | 300 | Uploaded images/audio storage and serving | express, fs | - |
| `films.ts`, `downloads.ts`, `appUpdate.ts`, `skills.ts` | 339/113/55/77 | Video files (range requests), installer downloads, app-update bundle (fflate), skills zip | express, fflate, zlib | video, version |
| `gemini.ts`, `localLlm.ts`, `assistant.ts`, `claudeCode.ts` | 356/109/157/442 | AI providers (HTTP to Gemini, local LLM, Claude Code CLI via `child_process`), assistant tool loop | fetch, spawn | ai/* |
| `bigBattle.ts`, `gutokid.ts`, `predatorBot.ts`, `unknownBot.ts`, `predatorAccount.ts` | 338/316/444/179/65 | Bots, special events, scripted NPC accounts | colyseus | sim/bigBattle, demos, catalog |
| `wnServer.ts`, `wnPack.ts` | 144/143 | Load `waternelo-server.wasm`, pack validation | node:module | wnGame, world, types |
| `maintenance.ts`, `config.ts`, `auth.ts`, `settings.ts`, `creators.ts`, `kick.ts`, `body.ts` | 140/32/60/17/25/7/5 | Backups/cleanup, config, token sessions, settings KV | crypto | - |
| `index.ts` | 315 | Wiring: Express, Colyseus `define("world"/"private"/"studio"/"wn"/"lobby")`, static client, seeding demo worlds | all | many demos |

Tests: about 388 `it/test` cases across `server/src/*.test.ts` and `shared/**/*.test.ts` (`tsx --test`). These are the seed of the parity suite.

### 1.2 Shared (`shared/`, about 27k lines excl. demos/blueprints/tests; 51.7k with them)

| Group | Files (lines) | Used by | C++ suitability |
|---|---|---|---|
| Simulation | `sim/gameSim.ts` 2805, `sim2d.ts` 1149, `bigBattle.ts` 1027, `voxelSim.ts` 744, `worldRuin.ts` 720, `miningSim.ts` 486, `animeDuel.ts` 394 | server (WorldRoom); client parts: sim2d, gameSim (3), worldRuin | Heavy logic, tied to Lua scripts and GUI runtime. Large, port last |
| Physics | `physics.ts` 783 (character `stepBody`, `CollisionWorld`, raycast), `physics2d.ts` 497, `rigid.ts` 529 (uses Rapier WASM), `ragdoll*.ts`, `flight.ts`, `terrain.ts`, `voxel.ts`, `blockGrid.ts`, `csg.ts` | both (client uses physics.ts for prediction in `apexPlay.ts`, `game/play.ts`) | Best candidate: pure numeric, deterministic, shared by both |
| World/format | `world.ts` 675, `world2d.ts` 409, `types.ts` 803, `types2d.ts`, `gamefile.ts`, `wnGame.ts`, `htmlGame.ts`, `catalog.ts` 582, `places.ts` | both | Parsers/validators: good candidates. `types.ts` is imported 111x by the client - it is the contract |
| Scripting | `scripting/lua.ts` 821, `roblox.ts` 812, `objects.ts` 486, `luau.ts` 521 (Luau-to-Lua transpile), `luaHelp.ts` | server (all game scripts), client (5 files: client scripts, Studio) | Hard part. `fengari` = Lua 5.3 in JS |
| GUI | `gui.ts` 640, `guiTree.ts` 467, `guiComponents.ts`, `guiBuild`, `guiStyle`, `guiThemes`, `guiLint`, `guiMigrate`, `surfaceGui` | server (GuiRuntime) + client render | Data model + layout math portable; rendering is DOM, stays TS |
| Import | `import/rbxlx.ts` 712, `gdevelop.ts` 440, `obj`, `upgrades.ts` | client Studio + scripts, server upgrades | Easy to port (pure parsers), low value |
| Anim/rig | `anim.ts`, `rig.ts`, `toolAnim.ts` 713, `animePack.ts` | client mostly (rig 22 imports), some server | Client-side; port only if WASM client |
| AI | `ai/*` (assistantTools 765, prompts, localFormat) | server + client Studio | Prompt/JSON glue; keep TS |
| Moderation text | `chatFilter.ts` 217, `cheats.ts` | both | Small, pure, easy |
| Demos/blueprints | `demos/*` (about 20k lines), `blueprints/*` | server seeding, client | Data generators; keep TS (build-time export to JSON is the cheaper path) |

Client for scale: 64.5k lines TS (`apex` 13.9k, `studio` 16.1k, `ui` 9.2k, rest game/net/wn/studio2d). It consumes `shared/types` (111 imports), `catalog` (32), `rig` (22), `world` (18), `terrain`/`physics` (14 each).

### 1.3 Already in C++: `engine2d/` (83k lines C++)

Own JSON (`core/json.cpp`), deflate (`core/deflate.cpp`), PNG (`core/png.cpp`), pack format (`core/pack.cpp`), WaterScript VM (`script/*`, own language, not Lua), 2D physics (`runtime/physics.cpp`), net (`runtime/net.cpp`), MCP HTTP server (`mcp/http_server.cpp`), platform web/win32, Emscripten build via `scripts/build-engine2d.ps1` into `waternelo-{editor,player,server}.wasm`. Nothing third-party is vendored (no `third_party/`; fonts are embedded as `fontdata_*.cpp`). This is the proof that the "one C++ core -> native + WASM" model works in this repo, and a free source of reusable pieces (json, deflate, png, pack).

### 1.4 This machine (checked, nothing installed)

| Tool | Status |
|---|---|
| g++ (MSYS2 mingw64) | 15.2.0 present (`C:\msys64\mingw64\bin`) |
| cmake | 4.4.4 present; ninja present |
| emsdk | present in `%USERPROFILE%\emsdk` (has `upstream`, `emscripten`); `emcc` not on PATH, used through `emsdk_env.bat` |
| MSYS2 dev headers/libs | sqlite3.h, lua.h (5.4) + lua54.dll, zstd, openssl, libcurl, boost headers present as MSYS2 packages |
| Linux target | VM uses `start-server.sh`/`setup-linux-server.sh`; a Linux build toolchain on the VM is NOT verified here |

MSYS2 packages are fine for experiments but NOT for production: the VM and the Windows installer need self-contained binaries, so sources must be vendored (section 6).

## 2. Hard constraints and options

### 2.1 Transport (Colyseus has no C++ server)

Current wire: Colyseus rooms over `@colyseus/ws-transport`, named messages with msgpack payloads (`onMessage("buy")`, `client.send("chat", ...)`, `broadcast`). Matchmaking via `filterBy`. Client lib: `colyseus.js` in 5 client files. The sim already talks to the room through a small interface (`t.send(sid,type,msg)`, `t.broadcast`) - a clean seam.

| Option | What | Pros | Cons |
|---|---|---|---|
| A. Node gateway stays (recommended first) | Node keeps Colyseus/Express/auth; C++ runs logic as WASM module in Node or as a local child process over stdio/Unix socket/localhost | Zero client change; strangler-friendly; per-piece rollout | Node stays a runtime dependency; IPC overhead; two languages |
| B. Colyseus-compatible protocol in C++ | Re-implement handshake (HTTP matchmake `/matchmake/joinOrCreate/...`, seat reservation), WS framing, msgpack, room state/patches | Existing client unchanged; no Node | Reverse-engineering a protocol versioned with 0.16.x; Schema state sync is not used here (messages only) which helps; real risk of subtle incompatibility; about 3-6 weeks |
| C. Own WebSocket protocol + thin client lib | Define a simple binary/JSON protocol, write `predator-net.ts` replacing colyseus.js in 5 files, C++ server with a WS library | Cleanest end state, smaller client bundle, fully controlled | Client + server change together; must keep Colyseus path alive during transition (dual transport) |

Recommendation: A through phases 1-3; do C (not B) in phase 4 behind a dual-stack server (old clients keep Colyseus via the Node gateway; new clients, incl. Capacitor/Electron after the next app update, use the new protocol). B only if C proves impractical. Note app updates ship via the `appUpdate` bundle, so old clients exist for a while - versioned `v` option in `onAuth` already exists and can gate this.

### 2.2 Lua scripting

Today: `fengari` (Lua 5.3 interpreter in JS) runs game scripts server-side (`shared/scripting/lua.ts` 821 + `roblox.ts` 812 + `objects.ts` 486 + `luau.ts` 521 transpiler of Luau syntax to Lua) and also on the client for client scripts / Studio test.

Options: (1) native Lua 5.4 (or 5.3 for semantic parity) on the server; (2) the same Lua C source compiled to WASM for the client; (3) keep fengari until the end.

Risks: fengari is Lua 5.3: integer/float division, `%` and string<->number coercion differ from 5.4; `string.pack`, `utf8` exist in both but edge cases differ; error message texts differ (tests and AI "fix the error" loop depend on messages and line numbers). Recommendation: vendor Lua **5.3.6** first to get byte-for-byte semantic parity with fengari, switch to 5.4 only as a separate, later, deliberate change. Sandbox (instruction budget, memory limit, no `os/io/debug`) must be re-implemented with `lua_sethook` and a custom allocator. Performance: native Lua is roughly 10-30x faster than fengari; but scripts are not currently a measured bottleneck - benefit is mostly headroom per server.

The scripting host (bindings from Lua to the sim: `Players`, `Workspace` parts, GUI, DataStore-like API, ~2k lines of glue) is the real cost, not Lua itself. It cannot be ported before the sim state it manipulates (parts, players, GUI runtime) exists in C++. Hence scripting is tied to sim core and comes late.

### 2.3 One core, native + WASM (client prediction/replay)

Shape: `core/` static library (no OS calls): world format, physics (character `stepBody`, `CollisionWorld`, raycasts, terrain, voxel), deterministic sim, Lua host interface. Built twice: native (server) and `emcc` (WASM, `-sMODULARIZE`, same as `waternelo-server`) for the client. TS side loads the WASM and calls a narrow C ABI (flat structs in linear memory / JSON for rare calls). Same trick engine2d already uses.

Determinism requirements (for prediction/replay to match): same float behaviour in native x86-64 and WASM (WASM is strictly IEEE 754 f32/f64, no fused multiply-add; GCC on x86-64 may contract to FMA with `-march=native` or `-ffp-contract=fast` -> must use `-ffp-contract=off`, no `-ffast-math`, avoid `sin/cos` libm differences: use own or shared implementations of trig). Use f64 as TS does (JS numbers are f64) to maintain parity with existing TS outputs. This is the single most important engineering rule for the project.

Rapier: `rigid.ts` uses `@dimforge/rapier3d-compat` (Rust->WASM). A C++ version would have to use another engine (Jolt/Bullet) or keep Rapier WASM; results will not match - treat `rigid.ts` as "keep as-is" or accept behavioural change.

### 2.4 What cannot move to C++

DOM-based UI (`client/src/ui` 9.2k, `studio` 16.1k lines), Babylon/Apex WebGL rendering glue, Capacitor/Electron shells, input handling, Studio panels. Browser APIs (DOM, WebGL, WebAudio, WebRTC) are only reachable from JS. They stay TS; the C++ story for the client is "WASM core library called from TS". A full-C++ client with its own renderer (like engine2d's editor, which draws its own UI to a canvas) is possible but is a second project (rewrite of Apex, Studio, all GUI) of larger scale than everything else combined - recommended NOT to plan it now. Go/no-go on that later, after the server phases.

### 2.5 HTTP, auth, DB, files, ops

| Area | Current | C++ options | Note |
|---|---|---|---|
| HTTP API | Express, 180+ routes (api 54, admin 62, socialApi 25, others) | After phase 4: C++ HTTP lib (see section 6). Until then Express stays, and calls C++ for logic | Port route by route; most routes are SQL + JSON glue - low CPU, high volume of code |
| Auth/sessions | `auth.ts` 60 lines, token in `sessions` table, `crypto` | Trivial in C++ (SHA-256/HMAC from vendored lib) | Must keep token format and hash so existing sessions stay valid |
| SQLite | `node:sqlite` (DatabaseSync), WAL, ~20 tables, migrations by `PRAGMA table_info` + `ALTER TABLE ADD COLUMN`; `data/` is 416 MB | SQLite amalgamation, same file | No format change; both implementations can open the same WAL DB concurrently (SQLite supports multi-process WAL) - this enables the strangler approach for the data layer |
| Moderation | rules + Gemini over HTTPS; image checks via `pngSheet` | Needs HTTPS client (TLS lib or libcurl) | Network-bound, no CPU gain |
| Admin | 62 routes + updates | Last | Mostly forms of SQL |
| File serving | static client, media, films with range requests, downloads | HTTP lib with sendfile/range | Perf gain only if the lib is good; Caddy or the Node gateway can keep this |
| App-update bundle | fflate zip of client files | zlib/miniz or existing `deflate.cpp` | Small |
| Backups | `maintenance.ts` (copy DB, cleanup) | `sqlite3_backup_*` API | Small |
| AI providers | Gemini, local LLM, `claude` CLI via spawn | libcurl or TLS+HTTP client; `posix_spawn`/CreateProcess | No CPU benefit; recommended to keep in TS until the very end, or as separate Node microservice for good |
| Deploy | `start-server.sh` loops `npm install; npm run build; npm start` and restarts on exit code 75 / `.restart` flag; Windows side similar via admin "Update" | Must additionally build C++ (cmake+compiler on server, or ship prebuilt per-platform binaries) | Prebuilt binaries in releases are strongly preferred over building on the VM. Supervisor semantics (exit 75 = restart) must be preserved by the C++ binary too |

## 3. Migration strategy (strangler, never break the running game)

Principles:

1. TS stays the source of truth until a C++ piece has passed its parity gate AND served real traffic under a flag.
2. Every piece has: an interface, a parity suite, a rollout flag, a fallback.
3. One piece in flight at a time on the server (plus the prep work for the next); no big-bang.

### 3.1 Interface types per piece

| Interface | When | Example |
|---|---|---|
| WASM module loaded in Node (like `waternelo-server.wasm` today) | Pure functions, in-process, no threads | pack validation, deflate, chat filter, world validate |
| Local child process, line/length-prefixed JSON or msgpack over stdio / localhost socket | Stateful or long-running or needing native threads / files / SQLite | native Waternelo server, later "sim host" |
| Native Node addon (N-API) | Avoid: ABI/build pain on Windows + VM, and it ties C++ to Node forever | not used |
| Direct (C++ owns the port) | Phase 4 only | HTTP/WS front |

### 3.2 Parity tests

* Golden files: record inputs and outputs from the TS implementation (a one-off recorder script per piece, run with `tsx`, outputs committed under `tests/golden/<piece>/`). The C++ test runner (ctest) replays inputs and diffs outputs. TS tests continue to run unchanged.
* Differential tests: run TS and C++ side-by-side on randomized inputs (fuzz seeds fixed and logged) in CI-like script `npm run test:parity`; any diff = failure with minimal repro.
* For floats: define tolerance per piece (exact for integer/string/hash/compression-decoded output; <= 1e-9 relative for f64 physics when compiled with `-ffp-contract=off`; exact is possible and preferred for the same operation order).
* For compression: compare decoded content, not compressed bytes (deflate output may differ).
* For sim: record full session inputs (`GameSim` input frames + RNG seed) and compare state hashes per tick. This needs the sim to be seedable - check `Math.random` use first (prerequisite task for the sim phase).
* Existing ~388 tests are the baseline of expected behaviour and should be reused as "test vectors".

### 3.3 Rollout flags and fallback

* Flags live in the `settings` table (`settings.ts` KV) plus env var override, e.g. `cpp.wnserver=off|shadow|on`. Admin panel already has settings UI.
* Modes: `off` (TS only), `shadow` (run both, return TS, log diffs), `on` (return C++), with automatic fallback to TS on C++ crash/timeout/exception and a counter that sets `off` after N failures per hour.
* Shadow mode is only feasible for pure functions; for rooms use canary per world id (a list of world ids that use the native server).
* Each piece ships a kill switch and is removed from TS only after 2+ weeks in `on` without fallback events.

### 3.4 Data migration rules (SQLite)

* No schema change as part of a port. The C++ code reads and writes the existing `predator.db` (WAL, `foreign_keys=ON`).
* Migrations stay additive (`ADD COLUMN ... DEFAULT`), idempotent, and written in ONE place only: whichever implementation owns the DB layer at that time (TS until the data-layer piece is switched). Replace the `PRAGMA table_info` ad hoc approach with a `schema_version` table when the data layer is ported; the first version number = current schema (detected).
* Never both TS and C++ run migrations; the owner runs them at start, the other opens read-compatible.
* Before enabling a data-layer piece: backup the DB file (`.backup` API) and test on a copy of production `data/` (416 MB now).
* JSON columns (world data, saves) keep their exact JSON text format; C++ JSON writer must not change key order or number formatting in stored documents it merely passes through (use "store as received" for opaque blobs).

## 4. Proposed order of pieces

Effort: S = about 1-2 weeks, M = 3-6 weeks, L = 2-4 months, XL = 4+ months (single developer, including parity tests). Benefit column is honest.

| # | Piece | Scope | Why this position | Risk | Test strategy | Effort | Benefit | Depends on |
|---|---|---|---|---|---|---|---|---|
| 0 | Build foundation | `cpp/` dir (separate from `engine2d/`, can later share its json/deflate/png), CMake presets (native + emscripten), CI-ish script `scripts/build-cpp.ps1`, vendoring of deps, `npm run test:cpp`, parity harness skeleton, flags in settings | Everything else needs it; low risk | Low | Build both targets in clean checkout | S | None directly; enabler | approval of downloads (section 6) |
| 1 | Pack/format validation + compression library (`wnPack`, `wnGame` validation, `pngSheet` + deflate/inflate, `sourceHash`, chat filter, `htmlGame` sanitizer) | Pure functions as one WASM module in Node (and native lib) | Smallest meaningful slice: pure, deterministic, easy golden tests, first contact with toolchain + flags + fallback; reuses engine2d `deflate/png/json/pack` code | Low | Golden files from existing tests (`wnPack.test.ts`, `pngSheet.test.ts`, `chatFilter.test.ts`, `htmlGame.test.ts`) + corpus of real uploaded packs/PNGs from `data/` | S-M | Zero to slightly negative speed (WASM call overhead); gain = one implementation shared with engine2d, rejects hostile files in safer language? (not really - C++ is less memory-safe than TS; fuzzing required) | 0 |
| 2 | Native Waternelo server as child process (`WnRoom` stops using WASM-in-Node; spawns `waternelo-server` native binary per game or one multiplexed process) | `engine2d/src/cli/server_main.cpp` already exists as WASM target; add native target and stdio JSON protocol | Code already exists in C++ and is already isolated behind `WnServerHooks`; strictest isolation (crash = one room, can kill by timeout - impossible with WASM in-process infinite loop); natural first stateful piece | Medium: process mgmt, Windows vs Linux, a crash/timeouts policy. Dependency on engine2d, which another agent is editing -> coordinate by consuming only the built CLI, not editing sources | `server/src/wnServer.test.ts` + `docs/engine2d-net.md` protocol; replay recorded sessions in both modes; soak test with N rooms | M | Moderate: CPU isolation, hard kill of runaway scripts, less memory than a WASM instance per room (to be measured); no player-visible change | 0 |
| 3 | Shared physics/world core -> native lib + WASM for client (`physics.ts` stepBody/CollisionWorld/raycast, `terrain`, `voxel`, `blockGrid`, `world.ts` parse/validate, `physics2d`) | Same C++ compiled twice; TS wrapper with the same exported function signatures so callers don't change | The biggest "one implementation" payoff; prerequisite for sim and Lua host; forces determinism rules early; client prediction already uses `shared/physics.ts` so the WASM client gets tested immediately | Medium-high: float determinism, marshalling cost per call (character step at 60 Hz x players is fine; per-part raycasts need batch API), hot-path allocations | Differential fuzz of `stepBody` over recorded input traces (from client play sessions + sim tests), state hash per step; golden raycast sets | L | Speed neutral or negative if called per-step across the JS/WASM boundary with small payloads; gain: determinism guarantee, one source for server+client | 0, 1 |
| 4 | SQLite data layer (`db.ts` queries -> C++ lib) | Typed repository layer; Node calls it via child process or WASM-with-SQLite | Required before any C++ HTTP/room code; but also low value on its own | Medium: data-loss/regression, concurrency between two writers during transition, WASM SQLite needs file access (WASI/NODEFS) -> prefer child-process model | Run on a copy of production DB; query-level golden tests; write-path shadow to a scratch DB and compare dumps | M-L | Negative in the interim (extra IPC hop); `node:sqlite` is already native speed | 0, 2 (IPC infra) |
| 5 | Moderation + asset/media pipeline (image sniffing/resizing, UGC checks, `ugc*`, `robloxCore`, `media`) | CPU-ish image work + rules; AI calls stay TS | Real CPU work (images) lives here; clear inputs/outputs | Medium (image decoders = attack surface, needs fuzzing) | Corpus of uploaded assets, golden decode/validation results | M | Small positive for image-heavy paths | 1 |
| 6 | Lua host (native Lua 5.3 + sandbox + bindings) with fengari-compatible API for the TS sim | Lua VM in the C++ core; at first exposed to TS sim through a narrow ABI (execute chunk, call function, host callbacks) | Needed before sim can leave TS; can ship early as a drop-in engine behind the existing `lua.ts` interface | High: semantics, error messages, sandbox, GC/memory limits, callbacks crossing the boundary | Run all existing script tests (`luau.test.ts`, sim tests with Lua) on both engines; error-message golden set; instruction-limit tests | L | Real speed gain (10-30x) for script-heavy games; otherwise none | 0, 3 |
| 7 | Sim core: `gameSim`, `sim2d`, `bigBattle`, `voxelSim`, `worldRuin`, `miningSim`, `animeDuel`, GUI runtime, shop | Port the authoritative simulation into C++ with the room transport abstract (`send/broadcast`) | Core of the server; only after physics + Lua exist; largest block | Very high: 2805-line `gameSim.ts` has implicit behaviours; RNG; ordering of messages; players must not notice | Session recording/replay with per-tick state hash; message-stream diff (names, payload JSON equal); canary worlds | XL | Memory/CPU per room down; enables running many rooms per box; deterministic server+client sim | 3, 6 |
| 8 | Room/transport layer (own WS protocol, dual-stack with Colyseus gateway) + thin client net lib | Phase 4 of the transport plan (option C) | Only after logic is in C++ - otherwise C++ transport has nothing to talk to | High: client change on 5 files, mobile app update cycle | Protocol conformance tests, load test, both stacks in parallel | L | Removes Node from the hot path | 7 |
| 9 | HTTP API + auth + admin + files + app update (route by route) | Replace Express | Last server piece; mechanical, huge in count | Medium (volume) | Black-box API tests: the existing `api.test.ts` (749 lines) run against both servers; contract tests per route | L | None for users; ops: one binary (still need Node for AI/claude-code glue unless ported) | 4, 8 |
| 10 | Client WASM core adoption (physics/sim from pieces 3, 7 used in `apexPlay`, `game/play`) | Swap TS imports to WASM wrappers | Follows naturally; client prediction uses same core as server | Medium | Existing client tests + e2e (`scripts/e2e`) | M | Determinism; bundle size may go up or down | 3, 7 |
| 11 | Client rendering/UI in C++ | Not planned (see 2.4) | - | - | - | XXL | Likely negative | decision after 10 |

AI providers (`gemini`, `localLlm`, `assistant`, `claudeCode`), demos/blueprints (about 20k lines of generators), and Studio/Apex/DOM UI: stay in TypeScript. Demos should be exported to JSON at build time if the C++ server needs the data (no need to port generators).

### Recommended first three

1. Piece 0 + 1 together (foundation + pack/format/compression library). Rationale: lowest risk, exercises toolchain, parity harness, flags, fallback, WASM + native from one source, reuses engine2d code, and its failure costs almost nothing.
2. Piece 2 (native Waternelo server as a child process). Rationale: code is already C++, strict isolation benefit (hard kill of runaway scripts, which WASM-in-Node cannot do), establishes the IPC pattern needed by every later stateful piece. Must not edit `engine2d/` while the other agent works there: only add a build target in `cpp/` or request that agent add a native `server_main` target.
3. Piece 3 (physics/world core compiled native + WASM). Rationale: this is where the "one core" promise is either proven or killed; it determines whether the later sim port is viable (determinism, marshalling cost). Do it before investing in anything else large.

## 5. Where benefit is zero or negative (be honest)

* Performance: the server is bound by I/O, SQLite, outbound AI requests and per-room JS GC, not CPU. A 3D room at TICK_MS with few players is cheap in Node. Expect no user-visible speedup from pieces 1, 4, 8, 9. Piece 6 (Lua) and 7 (sim) may give per-room capacity gains but this has not been measured - measure first (section 8).
* Safety: C++ gives up memory safety versus TS; every parser of untrusted input (pack, PNG, JSON, rbxlx) becomes an attack surface. Mitigation: fuzzing (libFuzzer/AFL via clang already in MSYS2 clang64?), sanitizers (ASan/UBSan) in CI, running native pieces as child processes with limits.
* Velocity: the product still evolves quickly in TS (new games, demos, GUI). During migration every sim/physics change must land in both implementations or be frozen - this is the biggest hidden cost. Rule: freeze TS behaviour of a piece once its port starts (bugfix only, mirrored).
* Ops: two toolchains (Node + C++ + emsdk), prebuilt binaries per platform (Windows x64, Linux x64 for the VM, maybe arm64), bigger release pipeline.
* Positive ones: single shared implementation with engine2d (json/deflate/png/pack), hard isolation of untrusted game scripts, deterministic prediction, lower memory per room at scale, potential removal of Node/`npm install` from the VM at the very end (simpler `start-server.sh`).

## 6. Toolchain and dependencies (nothing downloaded now)

Build: CMake + Ninja + g++ 15.2 (MSYS2) are present; Emscripten via `~/emsdk` is present. For the Linux VM: need cmake, ninja or make, g++/clang, on the VM (or cross-built / built in CI and shipped as prebuilt binaries - preferred). Compiler flags rule: `-ffp-contract=off`, no `-ffast-math`, `-fno-exceptions` optional, `-fsanitize` builds for tests.

Already vendored in engine2d (can be reused, no download): JSON (`core/json.cpp`), deflate/inflate (`core/deflate.cpp`), PNG (`core/png.cpp`), pack format (`core/pack.cpp`), WaterScript VM, HTTP for MCP (`mcp/http_server.cpp`, minimal). NOT present anywhere in the repo: Lua, SQLite, zstd, TLS, WebSocket, msgpack, any test framework (engine2d uses its own test runner under `engine2d/tests`).

Available on this machine only as MSYS2 packages (headers + DLLs; fine for local experiments, not shippable): sqlite3, Lua 5.4, zstd, OpenSSL, libcurl, boost. Do NOT link production builds against MSYS2 DLLs.

Items that would have to be vendored (downloaded as source, to be approved by the user), with phase needing each:

| Dependency | Why | Version suggestion | License | Phase |
|---|---|---|---|---|
| SQLite amalgamation (`sqlite3.c/.h`, 1 file) | data layer | current 3.4x/3.5x | public domain | piece 4 (local experiments can use MSYS2 header now) |
| Lua 5.3.6 source (about 30 .c files) | script host with fengari parity (later optional 5.4) | 5.3.6 | MIT | piece 6 |
| zlib or miniz (or reuse engine2d deflate) | compression, zip for app update, PNG | miniz 3.x or zlib 1.3 | MIT/zlib | piece 1 (may be unnecessary) |
| zstd | optional, better compression of saves/backups | 1.5.x | BSD | optional |
| JSON library: reuse engine2d `core/json.cpp`, or nlohmann/json (single header) | API bodies, messages | 3.11.x | MIT | 0 / 9 |
| msgpack-c (header only) or small own encoder | Colyseus-compatible messages (option B only) | 6.x | Boost | only if option B |
| WebSocket + HTTP server: uWebSockets + uSockets, or Boost.Beast, or libwebsockets, or IXWebSocket | transport + HTTP | choose at piece 8 | Apache-2/Boost/MIT | piece 8-9 |
| TLS: mbedTLS or BoringSSL/OpenSSL | HTTPS to AI providers, optional TLS termination (Caddy is already installed on this machine and can terminate TLS instead) | mbedTLS 3.6 LTS | Apache-2 | piece 9 (can be avoided if Caddy/Node does TLS and AI calls stay in TS) |
| libcurl | outbound HTTPS | 8.x | curl | only if AI/moderation ported |
| Test framework: doctest or Catch2 (single header) | C++ unit tests | doctest 2.4 | MIT | piece 0 (or reuse engine2d runner) |
| Jolt or Bullet | only if we decide to replace Rapier for `rigid.ts` | - | MIT/zlib | not planned |

Vendoring method: copy exact source snapshots into `cpp/third_party/<name>-<version>/` with a `VERSION` file and checksum, committed to the repo (no submodules, no FetchContent at build time, so builds work offline and are reproducible). Minimum to start pieces 0-3: nothing (reuse engine2d code + doctest-free test runner); to start piece 4: SQLite; piece 6: Lua.

Deployment: release job builds prebuilt binaries (win-x64, linux-x64) and `scripts` publish them next to the client bundle; `start-server.sh` and the Windows updater download/verify them, fall back to TS when the binary is missing or the self-test (run at startup against a golden vector) fails. The restart protocol (exit code 75 / `.restart` flag) must be kept by any process that becomes a supervisor.

## 7. Risks

1. Transport lock-in: Colyseus has no C++ server; whatever we choose (A/B/C) affects client, mobile app update cycle and old-client support. Mitigation: Node gateway first, dual-stack later, versioned protocol.
2. Lua semantic drift (fengari 5.3 vs native): error messages, number formatting, coercion, sandbox limits; AI-generated and user scripts in production may break in subtle ways. Mitigation: Lua 5.3.6 first, corpus of all stored scripts (from `data/` worlds and `shared/demos`) run on both engines before switching.
3. Dual maintenance / drift: TS keeps moving (many games, demos, fixes) while C++ is being written; parity eventually decays. Mitigation: freeze rule per piece, parity suite in the normal test run, owner for each piece.
4. Float determinism between native, WASM and the existing TS (f64): FMA contraction, libm differences (`sin/cos/pow`), compiler flags, x87/SSE. A mismatch silently ruins prediction/replay. Mitigation: flags, custom math functions, per-tick state hashes in CI on both targets.
5. Cost vs benefit: 12-24 person-months for no player-visible gain; the real gains (one implementation, isolation, capacity) are modest and unmeasured. Mitigation: go/no-go gates, stop after piece 3 if numbers are unconvincing.
6. Memory-safety and security regressions in C++ parsers of untrusted input (packs, PNG, rbxlx, JSON). Mitigation: fuzzing, sanitizers, process isolation, size limits copied from TS.
7. Production regressions during rollout (live game): Mitigation: flags, shadow mode, canary worlds, auto-fallback, DB backup before data-layer switch.
8. Toolchain/ops complexity on Windows + Linux VM (MSYS2 vs MSVC ABI, prebuilt binaries per platform, emsdk upgrades breaking builds, `start-server.sh` assumptions). Mitigation: vendoring, pinned compiler/emsdk versions, build in one place and ship binaries.
9. Concurrency: Node is single-threaded, C++ is not; shared SQLite from two processes, locking and SQLITE_BUSY handling; thread-safety of sim if multi-room per process. Mitigation: one room = one thread or one process, WAL + busy_timeout, no shared mutable state.
10. Engine2d overlap: the vendored engine is under active parallel development; native server (piece 2) and shared libraries must not fork its code. Mitigation: consume as a library/CLI artefact; agree on API boundary and a version pin.
11. Rapier (`rigid.ts`) has no C++ equivalent with the same results: physics-object behaviour will change if replaced. Mitigation: keep Rapier WASM or accept and re-tune affected games.
12. Team/time: single developer + AI agents; context switching between the live product and the migration slows both.

Biggest five: (1) Lua semantics/scripting host, (2) transport/Colyseus + old clients, (3) TS/C++ drift during parallel development, (4) float determinism across native/WASM/TS, (5) cost with no player-visible benefit.

## 8. Go/no-go checkpoint after pieces 0-2 (and a second after piece 3)

Measure before and after; continue only if ALL hard criteria pass:

| Criterion | Threshold |
|---|---|
| Parity | 0 unexplained diffs on the golden set + 10k fuzz cases per piece; shadow mode in production: 0 diffs over 7 days |
| Stability | 0 crashes/fallbacks in `on` mode over 14 days; process isolation proves hard-kill of a runaway script (piece 2) |
| Schedule | Pieces 0-2 delivered within 1.5x of estimates (about 8-12 weeks total); if worse, extrapolated total goes over 30 months -> stop |
| Resource | Piece 2: RSS per Waternelo room and CPU per tick vs WASM-in-Node on same pack, at least equal; target at least 30% lower memory or equal with better isolation. Record baseline now: rooms per server at 80% CPU for WorldRoom with N bots, p99 tick time |
| Build/ops | Clean build on Windows and VM from a fresh checkout in under 10 min; prebuilt binary release pipeline works; fallback to TS verified by deleting the binary |
| Maintenance | Number of lines touched in TS during the period that needed mirroring in C++ (drift cost); if more than 20% of C++ time goes to mirroring, freeze features or stop |
| Determinism (after piece 3) | Same input trace gives identical per-tick state hash in native, WASM and TS (or documented, bounded difference accepted by the user) |

Before piece 0 starts, take baselines (cheap, no code change): `npm test` time and pass count, WorldRoom tick time with bots under load, memory per room, API latency percentiles from admin stats, `data/` size and DB size. If baselines show CPU is not a constraint (expected), the decision should rest on the non-performance goals (single implementation with engine2d, determinism, isolation), and the user should confirm those are worth the cost.

## 9. Immediate next steps (no code in this task)

1. User approves (or rejects) the download list in section 6 for pieces 0-3 (none required for 0-3 if engine2d code and the local MSYS2 are enough).
2. Record baselines (section 8).
3. Create `cpp/` skeleton + parity harness; start piece 1.
4. Coordinate with the engine2d agent about a native `server_main` target (piece 2).
