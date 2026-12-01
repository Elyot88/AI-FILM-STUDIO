@echo off
title AI FILM STUDIO - rangement sur le Bureau
echo.
echo  Range le studio dans un dossier "AI FILM STUDIO" sur le Bureau
echo  (programme, raccourcis, mode d emploi, icone).
echo  Ferme d abord VS Code, Blender ou Unreal s ils ont un fichier du studio ouvert.
echo.
copy /y "%~dp0scripts\ranger-bureau.ps1" "%TEMP%\aifs-ranger-bureau.ps1" >nul
start "AI FILM STUDIO - rangement" /D "%TEMP%" powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\aifs-ranger-bureau.ps1" -Source "%~dp0."
exit
