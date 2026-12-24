@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo.
echo ============================================
echo   Paper Shaders Studio V2 · 126 Local Wallpapers
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js not found. Please install Node.js 20.19+ from https://nodejs.org
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [Error] npm not found. Please reinstall Node.js 20.19+ from https://nodejs.org
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)"
if errorlevel 1 (
  echo [Error] Node.js 20.19+ is required. Current version:
  node --version
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo Installing dependencies on first launch...
  call npm ci
  if errorlevel 1 (
    call npm install
    if errorlevel 1 (
      echo [Error] Dependency installation failed.
      pause
      exit /b 1
    )
  )
)

node scripts/launch.mjs
if errorlevel 1 (
  echo.
  echo [Error] Failed to start Paper Shaders Studio.
  pause
  exit /b 1
)
