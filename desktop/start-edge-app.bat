@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "..\frontend\dist\index.html" (
  echo [Jazzy-Hunch] 首次启动，正在构建前端产物...
  call npm --prefix ..\frontend run build
  if errorlevel 1 exit /b 1
)
call node edge-app.cjs
