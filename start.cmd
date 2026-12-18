@echo off
cd /d "%~dp0"
if exist "app\local-browser\start.mjs" cd app
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22 or newer from https://nodejs.org/
  pause
  exit /b 1
)
node.exe local-browser\start.mjs
if errorlevel 1 pause
