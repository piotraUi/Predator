@echo off
rem Uruchamia build.ps1, np.: build.bat -Web
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" %*
exit /b %errorlevel%
