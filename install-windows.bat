@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Which Gemi (agy-which-gemi) 原生引擎安装器
echo ============================================================
echo   Which Gemi - Antigravity 模型关键词背景切换插件安装器
echo   完全兼容 antigravity-zh-plugin 汉化插件与猫娘挂件
echo ============================================================
echo.
node "%~dp0setup.cjs" --relaunch
if errorlevel 1 (
  echo.
  echo [ERR] 安装失败，请查看上方报错信息。
  pause
  exit /b 1
)
echo.
echo [DONE] 安装成功，Antigravity 正在重新启动！
timeout /t 3 >nul
endlocal
