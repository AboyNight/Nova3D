@echo off
chcp 65001 >nul
title NOVA 3D - Installation
echo ==============================================
echo   NOVA 3D - Installation des dependances
echo ==============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n est pas installe.
  echo Telechargez la version LTS sur https://nodejs.org puis relancez install.bat
  pause
  exit /b 1
)
cd /d "%~dp0"
echo Installation en cours (une seule fois, connexion necessaire)...
call npm install
if errorlevel 1 (
  echo.
  echo Echec de l installation. Verifiez votre connexion Internet et reessayez.
  pause
  exit /b 1
)
if not exist "modeles" call node scripts/make-demo.mjs
echo.
echo Installation terminee ! Lancez launch.bat pour demarrer NOVA 3D.
pause
