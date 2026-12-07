@echo off
title Synergy Tool Coda - NON CHIUDERE durante l'uso
cd /d "%~dp0"

REM ===== Cambia qui il PIN del gestore se vuoi =====
set ADMIN_PIN=1234
set PORT=3000

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js non e' installato. Scaricalo da https://nodejs.org ^(versione LTS^) e riprova.
  echo.
  pause
  exit /b
)

start "" "http://localhost:%PORT%/admin"
start "" "http://localhost:%PORT%/display"
node server.js
pause
