@echo off
rem storesystem (Windows): double-click to start. It keeps running in the background after this window is closed.
rem Stop / restart / start-at-login: admin logs in on the web page -> System -> Server switch. Old way (stops with the window): add --foreground.
rem First run downloads Python / Node.js automatically into the runtime folder (no install, no admin).
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
title storesystem
if exist "runtime\python\python.exe" goto use_runtime
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 goto use_py
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 goto use_python
echo 第一次使用：自動下載 Python（官方免安裝版，約 12 MB，放在 runtime 資料夾，不會改系統設定）…
powershell -NoProfile -ExecutionPolicy Bypass -File "server\get-python.ps1"
if exist "runtime\python\python.exe" goto use_runtime
echo.
echo 下載 Python 失敗：請確認這台電腦有網路，再雙擊一次。
echo 也可以自己安裝：https://www.python.org/downloads/ （第一個畫面要勾「Add python.exe to PATH」）
goto done
:use_runtime
"runtime\python\python.exe" server\launch.py
goto done
:use_py
py -3 server\launch.py
goto done
:use_python
python server\launch.py
:done
echo.
pause
