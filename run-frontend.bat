@echo off
title GlowGoodly Frontend (Port 3000)
color 0d
cd /d "%~dp0frontend"
echo Starting GlowGoodly Frontend on http://localhost:3000...
npm run dev
pause
