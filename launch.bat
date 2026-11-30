@echo off
chcp 65001 >nul
title NOVA 3D
if not exist "node_modules" (
  echo NOVA 3D n est pas encore installe. Lancez d abord install.bat
  pause
  exit /b 1
)
cd /d "%~dp0"
echo Demarrage de NOVA 3D...
call npm start
