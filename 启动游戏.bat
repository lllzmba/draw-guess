@echo off
chcp 65001 >nul
title 你画我猜 · 本地服务
cd /d "%~dp0"
set "PYTHONUTF8=1"

where py >nul 2>nul
if not errorlevel 1 (
  py -3 server.py --open
  goto :finished
)

where python >nul 2>nul
if not errorlevel 1 (
  python server.py --open
  goto :finished
)

echo.
echo 没有找到 Python。请先安装 Python 3，然后再双击启动。
echo 下载地址：https://www.python.org/downloads/
echo.
pause
exit /b 1

:finished
if errorlevel 1 (
  echo.
  echo 服务没有正常启动，请查看上面的提示。
  pause
)
