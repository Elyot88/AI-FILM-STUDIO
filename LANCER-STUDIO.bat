@echo off
title AI FILM STUDIO
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\lancer.ps1"
pause
