@echo off
title AI FILM STUDIO - developpement
cd /d "%~dp0"
echo Mode developpement : rechargement automatique quand le code change.
echo Apres des modifications, lancez RECOMPILER.bat avant LANCER-STUDIO.bat.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\lancer.ps1" -Dev
pause
