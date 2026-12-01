@echo off
title Installation de VoiceStudio
echo.
echo  ==========================================================
echo   AI FILM STUDIO - installation de VoiceStudio (voix locales)
echo  ==========================================================
echo.
echo  Ce script lance l installateur officiel de VoiceStudio :
echo     irm https://voicestudio.sh/install.ps1 ^| iex
echo  Il telecharge la derniere version depuis GitHub
echo  (github.com/debpalash/VoiceStudio), verifie son empreinte
echo  SHA-256 puis ouvre son programme d installation.
echo.
echo  Licence : VoiceStudio est sous AGPL-3.0. Les voix du modele
echo  par defaut (OmniVoice) sont pour un usage NON commercial.
echo.
pause
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://voicestudio.sh/install.ps1 | iex"
if errorlevel 1 (
  echo.
  echo  L installation n a pas abouti. Telecharge l installateur a la main :
  echo     https://github.com/debpalash/VoiceStudio/releases/latest
  start "" "https://github.com/debpalash/VoiceStudio/releases/latest"
) else (
  echo.
  echo  Termine. Ouvre VoiceStudio, choisis un modele de voix :
  echo  le studio le detecte tout seul (adresse http://127.0.0.1:3900).
)
echo.
pause
