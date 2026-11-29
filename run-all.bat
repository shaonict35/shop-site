@echo off
title GlowGoodly Dev Launcher
color 0b
echo ============================================================
echo   GLOWGOODLY - ONE-CLICK DEVELOPMENT SERVER LAUNCHER
echo ============================================================
echo.
echo [1/2] Starting Backend Server (Port 5000)...
start "GlowGoodly Backend" cmd /k "cd /d %~dp0backend && npm run dev"

timeout /t 3 /nobreak >nul

echo.
echo [2/2] Starting Frontend Server (Port 3000)...
start "GlowGoodly Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"

echo.
echo ============================================================
echo   SERVERS LAUNCHED SUCCESSFULLY!
echo   ----------------------------------------------------------
echo   * Frontend URL:      http://localhost:3000
echo   * Backend URL:       http://localhost:5000
echo   * Mobile Admin Chat: http://localhost:3000/admin/chat
echo   * Admin Dashboard:   http://localhost:3000/valobasa
echo ============================================================
echo.
pause
