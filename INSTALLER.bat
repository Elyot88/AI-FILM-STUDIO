@echo off
title AI FILM STUDIO - Installation
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\installer-windows.ps1" %*
echo.
pause
