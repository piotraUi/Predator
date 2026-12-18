# Buduje Waternelo i składa gotową paczkę w katalogu dist/.
#   .\build.ps1                 wersja natywna + testy + dist/
#   .\build.ps1 -Web            dodatkowo odtwarzacz i edytor WWW (wymaga emsdk w %USERPROFILE%\emsdk)
#   .\build.ps1 -SkipTests      bez testów
#   .\build.ps1 -Clean          budowa od zera
[CmdletBinding()]
param(
    [switch]$Web,
    [switch]$SkipTests,
    [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$nativeDir = Join-Path $root 'build\release'
$webDir = Join-Path $root 'build\web'
$dist = Join-Path $root 'dist'

try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

function Write-Step([string]$text) {
    Write-Host ''
    Write-Host "== $text" -ForegroundColor Cyan
}

function Stop-Build([string]$text) {
    Write-Host "BŁĄD: $text" -ForegroundColor Red
    exit 1
}

function Find-Tool([string]$name) {
    $candidate = Join-Path 'C:\msys64\mingw64\bin' "$name.exe"
    if (Test-Path -LiteralPath $candidate) { return $candidate }
    $command = Get-Command "$name.exe" -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    Stop-Build "Nie znaleziono programu $name. Zainstaluj MSYS2 (pakiety mingw-w64-x86_64-gcc, cmake, ninja)."
}

function Invoke-Tool([string]$what, [string]$program, [string[]]$arguments) {
    # ostrzeżenia na stderr nie mogą przerywać skryptu (PowerShell 5.1 przy przekierowaniu wyjścia)
    $ErrorActionPreference = 'Continue'
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { Stop-Build "$what nie powiodło się (kod $LASTEXITCODE)." }
}

function Copy-Required([string]$from, [string]$to) {
    if (-not (Test-Path -LiteralPath $from)) { Stop-Build "Brak pliku: $from" }
    try { Copy-Item -LiteralPath $from -Destination $to -Force }
    catch { Stop-Build "Nie można zapisać $to. Zamknij działające programy Waternelo (także serwer MCP). $($_.Exception.Message)" }
}

# Kopiuje zawartość katalogu, zastępując poprzednią w dist
function Copy-Folder([string]$name) {
    $from = Join-Path $root $name
    $to = Join-Path $dist $name
    if (Test-Path -LiteralPath $to) { Remove-Item -LiteralPath $to -Recurse -Force }
    New-Item -ItemType Directory -Force $to | Out-Null
    if (Test-Path -LiteralPath $from) {
        Get-ChildItem -LiteralPath $from -Force |
            Where-Object { $_.Name -notin @('build', 'export', 'TEAM.md') } |
            ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $to -Recurse -Force }
    }
}

$gxx = Find-Tool 'g++'
$cmake = Find-Tool 'cmake'
$ctest = Find-Tool 'ctest'
$ninja = Find-Tool 'ninja'
# kompilator i testy potrzebują bibliotek z katalogu MinGW w PATH
$originalPath = $env:Path
$env:Path = (Split-Path $gxx) + ';' + $env:Path

try {
    if ($Clean) {
        foreach ($dir in @($nativeDir, $webDir)) {
            if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
        }
    }

    Write-Step 'Konfiguracja (natywnie, Release)'
    Invoke-Tool 'Konfiguracja' $cmake @('-S', $root, '-B', $nativeDir, '-G', 'Ninja',
        "-DCMAKE_MAKE_PROGRAM=$($ninja -replace '\\', '/')",
        "-DCMAKE_CXX_COMPILER=$($gxx -replace '\\', '/')", '-DCMAKE_BUILD_TYPE=Release')

    Write-Step 'Budowanie'
    Invoke-Tool 'Budowanie' $cmake @('--build', $nativeDir)

    if (-not $SkipTests) {
        Write-Step 'Testy'
        Invoke-Tool 'Testy' $ctest @('--test-dir', $nativeDir, '--output-on-failure')
    }

    if ($Web) {
        Write-Step 'Budowanie wersji WWW (Emscripten)'
        $emsdkEnv = Join-Path $HOME 'emsdk\emsdk_env.bat'
        if (-not (Test-Path -LiteralPath $emsdkEnv)) { Stop-Build "Nie znaleziono emsdk: $emsdkEnv" }
        # polecenie trafia do pliku .bat, żeby uniknąć kłopotów z cudzysłowami w cmd /c
        New-Item -ItemType Directory -Force $webDir | Out-Null
        $script = Join-Path $webDir 'wn-build-web.bat'
        $lines = @(
            '@echo off',
            'chcp 65001 >nul',
            "call `"$emsdkEnv`" >nul 2>nul",
            "set `"PATH=%PATH%;$(Split-Path $ninja)`"",
            "call emcmake cmake -S `"$root`" -B `"$webDir`" -G Ninja -DCMAKE_BUILD_TYPE=Release",
            'if errorlevel 1 exit /b 1',
            "cmake --build `"$webDir`" --target waternelo-player waternelo-editor",
            'exit /b %errorlevel%'
        )
        [System.IO.File]::WriteAllText($script, ($lines -join "`r`n") + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
        Invoke-Tool 'Budowanie WWW' $env:ComSpec @('/d', '/c', $script)
    }

    Write-Step 'Składanie dist/'
    New-Item -ItemType Directory -Force $dist | Out-Null
    Copy-Required (Join-Path $nativeDir 'waternelo.exe') (Join-Path $dist 'waternelo.exe')
    Copy-Required (Join-Path $nativeDir 'waternelo-editor.exe') (Join-Path $dist 'waternelo-editor.exe')
    # odtwarzacz dołączany do eksportów "Windows .exe"; bez symboli, żeby gry były mniejsze
    $playerDir = Join-Path $dist 'player'
    New-Item -ItemType Directory -Force $playerDir | Out-Null
    $player = Join-Path $playerDir 'waternelo-game.exe'
    Copy-Required (Join-Path $nativeDir 'waternelo-game.exe') $player
    Invoke-Tool 'Usuwanie symboli z odtwarzacza' (Join-Path (Split-Path $gxx) 'strip.exe') @($player)
    Copy-Folder 'skills'
    Copy-Folder 'docs'
    Copy-Folder 'examples'

    if ($Web) {
        $target = Join-Path $dist 'web'
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
        New-Item -ItemType Directory -Force $target | Out-Null
        foreach ($file in @('waternelo-player.js', 'waternelo-player.wasm', 'waternelo-editor.js', 'waternelo-editor.wasm')) {
            Copy-Required (Join-Path $webDir $file) (Join-Path $target $file)
        }
        Copy-Required (Join-Path $root 'web\player.html') (Join-Path $target 'player.html')
        Copy-Required (Join-Path $root 'web\editor.html') (Join-Path $target 'editor.html')
        Copy-Required (Join-Path $root 'web\editor.html') (Join-Path $target 'index.html')
    }
    elseif (Test-Path -LiteralPath (Join-Path $dist 'web')) {
        Write-Host 'Uwaga: dist\web pochodzi z wcześniejszej budowy. Użyj -Web, aby ją odświeżyć.' -ForegroundColor Yellow
    }
    else {
        Write-Host 'Pominięto wersję WWW (eksport gier wymaga budowy z -Web).' -ForegroundColor Yellow
    }

    Write-Host ''
    Write-Host "Gotowe: $dist" -ForegroundColor Green
}
finally {
    $env:Path = $originalPath
}
