@echo off
title AI FILM STUDIO - recompilation
cd /d "%~dp0"
echo Arret du studio s'il est ouvert (sinon il servirait l'ancienne version)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\lancer.ps1" -Arreter
call pnpm install
call pnpm build
echo.
echo Termine. Relancez LANCER-STUDIO.bat ou le raccourci AI FILM STUDIO.
pause
