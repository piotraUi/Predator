# Buduje silnik 2D Waternelo (engine2d/) do WebAssembly i kopiuje edytor + odtwarzacz
# do client/public/engine2d/ (serwer serwuje je pod /engine2d/).
#   npm run build:engine2d            tylko WASM
#   npm run build:engine2d -- -Tests  dodatkowo natywna budowa i testy C++ (MSYS2)
# Wymaga: MSYS2 (mingw64: cmake, ninja, g++) oraz emsdk w %USERPROFILE%\emsdk.
[CmdletBinding()]
param([switch]$Tests)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$src = Join-Path $repo 'engine2d'
$tmp = Join-Path $env:TEMP 'predator-engine2d'
$out = Join-Path $repo 'client\public\engine2d'
$emsdkEnv = Join-Path $env:USERPROFILE 'emsdk\emsdk_env.bat'
$mingw = 'C:\msys64\mingw64\bin'
function Stop-Build([string]$t) { Write-Host "BLAD: $t" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $emsdkEnv)) { Stop-Build "Brak emsdk: $emsdkEnv (zainstaluj Emscripten w %USERPROFILE%\emsdk)." }
if (-not (Test-Path "$mingw\ninja.exe")) { Stop-Build "Brak MSYS2 mingw64 (ninja, g++)." }
New-Item -ItemType Directory -Force $tmp | Out-Null
$web = Join-Path $tmp 'web'
$bat = Join-Path $tmp 'build-web.bat'
@('@echo off',
  "call `"$emsdkEnv`" >nul 2>nul",
  "set PATH=$mingw;%PATH%",
  "call emcmake cmake -S `"$src`" -B `"$web`" -G Ninja -DCMAKE_BUILD_TYPE=Release || exit /b 1",
  "cmake --build `"$web`" --target waternelo-player waternelo-editor waternelo-server || exit /b 1") | Set-Content $bat -Encoding ASCII
cmd /c $bat
if ($LASTEXITCODE -ne 0) { Stop-Build 'Budowa WASM nie powiodla sie.' }
New-Item -ItemType Directory -Force $out | Out-Null
foreach ($f in 'waternelo-editor.js','waternelo-editor.wasm','waternelo-player.js','waternelo-player.wasm','waternelo-server.js','waternelo-server.wasm') {
  Copy-Item (Join-Path $web $f) $out -Force
}
Copy-Item (Join-Path $src 'web\editor.html') (Join-Path $out 'editor.html') -Force
Copy-Item (Join-Path $src 'web\player.html') (Join-Path $out 'player.html') -Force
Copy-Item (Join-Path $src 'web\wn-host.js') (Join-Path $out 'wn-host.js') -Force
Copy-Item (Join-Path $src 'web\predator-icon.png') (Join-Path $out 'predator-icon.png') -Force
# Licencje czcionek OFL wbudowanych w silnik
$lic = New-Object System.Text.StringBuilder
[void]$lic.AppendLine('Czcionki wbudowane w silnik 2D (Waternelo) - licencja SIL Open Font License 1.1.')
foreach ($d in Get-ChildItem (Join-Path $src 'assets\fonts') -Directory) {
  $f = Join-Path $d.FullName 'OFL.txt'
  if (Test-Path $f) {
    [void]$lic.AppendLine(); [void]$lic.AppendLine("=== $($d.Name) ===")
    [void]$lic.AppendLine((Get-Content $f -Raw -Encoding UTF8))
  }
}
[System.IO.File]::WriteAllText((Join-Path $out 'FONTS-LICENSE.txt'), $lic.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Gotowe: $out" -ForegroundColor Green
if ($Tests) {
  $nat = Join-Path $tmp 'native'
  $env:PATH = "$mingw;$env:PATH"
  cmake -S $src -B $nat -G Ninja -DCMAKE_BUILD_TYPE=Release; if ($LASTEXITCODE) { Stop-Build 'cmake' }
  cmake --build $nat; if ($LASTEXITCODE) { Stop-Build 'budowa natywna' }
  ctest --test-dir $nat --output-on-failure; if ($LASTEXITCODE) { Stop-Build 'testy C++' }
}
