# Zasady dla zespołu

Waternelo: silnik gier 2D w C++17 z edytorem GUI, własnym językiem WaterScript, wersją w przeglądarce,
serwerem MCP i skillami dla Claude Code. Ma być ładny i łatwy w użyciu. Użytkownik mówi po polsku:
teksty widoczne dla użytkownika (GUI, błędy, CLI, dokumentacja) po polsku; nazwy w kodzie po angielsku.

Korzeń: `C:\Users\zelib\Documents\TylkoMinuta\Waternelo`

## Zasady
1. Edytuj TYLKO swoje katalogi/pliki (podane w zadaniu). `include/wn/`, `CMakeLists.txt` i cudze pliki
   są tylko do odczytu. Błąd lub brak w kontrakcie albo w cudzym module: obejdź u siebie, jeśli się da,
   i OPISZ w raporcie końcowym. Nie naprawiaj sam.
2. Bez zewnętrznych bibliotek. Tylko biblioteka standardowa, API systemu i API Emscripten.
3. Kod ma się kompilować pod MinGW g++ 15 (natywnie) i Emscripten (WWW), bez ostrzeżeń -Wall -Wextra.
4. Ścieżki plików to UTF-8 w std::string; na Windows używaj std::filesystem::u8path.
5. Testy w `tests/<moduł>/*.cpp` z `wn/test.h`. Zgłaszaj wyniki zgodne z prawdą.
6. Pracują też inni agenci. Buduj tylko swoje cele we własnym katalogu `build/agent-<moduł>`:
   `cmake -S . -B build/agent-X -G Ninja -DCMAKE_CXX_COMPILER=g++`
   `cmake --build build/agent-X --target test_X`
   Jeśli budowa pada w cudzym, niedokończonym pliku, to nie twój błąd: nie dotykaj go.
7. Emscripten (PowerShell): `cmd /c "call %USERPROFILE%\emsdk\emsdk_env.bat >nul 2>nul && emcmake cmake -S . -B build/agent-X-web -G Ninja && cmake --build build/agent-X-web --target wn_X"`
   (z PowerShell użyj `$HOME`). Nie uruchamiaj `emsdk install` i nie buduj równolegle portów Emscripten.
8. Nie zmieniaj niczego poza korzeniem projektu (poza własnym scratchpadem). Nie instaluj programów.
9. Raport końcowy: krótko — co działa, wynik testów, czego nie sprawdzono, problemy z kontraktem.
