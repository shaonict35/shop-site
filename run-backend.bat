@echo off
title GlowGoodly Backend (Port 5000)
color 0a
cd /d "%~dp0backend"
echo Starting GlowGoodly Backend on http://localhost:5000...
npm run dev
pause
