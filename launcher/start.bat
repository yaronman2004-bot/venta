@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download it from https://nodejs.org and run this file again. & pause & exit /b)
if not exist node_modules (
  echo Installing VENTA dependencies, first run only...
  call npm install || (pause & exit /b)
)
call npm start
