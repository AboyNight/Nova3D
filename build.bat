@echo off
chcp 65001 >nul
title NOVA 3D - Compilation Windows
echo ==============================================
echo   NOVA 3D - Creation de l application Windows
echo ==============================================
echo.
if not exist "node_modules" (
  echo Lancez d abord install.bat avant de compiler.
  pause
  exit /b 1
)
cd /d "%~dp0"
echo Compilation en cours (plusieurs minutes, connexion necessaire la 1re fois)...
call npm run dist
if errorlevel 1 (
  echo.
  echo Echec de la compilation.
  pause
  exit /b 1
)
echo.
echo Termine ! Le fichier portable .exe se trouve dans le dossier "release".
echo Pour un installeur .exe classique, utilisez : npm run dist:installer
pause
