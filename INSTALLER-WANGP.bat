@echo off
setlocal
title Installation de WanGP
set "TARGET=%USERPROFILE%\Wan2GP"
if not "%STUDIO_WANGP_DIR%"=="" set "TARGET=%STUDIO_WANGP_DIR%"
echo.
echo  ==========================================================
echo   AI FILM STUDIO - installation de WanGP (generation locale)
echo  ==========================================================
echo.
echo  WanGP est le logiciel gratuit de DeepBeepMeep qui genere
echo  les images et les videos sur ta carte graphique NVIDIA.
echo     https://github.com/deepbeepmeep/Wan2GP
echo.
echo  Dossier d installation : %TARGET%
echo  Compte 10 a 20 Go pour le logiciel et son Python. Les modeles
echo  se telechargent ensuite, depuis le studio ou au premier plan.
echo.
pause

if exist "%TARGET%\wgp.py" goto SETUP

where git >nul 2>nul
if not errorlevel 1 goto CLONE
echo.
echo  Git est necessaire : installation de Git avec winget...
winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
set "PATH=%PATH%;C:\Program Files\Git\cmd"
where git >nul 2>nul
if not errorlevel 1 goto CLONE
echo.
echo  Git reste introuvable. Installe-le depuis https://git-scm.com
echo  puis relance cette installation.
goto FIN

:CLONE
echo.
echo  Telechargement de WanGP...
git clone --depth 1 https://github.com/deepbeepmeep/Wan2GP.git "%TARGET%"
if errorlevel 1 (
  echo.
  echo  Echec du telechargement de WanGP. Verifie la connexion et relance.
  goto FIN
)

:SETUP
cd /d "%TARGET%"
if exist "%TARGET%\env_venv\Scripts\python.exe" (
  echo.
  echo  WanGP est deja installe dans %TARGET%.
  goto OK
)
python -c "import sys; sys.exit(0 if sys.version_info >= (3,11) else 1)" >nul 2>&1
if errorlevel 1 goto OFFICIEL
echo.
echo  Installation automatique de WanGP (Python, PyTorch, accelerations)...
echo  Ca peut prendre 10 a 30 minutes.
python setup.py install --env venv --auto
if errorlevel 1 goto OFFICIEL
goto OK

:OFFICIEL
echo.
echo  L installateur officiel de WanGP va s ouvrir (il sait installer Python).
echo  Dans son menu, choisis 1 : Automatic Install (1-Click).
echo.
pause
call "%TARGET%\scripts\install.bat"

:OK
echo.
echo  Termine. Retourne dans le studio et clique "Verifier" :
echo  WanGP sera detecte tout seul (%TARGET%).
if not "%TARGET%"=="%USERPROFILE%\Wan2GP" echo  Pense a renseigner STUDIO_WANGP_DIR=%TARGET% dans .env.local.

:FIN
echo.
pause
