@echo off
setlocal
cd /d "%~dp0"

if not exist "server\dist\index.js" (
  echo Building Agent Brukk server...
  call npm run build:server
  if errorlevel 1 exit /b 1
)

if not exist "web\dist\index.html" (
  echo Building Agent Brukk web UI...
  call npm run build:web
  if errorlevel 1 exit /b 1
)

echo Starting Agent Brukk on http://localhost:3002 ...
start "Agent Brukk Server" cmd /k "node server\dist\index.js"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3002"
