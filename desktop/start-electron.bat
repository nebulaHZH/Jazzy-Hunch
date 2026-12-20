@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "..\frontend\dist\index.html" (
  echo [Jazzy-Hunch] 首次启动，正在构建前端产物...
  call npm --prefix ..\frontend run build
  if errorlevel 1 exit /b 1
)
if not exist "node_modules\electron" (
  echo [Jazzy-Hunch] 首次启动，正在安装 Electron 依赖...
  set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
  call npm install --registry=https://registry.npmmirror.com
  if errorlevel 1 exit /b 1
)
call npm start
