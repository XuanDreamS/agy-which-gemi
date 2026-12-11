@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Which Gemi 卸载原生引擎补丁
node "%~dp0setup.cjs" --uninstall --relaunch
if errorlevel 1 (
  echo [ERR] 卸载失败。
  pause
  exit /b 1
)
echo [DONE] 已干净卸载原生补丁并重启 Antigravity。
timeout /t 3 >nul
endlocal
