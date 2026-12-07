@echo off
chcp 65001 >nul
title جنان برو — التشغيل المحلي
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo [تنبيه] يرجى تثبيت Node.js 22 أولاً من: https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo جارٍ تجهيز التطبيق لأول مرة...
  call npm install --omit=dev
)

echo.
echo ====================================================
echo   جنان برو — يعمل الآن محلياً على جهاز المكتب
echo   لا تغلق هذه النافذة أثناء عمل الموظفين
echo ====================================================
echo.

start "" "http://localhost:3000"
node --disable-warning=ExperimentalWarning server.js
pause
