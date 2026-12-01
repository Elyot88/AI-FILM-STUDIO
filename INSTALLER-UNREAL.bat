@echo off
setlocal
title Installation d Unreal Engine
echo.
echo  ==========================================================
echo   AI FILM STUDIO - installation d Unreal Engine 5
echo  ==========================================================
echo.
echo  Unreal Engine est gratuit. Il s installe uniquement depuis
echo  le lanceur Epic Games, avec un compte Epic (gratuit lui aussi).
echo  Compte 40 a 60 Go d espace disque, et de 30 minutes a
echo  plusieurs heures de telechargement selon ta connexion.
echo.
echo  Cette fenetre installe le lanceur si besoin, puis l ouvre
echo  directement sur la page d installation du moteur.
echo.
pause

set "PF86=%ProgramFiles(x86)%"
if "%PF86%"=="" set "PF86=C:\Program Files (x86)"
call :FIND
if defined LAUNCHER goto OPEN

echo.
echo  Le lanceur Epic Games n est pas installe : installation avec winget...
winget install --id EpicGames.EpicGamesLauncher -e --source winget --accept-package-agreements --accept-source-agreements
call :FIND
if defined LAUNCHER goto OPEN
echo.
echo  Le lanceur reste introuvable. Telecharge-le ici, installe-le,
echo  puis relance cette fenetre :
echo     https://store.epicgames.com/download
start "" "https://store.epicgames.com/download"
goto FIN

:OPEN
echo.
echo  Ouverture du lanceur Epic Games sur Unreal Engine ^> Bibliotheque...
start "" "com.epicgames.launcher://ue/library"
echo.
echo  ----------------------------------------------------------
echo   Dans le lanceur Epic Games :
echo    1. Connecte-toi (ou cree un compte Epic gratuit).
echo    2. A gauche : Unreal Engine, puis l onglet Bibliotheque.
echo    3. Clique le + a cote de "Versions du moteur".
echo    4. Choisis la version la plus recente (5.4 minimum),
echo       puis Installer. Garde le dossier propose :
echo       C:\Program Files\Epic Games
echo    5. Attends la fin du telechargement.
echo  ----------------------------------------------------------
echo.
echo  Ensuite, dans AI FILM STUDIO, page Scenes 3D, clique
echo  "Verifier a nouveau" : Unreal Engine sera detecte.
echo  Inutile de redemarrer le studio.

:FIN
echo.
echo  Tu peux fermer cette fenetre.
echo.
pause
exit /b 0

:FIND
set "LAUNCHER="
if exist "%PF86%\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe" set "LAUNCHER=%PF86%\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"
if defined LAUNCHER exit /b 0
if exist "%PF86%\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe" set "LAUNCHER=%PF86%\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe"
if defined LAUNCHER exit /b 0
if exist "%ProgramFiles%\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe" set "LAUNCHER=%ProgramFiles%\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"
exit /b 0
