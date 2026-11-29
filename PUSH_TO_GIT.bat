@echo off
title Push to Git - GlowGoodly
echo ========================================================
echo   Pushing all changes to GitHub (shaonict35/shop-site)
echo ========================================================
echo.

cd /d "%~dp0"

echo [1/3] Staging changes (git add .)...
git config user.name "shaonict35"
git config user.email "shaonict35@gmail.com"
git add .

echo.
echo [2/3] Committing changes...
git commit -m "feat: storefront dual-chat (left admin chat, right tawk.to), mobile responsive styling, category card fixes, and admin auth hardening"

echo.
echo [3/3] Pushing to GitHub (git push origin main)...
git push origin main

echo.
echo ========================================================
echo Done! All changes successfully pushed to GitHub.
echo ========================================================
pause
