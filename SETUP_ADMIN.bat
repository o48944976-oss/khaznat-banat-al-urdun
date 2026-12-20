@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 LTS is required.
  pause
  exit /b 1
)
node scripts/admin.js %*
pause
